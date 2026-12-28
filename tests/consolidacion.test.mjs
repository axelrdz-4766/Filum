// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, carpetaTemporal, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, identidad, seleccionado } from "./contratos-ayudas.mjs";

const ruta = "registro.cjs";
const programa = `const entrada = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
function ejecutar(e) {
  if (e.tipo === "recibir") {
    if (e.danadas > e.total) return {error: true, formulario: e};
    const apartadas = e.danadas;
    return {disponibles: e.total - apartadas, apartadas};
  }
  if (e.tipo === "repartir") return [e.total - e.corte, e.corte - e.pintura, e.pintura];
  const filas = e.registros.filter(f => e.exacta ? f.ref === e.texto : f.ref.includes(e.texto));
  return filas.reduce((suma, f) => suma + f.cantidad, 0);
}
console.log(JSON.stringify(ejecutar(entrada)));
`;
const base = {
  total: 10, danadas: 2, disponibles: 8, piezas: 12, corte: 10, pintura: 7,
  esperado: [2, 3, 7], codigo: 413, a: 2, b: 6,
};

function contrato({total, danadas, disponibles, piezas = total, corte, pintura, esperado, codigo, a, b}) {
  const criterios = [], procedimientos = {}, escenarios = {};
  function pedir(caso, unidad, entrada, resultado) {
    const k = "K" + criterios.push(caso);
    const solicitado = {entrada: JSON.stringify(entrada), unidad, resultado: JSON.stringify(resultado)};
    procedimientos[k] = ["filum:ejemplo", ruta];
    escenarios[k] = {solicitado, probado: solicitado, caso, evidencia: "Leer la respuesta del registro"};
  }
  const entrada = {tipo: "recibir", unidad: "pieza", total, danadas, turno: "A"};
  pedir("Separar las ventanas dañadas", "pieza", entrada, {disponibles, apartadas: danadas});
  const invalida = {...entrada, danadas: total + 1};
  pedir("Conservar el formulario tras rechazar el exceso", "pieza", invalida, {error: true, formulario: invalida});
  pedir("Conservar las cantidades por peso", "kg", {...entrada, unidad: "kg"}, {disponibles, apartadas: danadas});
  pedir("Ver los tres saldos", "pieza", {tipo: "repartir", total: piezas, corte, pintura}, esperado);

  const texto = "00" + codigo;
  const consulta = {tipo: "buscar", texto, registros: [
    {ref: texto, cantidad: a, folio: 1}, {ref: texto + "0", cantidad: b, folio: 2},
    {ref: String(codigo), cantidad: 94, folio: codigo},
  ]};
  pedir("Distinguir el código de un folio numérico", "kg", {...consulta, exacta: true}, a);
  pedir("Incluir referencias parecidas al buscar por parte", "kg", {...consulta, exacta: false}, a + b);
  return {
    cambio: "Registrar material y consultar saldos", conservar: "Las cantidades por peso",
    fase: "Movimientos", etapa: "Registro", criterios, procedimientos, escenarios,
    impacto: [{ruta, uso: "crear", razon: "Primer archivo de la aplicación"}],
  };
}

const casos = [
  ["primer cambio desde un dibujo libre", programa, []],
  ["defecto exclusivo de piezas", programa.replace("= e.danadas;", '= e.unidad === "pieza" ? 0 : e.danadas;'), [1]],
  ["referencia exacta tratada como parcial", programa.replace("f.ref === e.texto", "f.ref.includes(e.texto)"), [5]],
];

for (const [nombre, fuente, fallos] of casos) test("C-172 · " + nombre, async t => {
  // Las variantes externas son sólo datos. El programa y el comparador quedan fijados.
  const variante = process.env.FILUM_DATOS_CONSOLIDACION;
  const contenido = contrato(variante ? JSON.parse(await readFile(variante, "utf8")) : base);
  const carpeta = await carpetaTemporal(t, "filum-consolidacion-");
  const archivo = join(carpeta, "movimientos.filum");
  await writeFile(archivo, JSON.stringify({id: "movimientos", formato: 7, pasos: [], conexiones: []}));
  const {pagina: p, url, cerrar} = await abrir(t, archivo, "/");
  p.setDefaultTimeout(10000);
  const boton = name => p.getByRole("button", {name, exact: true});
  await boton("Acción").click();
  await p.getByLabel("Lienzo de dibujo").click({position: {x: 250, y: 240}});
  await p.getByLabel("Nombre del paso").fill("Recibir material");
  await guardar(p);
  const dibujo = JSON.parse(await readFile(archivo));
  const id = dibujo.pasos[0].id;
  const call = await cliente(url);
  assert.equal((await seleccionado(call, id)).tipo_proyecto, "diseno");
  await boton("Proponer cambio").click();
  const form = p.locator(".form-contrato");
  await form.locator(".vincular-proyecto summary").first().click();
  await form.getByLabel("Crear proyecto").check();
  await form.getByLabel("Carpeta de destino").fill(carpeta);
  await boton("Crear base aquí").click();
  await form.getByText(/Proyecto vacío/).waitFor();
  await boton("Cancelar").click();
  const repo = join(carpeta, (await readdir(carpeta)).find(r => r.startsWith("filum-")));
  assert.deepEqual(await readdir(repo), [".git"]);
  const v = await seleccionado(call, id);
  assert.equal(v.tipo_proyecto, "vacio");
  const q = {sesion: v.sesion, documento_id: v.documento_id, contrato_id: "primero", revision: 1, rama: "main"};
  await call("proponer_contrato", {...identidad(v), operacion: q.contrato_id, contenido});
  await boton("Revisar para aprobar").click();
  await boton("Confirmar ejemplos").click();
  // Retener el acuse reproduce un chat rápido sin temporizadores arbitrarios.
  let liberar;
  const pausa = new Promise(resolve => { liberar = resolve; });
  await p.route("**/api/sesion", async peticion => {
    if (peticion.request().method() === "POST"
        && peticion.request().postDataJSON()?.vista?.documento?.contratos?.[0]?.revisiones?.[0]?.sello) await pausa;
    await peticion.continue();
  });
  const aprobar = p.waitForResponse("**/api/contratos/aprobar");
  await boton("Aprobar con pruebas para el chat").click();
  assert.equal((await aprobar).status(), 200);
  try {
    await assert.rejects(call("iniciar_ejecucion", q), /entrega en curso/);
    assert.deepEqual(await readdir(repo), [".git"]);
  } finally {
    liberar();
  }
  await p.getByText(/En espera del chat\. Pídele/).waitFor();
  const {intento, encargo} = JSON.parse(await call("iniciar_ejecucion", q));
  assert.deepEqual(encargo.permisos.escritura, [ruta]);
  await guardar(p);
  const acuerdo = JSON.parse(await readFile(archivo));
  assert.equal(acuerdo.contratos[0].revisiones[0].sello, intento.sello);
  assert.ok(!acuerdo.ejecuciones?.length);
  await call("entregar_parche", {...q, intento: intento.id, cambios: [{ruta, antes: null, despues: fuente}]});
  const {recibo} = JSON.parse(await call("consultar_ejecucion", q));
  assert.equal(await readFile(join(repo, ruta), "utf8"), fuente);
  assert.equal(git(repo, "ls-files"), "");
  assert.equal(recibo.sello, intento.sello);
  assert.equal(recibo.criterios.length, contenido.criterios.length);
  if (!process.env.FILUM_EXIGIR_AISLAMIENTO && recibo.estado === "pruebas_pendientes") {
    assert.ok(recibo.criterios.every(k => k.cobertura === "pendiente" && /aisla/i.test(k.detalle)));
    t.diagnostic("Sin aislamiento. Las comprobaciones permanecen pendientes.");
    return;
  }
  const resultado = recibo.criterios.map(k => k.estado);
  t.diagnostic(JSON.stringify({variante: !!variante, intento: intento.id, sello: intento.sello, resultado}));
  assert.deepEqual(resultado, contenido.criterios.map((_, i) => fallos.includes(i + 1) ? "falló" : "pasó"));
  assert.equal(recibo.estado === "comprobado", !fallos.length);
  for (const k of recibo.criterios) assert.equal(k.cobertura, "directa");
  await p.getByText("Resultado pendiente de guardar", {exact: true}).first().waitFor();
  await guardar(p);
  await cerrar();
  const bytes = await readFile(archivo, "utf8");
  const portable = JSON.parse(bytes);
  assert.deepEqual(portable.pasos, dibujo.pasos);
  assert.equal(portable.ejecuciones.length, 1);
  assert.equal(portable.ejecuciones[0].sello, intento.sello);
  assert.equal(portable.ejecuciones[0].aceptacion_humana ?? "pendiente", "pendiente");
  assert.deepEqual(portable.ejecuciones[0].criterios.map(k => k.estado), resultado);
  assert.ok(!bytes.includes(carpeta) && !bytes.includes("function ejecutar"));
  const nuevo = await abrir(t, archivo, "/");
  await nuevo.pagina.locator('[data-paso="' + id + '"]').click();
  await nuevo.pagina.getByText("Resultado guardado", {exact: true}).first().waitFor({timeout: 6000});
  assert.equal(await readFile(archivo, "utf8"), bytes);
});
