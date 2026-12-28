// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado } from "./contratos-ayudas.mjs";
import { ventanas } from "./ventanas-ayudas.mjs";

const leer = async (f) =>
  JSON.parse(await f("contexto", { alcance: "orientacion" }));
const cap = async (f) => JSON.parse(await f("capacidades"));
const clienteNuevo = (url) =>
  cliente(url, null, { autorizar: false, nombre: "Chat" });
const elegir = async (p, c, permiso = "trabajar") =>
  p.request.post(new URL("/api/conexion/clientes", p.url()).href, {
    data: { id: c.id, permiso },
  });
const tarjeta = (p, c) =>
  p.locator("#clientesMcp article").filter({ hasText: c.codigo });
const panel = async (p) => {
  await p.locator("#estadoMcp").click();
  await p.locator("#conexionLocal").waitFor();
};
async function entorno(t, libre = false) {
  const repo = await proyecto(t),
    base = dirname(repo);
  const carpeta = libre ? join(base, "pizarra libre") : repo;
  if (libre) await mkdir(carpeta);
  const archivos = ["pagos", "entrar", "pedidos"].map((x) =>
    join(carpeta, x + ".filum"),
  );
  const dibujos = archivos.map((_, i) =>
    JSON.stringify({
      id: "duplicado",
      formato: 7,
      pasos: [{ ...paso, regla: "Regla " + i }],
      conexiones: [],
    }),
  );
  await Promise.all(archivos.map((a, i) => writeFile(a, dibujos[i])));
  const s = await ventanas(t, base, archivos);
  await Promise.all(
    s.paginas.map((p) => p.locator("[data-paso=guardar]").click()),
  );
  return { ...s, archivos, dibujos };
}
test("C-109 · dos chats, tres ventanas y una entrega tardía", async (t) => {
  const {
    mcp,
    enviar,
    paginas: [a, b, c],
    archivos,
    dibujos,
  } = await entorno(t);
  const [x, y] = await Promise.all([clienteNuevo(mcp), clienteNuevo(mcp)]);
  await enviar("enfocar 0");
  const uno = await cap(x);
  await panel(a);
  await tarjeta(a, uno).waitFor();
  if (process.env.FILUM_CAPTURAS)
    await a.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "elegir.png"),
    });
  await tarjeta(a, uno)
    .getByRole("button", { name: "Conectar", exact: true })
    .click();
  await tarjeta(a, uno).getByText("Retirar acceso").waitFor();
  const vx = await leer(x);
  assert.equal(vx.archivo, "pagos.filum");
  await enviar("enfocar 1");
  const dos = await cap(y);
  assert.notEqual(dos.codigo, uno.codigo);
  assert.ok((await elegir(b, dos)).ok());
  await enviar("enfocar 2");
  const [px, py] = await Promise.all([leer(x), leer(y)]);
  assert.equal(px.sesion, vx.sesion);
  assert.equal(py.archivo, "entrar.filum");
  assert.notEqual(px.sesion, py.sesion);
  assert.ok(!(await elegir(c, dos)).ok());
  await enviar("cerrar 0");
  await assert.rejects(
    x("proponer", {
      documento_id: vx.documento_id,
      version: vx.version,
      resumen: "Tarde",
      eliminar: ["guardar"],
    }),
  );
  await assert.rejects(leer(x));
  assert.equal((await leer(y)).sesion, py.sesion);
  for (const p of [b, c]) await p.locator("[data-paso=guardar]").waitFor();
  assert.deepEqual(
    await Promise.all(archivos.map((a) => readFile(a, "utf8"))),
    dibujos,
  );
});
test("C-109 · la persona elige una vez y puede mover sólo ese chat", async (t) => {
  const {
    mcp,
    enviar,
    paginas: [a, b, c],
  } = await entorno(t);
  const x = await clienteNuevo(mcp),
    y = await clienteNuevo(mcp);
  const uno = await cap(x),
    dos = await cap(y);
  const aceptaciones = await Promise.all([elegir(a, uno), elegir(b, uno)]);
  assert.equal(aceptaciones.filter((r) => r.ok()).length, 1);
  const origen = aceptaciones[0].ok() ? a : b;
  assert.ok((await elegir(c, dos)).ok());
  const fijo = await leer(y);
  await panel(origen);
  const fila = tarjeta(origen, uno);
  await fila.getByRole("button", { name: "Cambiar de pizarra" }).click();
  await origen.getByText(/Elige Conectar en la otra pizarra/).waitFor();
  await assert.rejects(leer(x));
  const otro = await cap(x);
  await panel(c);
  await tarjeta(c, otro)
    .getByRole("button", { name: "Conectar", exact: true })
    .click();
  await tarjeta(c, otro).getByText("Retirar acceso").waitFor();
  await enviar("enfocar 0");
  assert.equal((await leer(x)).archivo, "pedidos.filum");
  assert.equal((await leer(y)).sesion, fijo.sesion);
});
test("C-109 · invitación de sesión libre anclada incluso sin Git", async (t) => {
  const {
    mcp,
    enviar,
    paginas: [a],
    archivos,
    dibujos,
  } = await entorno(t, true);
  await enviar("enfocar 0");
  await a.bringToFront();
  await panel(a);
  await a.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(a.url()).origin,
  });
  await a.getByText("Copiar enlace para otro agente").click();
  await a.getByText("Pega la dirección en tu cliente MCP.").waitFor();
  const enlace = new URL(await a.evaluate(() => navigator.clipboard.readText()))
    .search;
  await a.keyboard.press("Escape");
  await enviar("enfocar 2");
  const x = await cliente(mcp, null, { enlace, autorizar: false });
  const v = await seleccionado(x, "guardar");
  assert.equal(v.rama, "Archivo local");
  await x("proponer", {
    documento_id: v.documento_id,
    version: v.version,
    resumen: "Otro paso",
    pasos: [{ ...paso, x: 430, id: "p2" }],
  });
  await a.locator("[data-paso=p2]").waitFor();
  await a.locator("#save").click();
  await a.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(JSON.parse(await readFile(archivos[0])).pasos.length, 2);
  assert.equal(await readFile(archivos[2], "utf8"), dibujos[2]);
});
