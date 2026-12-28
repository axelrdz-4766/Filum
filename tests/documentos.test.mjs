import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { git, proyecto, abrir } from "./ayudas.mjs";

test("C-002 · documentos independientes, importación y clon", async (t) => {
  const repo = await proyecto(t);
  const legado = {
    formato: 1,
    accion: "Exportar",
    regla: "Todas las filas",
    motivo: "Compatibilidad",
    borrador: "Paginar",
  };
  await mkdir(join(repo, ".filum"));
  const original = JSON.stringify(legado);
  await writeFile(join(repo, ".filum/taller.json"), original);
  const { pagina: p, url } = await abrir(t, repo, "/");
  const save = async () => {
    await p.getByRole("button", { name: "Guardar", exact: true }).click();
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
  };
  await p.locator("#nombre").fill("catalogo");
  await p.getByText("Importar pizarra anterior").click();
  await save();
  const other = await readFile(join(repo, "catalogo.filum"), "utf8");
  const paso = JSON.parse(other).pasos[0];
  for (const k of ["regla", "motivo", "borrador"])
    assert.equal(paso[k], legado[k]);
  assert.equal(
    await readFile(join(repo, ".filum/taller.json"), "utf8"),
    original,
  );
  await p.locator("#menuArchivos").click();
  await p.locator("#nombre").fill("login");
  await p.getByText("Crear documento").click();
  await save();
  const read = async () =>
    await (
      await fetch(url + "/api/documentos/abrir", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nombre: "login.filum", rama: "main" }),
      })
    ).json();
  const r = await read();
  r.documento.pasos = [paso];
  const post = () =>
    fetch(url + "/api/documentos/guardar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...r, nombre: "login.filum", rama: "main" }),
    });
  assert.equal((await post()).status, 200);
  assert.equal((await post()).status, 409);
  assert.equal(await readFile(join(repo, "catalogo.filum"), "utf8"), other);
  git(repo, "add", "*.filum");
  git(repo, "commit", "-qm", "Diseños");
  const clon = repo + " clon";
  git(repo, "clone", "-q", repo, clon);
  const { pagina: q } = await abrir(t, clon, "/");
  await q.getByRole("button", { name: "login.filum", exact: true }).click();
  await q.getByRole("heading", { name: "login.filum" }).waitFor();
  assert.deepEqual(
    JSON.parse(await readFile(join(clon, "login.filum"))),
    (await read()).documento,
  );
});

test("Dos procesos guardan la misma pizarra local sin dejar archivos auxiliares", async (t) => {
  const carpeta = join(dirname(await proyecto(t)), "Sin repositorio");
  await mkdir(carpeta);
  const nombre = "Plano.filum", archivo = join(carpeta, nombre);
  const modelo = {
    formato: 7, id: "mapa", conexiones: [],
    pasos: [{ id: "inicio", tipo: "accion", nombre: "Inicial", x: 10, y: 10 }],
  };
  await writeFile(archivo, JSON.stringify(modelo));
  const a = await abrir(t, archivo, "/");
  const b = await abrir(t, archivo, "/");
  const publicar = (sesion, base, valor) =>
    fetch(sesion.url + "/api/documentos/guardar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nombre, rama: "Archivo local", base,
        documento: { ...modelo, pasos: [{ ...modelo.pasos[0], nombre: valor }] },
      }),
    });
  for (let i = 0; i < 6; i++) {
    const base = await readFile(archivo, "utf8");
    const r = await Promise.all([
      publicar(a, base, "A" + i),
      publicar(b, base, "B" + i),
    ]);
    const estados = r.map((v) => v.status);
    assert.deepEqual([...estados].sort(), [200, 409]);
    const ganador = estados[0] === 200 ? "A" : "B";
    const version = JSON.parse(await readFile(archivo, "utf8"));
    assert.equal(version.pasos[0].nombre, ganador + i);
  }
  assert.deepEqual(await readdir(carpeta), [nombre]);
  const existente = join(carpeta, ".filum-guardado.lock");
  await writeFile(existente, "archivo anterior");
  assert.equal((await publicar(a, await readFile(archivo, "utf8"), "Final")).status, 200);
  assert.equal(await readFile(existente, "utf8"), "archivo anterior");
});
