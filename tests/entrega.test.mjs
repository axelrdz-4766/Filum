// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  copyFile,
  mkdtemp,
  rm,
  chmod,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { abrir, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";
import { taller, prueba } from "./entrega-ayudas.mjs";
const destinos = ["carpeta", "indice", "commit"];
const estados = (r) => destinos.map((k) => r.destinos[k].estado);
test("Once estados de entrega distinguen coincidencia de archivos, prueba real y material exportado", async (t) => {
  const { repo, archivo, call, post, ejecutar, guardar } = await taller(t);
  const { recibo, req } = await ejecutar();
  assert.equal(recibo.criterios[0].estado, "pasó");
  await guardar();
  const antes = await readFile(archivo),
    original = git(repo, "rev-parse", "HEAD");
  const tmp = await mkdtemp(join(tmpdir(), "materializado-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  async function probar(ref) {
    for (const ruta of ["saludo.js", "prueba.cjs"]) {
      if (ref !== null)
        await writeFile(
          join(tmp, ruta),
          git(repo, "show", ref + ":" + ruta) + "\n",
        );
      else await copyFile(join(repo, ruta), join(tmp, ruta));
    }
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(prueba[0], prueba.slice(1), {
      cwd: tmp,
      env,
      encoding: "utf8",
    });
    assert.match(r.stdout, /# tests 1\b/);
    assert.match(r.stdout, /# skipped 0\b/);
    return r.status === 0 ? 1 : 0;
  }
  const comparar = async (
    nombre,
    huellas,
    ejecutadas,
    material = "integra",
  ) => {
    const base = git(repo, "rev-parse", "HEAD"),
      indice = await readFile(join(repo, ".git/index"));
    const m = JSON.parse(await call("revisar_entrega", req)),
      h = await post("revisar", req);
    assert.deepEqual(m.destinos, h.destinos);
    assert.equal(m.destinos.commit.referencia, base);
    assert.equal(m.intento, recibo.intento);
    assert.equal(m.sello, recibo.sello);
    assert.equal(m.exportacion.estado, material);
    assert.equal(m.remoto_consultado, false);
    assert.equal(m.pruebas_ejecutadas, false);
    assert.deepEqual(
      estados(m),
      [...huellas].map((v) => (v === "1" ? "coincide" : "difiere")),
      nombre,
    );
    assert.equal(
      m.destinos.carpeta.archivos[0].estado,
      ejecutadas[0] === "1" ? "coincide" : "difiere",
    );
    assert.equal(m.destinos.carpeta.archivos[0].ruta, "saludo.js");
    assert.equal(m.criterios[0].estado, "pasó");
    assert.equal(m.aceptacion_humana, "pendiente");
    assert.deepEqual(await readFile(archivo), antes);
    assert.equal(git(repo, "rev-parse", "HEAD"), base);
    assert.deepEqual(await readFile(join(repo, ".git/index")), indice);
    const fisico = [await probar(null), await probar(""), await probar("HEAD")];
    assert.equal(fisico.join(""), ejecutadas);
    t.diagnostic([nombre, huellas, ejecutadas, material].join(" / "));
    return m;
  };
  const cambiar = (texto) =>
    writeFile(join(repo, "saludo.js"), "module.exports = '" + texto + "';\n");
  await comparar("sin exportar", "100", "100", "ausente");
  const { ruta } = await post("exportar", req);
  await comparar("sólo carpeta", "100", "100");
  const nota = join(repo, "nota.txt");
  await writeFile(nota, "nota");
  const ajena = await comparar("nota", "000", "100");
  assert.equal(ajena.destinos.carpeta.diferencias.total, 1);
  await rm(nota);
  await cambiar("adiós");
  await comparar("edición", "000", "000");
  await cambiar("hola");
  await comparar("restaurado", "100", "100");
  git(repo, "add", "saludo.js");
  await comparar("preparado", "110", "110");
  await cambiar("adiós");
  await comparar("edición posterior", "010", "010");
  git(repo, "commit", "-qm", "Saludo");
  await comparar("commit con edición local", "011", "011");
  await cambiar("hola");
  await comparar("commit", "111", "111");
  const f = join(repo, ruta, "K1.log"),
    log = await readFile(f);
  await writeFile(f, "cambio");
  await comparar("registro alterado", "111", "111", "alterada");
  await writeFile(f, log);
  await comparar("registro restaurado", "111", "111");
  const otro = JSON.parse(
    await call("revisar_entrega", { ...req, commit: original }),
  );
  assert.equal(otro.destinos.commit.referencia, original);
  assert.equal(otro.destinos.commit.estado, "difiere");
  for (const commit of ["HEAD~1", "--help", original.slice(0, 8)])
    await assert.rejects(call("revisar_entrega", { ...req, commit }));
  await assert.rejects(call("revisar_entrega", { ...req, sesion: "otra" }));
  const ausente = await post("revisar", { ...req, commit: "a".repeat(40) });
  assert.equal(ausente.destinos.commit.estado, "no_disponible");
  await chmod(join(repo, "saludo.js"), 0o755);
  assert.deepEqual(estados(await post("revisar", req)), [
    "difiere",
    "coincide",
    "coincide",
  ]);
  git(repo, "add", "saludo.js");
  assert.equal((await post("revisar", req)).destinos.indice.estado, "difiere");
});
test("La prueba viaja sin el manifiesto privado. Un clon lee el recibo y conserva sus límites", async (t) => {
  const { repo, archivo, post, ejecutar, guardar, cerrar } = await taller(t);
  const { req } = await ejecutar();
  await guardar();
  await post("exportar", req);
  await cerrar();
  const destino = await mkdtemp(join(tmpdir(), "entrega-portable-"));
  t.after(() => rm(destino, { recursive: true, force: true }));
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "Compartir");
  git(repo, "clone", "-q", repo, join(destino, "otro"));
  const abrirCopia = async (ruta) => {
    const s = await abrir(t, ruta, "/"),
      call = await cliente(s.url);
    await s.pagina.locator("[data-paso=guardar]").click();
    const ctx = await seleccionado(call, "guardar");
    return JSON.parse(
      await call("revisar_entrega", { ...req, sesion: ctx.sesion }),
    );
  };
  const r = await abrirCopia(join(destino, "otro", "taller.filum"));
  assert.deepEqual(estados(r), ["coincide", "coincide", "coincide"]);
  assert.equal(r.exportacion.estado, "integra");
  const viejo = JSON.parse(await readFile(archivo, "utf8"));
  delete viejo.ejecuciones[0].captura;
  delete viejo.ejecuciones[0].traza;
  viejo.ejecuciones[0].arbol = null;
  viejo.formato = 7;
  await writeFile(join(destino, "otro", "previo.filum"), JSON.stringify(viejo));
  const v = await abrirCopia(join(destino, "otro", "previo.filum"));
  assert.deepEqual(estados(v), Array(3).fill("sin_referencia"));
  assert.equal(v.criterios[0].estado, "pasó");
  await copyFile(archivo, join(destino, "solo.filum"));
  const offline = await abrirCopia(join(destino, "solo.filum"));
  assert.deepEqual(estados(offline), Array(3).fill("no_disponible"));
});
test("Sin adelantar un cambio parcial ni resolver un conflicto de Git a espaldas de la persona", async (t) => {
  const { repo, post, ejecutar } = await taller(t);
  const { req } = await ejecutar();
  await writeFile(join(repo, "vacio.txt"), "");
  git(repo, "add", "-N", "vacio.txt");
  const parcial = await post("revisar", req);
  assert.equal(parcial.destinos.indice.estado, "no_disponible");
  git(repo, "reset", "-q", "--", "vacio.txt");
  const oid = git(repo, "rev-parse", "HEAD:saludo.js");
  const indice = spawnSync(
    "git",
    ["-C", repo, "update-index", "--index-info"],
    {
      input:
        "0 " +
        "0".repeat(oid.length) +
        "\tsaludo.js\n" +
        [1, 2, 3]
          .map((i) => "100644 " + oid + " " + i + "\tsaludo.js\n")
          .join(""),
    },
  );
  assert.equal(indice.status, 0);
  const previo = git(repo, "ls-files", "-u");
  assert.ok(previo.length);
  const r = await post("revisar", req);
  assert.equal(r.destinos.indice.estado, "no_disponible");
  assert.equal(r.destinos.commit.estado, "difiere");
  assert.equal(git(repo, "ls-files", "-u"), previo);
});
test("Los archivos nuevos, binarios, enlaces y ausencias se comparan en el mismo dominio, sin seguir un enlace fuera", async (t) => {
  const { symlink, unlink } = await import("node:fs/promises");
  const { repo, post, ejecutar } = await taller(t, {
    configurar: async (repo) => {
      await writeFile(join(repo, "binario.dat"), Buffer.from([255, 0, 4, 10]));
      await symlink("binario.dat", join(repo, "enlace"));
      await writeFile(join(repo, "solo en la copia.txt"), "personal");
      await writeFile(join(repo, "antiguo.txt"), "cambio");
      git(repo, "add", "antiguo.txt");
      await unlink(join(repo, "antiguo.txt"));
    },
  });
  const { req } = await ejecutar();
  const revisar = () => post("revisar", req);
  assert.deepEqual(estados(await revisar()), [
    "coincide",
    "difiere",
    "difiere",
  ]);
  git(repo, "add", "-A", "--", ".");
  assert.deepEqual(estados(await revisar()), [
    "coincide",
    "coincide",
    "difiere",
  ]);
  git(repo, "commit", "-qm", "Incluye los archivos disponibles");
  assert.deepEqual(estados(await revisar()), [
    "coincide",
    "coincide",
    "coincide",
  ]);
  await unlink(join(repo, "enlace"));
  await symlink("../inexistente", join(repo, "enlace"));
  const r = await revisar();
  assert.deepEqual(estados(r), ["difiere", "coincide", "coincide"]);
  assert.deepEqual(r.destinos.carpeta.diferencias.rutas, ["enlace"]);
  await writeFile(join(repo, ".env"), "DATO=oculto");
  const privado = await revisar();
  assert.equal(privado.destinos.carpeta.diferencias.total, 2);
  assert.ok(!JSON.stringify(privado).includes(".env"));
  assert.ok(!JSON.stringify(privado).includes("DATO=oculto"));
});
