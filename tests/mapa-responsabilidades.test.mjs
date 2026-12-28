import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

const codigo = "export function guardar() {}\n";
const fuente = {
  ruta: "documentos.ts",
  simbolo: "guardar",
  linea: 1,
  rol: "responsable",
  huella: createHash("sha256").update(codigo).digest("hex"),
};
const relacion = (id, desde, hasta, etiqueta, tipo = "uso") =>
  ({ id, desde, hasta, tipo, etiqueta, fuentes: [fuente] });
const accion = (id, nombre, otros = {}) => ({
  id, nombre, fuentes: [fuente], subacciones: [], ...otros,
});

test("C-018 · responsabilidades, relaciones con fuentes y dos caminos a una ficha", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "guardar.filum");
  await writeFile(join(repo, "documentos.ts"), codigo);
  await writeFile(archivo, JSON.stringify({
    formato: 4, id: "guardar", pasos: [], conexiones: [],
    mapa: {
      version: "revision-documentos",
      raices: ["guardar", "importar", "validar"],
      responsabilidades: [
        { id: "documentos", nombre: "Trabajar con documentos", proposito: "Conservar dibujos.", acciones: ["guardar", "importar"] },
        { id: "pizarra", nombre: "Dibujar", proposito: "Comprobar el dibujo.", acciones: ["validar"] },
      ],
      relaciones: [
        relacion("guardar-valida", "guardar", "validar", "Comprueba el dibujo"),
        relacion("importar-valida", "importar", "validar", "Comprueba la importación"),
      ],
      acciones: {
        guardar: accion("guardar", "Guardar un dibujo", {
          controles: ["Guardar ahora"],
          entrada: "Dibujo editado",
          resultado: "Dibujo guardado",
          decisiones: ["Nota histórica de revisión"],
          flujo: {
            inicio: "preparar",
            pasos: [
              { id: "preparar", nombre: "Preparar el dibujo", tipo: "accion" },
              { id: "revision", nombre: "Comprobar identidad", tipo: "decision", regla: "¿Coincide la versión?", accion: "validar" },
              { id: "hecho", nombre: "Dibujo persistido", tipo: "resultado" },
            ],
            relaciones: [
              relacion("preparar-revision", "preparar", "revision", "Revisar", "secuencia"),
              relacion("revision-hecho", "revision", "hecho", "Coincide", "secuencia"),
            ],
          },
        }),
        importar: accion("importar", "Importar un dibujo"),
        validar: accion("validar", "Validar el dibujo", { consumidores: ["guardar", "importar"] }),
      },
    },
  }));

  const { pagina: p, url } = await abrir(t, archivo, "/");
  const call = await cliente(url);
  const papel = p.getByRole("region", { name: "Diagrama", exact: true });
  const ruta = p.getByRole("navigation", { name: "Ruta del mapa" });
  const ficha = p.getByRole("region", { name: "Ficha de acción" });
  const nodo = (nombre) => papel.getByRole("button", { name: nombre, exact: true });
  const contexto = async (coincide) => {
    for (let i = 0; i < 45; i++) {
      const c = JSON.parse(await call("contexto"));
      if (coincide(c)) return c;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail("El contexto no refleja la vista esperada");
  };
  const detalle = async (vista) => JSON.parse(await call("detalle_mapa", {
    documento_id: vista.documento.id, version: vista.version, elemento_id: vista.elemento.id,
  }));

  await nodo("Conexión Uso · 2 relaciones").click();
  const relacionMapa = p.getByRole("region", { name: "Relación del mapa" });
  await relacionMapa.getByText("Comprueba el dibujo", { exact: true }).waitFor();
  await relacionMapa.getByText("Comprueba la importación", { exact: true }).waitFor();
  assert.equal(await relacionMapa.getByText("documentos.ts:1", { exact: true }).count(), 2);
  const portada = await contexto((c) => c.nivel?.tipo === "portada" && c.elemento?.tipo === "relacion");
  assert.deepEqual((await detalle(portada)).detalle.relaciones.map((r) => r.id), ["guardar-valida", "importar-valida"]);

  await nodo("Trabajar con documentos").click();
  await p.getByRole("button", { name: "Explorar responsabilidad" }).click();
  await nodo("Guardar un dibujo").click();
  await papel.getByRole("button", { name: "Acercar" }).click();
  const zona = papel.locator(".scroll");
  await zona.evaluate((elemento) => elemento.scrollTo(42, 28));
  await ficha.getByRole("button", { name: "Abrir recorrido" }).click();
  await ficha.getByText("Nota histórica de revisión", { exact: true }).waitFor();
  assert.equal(await nodo("Nota histórica de revisión").count(), 0);
  await nodo("Comprobar identidad").click();
  await p.getByRole("region", { name: "Decisión del flujo" }).getByText("¿Coincide la versión?").waitFor();
  const guardado = await contexto((c) => c.nivel?.id === "guardar" && c.elemento?.id === "revision");
  assert.deepEqual(guardado.nivel, { tipo: "accion", id: "guardar" });
  const decision = (await detalle(guardado)).detalle;
  assert.equal(decision.accion, "validar");
  assert.deepEqual(decision.relaciones.find((r) => r.desde === "revision").fuentes, [fuente]);
  await p.getByRole("button", { name: "Abrir acción vinculada" }).click();
  await ficha.getByRole("heading", { name: "Validar el dibujo" }).waitFor();
  await papel.locator("[data-ficha-breve]").getByText("↳ Entrada").waitFor();
  await ficha.getByRole("button", { name: "Guardar un dibujo" }).waitFor();
  await ficha.getByRole("button", { name: "Importar un dibujo" }).waitFor();

  await ruta.getByRole("button", { name: "Guardar un dibujo" }).click();
  assert.equal(await nodo("Comprobar identidad").getAttribute("aria-pressed"), "true");
  await ruta.getByRole("button", { name: "Trabajar con documentos" }).click();
  assert.equal(await nodo("Guardar un dibujo").getAttribute("aria-pressed"), "true");
  assert.deepEqual(await zona.evaluate((e) => [e.scrollLeft, e.scrollTop]), [42, 28]);

  await nodo("Importar un dibujo").click();
  await ficha.getByRole("button", { name: "Abrir ficha" }).click();
  await ficha.getByRole("button", { name: "Validar el dibujo" }).click();
  await ficha.getByRole("heading", { name: "Validar el dibujo" }).waitFor();
  const otra = await contexto((c) => c.nivel?.id === "validar" && c.accion?.id === "validar");
  assert.equal(otra.accion.id, "validar");
  assert.equal(otra.version_fuentes, "revision-documentos");
  const mostrar = async consulta => JSON.parse(await call("mostrar_flujo", {
    documento_id: otra.documento.id, version: otra.version, consulta,
  }));
  assert.equal((await mostrar("Acción desconocida")).estado, "sin_coincidencias");
  assert.equal((await mostrar("dibujo")).estado, "varias_coincidencias");
  assert.equal((await mostrar("Guardar ahora")).accion_id, "guardar");
  await contexto(c => c.nivel?.id === "guardar");
  await nodo("Preparar el dibujo").waitFor();
  const vigente = await contexto(c => c.nivel?.id === "guardar");
  const abrirPorNombre = async consulta => JSON.parse(await call("mostrar_flujo", {
    documento_id: vigente.documento.id, version: vigente.version, consulta,
  }));
  const subaccion = await abrirPorNombre("Comprobar identidad");
  assert.equal(subaccion.accion_id, "validar", "El texto del paso debe abrir su subacción");
  await contexto(c => c.nivel?.id === "validar");
  await assert.rejects(abrirPorNombre("Preparar el dibujo"), /contexto/i);
});

test("La entrega dibuja la portada y MCP abre el flujo guardado del botón", async t => {
  const repo = await proyecto(t);
  const ejemplo = JSON.parse(mapaHistorico("actualizar"));
  const archivo = join(repo, "prueba.filum");
  const original = JSON.stringify({formato: 4, id: ejemplo.id, pasos: [], conexiones: []});
  await writeFile(archivo, original);
  const {pagina, url} = await abrir(t, archivo, "/");
  await pagina.route("**/api/mapa/iniciar", r => r.fulfill({json: {estado: "listo", mapa: ejemplo.mapa, revision: "prueba"}}));
  await pagina.getByRole("button", {name:"Mapear repo", exact:true}).click();
  await pagina.locator(".trazo-codex[data-gesto=crear]").waitFor();
  const call = await cliente(url);
  const vista = JSON.parse(await call("contexto"));
  const r = JSON.parse(await call("mostrar_flujo", {documento_id: ejemplo.id, version: vista.version, consulta: "Actualizar mapa"}));
  assert.equal(r.accion_id, "actualizar");
  await pagina.getByRole("button", {name:"Pulsar Actualizar mapa", exact:true}).waitFor();
  assert.equal(await pagina.locator(".trazo-codex").count(), 0);
  assert.equal(await readFile(archivo, "utf8"), original);
});

test("C-022 · abrir la ficha y el recorrido de Filum desde MCP", async t => {
  const repo = await proyecto(t);
  const archivo = join(repo, "heredado.filum");
  const bytes = mapaHistorico();
  await writeFile(archivo, bytes);
  const {pagina, url} = await abrir(t, archivo, "/");
  const call = await cliente(url);
  await pagina.getByText("Pizarra MCP · heredado.filum").waitFor();
  const contexto = async () => JSON.parse(await call("contexto"));
  async function mostrar(id) {
    const vista = await contexto();
    const r = JSON.parse(await call("mostrar_flujo", {
      documento_id: vista.documento.id, version: vista.version, consulta: id,
    }));
    assert.equal(r.accion_id, id);
    for (let i=0; i<50; i++) {
      const c = await contexto();
      if (c.nivel?.id === id) return c;
      await new Promise(r => setTimeout(r, 60));
    }
    assert.fail("El taller no confirmó la navegación");
  }
  const breve = await mostrar("disenar-accion");
  assert.equal(breve.accion.presentacion, "ficha");
  assert.deepEqual(breve.documento.pasos.map(p => p.id), ["disenar-accion"]);
  const tarjeta = pagina.locator("[data-ficha-breve]");
  await tarjeta.click();
  await tarjeta.getByText("◎ Resultado").waitFor();
  await pagina.getByText("Ejemplo del ensayo", {exact:true}).waitFor();
  assert.equal(await tarjeta.getByText(/criterios contradictorios/).count(), 0);
  const recto = await tarjeta.evaluate(e => e.scrollHeight <= e.clientHeight + 1);
  assert.ok(recto, "El texto debe caber en la ficha");
  await pagina.waitForTimeout(150); // Publicación de la selección tras el clic.
  const recorrido = await mostrar("guardar-documento");
  assert.equal(recorrido.accion.presentacion, "recorrido");
  await pagina.getByRole("button", {name:"Seguir recorrido"}).click();
  await pagina.getByRole("region", {name:"Recorrido guiado"}).waitFor();
  assert.deepEqual(await readFile(archivo), bytes);
});
