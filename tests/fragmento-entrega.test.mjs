// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile, unlink, symlink } from "node:fs/promises";
import { git } from "./ayudas.mjs";
import { taller } from "./entrega-ayudas.mjs";

test("El detalle compara las primeras líneas distintas por su huella, sin abrir otros archivos", async (t) => {
  const { repo, call, archivo, post, ejecutar, guardar } = await taller(t);
  const { req } = await ejecutar();
  await guardar();
  const inicio = await readFile(archivo);
  const v = await post("revisar", req);
  assert.ok(!JSON.stringify(v).includes("module.exports"));
  const solicitud = (r, l, ruta = "saludo.js") => ({
    ...req,
    archivo: {
      destino: l,
      ruta,
      huella: r.destinos[l].huella,
      referencia: r.destinos[l].referencia,
    },
  });
  const mensaje = solicitud(v, "commit");
  const detalle = await post("revisar", mensaje);
  const m = JSON.parse(await call("revisar_entrega", mensaje));
  assert.deepEqual(m.fragmento, detalle.fragmento);
  assert.equal(m.fragmento.probado.linea, 1);
  assert.equal(m.fragmento.probado.texto, "module.exports = 'hola';");
  assert.equal(m.fragmento.elegido.texto, "module.exports = 'anterior';");
  assert.equal(m.fragmento.distinto, true);
  const sinCambio = await post("revisar", solicitud(v, "carpeta"));
  assert.equal(sinCambio.fragmento.distinto, false);
  for (const ruta of [
    "prueba.cjs",
    "../../saludo.js",
    ".git/config",
    ".env",
    "dist/objetivo.txt",
  ]) {
    await assert.rejects(call("revisar_entrega", solicitud(v, "commit", ruta)));
  }
  const file = join(repo, "saludo.js");
  await writeFile(file, "module.exports = 'preparado';\n");
  git(repo, "add", "saludo.js");
  await assert.rejects(
    call("revisar_entrega", solicitud(v, "indice")),
    /cambi|revis/i,
  );
  await writeFile(file, "module.exports = 'hola';\n");
  const ahora = await post("revisar", req);
  const indice = await post("revisar", solicitud(ahora, "indice"));
  assert.equal(indice.fragmento.elegido.texto, "module.exports = 'preparado';");
  git(repo, "commit", "-qm", "Cambio nuevo");
  await assert.rejects(call("revisar_entrega", mensaje));
  await unlink(file);
  const sinOriginal = await post("revisar", req);
  const limite = await post("revisar", solicitud(sinOriginal, "commit"));
  assert.equal(limite.fragmento.probado.estado, "no_disponible");
  assert.ok(!limite.fragmento.probado.texto);
  await symlink("prueba.cjs", file);
  const enlace = await post("revisar", req);
  const excluido = await post("revisar", solicitud(enlace, "carpeta"));
  assert.equal(excluido.fragmento.elegido.estado, "no_disponible");
  assert.deepEqual(await readFile(archivo), inicio);
});
test("La comparación móvil conserva el destino y evita enviar el código al resumen", async (t) => {
  const { p, ejecutar, guardar } = await taller(t, {
    opciones: { viewport: { width: 375, height: 780 }, hasTouch: true },
  });
  await ejecutar();
  await guardar();
  await p.getByRole("button", { name: "Revisar entrega" }).tap();
  const d = p.getByRole("dialog", { name: "Revisar entrega" });
  await d.getByRole("button", { name: "Ver diferencia en saludo.js" }).tap();
  await d.getByText("module.exports = 'hola';", { exact: true }).waitFor();
  await d.getByText("module.exports = 'anterior';", { exact: true }).waitFor();
  assert.deepEqual(await d.locator(".entrega-linea mark").allTextContents(), [
    "hola",
    "anterior",
  ]);
  assert.ok(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await d
    .getByRole("button", { name: "Ocultar diferencia en saludo.js" })
    .tap();
  assert.equal(
    await d
      .getByRole("button", { name: /^Último commit/ })
      .getAttribute("aria-pressed"),
    "true",
  );
  await d.getByRole("button", { name: "Preparar resumen" }).tap();
  const texto = await d.getByLabel("Resumen de la entrega").inputValue();
  assert.ok(!texto.includes("module.exports"));
});

test("Los objetos locales conservan su identidad y un archivo quitado no se confunde con un enlace", async (t) => {
  const { repo, post, ejecutar, guardar } = await taller(t);
  const { req } = await ejecutar();
  await guardar();
  const file = join(repo, "saludo.js");
  const inicial = git(repo, "rev-parse", "HEAD");
  git(repo, "add", "saludo.js");
  git(repo, "commit", "-qm", "Saludo");
  const firmado = git(repo, "rev-parse", "HEAD");
  git(repo, "replace", inicial, firmado);
  const comparar = async (destino, commit) => {
    const { destinos } = await post("revisar", { ...req, commit });
    const { referencia, huella } = destinos[destino];
    const { fragmento } = await post("revisar", {
      ...req,
      commit,
      archivo: { destino, ruta: "saludo.js", referencia, huella },
    });
    assert.equal(fragmento.destino, destino);
    return fragmento;
  };
  const historico = await comparar("commit", inicial);
  assert.match(historico.elegido.texto, /anterior/);
  assert.match(historico.probado.texto, /hola/);
  await unlink(file);
  const quitado = await comparar("carpeta");
  assert.equal(quitado.elegido.estado, "ausente");
  assert.match(quitado.probado.texto, /hola/);
  await symlink("prueba.cjs", file);
  git(repo, "add", "saludo.js");
  const vinculo = await comparar("indice");
  assert.equal(vinculo.elegido.estado, "no_disponible");
  assert.equal(vinculo.distinto, null);
  assert.ok(!JSON.stringify(vinculo).includes("prueba.cjs"));
  await unlink(file);
  await writeFile(file, Buffer.alloc(120, 0));
  assert.equal((await comparar("carpeta")).elegido.estado, "no_disponible");
  await writeFile(file, "x".repeat(2 * 1024 * 1024 + 1));
  git(repo, "add", "saludo.js");
  assert.equal((await comparar("indice")).elegido.estado, "no_disponible");
});
test("Controlar una línea larga y descartar una respuesta de otro destino", async (t) => {
  const prefix = "á".repeat(1000);
  const { p, ejecutar, guardar } = await taller(t, {
    opciones: {
      viewport: { width: 320, height: 720 },
      reducedMotion: "reduce",
    },
    configurar: (repo) =>
      writeFile(
        join(repo, "saludo.js"),
        "// saludo\nmodule.exports = 'anterior'; //" + prefix + "\n",
      ),
  });
  await ejecutar();
  await guardar();
  await p.getByRole("button", { name: "Revisar entrega" }).click();
  const d = p.getByRole("dialog", { name: "Revisar entrega" });
  const ver = d.getByRole("button", { name: "Ver diferencia en saludo.js" });
  await ver.click();
  const cambio = d.getByRole("region", { name: "Diferencia en saludo.js" });
  await cambio.waitFor();
  assert.match(await cambio.innerText(), /Línea 2/);
  assert.match(await cambio.innerText(), /á…/);
  assert.ok(
    await d
      .locator(".entrega-papel")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  await d
    .getByRole("button", { name: "Ocultar diferencia en saludo.js" })
    .click();
  const envio = Promise.withResolvers(),
    respuesta = Promise.withResolvers(),
    listo = Promise.withResolvers();
  await p.route(
    "**/api/ejecuciones/revisar",
    async (ruta) => {
      const resp = await ruta.fetch();
      envio.resolve();
      await respuesta.promise;
      await ruta.fulfill({ response: resp });
      listo.resolve();
    },
    { times: 1 },
  );
  await ver.click();
  await envio.promise;
  await d.getByRole("button", { name: /^Mi carpeta/ }).click();
  respuesta.resolve();
  await listo.promise;
  await d.getByRole("button", { name: "Preparar resumen" }).click();
  await d.getByLabel("Resumen de la entrega").waitFor();
  assert.equal(await cambio.count(), 0);
  assert.equal(
    await d
      .getByRole("button", { name: /^Mi carpeta/ })
      .getAttribute("aria-pressed"),
    "true",
  );
});
