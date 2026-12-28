// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cliente } from "./cliente-mcp.mjs";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { paso, seleccionado, identidad } from "./contratos-ayudas.mjs";
import { boton } from "./canal-proyecto.mjs";
import { setTimeout as pausa } from "node:timers/promises";

async function iniciar(t) {
  const repo = await proyecto(t);
  const ruta = join(repo, "sala.js");
  const archivo = join(repo, "ventas.filum");
  await writeFile(ruta, "module.exports = 'Error'\n");
  await writeFile(
    archivo,
    JSON.stringify({
      id: "ventas",
      formato: 7,
      pasos: [{ ...paso, fuente: "sala.js" }],
      conexiones: [],
    }),
  );
  git(repo, "add", "sala.js");
  git(repo, "commit", "-qm", "Ventas");
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(7000);
  await p.getByText(/Pizarra MCP/).waitFor();
  await p.locator("[data-paso=guardar]").click();
  const chat = async (nombre, permiso) => {
    const c = await cliente(url, null, { autorizar: false, nombre });
    const rpc = async (n, args) => JSON.parse(await c(n, args));
    const datos = await rpc("capacidades");
    assert.equal(datos.permiso, null);
    const r = await p.request.post(url + "/api/conexion/clientes", {
      data: { id: datos.id, permiso },
    });
    assert.ok(r.ok());
    return { c, rpc, id: datos.id, codigo: datos.codigo };
  };
  return { repo, ruta, archivo, p, chat, url };
}
test("C-114 · dos clientes convencionales, un aviso por vínculo y ninguna atribución por editar fuera", async (t) => {
  const { p, chat, repo, ruta, url } = await iniciar(t);
  // El aviso aparece una sola vez, en la vista abierta al dar permiso.
  await p.locator("#estadoMcp").click();
  const panel = p.locator("#conexionLocal");
  await panel.waitFor();
  const mensaje = /Este chat puede editar archivos fuera de Filum/;
  const limite = "El editor externo tiene sus propios permisos";
  const leer = await chat("Lector", "explorar");
  const fila = p
    .locator("#clientesMcp article")
    .filter({ hasText: leer.codigo });
  await fila.getByRole("status").filter({ hasText: limite }).waitFor();
  await p.keyboard.press("Escape");
  const v = await seleccionado(leer.c, "guardar");
  await assert.rejects(leer.c("proponer", {}), /Falta permiso/);
  await assert.rejects(leer.c("mapear_repo"), /Falta permiso/);
  await p.locator("#estadoMcp").click();
  await fila.waitFor();
  assert.equal(await fila.getByRole("status").filter({ hasText: limite }).count(), 0);
  await fila.getByText(limite, { exact: true }).click();
  await fila.getByText(/Historial/).waitFor();
  await p.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  const autor = await chat("Autor", "trabajar");
  await p.locator(".papel").getByText(mensaje).waitFor();
  await autor.c("proponer", {
    documento_id: v.documento_id,
    version: v.version,
    resumen: "Alternativa",
    pasos: [{ ...paso, x: 540, id: "nuevo", nombre: "Otro paso" }],
  });
  await p.locator("[data-paso=nuevo]").waitFor();
  await writeFile(ruta, "module.exports = 'Edición externa'\n");
  await writeFile(join(repo, ".env"), "NO_EXHIBIR=valor");
  await writeFile(join(repo, "secreto.local.js"), "oculto");
  const h = await autor.rpc("contexto", { alcance: "historial" });
  assert.deepEqual(h.ejecuciones, []);
  assert.deepEqual(h.sin_recibo.rutas, ["sala.js"]);
  await boton(p, "Historial").click();
  const historial = p.getByRole("dialog", { name: "Historial de cambios" });
  await historial.getByText("Cambios sin recibo coincidente").waitFor();
  await historial.getByText("sala.js", { exact: true }).waitFor();
  assert.doesNotMatch(
    await historial.innerText(),
    /NO_EXHIBIR|\.env|secreto\.local|ventas\.filum|Pruebas superadas/,
  );
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "externo.png"),
    });
  await p.request.post(url + "/api/conexion/clientes", {
    data: { id: autor.id, permiso: null },
  });
  await assert.rejects(autor.c("contexto"), /Falta permiso/);
});
test("C-114 · el lector no ejecuta y ni siquiera el autor recibe el encargo antes de aprobar", async (t) => {
  const { p, chat, ruta } = await iniciar(t);
  const a = await chat("Autor", "trabajar"),
    l = await chat("Lector", "explorar");
  const v = await seleccionado(a.c, "guardar");
  const { guia_chat } = await a.rpc("contexto", {
    alcance: "cambio",
    peticion: "Decir Sala llena",
  });
  const args = guia_chat.argumentos;
  args.contenido.criterios = ["Mostrar Sala llena cuando no quepa nadie"];
  args.contenido.conservar = "El resto del recorrido";
  args.contenido.impacto[0].uso = "modificar";
  const { retomar } = await a.rpc("proponer_contrato", args);
  await boton(p, "Revisar para aprobar").click();
  const q = {
    ...identidad(v),
    contrato_id: retomar.contrato_id,
    revision: 1,
    rama: "main",
  };
  await assert.rejects(a.c("iniciar_ejecucion", q), /revisión vigente/);
  assert.equal(await readFile(ruta, "utf8"), "module.exports = 'Error'\n");
  await boton(p, "Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const { argumentos: ej } = (
    await a.rpc("contexto", { alcance: "cambio", retomar })
  ).guia_chat;
  await assert.rejects(l.c("iniciar_ejecucion", ej), /Falta permiso/);
  const s = await a.rpc("iniciar_ejecucion", ej);
  assert.ok(s.encargo.guia);
  const r = await a.rpc("entregar_parche", {
    ...ej,
    intento: s.intento.id,
    cambios: [{ ruta: "sala.js", antes: "Error", despues: "Sala llena" }],
  });
  assert.ok(r.primer_envio);
  assert.equal(await readFile(ruta, "utf8"), "module.exports = 'Sala llena'\n");
});
test("C-114 · un cliente mapea la acción y el lector la encuentra en esa misma pizarra", async (t) => {
  const { p, chat, ruta } = await iniciar(t);
  await writeFile(ruta, "export function estado(){return 'Libre'}\n");
  const autor = await chat("Dibujar", "dibujar"),
    lector = await chat("Leer", "explorar");
  const entregar = async ({ documento_id, version, lote_id }, contenido) =>
    autor.rpc("entregar_mapa", { documento_id, version, lote_id, contenido });
  const primero = await autor.rpc("mapear_repo");
  const sala = {
    id: "sala",
    nombre: "Reservar plaza",
    entrada: "Pedir reserva",
    resultado: "Mostrar estado",
    decisiones: [],
    subacciones: [],
    certeza: "observado",
    fuentes: [
      { ruta: "sala.js", linea: 1, simbolo: "estado", rol: "responsable" },
    ],
  };
  await entregar(primero, {
    acciones: { sala },
    raices: ["sala"],
    cobertura: { "sala.js": "Reservas" },
    responsabilidades: [
      {
        id: "ventas",
        nombre: "Venta de plazas",
        proposito: "Reservar asientos",
        acciones: ["sala"],
      },
    ],
  });
  const lote = await autor.rpc("mapear_repo");
  await entregar(lote, {
    acciones: { sala: { profundidad: { tipo: "lineal", actor: "Taquilla" } } },
  });
  await p
    .locator("#estadoMapa")
    .filter({ hasText: "Mapa disponible" })
    .waitFor();
  for (let i = 0; i < 25; i++) {
    const ctx = await lector.rpc("contexto", { alcance: "orientacion" });
    if (ctx.acciones > 0) {
      const hallazgo = await lector.rpc("buscar_en_mapa", {
        documento_id: ctx.documento_id,
        version: ctx.version,
        consulta: "Reservar plaza",
      });
      assert.match(JSON.stringify(hallazgo), /Reservar plaza/);
      assert.equal(ctx.archivo, "ventas.filum");
      return;
    }
    await pausa(100);
  }
  assert.fail("El mapa no llegó al lector");
});
