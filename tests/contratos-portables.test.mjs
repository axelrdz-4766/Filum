// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  copyFile,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import test from "node:test";
import { abrir, carpetaTemporal, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import {
  paso,
  seleccionado,
  guardar,
  identidad,
  conMapa,
  acuerdoSesion,
} from "./contratos-ayudas.mjs";

const carpetaSuelta = (t) => carpetaTemporal(t, "filum-documento-");

test("C-026 · de un lienzo vacío a dos acuerdos independientes fuera de Git", async (t) => {
  const dir = await carpetaSuelta(t);
  const s = await abrir(t, dir, "/"),
    p = s.pagina;
  await p.getByText("Archivo local", { exact: true }).waitFor();
  assert.ok(await p.locator("#mapear").isHidden());
  await p.getByLabel("Nuevo documento").fill("idea");
  await p.getByRole("button", { name: "Crear documento" }).click();
  await p.getByRole("button", { name: "Acción", exact: true }).click();
  await p
    .getByLabel("Lienzo de dibujo")
    .click({ position: { x: 230, y: 260 } });
  await p.getByLabel("Nombre del paso").fill("Anotar idea");
  const call = await cliente(s.url);
  const id = await p.locator("[data-paso]").first().getAttribute("data-paso");
  const actual = await seleccionado(call, id);
  assert.deepEqual(actual.origen.fuentes, []);
  assert.equal(actual.repositorio_disponible, false);
  await call("proponer_contrato", {
    ...identidad(actual),
    operacion: "guardar-idea",
    contenido: {
      cambio: "Conservar la idea",
      fase: "Cuaderno",
      etapa: "Recordar",
      criterios: ["Al reabrir se lee la misma idea."],
    },
  });
  await p.getByRole("heading", { name: "Conservar la idea" }).waitFor();
  await guardar(p);
  const original = await readFile(join(dir, "idea.filum"), "utf8");
  await p.locator("#menuArchivos").click();
  await p.getByLabel("Nombre de la copia").fill("idea de Mau");
  await p.getByRole("button", { name: "Guardar como…" }).click();
  await p.getByText("Copia guardada como idea de Mau.filum.").waitFor();
  await p.locator("[data-paso]").first().click();
  let copia = await seleccionado(call, id);
  assert.notEqual(copia.documento_id, actual.documento_id);
  assert.notEqual(copia.sesion, actual.sesion);
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  await p.getByRole("button", { name: "Aprobar r1" }).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  await guardar(p);
  await s.cerrar();
  const archivoCopia = join(dir, "idea de Mau.filum");
  const nuevo = await abrir(t, archivoCopia, "/"),
    q = nuevo.pagina;
  await q.locator("[data-paso]").first().click();
  const fresco = await cliente(nuevo.url);
  copia = await seleccionado(fresco, id);
  assert.deepEqual(copia.vigentes, { "guardar-idea": 1 });
  assert.deepEqual(copia.contratos[0].revisiones[0].contenido.criterios, [
    "Al reabrir se lee la misma idea.",
  ]);
  assert.equal(copia.origen.nombre, "Anotar idea");
  await q.getByText("Administrar contrato").click();
  q.once("dialog", (d) => d.accept());
  await q.getByRole("button", { name: "Eliminar contrato" }).click();
  assert.equal(JSON.parse(await readFile(archivoCopia)).contratos.length, 1);
  await guardar(q);
  assert.equal(JSON.parse(await readFile(archivoCopia)).contratos, undefined);
  await q.locator("#menuArchivos").click();
  q.once("dialog", (d) => d.accept());
  await q.getByRole("button", { name: "Vaciar documento" }).click();
  await guardar(q);
  assert.deepEqual(JSON.parse(await readFile(archivoCopia)).pasos, []);
  assert.deepEqual((await readdir(dir)).sort(), [
    "idea de Mau.filum",
    "idea.filum",
  ]);
  assert.equal(await readFile(join(dir, "idea.filum"), "utf8"), original);
});

test("C-026 · una entrega tardía y el trabajo del mapeador pertenecen a su copia física", async (t) => {
  const repo = await proyecto(t),
    a = join(repo, "uno.filum"),
    b = join(repo, "duplicado.filum");
  const original = JSON.stringify({
    id: "cuaderno",
    formato: 1,
    pasos: [paso],
    conexiones: [],
  });
  await writeFile(a, original);
  await copyFile(a, b);
  await writeFile(
    join(repo, "acciones.ts"),
    "export const titulo = 'Guardar';\n",
  );
  const { pagina: p, url } = await abrir(t, a, "/"),
    call = await cliente(url);
  await p.locator("[data-paso=guardar]").click();
  const q = await seleccionado(call, "guardar");
  const tarea = JSON.parse(await call("mapear_repo"));
  assert.equal(tarea.archivo, "uno.filum");
  let retenida;
  const recibida = new Promise((resolve) => {
    retenida = resolve;
  });
  let liberar;
  const pausa = new Promise((resolve) => {
    liberar = resolve;
  });
  await p.route("**/api/propuesta?**", async (route) => {
    const res = await route.fetch();
    const texto = await res.text();
    if (texto.includes("tardia")) {
      retenida();
      await pausa;
    }
    await route.fulfill({ response: res, body: texto });
  });
  try {
    await call("proponer_contrato", {
      ...identidad(q),
      operacion: "tardia",
      contenido: { cambio: "Solo para uno" },
    });
    await Promise.race([
      recibida,
      esperar(5000).then(() => {
        throw Error("No se vio la entrega");
      }),
    ]);
    await p.locator("#menuArchivos").click();
    await p.getByRole("button", { name: "duplicado.filum" }).click();
    await p.getByText("Pizarra MCP · duplicado.filum").waitFor();
    assert.equal(
      await p.getByRole("button", { name: "Proponer cambio" }).count(),
      0,
    );
  } finally {
    liberar();
  }
  await p.locator("[data-paso=guardar]").click();
  const twin = await seleccionado(call, "guardar");
  assert.equal(twin.documento_id, q.documento_id);
  assert.notEqual(twin.sesion, q.sesion);
  assert.deepEqual(twin.contratos, []);
  assert.equal(
    (
      await fetch(url + "/api/mapa/estado?documento_id=cuaderno", {
        headers: { "X-Filum-Sesion": q.sesion },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await (
        await fetch(url + "/api/mapa/estado?documento_id=cuaderno", {
          headers: { "X-Filum-Sesion": twin.sesion },
        })
      ).json()
    ).estado,
    "disponible",
  );
  const segundo = JSON.parse(await call("mapear_repo"));
  assert.notEqual(segundo.documento_id, tarea.documento_id);
  assert.equal(segundo.documento_origen, tarea.documento_origen);
  await assert.rejects(
    call("proponer_contrato", {
      ...identidad(q),
      operacion: "otro",
      contenido: { cambio: "Solo uno" },
    }),
    /Otra vista/,
  );
  assert.equal(await readFile(a, "utf8"), original);
  assert.equal(await readFile(b, "utf8"), original);
  await p.locator("#menuArchivos").click();
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Vaciar documento" }).click();
  await guardar(p);
  const vacio = JSON.parse(await readFile(b));
  assert.notEqual(vacio.id, twin.documento_id);
  const compartido = JSON.parse(await call("contexto", { alcance: "cambio" }));
  const despues = await fetch(
    url + "/api/mapa/estado?documento_id=" + vacio.id,
    { headers: { "X-Filum-Sesion": compartido.sesion } },
  );
  assert.equal((await despues.json()).estado, "disponible");
  assert.deepEqual(vacio.pasos, []);
  assert.equal(await readFile(a, "utf8"), original);
});

test("C-026 · una actualización conserva la revisión y sus fuentes viajan sin repositorio", async (t) => {
  const { p, call, mostrar, archivo, cerrar } = await conMapa(t);
  const q = await mostrar(
    "consultar-dibujo-compartido",
    "vigencia-sesion",
    "¿Hay una sesión compartida vigente?",
  );
  await call("proponer_contrato", {
    ...identidad(q),
    operacion: "sesion-portable",
    contenido: acuerdoSesion,
  });
  const ficha = p.getByRole("article", { name: /Contrato · Explicar/ });
  await ficha.getByRole("button", { name: "Revisar para aprobar" }).click();
  await ficha.getByRole("button", { name: "Aprobar r1" }).click();
  await ficha.getByText("Aprobado · por implementar · r1").waitFor();
  await guardar(p);
  const { contratos, mapa } = JSON.parse(await readFile(archivo));
  const version = mapa.version + "-actualizada";
  await p.route("**/api/mapa/iniciar", (route) =>
    route.fulfill({
      json: {
        estado: "listo",
        revision: "reconocimiento-nuevo",
        mapa: { ...mapa, version },
      },
    }),
  );
  await p.locator("#mapear").click();
  await p.getByText("Mapa disponible", { exact: true }).waitFor();
  await guardar(p);
  const actualizado = JSON.parse(await readFile(archivo));
  assert.equal(actualizado.mapa.version, version);
  assert.deepEqual(actualizado.contratos, contratos);
  await cerrar();
  const dir = await carpetaSuelta(t),
    afuera = join(dir, "recibido.filum");
  await copyFile(archivo, afuera);
  const bytes = await readFile(afuera, "utf8");
  const fuera = await abrir(t, afuera, "/", {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    }),
    pagina = fuera.pagina;
  await pagina.getByText("Pizarra MCP · recibido.filum").waitFor();
  const nuevo = await cliente(fuera.url);
  const raiz = JSON.parse(await nuevo("contexto", { alcance: "cambio" }));
  assert.equal(raiz.indice_contratos[0].id, "sesion-portable");
  await nuevo("mostrar_flujo", {
    documento_id: raiz.documento_id,
    version: raiz.version,
    consulta: "¿Hay una sesión compartida vigente?",
    accion_id: "consultar-dibujo-compartido",
    paso_id: "vigencia-sesion",
  });
  const seleccionadoFuera = await seleccionado(nuevo, "vigencia-sesion");
  assert.equal(seleccionadoFuera.vigentes["sesion-portable"], 1);
  assert.deepEqual(
    seleccionadoFuera.contratos[0].revisiones[0].contenido.criterios,
    acuerdoSesion.criterios,
  );
  await pagina.getByRole("article").getByText("Fuentes del paso").click();
  await pagina
    .getByRole("article")
    .getByText(/Referencia guardada/)
    .first()
    .waitFor();
  await assert.rejects(
    nuevo("mapear_repo"),
    /Vincula el repositorio en MCP local/,
  );
  const vistaPortable = JSON.parse(await nuevo("contexto"));
  const evidenciaPortable = JSON.parse(await nuevo("buscar_en_mapa", {
    documento_id:vistaPortable.documento.id, version:vistaPortable.version, consulta:"GET /api/mapa/estado",
  }));
  assert.equal(evidenciaPortable.repositorio_disponible, false);
  assert.ok(evidenciaPortable.resultados[0].fuentes.length);
  assert.equal(await readFile(afuera, "utf8"), bytes);
  const fichaLocal = pagina.getByRole("article");
  await fichaLocal
    .getByRole("button", { name: "Proponer nueva revisión" })
    .tap();
  await fichaLocal
    .getByLabel("Resultado de salida 2")
    .fill("Ofrecer volver a compartir con un clic");
  await fichaLocal.getByRole("button", { name: "Actualizar borrador" }).tap();
  await fichaLocal.getByText("Borrador · r2").waitFor();
  await fichaLocal
    .getByRole("button", { name: "Propuesta", exact: true })
    .tap();
  await pagina
    .locator(".papel")
    .getByRole("button", {
      name: "Ofrecer volver a compartir con un clic",
      exact: true,
    })
    .waitFor();
  await fichaLocal.getByRole("button", { name: "Hoy", exact: true }).tap();
  await fichaLocal.getByRole("button", { name: "Revisar para aprobar" }).tap();
  await fichaLocal.getByRole("button", { name: "Aprobar r2" }).tap();
  await fichaLocal.getByText("Aprobado · por implementar · r2").waitFor();
  await guardar(pagina);
  await fuera.cerrar();
  const comprobar = async (ruta, esperada) => {
    const abierta = await abrir(t, ruta, "/");
    await abierta.pagina.getByText(/Pizarra MCP ·/).waitFor();
    const servicio = await cliente(abierta.url);
    const vigente = JSON.parse(
      await servicio("contexto", { alcance: "cambio" }),
    );
    assert.equal(vigente.indice_contratos[0].vigente, esperada);
    const exacta = JSON.parse(
      await servicio("revisar_contrato", {
        ...identidad(vigente),
        contrato_id: "sesion-portable",
        revision: esperada,
      }),
    );
    assert.ok(exacta.aprobada);
    const acuerdo = JSON.parse(exacta.texto);
    assert.equal(
      acuerdo.acuerdo.salidas[1].resultado,
      esperada === 1
        ? acuerdoSesion.salidas[1].resultado
        : "Ofrecer volver a compartir con un clic",
    );
    const antesDeInspeccionar = await readFile(ruta);
    await abierta.pagina.locator("#inspeccionar").click();
    await abierta.pagina.getByRole("button", {name:"Ver flujo de Guardar", exact:true}).click();
    await abierta.pagina.locator('[data-paso="confirmar"].resaltado').waitFor();
    assert.deepEqual(await readFile(ruta), antesDeInspeccionar);
    await abierta.cerrar();
  };
  await comprobar(archivo, 1);
  await comprobar(afuera, 2);
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

test("C-026 · el acuerdo se puede recuperar y volver a vincular cuando se borra la flecha de origen", async (t) => {
  const dir = await carpetaSuelta(t),
    archivo = join(dir, "acciones.filum");
  const pasos = [paso, { ...paso, id: "publicar", nombre: "Publicar", x: 500 }];
  const conexion = {
    id: "siguiente",
    desde: "guardar",
    hasta: "publicar",
    etiqueta: "Continuar",
  };
  await writeFile(
    archivo,
    JSON.stringify({ id: "hilo", formato: 2, pasos, conexiones: [conexion] }),
  );
  const { pagina: p, url } = await abrir(t, archivo, "/"),
    call = await cliente(url);
  const flecha = p.getByRole("button", {
    name: "Conexión Continuar",
    exact: true,
  });
  await flecha.click();
  const inicio = await seleccionado(call, "siguiente");
  assert.equal(inicio.origen.tipo, "conexion");
  await call("proponer_contrato", {
    ...identidad(inicio),
    operacion: "trazado",
    contenido: {
      cambio: "Revisar antes de publicar",
      fase: "Notas",
      etapa: "Publicar",
      criterios: ["Muestra la revisión antes de publicar."],
    },
  });
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  await p.getByRole("button", { name: "Aprobar r1" }).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  await flecha.focus();
  await p.keyboard.press("Backspace");
  await flecha.waitFor({ state: "detached" });
  await p.getByText("Otros contratos del documento (1)").click();
  const ficha = p.getByRole("article");
  await ficha.getByRole("button", { name: "Ir al origen" }).click();
  await p.getByText(/El origen ya no aparece en el dibujo/).waitFor();
  await p.locator('[data-paso="publicar"]').click();
  await seleccionado(call, "publicar");
  const otros = p.getByText("Otros contratos del documento (1)");
  if (!(await ficha.isVisible())) await otros.click();
  await ficha.getByText("Administrar contrato").click();
  await ficha
    .getByRole("button", { name: "Usar esta selección como origen" })
    .click();
  await ficha.getByText("Borrador · r2").waitFor();
  await guardar(p);
  const r = JSON.parse(await readFile(archivo)).contratos[0].revisiones;
  assert.equal(r[0].origenes[0].elemento, "siguiente");
  assert.equal(r[0].sello.length, 64);
  assert.equal(r[1].origenes[0].elemento, "publicar");
  assert.equal(r[1].sello, undefined);
});

test("C-026 · abrir v1 a v4 y rechazar dos escrituras sobre la misma base fuera de Git", async (t) => {
  const dir = await carpetaSuelta(t);
  const viejos = [];
  for (const formato of [1, 2, 3, 4]) {
    const nombre = "v" + formato + ".filum",
      bytes =
        JSON.stringify({
          formato,
          id: "anterior",
          pasos: [paso],
          conexiones: [],
        }) + "\n";
    await writeFile(join(dir, nombre), bytes);
    viejos.push({ nombre, bytes });
  }
  const uno = await abrir(t, dir, "/"),
    dos = await abrir(t, dir, "/");
  for (const [i, { nombre, bytes }] of viejos.entries()) {
    const p = uno.pagina;
    if (i > 0) await p.locator("#menuArchivos").click();
    await p.getByRole("button", { name: nombre, exact: true }).click();
    await p.getByText("Pizarra MCP · " + nombre).waitFor();
    assert.equal(await readFile(join(dir, nombre), "utf8"), bytes);
  }
  const { nombre, bytes } = viejos[0];
  const escribir = (url, regla) =>
    fetch(url + "/api/documentos/guardar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre,
        rama: "Archivo local",
        base: bytes,
        documento: { ...JSON.parse(bytes), pasos: [{ ...paso, regla }] },
      }),
    });
  const res = await Promise.all([
    escribir(uno.url, "Primera edición"),
    escribir(dos.url, "Segunda edición"),
  ]);
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 409]);
  const escrito = await res.find((r) => r.ok).json();
  assert.equal(await readFile(join(dir, nombre), "utf8"), escrito.base);
  for (const v of viejos.slice(1))
    assert.equal(await readFile(join(dir, v.nombre), "utf8"), v.bytes);
});
