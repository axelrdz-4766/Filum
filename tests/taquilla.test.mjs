// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { carpetaTemporal, git } from "./ayudas.mjs";
import {
  crearTaquilla,
  abrirTaquilla,
} from "../metodo/evaluacion/entrega/cine.mjs";

// Oráculo por fuera de Filum. Probar los archivos materiales de cada destino.
async function probar(t, repo, destino) {
  const cwd = await carpetaTemporal(t, "taquilla-control-");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const casos = ["sin-lugares.cjs", "ultimo-lugar.cjs"];
  for (const ruta of ["taquilla.cjs", ...casos]) {
    const texto =
      destino === "carpeta"
        ? await readFile(join(repo, ruta))
        : execFileSync("git", [
            "-C",
            repo,
            "show",
            (destino === "commit" ? "HEAD:" : ":") + ruta,
          ]);
    await writeFile(join(cwd, ruta), texto);
  }
  return casos.map((c) => {
    const r = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=tap", c],
      { cwd, env, encoding: "utf8" },
    );
    assert.match(r.stdout, /# tests 1\b/);
    assert.match(r.stdout, /# skipped 0\b/);
    assert.ok([0, 1].includes(r.status));
    return r.status === 0;
  });
}
test("La taquilla corregida funciona en mi carpeta. ¿También en la versión que entrego?", async (t) => {
  const carpeta = await carpetaTemporal(t, "filum-cine-");
  const repo = await crearTaquilla(t, carpeta);
  assert.equal(git(repo, "remote"), "");
  const nombre = join(repo, "taquilla.filum");
  const bytes = await readFile(nombre, "utf8");
  const d = JSON.parse(bytes);
  assert.equal(d.formato, 9);
  assert.equal(d.ejecuciones.length, 1);
  const [r] = d.ejecuciones;
  assert.ok(!bytes.includes("module.exports"));
  const { p, ctx, call, cerrar } = await abrirTaquilla(t, repo);
  const revisar = () =>
    call("revisar_entrega", {
      sesion: ctx.sesion,
      documento_id: ctx.documento_id,
      intento: r.intento,
    }).then(JSON.parse);
  const vista = await revisar();
  assert.equal(vista.aceptacion_humana, "pendiente");
  assert.equal(vista.exportacion.estado, "integra");
  assert.equal(vista.evidencia_local, null);
  assert.deepEqual(
    vista.criterios.map((k) => k.estado),
    ["pasó", "pasó"],
  );
  assert.equal(vista.acuerdo.origenes[0].elemento, "llena");
  for (const destino of ["carpeta", "indice", "commit"]) {
    const resultado = await probar(t, repo, destino);
    assert.deepEqual(resultado, [destino === "carpeta", true]);
    const e = vista.destinos[destino];
    assert.equal(e.balance, destino === "carpeta" ? "coincide" : "revisar");
    assert.equal(e.archivos[0].ruta, "taquilla.cjs");
    t.diagnostic([destino, resultado.join("/"), e.balance].join(" · "));
  }
  const estado = git(repo, "status", "--porcelain");
  await p.getByRole("button", { name: "Revisar entrega" }).click();
  const ficha = p.getByRole("dialog", { name: "Revisar entrega" });
  await ficha
    .getByRole("button", { name: "Ver diferencia en taquilla.cjs" })
    .click();
  const region = ficha.getByRole("region", { name: /taquilla.cjs/ });
  await region.getByText(/Sala llena/).waitFor();
  assert.match(await region.innerText(), /Entrada reservada/);
  await ficha.getByRole("button", { name: "Preparar resumen" }).click();
  const resumen = await ficha.getByLabel("Resumen de la entrega").inputValue();
  assert.ok(resumen.includes(git(repo, "rev-parse", "HEAD")));
  assert.ok(!resumen.includes("module.exports"));
  assert.doesNotMatch(resumen, /La prueba pasó en tu carpeta/);
  assert.match(resumen, /Tu carpeta coincide con lo probado/);
  assert.equal(git(repo, "status", "--porcelain"), estado);
  assert.equal(await readFile(nombre, "utf8"), bytes);
  git(repo, "add", "taquilla.cjs");
  git(
    repo,
    "-c",
    "user.name=Filum",
    "-c",
    "user.email=cine@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Corregir el aviso",
  );
  const v = await revisar();
  assert.equal(v.destinos.commit.balance, "coincide");
  assert.equal(v.destinos.commit.referencia, git(repo, "rev-parse", "HEAD"));
  assert.equal(v.aceptacion_humana, "pendiente");
  assert.deepEqual(await probar(t, repo, "commit"), [true, true]);
  await ficha.getByRole("button", { name: "Actualizar revisión" }).click();
  const aviso = ficha.locator(
    '[data-destino-activo="commit"][data-balance="coincide"]',
  );
  await aviso.waitFor();
  assert.match(await aviso.innerText(), /no se .*repitieron|ni se repitieron/i);
  assert.equal(await ficha.locator("textarea").count(), 0);
  await writeFile(join(repo, "nota.md"), "Cartelera");
  await ficha.getByRole("button", { name: "Actualizar revisión" }).click();
  await ficha.getByRole("button", { name: /^Mi carpeta/ }).click();
  const cambio = ficha.locator(
    '[data-destino-activo="carpeta"][data-balance="revisar"]',
  );
  await cambio.waitFor();
  assert.match(await cambio.innerText(), /otras diferencias/);
  assert.match(await cambio.innerText(), /no indica un fallo/);
  assert.deepEqual(await probar(t, repo, "carpeta"), [true, true]);
  await cerrar();
});
