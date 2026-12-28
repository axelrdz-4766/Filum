// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { writeFile, readFile } from "node:fs/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const original = "export function reservar() { return 1; }\n";
const sha = createHash("sha256").update(original).digest("hex");
const uso = {
  simbolo: "reservar",
  ruta: "uso.ts",
  linea: 4,
  rol: "consumidor",
  huella: "a".repeat(64),
};
const propia = {
  simbolo: "reservar",
  ruta: "reservas.ts",
  linea: 1,
  rol: "responsable",
  huella: sha,
};
const aviso = {
  simbolo: "avisar",
  ruta: "avisos.ts",
  linea: 2,
  rol: "responsable",
  huella: "b".repeat(64),
};
const doc = {
  id: "demo",
  formato: 4,
  pasos: [],
  conexiones: [],
  mapa: {
    version: "canario",
    raices: ["aviso", "reserva"],
    acciones: {
      aviso: { id: "aviso", nombre: "Enviar un aviso", fuentes: [aviso, uso] },
      reserva: { id: "reserva", nombre: "Reservar una plaza", fuentes: [aviso, uso, propia] },
    },
  },
};
async function abrirEscenario(t, width = 1200) {
  const repo = await proyecto(t),
    archivo = join(repo, "demo.filum"),
    bytes = JSON.stringify(doc);
  await writeFile(archivo, bytes);
  await writeFile(join(repo, "reservas.ts"), original);
  const { pagina: p, url } = await abrir(t, archivo, "/", {
    viewport: { width, height: 770 },
    hasTouch: width < 600,
  });
  p.setDefaultTimeout(6000);
  await p.getByText(/Pizarra MCP/).waitFor();
  const mcp = await cliente(url);
  const contexto = () => mcp("contexto", { alcance: "orientacion" }).then(JSON.parse);
  const { documento_id, version } = await contexto();
  const buscar = (consulta, compacto = true) =>
    mcp("buscar_en_mapa", { documento_id, version, consulta, compacto }).then(JSON.parse);
  const sinCambios = async () => assert.equal(await readFile(archivo, "utf8"), bytes);
  const input = p.getByRole("searchbox");
  const lista = p.getByLabel("Resultados de búsqueda");
  return { p, contexto, buscar, sinCambios, input, lista };
}

test("El símbolo encuentra su propia fuente antes de los consumidores y mantiene la duda", async (t) => {
  const { p, buscar, contexto, sinCambios, input, lista } = await abrirEscenario(t);
  const antes = await contexto();
  const r = await buscar("reservar");
  assert.equal(r.estado, "varias_coincidencias");
  assert.equal(r.destino, null);
  assert.deepEqual(
    r.resultados.map((x) => x.accion_id),
    ["reserva", "aviso"],
  );
  assert.deepEqual(r.resultados[0].fuentes, [propia]);
  assert.deepEqual(r.resultados[1].fuentes, [uso]);
  assert.equal(r.resultados[0].citas, 3);
  const completo = await buscar("reservar", false);
  assert.deepEqual(completo.resultados[0].fuentes, [aviso, uso, propia]);
  assert.equal((await buscar("reservas.ts")).resultados[0].fuentes[0].ruta, "reservas.ts");
  assert.equal((await contexto()).version, antes.version);
  await input.fill("reservar");
  await input.press("Enter");
  const primero = lista.getByRole("button").first();
  await primero.waitFor();
  assert.match(await primero.innerText(), /Reservar una plaza/);
  assert.match(await primero.innerText(), /reservas.ts:1/);
  await input.press("ArrowDown");
  await p.waitForFunction(() => document.activeElement?.innerText.includes("reservas.ts:1"));
  await p.keyboard.press("ArrowDown");
  assert.match(await p.locator(":focus").innerText(), /Enviar un aviso/);
  await p.keyboard.press("Escape");
  await lista.waitFor({ state: "hidden" });
  assert.equal(await input.evaluate((el) => el === document.activeElement), true);
  assert.equal(await input.inputValue(), "reservar");
  assert.deepEqual((await contexto()).nivel, antes.nivel);
  await input.press("ArrowDown");
  await p.waitForFunction(() => document.activeElement?.innerText.includes("reservas.ts:1"));
  await p.keyboard.press("Enter");
  await p.locator('.nodo[aria-pressed="true"][data-paso="reserva"]').waitFor();
  await sinCambios();
});

test("Una mezcla de términos ofrece pistas táctiles sin inventar una coincidencia", async (t) => {
  const { p, buscar, sinCambios, input, lista } = await abrirEscenario(t, 320);
  const q = "reservar avisar inexistente";
  const r = await buscar(q);
  assert.equal(r.estado, "sin_coincidencias");
  assert.equal(r.destino, null);
  assert.equal(r.total, 0);
  assert.deepEqual(r.sugerencias, ["reservar", "avisar"]);
  const tecnica = await buscar("POST /inexistente");
  assert.ok(!tecnica.sugerencias?.length);
  await input.fill(q);
  await lista.getByRole("button", { name: "reservar", exact: true }).tap();
  assert.equal(await input.inputValue(), "reservar");
  const opcion = lista.getByRole("button", { name: /Reservar una plaza.*reservas.ts:1/ });
  await opcion.waitFor();
  const caja = await opcion.boundingBox();
  assert.ok(caja.x >= 0 && caja.x + caja.width <= 320);
  await opcion.tap();
  await p.locator('.nodo[aria-pressed="true"][data-paso="reserva"]').waitFor();
  await sinCambios();
});

test("La persona puede continuar después de cinco resultados sin cambiar de nivel ni mezclar páginas", async (t) => {
  const archivo = join(await proyecto(t), "muchas.filum");
  const m = structuredClone(doc);
  for (let n = 1; n <= 11; n++) {
    const id = "c" + String(n).padStart(2, "0");
    m.mapa.acciones[id] = { id, nombre: "Cobrar pedido " + n, fuentes: [uso] };
    m.mapa.raices.push(id);
  }
  await writeFile(archivo, JSON.stringify(m));
  const { pagina: p } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(7000);
  const input = p.getByRole("searchbox"),
    lista = p.getByLabel("Resultados de búsqueda");
  await input.fill("Cobrar");
  const ver = lista.getByRole("button", { name: "Mostrar más resultados" });
  await ver.waitFor();
  assert.equal(await lista.locator("strong").count(), 5);
  await ver.press("Enter");
  await p.waitForFunction(() => document.activeElement?.innerText.includes("Cobrar pedido 6"));
  await ver.click();
  await p.waitForFunction(() => document.activeElement?.innerText.includes("Cobrar pedido 11"));
  assert.equal(new Set(await lista.locator("strong").allTextContents()).size, 11);
  await input.fill("Enviar");
  await lista.getByText("Enviar un aviso", { exact: true }).waitFor();
  assert.equal(await lista.locator("strong").count(), 1);
  await input.press("Escape");
  await lista.waitFor({ state: "hidden" });
});
test("Al terminar se ve el total de acciones sin una lista de pendientes a cero", async (t) => {
  const { p } = await abrirEscenario(t, 320);
  const detalle = "0 archivos, 0 entradas, 0 acciones y 0 decisiones por revisar";
  const listo = {
    estado: "listo",
    detalle,
    publicable: true,
    progreso: { revisadas: 2, total: 2 },
  };
  await p.route("**/api/mapa/iniciar", (r) => r.fulfill({ json: listo }));
  await p.route("**/api/mapa/estado**", (r) => r.fulfill({ json: listo }));
  await p.locator("#mapear").tap();
  const estado = p.locator("#estadoMapa");
  await estado.getByText(/2\/2 acciones revisadas/).waitFor();
  assert.equal(await estado.textContent(), "Mapa disponible · 2/2 acciones revisadas");
  assert.equal(await estado.getAttribute("title"), detalle);
});
