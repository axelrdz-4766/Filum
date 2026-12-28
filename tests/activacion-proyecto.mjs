// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { laboratorio, instalar, boton, stdio } from "./canal-proyecto.mjs";
import { ventanas } from "./ventanas-ayudas.mjs";
const leer = (call, hilo) => call("contexto", { alcance: "orientacion" }, hilo);
const cap = (x, hilo) => x("capacidades", {}, hilo);
const obtener = async (p) =>
  (await p.request.get(new URL("/api/conexion/clientes", p.url()).href)).json();
const tarjeta = (p, c) =>
  p.locator("#clientesMcp article").filter({ hasText: c.codigo });
async function conectar(p, c) {
  await p.locator("#estadoMcp").click();
  await boton(tarjeta(p, c), "Conectar").click();
  await boton(tarjeta(p, c), "Retirar acceso").waitFor();
  await p.keyboard.press("Escape");
}
test(
  "C-112 · conservar dos conversaciones, cambiar de ventana y no reasignar al cerrar",
  { timeout: 38000 },
  async (t) => {
    const { repo, otro, archivo, home, env } = await laboratorio(t);
    const dos = join(repo, "entrar.filum"),
      clon = join(otro, "pagos.filum");
    await writeFile(dos, await readFile(archivo));
    const s = await ventanas(t, home, [archivo, dos, clon], env);
    const [a, b, c] = s.paginas;
    await instalar(a);
    const x = await stdio(t, repo, env),
      y = await stdio(t, otro, env);
    const uno = await cap(x, "uno"),
      otroChat = await cap(x, "dos");
    assert.equal(uno.permiso, null);
    assert.equal((await obtener(c)).clientes.length, 0);
    assert.notEqual(uno.codigo, otroChat.codigo);
    await conectar(a, uno);
    await conectar(b, otroChat);
    await s.enviar("enfocar 2");
    assert.equal((await leer(x, "uno")).archivo, "pagos.filum");
    assert.equal((await leer(x, "dos")).archivo, "entrar.filum");
    const regreso = await stdio(t, repo, env);
    assert.equal((await leer(regreso, "uno")).archivo, "pagos.filum");
    await assert.rejects(leer(y, "uno"));
    await instalar(c);
    assert.equal((await leer(y, "uno")).archivo, "pagos.filum");
    await s.enviar("cerrar 0");
    const ausente = await x(
      "turno_filum",
      {
        evento: "mensaje",
        turno: "no-reasignar",
        conversacion: "uno",
        carpeta: repo,
      },
      "uno",
    );
    assert.equal(ausente.decision, "block");
    await assert.rejects(leer(x, "uno"), /reabr|elige|vuelve a abrir/i);
    assert.equal((await leer(x, "dos")).archivo, "entrar.filum");
    assert.equal((await leer(y, "uno")).archivo, "pagos.filum");
  },
);
test(
  "C-112 · proyecto automático, chat excluido y modo individual",
  { timeout: 35000 },
  async (t) => {
    const { repo, env, abrirEn } = await laboratorio(t);
    const f = await abrirEn(),
      p = f.pagina;
    await instalar(p);
    const x = await stdio(t, repo, env);
    const a = await cap(x, "chatA");
    assert.equal(a.permiso, "trabajar");
    await leer(x, "chatB");
    await p.locator("#estadoMcp").click();
    await boton(tarjeta(p, a), "Excluir este chat").click();
    await tarjeta(p, a).getByText("Chat excluido", { exact: true }).waitFor();
    await assert.rejects(leer(x, "chatA"));
    const hook = {
      evento: "mensaje",
      turno: "t-1",
      carpeta: repo,
      conversacion: "chatA",
    };
    assert.deepEqual(await x("turno_filum", hook, "chatA"), {});
    assert.equal((await leer(x, "chatB")).seleccion, "guardar");
    const nuevo = await stdio(t, repo, env);
    await assert.rejects(leer(nuevo, "chatA"));
    await boton(p, "Ajustar conexión").click();
    await p.getByLabel("Activación").selectOption("individual");
    await boton(p, "Activar para este proyecto").click();
    await p.getByText("Individual", { exact: true }).waitFor();
    await p.keyboard.press("Escape");
    const otra = await cap(x, "nueva");
    assert.equal(otra.permiso, null);
    await assert.rejects(leer(x, "nueva"));
    assert.deepEqual(
      await x("turno_filum", { ...hook, conversacion: "nueva" }, "nueva"),
      {},
    );
    await conectar(p, otra);
    await leer(x, "nueva");
    await p.locator("#estadoMcp").click();
    await boton(tarjeta(p, otra), "Retirar acceso").click();
    await boton(tarjeta(p, otra), "Conectar").waitFor();
    await assert.rejects(leer(x, "nueva"));
  },
);
test("C-112 · recordar la elección no renueva el permiso", async (t) => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await instalar(f.pagina, "Codex Desktop", "minutos");
  const x = await stdio(t, repo, env);
  await leer(x, "alta");
  const base = join(env.XDG_CONFIG_HOME, "filum", "copias-v1");
  const carpeta = (await readdir(base)).find((n) => n.length === 64);
  const local = join(base, carpeta, "local.json");
  const d = JSON.parse(await readFile(local, "utf8"));
  d.clientes.codex.hasta = 1;
  await writeFile(local, JSON.stringify(d));
  await assert.rejects(leer(x, "alta"));
  assert.equal((await cap(x, "alta")).permiso, null);
  await f.pagina.locator("#estadoMcp").click();
  await boton(f.pagina, "Renovar acceso").click();
  await boton(f.pagina, "Activar para este proyecto").click();
  await f.pagina.getByText("Proyecto conectado", { exact: true }).waitFor();
  await leer(x, "alta");
});

test("C-112 · una caída protege el turno empezado y libera la siguiente conversación", async (t) => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await instalar(f.pagina);
  const x = await stdio(t, repo, env);
  const base = {
    carpeta: repo,
    conversacion: "conversacion",
    turno: "primero",
  };
  const mensaje = await x(
    "turno_filum",
    { ...base, evento: "mensaje" },
    base.conversacion,
  );
  assert.match(mensaje.hookSpecificOutput.additionalContext, /filum_proyecto/);
  await f.cerrar();
  const control = await x(
    "turno_filum",
    { ...base, evento: "herramienta", herramienta: "editor" },
    base.conversacion,
  );
  assert.equal(control.hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(
    await x(
      "turno_filum",
      { ...base, turno: "nuevo", evento: "mensaje" },
      base.conversacion,
    ),
    {},
  );
  assert.deepEqual(
    await x(
      "turno_filum",
      { ...base, turno: "nuevo", evento: "herramienta", herramienta: "editor" },
      base.conversacion,
    ),
    {},
  );
});
