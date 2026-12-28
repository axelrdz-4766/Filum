// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { laboratorio, instalar, boton, stdio } from "./canal-proyecto.mjs";

// El primer caso acepta el valor inicial, sin cambiar el selector.
const activar = (p, duracion) => instalar(p, "Codex Desktop", duracion === "sesion" ? undefined : duracion);
const leer = chat => chat("contexto", { alcance: "orientacion" });
const consultar = chat => chat("capacidades");

for (const duracion of ["sesion", "minutos", "indefinida"]) {
  test("C-175 · acceso por proyecto tras reiniciar · " + duracion, async t => {
    const { repo, env, abrirEn } = await laboratorio(t);
    const f = await abrirEn();
    await activar(f.pagina, duracion);
    const chat = await stdio(t, repo, env);
    assert.equal((await leer(chat)).seleccion, "guardar");
    const datos = await consultar(chat);
    assert.equal(datos.duracion, duracion);
    assert.equal(datos.limites.duracion_acceso_min, duracion === "minutos" ? 30 : null);
    if (duracion === "minutos") assert.ok(datos.vigencia_segundos > 0 && datos.vigencia_segundos <= 1800);
    else assert.equal(datos.vigencia_segundos, null);
    await f.cerrar();
    const g = await abrirEn();
    if (duracion === "sesion") {
      await assert.rejects(leer(chat));
      assert.equal((await consultar(chat)).permiso, null);
      await g.pagina.locator("#estadoMcp").click();
      await boton(g.pagina, "Renovar acceso").waitFor();
    } else {
      assert.equal((await leer(chat)).archivo, "pagos.filum");
      await g.pagina.locator("#estadoMcp").click();
      await boton(g.pagina, "Desconectar proyecto").click();
      await boton(g.pagina, "Conectar mi agente").waitFor();
      await assert.rejects(leer(chat));
    }
  });
}

test("C-175 · la última pestaña termina la autorización aunque siga el servidor web", async t => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await activar(f.pagina, "sesion");
  const chat = await stdio(t, repo, env);
  await leer(chat);
  const otra = await f.pagina.context().newPage();
  await f.pagina.close();
  await otra.goto(f.url);
  await otra.getByText(/Pizarra MCP/).waitFor();
  await assert.rejects(leer(chat));
  assert.equal((await consultar(chat)).permiso, null);
});

test("C-175 · un perfil anterior conserva su plazo, incluso tras consultar", async t => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await activar(f.pagina, "minutos");
  const chat = await stdio(t, repo, env);
  const base = join(env.XDG_CONFIG_HOME, "filum", "copias-v1");
  const path = join(base, (await readdir(base)).find(n => n.length === 64), "local.json");
  const perfil = JSON.parse(await readFile(path, "utf8"));
  const alta = perfil.clientes.codex;
  delete alta.duracion;
  delete alta.sesion;
  await writeFile(path, JSON.stringify(perfil));
  await leer(chat);
  assert.equal(JSON.parse(await readFile(path, "utf8")).clientes.codex.hasta, alta.hasta);
  alta.hasta = 1;
  await writeFile(path, JSON.stringify(perfil));
  await assert.rejects(leer(chat));
  assert.equal((await consultar(chat)).permiso, null);
});

test("C-176 · elegir y ajustar sólo la duración del proyecto sin elevar permisos", async t => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const { pagina: p } = await abrirEn();
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  const plazo = p.getByRole("combobox", { name: "Duración del acceso", exact: true });
  const modo = p.getByLabel("Activación");
  assert.deepEqual(await plazo.locator("option").allTextContents(), [
    "Mientras Filum esté abierto", "30 minutos", "Hasta que lo desconecte",
  ]);
  assert.equal(await plazo.inputValue(), "sesion");
  await modo.selectOption("permanente");
  assert.equal(await plazo.inputValue(), "minutos");
  await modo.selectOption("automatica");
  assert.equal(await plazo.inputValue(), "sesion");
  await p.getByLabel("Permiso en Filum").selectOption("explorar");
  const chat = await stdio(t, repo, env);
  for (const duracion of ["indefinida", "minutos", "sesion"]) {
    await plazo.selectOption(duracion);
    await boton(p, "Activar para este proyecto").press("Enter");
    await boton(p, "Ajustar conexión").waitFor();
    const datos = await consultar(chat);
    assert.equal(datos.duracion, duracion);
    assert.equal(datos.permiso, "explorar");
    await boton(p, "Ajustar conexión").click();
    assert.equal(await plazo.inputValue(), duracion);
  }
});

test("C-176 · los permisos incompatibles con la consulta al cerrar se rechazan antes de instalar", async t => {
  const { config, abrirEn } = await laboratorio(t);
  const { pagina: p } = await abrirEn();
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.route("**/api/conexion/proyecto", r => r.continue({
    postData: JSON.stringify({ ...r.request().postDataJSON(), modo: "permanente", duracion: "sesion" }),
  }), { times: 1 });
  await boton(p, "Activar para este proyecto").click();
  await p.getByRole("alert").filter({ hasText: "Para consultar al cerrar" }).waitFor();
  await assert.rejects(readFile(config), { code: "ENOENT" });
});
