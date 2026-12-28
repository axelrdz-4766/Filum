import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";
import { abrir, proyecto } from "./ayudas.mjs";

const codigo = "export function revisar() {}\n";
const fuentes = [{
  ruta: "flujo.ts", linea: 1, rol: "responsable", simbolo: "revisar",
  huella: createHash("sha256").update(codigo).digest("hex"),
}];
const relacion = (id, desde, hasta, etiqueta, tipo = "secuencia") => ({
  id, desde, hasta, etiqueta, tipo, fuentes,
});
const acciones = {
  revisar: {
    id: "revisar", nombre: "Revisar el dibujo", subacciones: [],
    flujo: {
      inicio: "leer",
      pasos: [
        { id: "leer", nombre: "Leer el dibujo", tipo: "accion" },
        { id: "version", nombre: "¿La versión del dibujo sigue vigente?", tipo: "decision", regla: "Comparar la versión de la solicitud y la base." },
        { id: "anotar", nombre: "Registrar que la versión cambió", tipo: "accion" },
        { id: "salir", nombre: "Conservar el dibujo", tipo: "resultado" },
      ],
      relaciones: [
        relacion("analizar", "leer", "version", "Consultar la versión"),
        relacion("volver", "version", "anotar", "No, volver a comprobar después de registrar el motivo"),
        relacion("guardar", "version", "salir", "Sí, conservar el dibujo con la versión actual"),
        relacion("ciclo", "anotar", "leer", "Reintentar desde el inicio"),
        relacion("respaldo", "version", "salir", "Por respaldo si la versión es compatible"),
      ],
    },
  },
};
async function preparar(t, centenas = false) {
  const repo = await proyecto(t);
  const archivo = join(repo, "recorrido.filum");
  const mapa = {
    version: "revision-flujo", raices: ["revisar"], acciones: structuredClone(acciones),
    responsabilidades: [
      { id: "dibujos", nombre: "Trabajar con dibujos", proposito: "Validar versiones.", acciones: ["revisar"] },
    ],
    relaciones: [],
  };
  if (centenas) {
    for (let grupo = 0; grupo < 12; grupo++) {
      const id = "grupo-" + grupo;
      const miembros = [];
      for (let i = 0; i < 30; i++) {
        const id = `accion-${grupo}-${i}`;
        mapa.acciones[id] = { id, nombre: `Comprobar solicitud ${grupo + 1}.${i + 1}`, subacciones: [] };
        miembros.push(id);
      }
      mapa.responsabilidades.push({ id, nombre: "Operar sección " + grupo, proposito: "Inspeccionar solicitudes.", acciones: miembros });
    }
    mapa.relaciones.push(relacion("intergrupos", "accion-0-0", "accion-1-0", "Delegar comprobación", "uso"));
  }
  await writeFile(join(repo, "flujo.ts"), codigo);
  await writeFile(archivo, JSON.stringify({ formato: 4, id: "recorrido", pasos: [], conexiones: [], mapa }));
  return archivo;
}

const papel = (p) => p.getByRole("region", { name: "Diagrama", exact: true });
const nodo = (p, id) => papel(p).locator(`.nodo[data-paso="${id}"]`);
const dispuesto = (p) => p.locator(".papel[data-disposicion=elk]").waitFor();
async function abrirFlujo(p) {
  await dispuesto(p);
  await nodo(p, "mapa:responsabilidad:dibujos").click();
  await p.getByRole("button", { name: "Explorar responsabilidad" }).click();
  await dispuesto(p);
  await nodo(p, "revisar").click();
  await p.getByRole("button", { name: "Abrir recorrido" }).click();
  await dispuesto(p);
}

test("C-019 · ELK enruta las ramas, lectura por teclado y posiciones editables", async (t) => {
  const archivo = await preparar(t);
  const { pagina: p, url } = await abrir(t, archivo, "/", { viewport: { width: 1460, height: 1100 } });
  await abrirFlujo(p);
  const cajas = papel(p).locator(".nodo");
  const rotulos = papel(p).locator(".edge[data-ruta=elk]");
  assert.equal(await cajas.count(), 4);
  assert.equal(await rotulos.count(), 5);
  const rectangulos = async (loc) => Promise.all((await loc.all()).map(async (e) => [await e.textContent(), await e.boundingBox()]));
  const figuras = await rectangulos(cajas);
  const etiquetas = await rectangulos(rotulos);
  const seCruzan = (a, b) =>
    a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
  for (const [i, [nombre, caja]] of etiquetas.entries()) {
    assert.ok(caja, nombre);
    for (const [otro, rect] of [...figuras, ...etiquetas.slice(i + 1)]) {
      assert.ok(rect, otro);
      assert.ok(!seCruzan(caja, rect), `${nombre} se superpone con ${otro}`);
    }
  }
  await nodo(p, "leer").click();
  await papel(p).getByRole("button", { name: "Acercar" }).click();
  const zona = papel(p).locator(".scroll");
  await zona.evaluate((e) => e.scrollTo(42, 28));
  const camaraPrevia = await zona.evaluate((e) => [e.scrollLeft, e.scrollTop]);
  const guiado = p.getByRole("region", { name: "Recorrido guiado" });
  const iniciar = p.getByRole("button", { name: "Seguir recorrido" });
  const marca = async (paso, conexion) => {
    assert.equal(await papel(p).locator(".nodo[data-recorrido]").getAttribute("data-paso"), paso);
    const seleccionada = papel(p).locator(".edge[data-recorrido]");
    if (conexion) assert.equal(await seleccionada.getAttribute("data-conexion"), "mapa:relacion:" + conexion);
    else assert.equal(await seleccionada.count(), 0);
  };
  const pulsar = async (loc) => {
    await loc.focus();
    await p.keyboard.press("Enter");
  };
  await pulsar(iniciar);
  await guiado.getByRole("heading", { name: "Leer el dibujo" }).waitFor();
  await marca("leer");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await guiado.getByRole("heading", { name: /sigue vigente/ }).waitFor();
  const v=await seleccionado(await cliente(url),"version");
  const opciones=v.recorrido.ciclo.opciones;
  assert.equal(opciones.length,3);
  assert.deepEqual(opciones.find(o=>o.conexion==="mapa:relacion:volver"),{
    conexion:"mapa:relacion:volver",destino:"anotar",puede_volver:true,vuelve_sin_otra_eleccion:true,
  });
  assert.equal(opciones.filter(o=>o.puede_volver).length,1);
  assert.equal(await guiado.getByRole("button", { name: /Sale del ciclo$/ }).count(), 2);
  assert.equal(await guiado.getByRole("button", { name: /Vuelve aquí$/ }).count(), 1);
  await pulsar(guiado.getByRole("button", { name: /^No, volver a/ }));
  await guiado.getByRole("heading", { name: "Registrar que la versión cambió" }).waitFor();
  await pulsar(guiado.getByRole("button", { name: /Reintentar.*Vuelve a Leer/ }));
  await guiado.getByRole("heading", { name: "Leer el dibujo" }).waitFor();
  await marca("leer", "ciclo");
  await pulsar(guiado.getByRole("button", { name: "Volver un paso" }));
  await guiado.getByRole("heading", { name: "Registrar que la versión cambió" }).waitFor();
  await marca("anotar", "volver");
  await pulsar(guiado.getByRole("button", { name: "Volver un paso" }));
  await guiado.getByRole("heading", { name: /sigue vigente/ }).waitFor();
  await marca("version", "analizar");
  await pulsar(guiado.getByRole("button", { name: /^Sí, conservar/ }));
  await guiado.getByText("Fin del recorrido.").waitFor();
  await marca("salir", "guardar");
  await pulsar(guiado.getByRole("button", { name: "Volver un paso" }));
  await pulsar(guiado.getByRole("button", { name: /^Por respaldo/ }));
  await guiado.getByText("Fin del recorrido.").waitFor();
  await marca("salir", "respaldo");
  await pulsar(guiado.getByRole("button", { name: "Salir del recorrido" }));
  await iniciar.waitFor();
  assert.equal(await iniciar.evaluate((e) => e === document.activeElement), true);
  assert.equal(await papel(p).locator("[data-recorrido]").count(), 0);
  assert.equal(await nodo(p, "leer").getAttribute("aria-pressed"), "true");
  assert.deepEqual(await zona.evaluate((e) => [e.scrollLeft, e.scrollTop]), camaraPrevia);

  await papel(p).getByRole("button", { name: "Ver todo" }).click();
  const leer = nodo(p, "leer");
  const posicion = () => leer.evaluate((e) => [parseFloat(e.style.left), parseFloat(e.style.top)]);
  const previa = await posicion();
  const caja = await leer.boundingBox();
  await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await p.mouse.down();
  await p.mouse.move(caja.x + caja.width / 2 + 54, caja.y + caja.height / 2 + 30, { steps: 5 });
  await p.mouse.up();
  const movida = await posicion();
  assert.notDeepEqual(movida, previa);
  await p.getByRole("button", { name: "Guardar", exact: true }).click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const guardado = JSON.parse(await readFile(archivo));
  const guardada = guardado.niveles["accion:revisar"].pasos.find((p) => p.id === "leer");
  assert.deepEqual([guardada.x, guardada.y], movida);
  await p.reload();
  await abrirFlujo(p);
  assert.deepEqual(await posicion(), movida);
});

test("C-019 · recorrido táctil con ciclo y resultado", async (t) => {
  const archivo = await preparar(t);
  const { pagina: p } = await abrir(t, archivo, "/", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await abrirFlujo(p);
  const guiado = p.getByRole("region", { name: "Recorrido guiado" });
  await p.getByRole("button", { name: "Seguir recorrido" }).tap();
  await guiado.getByRole("button", { name: /^Consultar la versión/ }).tap();
  await guiado.getByRole("button", { name: /^No, volver a/ }).tap();
  await guiado.getByRole("button", { name: /Reintentar.*Vuelve a Leer/ }).tap();
  await guiado.getByRole("button", { name: /^Consultar la versión/ }).tap();
  await guiado.getByRole("button", { name: /^Sí, conservar/ }).tap();
  await guiado.getByText("Fin del recorrido.").waitFor();
  await guiado.getByRole("combobox", { name: "Decisión para volver a probar" }).selectOption({index:0});
  await guiado.getByRole("button", { name: "Probar otra salida" }).tap();
  await guiado.getByRole("button", { name: /^Sí, conservar/ }).tap();
  await guiado.getByText("Mismo destino").waitFor();
  await guiado.getByText(/3 pasos menos/).waitFor();
  await guiado.getByRole("button", { name: "Salir del recorrido" }).tap();
  assert.equal(await guiado.count(), 0);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
});

test("C-019 · una portada con 361 acciones dibuja solo el nivel abierto", async (t) => {
  const archivo = await preparar(t, true);
  const { pagina: p } = await abrir(t, archivo, "/");
  await dispuesto(p);
  assert.equal(await papel(p).locator(".nodo").count(), 13);
  await nodo(p, "mapa:responsabilidad:grupo-0").click();
  const accesos = p.getByRole("navigation", {name:"Acciones del grupo"});
  assert.equal(await accesos.getByRole("button", {name:/^Abrir /}).count(), 8);
  await accesos.getByRole("button", {name:/Más acciones/}).click();
  assert.equal(await accesos.getByRole("button", {name:/^Abrir /}).count(), 16);
  assert.equal(await papel(p).locator(".nodo").count(), 13);
  await p.getByRole("button", { name: "Explorar responsabilidad" }).click();
  await dispuesto(p);
  assert.equal(await papel(p).locator(".nodo").count(), 31);
  assert.equal(await papel(p).locator(".nodo[data-externo=true]").count(), 1);
  assert.equal(await papel(p).locator(".edge[data-ruta=elk]").count(), 1);
  await p.getByRole("button", { name: "Mapa del repo", exact: true }).click();
  await dispuesto(p);
  assert.equal(await papel(p).locator(".nodo").count(), 13);
});

test("C-055 · las acciones sin grupo se reconocen en portada y se abren sin perder el regreso", async t => {
  const archivo = await preparar(t);
  const doc = JSON.parse(await readFile(archivo));
  const sueltas = ["Reconstruir el contenido del documento", "Preparar el título", "Ordenar filas", "Leer la fecha"];
  for (const [i, nombre] of sueltas.entries()) {
    const id = "suelta-" + i;
    doc.mapa.acciones[id] = { id, nombre, subacciones: [], resumen: {entrada:"Un informe", resultado:"Informe preparado"} };
    doc.mapa.acciones.revisar.subacciones.push(id);
  }
  const antes = JSON.stringify(doc);
  await writeFile(archivo, antes);
  const { pagina: p } = await abrir(t, archivo, "/");
  await dispuesto(p);
  const tarjeta = nodo(p, "mapa:sin-responsabilidad");
  assert.match(await tarjeta.innerText(), /Otras acciones/);
  assert.match(await tarjeta.innerText(), /Ordenar filas/);
  assert.match(await tarjeta.innerText(), /Leer la fecha/);
  await tarjeta.press("Enter");
  const accesos = p.getByRole("navigation", {name: "Acciones del grupo"});
  await accesos.getByRole("button", {name:"Abrir Ordenar filas", exact:true}).press("Enter");
  const ruta = p.getByRole("navigation", {name:"Ruta del mapa"});
  await ruta.getByRole("button", {name:"Ordenar filas", exact:true}).waitFor();
  await papel(p).locator("[data-ficha-breve]").getByText("Informe preparado").waitFor();
  await ruta.getByRole("button", {name:"Otras acciones"}).click();
  await dispuesto(p);
  assert.equal(await papel(p).locator(".nodo").count(), 4);
  await ruta.getByRole("button", {name:"Mapa del repo"}).click();
  assert.equal(await tarjeta.getAttribute("aria-pressed"), "true");
  assert.equal(await readFile(archivo,"utf8"), antes);
});

test("C-055 · una portada guardada conserva el nombre propio y la posición al abrirla", async t => {
  const archivo = await preparar(t);
  const doc = JSON.parse(await readFile(archivo));
  doc.mapa.responsabilidades = [];
  const p = {
    id: "mapa:sin-responsabilidad", tipo: "accion", x: 82, y: 199, nombre: "Sin responsabilidad",
    motivo: "", borrador: "", regla: "", fuente: "",
  };
  doc.niveles = {raiz:{pasos:[p],conexiones:[]}};
  for (const [nombre, motivo, esperado] of [
    ["Sin responsabilidad", "", "Acciones del proyecto"],
    ["Mis recorridos", "Guía de la revisión", "Mis recorridos"],
  ]) {
    Object.assign(p,{nombre,motivo});
    const bytes = JSON.stringify(doc);
    await writeFile(archivo, bytes);
    const {pagina, cerrar} = await abrir(t, archivo, "/");
    const tarjeta = nodo(pagina, p.id);
    await tarjeta.waitFor();
    assert.equal(await tarjeta.locator("span").first().textContent(), esperado);
    assert.equal(await tarjeta.locator(".proposito-tarjeta").textContent(), motivo || "Revisar el dibujo");
    assert.deepEqual(await tarjeta.evaluate(e => [parseFloat(e.style.left),parseFloat(e.style.top)]),[82,199]);
    assert.equal(await readFile(archivo,"utf8"),bytes);
    await cerrar();
  }
});
