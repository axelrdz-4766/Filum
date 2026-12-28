// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { sinOperaciones } from "./conexion-ayudas.mjs";

test("C-100 · la confirmación de parada no equivale a haber liberado el perfil", async (t) => {
  let lecturas = 0;
  const servidor = createServer((_, res) => {
    const operaciones = ++lecturas === 1 ? [{ detenido: true }] : [];
    res.end(JSON.stringify({ operaciones }));
  });
  t.after(() => servidor.close());
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  await sinOperaciones("http://127.0.0.1:" + servidor.address().port);
  assert.equal(lecturas, 2);
});
async function caso(t, opciones = {}) {
  const repo = await proyecto(t),
    config = await mkdtemp(join(tmpdir(), "filum-usuario-"));
  t.after(() => rm(config, { force: true, recursive: true }));
  const archivo = join(repo, "cine.filum");
  const texto = JSON.stringify({
    formato: 7,
    id: "cine",
    pasos: [
      {
        id: "ultima",
        nombre: "Reservar",
        tipo: "accion",
        x: 120,
        y: 150,
        regla: "Conservar la última entrada",
        fuente: "",
      },
    ],
    conexiones: [],
  });
  await writeFile(archivo, texto);
  const iniciar = () =>
    abrir(t, archivo, "/", opciones, { XDG_CONFIG_HOME: config });
  const s = await iniciar();
  return { ...s, iniciar, config, archivo, texto };
}

const servicio = async (url, op, estado = 200) => {
  const r = await fetch(
    url + "/api/agentes",
    op
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(op),
        }
      : {},
  );
  const txt = await r.text();
  assert.equal(r.status, estado, txt);
  return r.ok ? JSON.parse(txt) : txt;
};
test("Una clave de sesión no viaja en la cuenta local, la pizarra ni las respuestas", async (t) => {
  const { url, config, archivo, texto, cerrar, iniciar } = await caso(t);
  const clave = "filum-test-" + crypto.randomUUID();
  const perfil = {
    nombre: "Prueba",
    modelo: "modelo",
    destino: "https://api.example.com/v1/chat/completions",
    tipo: "api",
    credencial: "temporal",
  };
  assert.equal((await servicio(url)).activo, "codex");
  for (const destino of [
    "http://api.example.com/chat/completions",
    "https://x:y@example.com/chat/completions",
    "file:///env",
    "https://example.com/chat/completions?key=x",
    "https://127.0.0.1@interno/chat/completions",
  ]) {
    await servicio(
      url,
      { accion: "agregar", perfil: { ...perfil, destino }, clave },
      400,
    );
  }
  const creacion = await servicio(url, { accion: "agregar", perfil, clave });
  const id = creacion.perfiles.at(-1).id;
  await servicio(url, { accion: "elegir", id, confirmado: false }, 400);
  const elegido = await servicio(url, {
    accion: "elegir",
    id,
    confirmado: true,
  });
  assert.equal(elegido.activo, id);
  for (const dato of [
    JSON.stringify(creacion),
    JSON.stringify(elegido),
    await readFile(join(config, "filum/agentes.json"), "utf8"),
  ])
    assert.ok(!dato.includes(clave));
  assert.equal(await readFile(archivo, "utf8"), texto);
  await cerrar();
  const otro = await iniciar();
  assert.equal((await servicio(otro.url)).activo, null);
  await servicio(otro.url, { accion: "elegir", id, confirmado: true }, 400);
  const fin = await servicio(otro.url, { accion: "quitar", id });
  assert.equal(fin.activo, null);
  assert.equal(fin.perfiles.length, 1);
});
for (const movil of [false, true])
  test(
    "Configuración conserva selección y cámara · " +
      (movil ? "táctil" : "teclado"),
    async (t) => {
      const {
        pagina: p,
        archivo,
        texto,
      } = await caso(
        t,
        movil
          ? {
              viewport: { width: 375, height: 760 },
              hasTouch: true,
              reducedMotion: "reduce",
            }
          : {},
      );
      p.setDefaultTimeout(6500);
      const paso = p.locator('[data-paso="ultima"]');
      await paso.click();
      const boton = p.getByRole("button", {
        name: "Configuración",
        exact: true,
      });
      const foto = async (name) => {
        if (process.env.FILUM_CAPTURAS)
          await p.screenshot({
            path: join(
              process.env.FILUM_CAPTURAS,
              "perfil-" + (movil ? "movil" : "teclado") + "-" + name + ".png",
            ),
          });
      };
      await p.evaluate(() => document.fonts.ready);
      const antes = await paso.boundingBox();
      await foto("antes");
      if (movil) await boton.tap();
      else await boton.press("Enter");
      const d = p.locator("#ajustes");
      await d.getByText("Agente de los botones").waitFor();
      if (movil)
        assert.equal(
          await d.evaluate((e) => getComputedStyle(e).animationName),
          "none",
        );
      await d.getByRole("button", { name: /Añadir perfil/ }).click();
      await d.getByLabel("Nombre del perfil").fill("Vega");
      await d
        .getByRole("combobox", { name: "Conexión", exact: true })
        .selectOption("codex");
      await d.getByLabel("Modelo", { exact: true }).fill("pruebas");
      await d.getByText("Límites del encargo").click();
      await d.getByLabel("Máximo de llamadas").fill("4");
      const peticion = p.waitForRequest(
        (r) => r.url().endsWith("/api/agentes") && r.method() === "POST",
      );
      await d.getByRole("button", { name: "Guardar perfil" }).click();
      assert.equal((await peticion).postDataJSON().perfil.max_llamadas, 4);
      await d.getByLabel(/Autorizo/).check();
      await d.getByText("Usar en esta carpeta").click();
      await d.getByText(/Perfil vinculado/).waitFor();
      assert.equal(
        await d.evaluate((e) => e.scrollWidth === e.clientWidth),
        true,
      );
      await foto("agentes");
      await d.getByRole("button", { name: "Permisos" }).click();
      await d.getByText("Controlado", { exact: true }).waitFor();
      await foto("permisos");
      if (movil)
        await d.getByRole("button", { name: "Cerrar configuración" }).tap();
      else await p.keyboard.press("Escape");
      await d.waitFor({ state: "hidden" });
      assert.ok(await boton.evaluate((e) => document.activeElement === e));
      assert.deepEqual(await paso.boundingBox(), antes);
      assert.equal(
        await p.getByLabel("Nombre del paso").inputValue(),
        "Reservar",
      );
      assert.equal(await readFile(archivo, "utf8"), texto);
    },
  );
test("Detener un trabajo en curso no cambia de perfil ni inicia una sustitución", async (t) => {
  const { chmod } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "filum-sin-claves-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await proyecto(t);
  await writeFile(join(repo, "sala.js"), "module.exports=42");
  const archivo = join(repo, "sala.filum");
  await writeFile(
    archivo,
    JSON.stringify({ formato: 7, id: "sala", pasos: [], conexiones: [] }),
  );
  await writeFile(
    join(dir, "codex"),
    '#!/bin/sh\ncat > /dev/null\n[ -z "$FILUM_API_TEST" ] || exit 3\nprintf "%s\\n" "$@" > "' +
      join(dir, "argumentos") +
      '"\nsleep 120\n',
  );
  await chmod(join(dir, "codex"), 0o700);
  const { url, pagina: p } = await abrir(
    t,
    archivo,
    "/",
    {},
    {
      XDG_CONFIG_HOME: dir,
      PATH: dir + ":" + process.env.PATH,
      FILUM_API_TEST: "centinela",
    },
  );
  p.setDefaultTimeout(12000);
  const perfil = { nombre: "Control", tipo: "codex", modelo: "ensayo" };
  const id = (await servicio(url, { accion: "agregar", perfil })).perfiles.at(
    -1,
  ).id;
  assert.match(
    (await servicio(url, { accion: "probar", id })).mensaje,
    /encontrado/,
  );
  await servicio(url, { accion: "elegir", id, confirmado: true });
  await p.locator("#mapear").click();
  const args = join(dir, "argumentos");
  for (let i = 0; i < 100; i++) {
    if (await readFile(args, "utf8").catch(() => null)) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  assert.match(await readFile(args, "utf8"), /--model\nensayo/);
  const op = (await servicio(url)).operaciones[0];
  assert.equal(op.agente, perfil.nombre);
  await servicio(url, { accion: "elegir", id: "codex", confirmado: true }, 400);
  await servicio(url, { accion: "quitar", id }, 400);
  await p.getByRole("button", { name: "Configuración", exact: true }).click();
  const d = p.locator("#ajustes");
  const boton = (name) => d.getByRole("button", { name });
  await boton("Detener").waitFor();
  await boton(/Control.*En uso/).click();
  assert.ok(await boton("Retirar").isDisabled());
  await boton(/Codex.*Codex CLI/).click();
  const usar = boton("Usar en esta carpeta");
  assert.ok(await usar.isDisabled());
  await d.getByText(/Para cambiar de agente/).waitFor();
  await d.getByLabel(/Autorizo/).check();
  await boton("Detener").click();
  await sinOperaciones(url);
  assert.equal((await servicio(url)).activo, id);
  await d.getByText(/Ya puedes cambiar de agente/).waitFor();
  assert.equal(await d.getByText(/Deteniendo/).count(), 0);
  assert.ok(await usar.isEnabled());
  await usar.click();
  await d.getByText(/Perfil vinculado/).waitFor();
  assert.equal((await servicio(url)).activo, "codex");
});
