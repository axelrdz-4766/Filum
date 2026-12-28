import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, git, abrirDetallesPaso } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
test("C-007 · edición directa sobre la selección y versión correctas", async (t) => {
  const repo = await proyecto(t),
    { pagina: p, url } = await abrir(t, repo, "/");
  p.setDefaultTimeout(8000);
  const call = await cliente(url);
  const crear = async (n) => {
    if (await p.locator("#biblioteca").isHidden())
      await p.locator("#menuArchivos").click();
    await p.locator("#nombre").fill(n);
    await p.getByText("Crear documento").click();
    await p
      .getByText("Pizarra MCP · " + n + ".filum", { exact: true })
      .waitFor();
  };
  const save = async () => {
    await p.locator("#save").click();
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
  };
  const ctx = async (pred) => {
    for (let i = 0; i < 80; i++) {
      const v = JSON.parse(await call("contexto"));
      if (pred(v)) return v;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error("Contexto sin sincronizar");
  };
  const propuesta = async (v, pasos, conexiones = []) =>
    call("proponer", {
      documento_id: v.documento.id,
      version: v.version,
      resumen: "Recorrido alternativo",
      pasos,
      conexiones,
    });
  await crear("catalogo");
  await p.getByRole("button", { name: "Acción", exact: true }).click();
  await p.locator(".papel .plano").click({ position: { x: 180, y: 130 } });
  await p.getByLabel("Nombre del paso").fill("Verificar sesión");
  await save();
  const previo = await readFile(join(repo, "catalogo.filum"), "utf8");
  await crear("login");
  let v = await ctx(
    (v) => v.archivo === "login.filum" && !v.documento.pasos.length,
  );
  const paso = {
    id: "login-inicio",
    tipo: "decision",
    nombre: "Verificar sesión",
    x: 40,
    y: 64,
    regla: "Comprobar vigencia",
    motivo: "",
    borrador: "",
    fuente: "",
  };
  const homonimo = { ...paso, id: "otra-sesion", x: 60, y: 250 };
  await propuesta(v, [paso, homonimo]);

  await p.locator('[data-paso="login-inicio"]').click();
  await save();
  v = await ctx((v) => v.seleccion === paso.id && !v.documento.pendiente);
  const alterno = {
    ...paso,
    id: "salida",
    tipo: "accion",
    nombre: "Regresar",
    x: 340,
  };
  const enlace = {
    id: "vence",
    desde: paso.id,
    hasta: alterno.id,
    etiqueta: "Expiró",
  };
  await propuesta(v, [alterno], [enlace]);
  await p.locator('[data-paso="salida"]').waitFor();
  await p
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  await p.getByText("Último cambio de Codex deshecho.").waitFor();
  assert.equal(await p.locator(".nodo").count(), 2);
  await abrirDetallesPaso(p);
  await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).fill("Validación humana");
  const obsoleta = v;
  v = await ctx((v) => v.documento.pasos[0].motivo === "Validación humana");
  await assert.rejects(propuesta(obsoleta, [alterno], [enlace]), /contexto/i);
  await propuesta(v, [{ ...alterno, nombre: "Formulario" }], [enlace]);
  await p.getByRole("button", { name: "Formulario", exact: true }).waitFor();
  await assert.rejects(propuesta(v, [alterno], [enlace]), /entrega|contexto/i);
  await save();
  const d = JSON.parse(await readFile(join(repo, "login.filum")));
  assert.equal(d.pasos[2].nombre, "Formulario");
  assert.deepEqual(d.conexiones, [enlace]);
  assert.deepEqual(d.pasos[1], homonimo);
  assert.equal(d.pasos[0].motivo, "Validación humana");
  assert.equal(await readFile(join(repo, "catalogo.filum"), "utf8"), previo);
});

test("Pendiente histórico, migración al guardar y deshacer desde un clon", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "viejo.filum");
  const base = { pasos: [], conexiones: [] };
  const paso = {
    id: "A",
    tipo: "accion",
    nombre: "Leer",
    x: 90,
    y: 120,
    regla: "",
    motivo: "",
    borrador: "",
    fuente: "",
  };
  const original = JSON.stringify({
    formato: 1,
    id: "viejo",
    ...base,
    pendiente: {
      id: "antes",
      resumen: "Añadir lectura",
      base,
      resultado: { pasos: [paso], conexiones: [] },
    },
  });
  await writeFile(archivo, original);
  await writeFile(join(repo, "vecino.filum"), original);
  const s = await abrir(t, archivo, "/");
  await s.pagina.getByRole("button", { name: "Aplicar al dibujo" }).click();
  await s.pagina.getByText("Propuesta aceptada.", { exact: false }).waitFor();
  assert.equal(await readFile(archivo, "utf8"), original);
  await s.pagina.locator("#save").click();
  await s.pagina.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(JSON.parse(await readFile(archivo)).formato, 7);
  git(repo, "add", "*.filum");
  git(repo, "commit", "-qm", "Diseño guardado");
  const clon = repo + "-clon";
  git(repo, "clone", "-q", repo, clon);
  const q = (await abrir(t, join(clon, "viejo.filum"), "/")).pagina;
  await q
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  assert.equal(await q.locator(".nodo").count(), 0);
  await q.locator("#save").click();
  await q.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(
    JSON.parse(await readFile(join(clon, "viejo.filum"))).ultima,
    undefined,
  );
  assert.equal(await readFile(join(clon, "vecino.filum"), "utf8"), original);
});

test("La edición humana que llega durante la entrega conserva su versión", async (t) => {
  const repo = await proyecto(t);
  const { pagina: p, url } = await abrir(t, repo, "/");
  await p.locator("#nombre").fill("carrera");
  await p.getByText("Crear documento").click();
  await p.getByText("Pizarra MCP · carrera.filum").waitFor();
  const call = await cliente(url);
  const v = JSON.parse(await call("contexto"));
  const paso = { id: "agente", nombre: "Agente", tipo: "accion", x: 12, y: 24 };
  let recibido;
  const interceptado = new Promise((r) => {
    recibido = r;
  });
  let liberar;
  const continuar = new Promise((r) => {
    liberar = r;
  });
  await p.route(/\/api\/propuesta\?/, async (route) => {
    const respuesta = await route.fetch();
    if ((await respuesta.json())?.cambio) {
      recibido();
      await continuar;
    }
    await route.fulfill({ response: respuesta });
  });
  await call("proponer", {
    version: v.version,
    documento_id: v.documento.id,
    resumen: "Intervención",
    pasos: [paso],
  });
  await Promise.race([
    interceptado,
    new Promise((_, reject) =>
      setTimeout(() => reject(Error("Entrega sin interceptar")), 6000).unref(),
    ),
  ]);
  await p.getByRole("button", { name: "Acción", exact: true }).click();
  await p.locator(".papel .plano").click({ position: { x: 180, y: 130 } });
  const sincronizada = p.waitForRequest(
    (r) =>
      r.url().endsWith("/api/sesion") && r.postData()?.includes("Mi acción"),
  );
  await p.getByLabel("Nombre del paso").fill("Mi acción");
  liberar();
  await p.waitForFunction(
    () => document.querySelectorAll(".nodo").length === 1,
  );
  await (await (await sincronizada).response()).finished();
  const actual = JSON.parse(await call("contexto"));
  assert.deepEqual(
    actual.documento.pasos.map((p) => p.nombre),
    ["Mi acción"],
  );
  assert.match(actual.estado, /humana/);
});
