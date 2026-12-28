// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";
import {
  paso,
  seleccionado,
  guardar,
  identidad,
  conMapa,
  acuerdoSesion,
} from "./contratos-ayudas.mjs";

test("C-024 · desde el MCP y la ficha se corrige un borrador y se recupera en su archivo", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "uno.filum"),
    vecino = join(repo, "dos.filum");
  const nuevo = (id) =>
    JSON.stringify({ formato: 1, id, pasos: [paso], conexiones: [] });
  await writeFile(archivo, nuevo("uno"));
  await writeFile(vecino, nuevo("dos"));
  const s = await abrir(t, archivo, "/"),
    p = s.pagina;
  await p
    .getByRole("button", { name: "Guardar", exact: true })
    .filter({ visible: true })
    .last()
    .waitFor();
  await p.locator('[data-paso="guardar"]').click();
  const call = await cliente(s.url),
    q = await seleccionado(call, "guardar");
  assert.equal(q.origen.hoy, "Guardar la nota");
  const req = {
    ...identidad(q),
    operacion: "aviso-1",
    contenido: {
      cambio: "Mostrar dónde quedó la nota",
      preguntas: ["¿Mostrar el nombre del archivo?"],
    },
  };
  assert.equal(
    JSON.parse(await call("proponer_contrato", req)).contrato_id,
    "aviso-1",
  );
  await p.getByRole("heading", { name: req.contenido.cambio }).waitFor();
  const repetida = JSON.parse(await call("proponer_contrato", req));
  assert.equal(repetida.contrato_id, "aviso-1");
  await p.getByRole("button", { name: "Editar borrador" }).click();
  await p
    .getByLabel("Qué cambia")
    .fill("Mostrar el nombre del .filum guardado");
  await p.getByLabel("Cómo lo comprobaremos").fill("Se ve nota.filum");
  await p.getByText("Alcance y preguntas", { exact: true }).click();
  await p.getByLabel("Preguntas abiertas").fill("¿Importa el nombre?");
  await p.getByLabel("Preguntas abiertas").fill(" \n");
  const pendiente = Promise.withResolvers();
  const liberar = Promise.withResolvers();
  await p.route("**/api/propuesta?*", async ruta => {
    const r = await ruta.fetch();
    if ((await r.json())?.contrato?.id === "aviso-1") {
      pendiente.resolve();
      await liberar.promise;
    }
    await ruta.fulfill({ response: r });
  });
  const revisar = p.getByRole("button", { name: "Revisar para aprobar" });
  const limite = setTimeout(() => pendiente.reject(new Error("No llegó la edición")), 10000);
  try {
    await p.getByRole("button", { name: "Actualizar borrador" }).click();
    await pendiente.promise;
    assert.equal(await revisar.isVisible(), false, "No revisar el borrador anterior mientras llega el cambio");
  } finally {
    clearTimeout(limite);
    liberar.resolve();
  }
  await revisar.click();
  await p.getByRole("button", { name: "Cerrar revisión" }).click();
  // Una segunda consulta puede estar esperando su respuesta al cerrar la revisión.
  await p.unrouteAll({ behavior: "wait" });
  await p
    .getByRole("heading", { name: "Mostrar el nombre del .filum guardado" })
    .waitFor();
  assert.equal(await p.getByText("Falta decidir", { exact: true }).count(), 0);
  await guardar(p);
  await p.locator("#menuArchivos").click();
  await p.getByRole("button", { name: "dos.filum" }).click();
  await p.locator('[data-paso="guardar"]').click();
  const otro = await seleccionado(call, "guardar");
  assert.equal(otro.documento_id, "dos");
  assert.deepEqual(otro.contratos, []);
  await assert.rejects(call("proponer_contrato", req), /Otra vista/);
  await s.cerrar();
  const reabierto = await abrir(t, archivo, "/");
  await reabierto.pagina.locator('[data-paso="guardar"]').click();
  const limpio = await seleccionado(await cliente(reabierto.url), "guardar");
  assert.equal(limpio.contratos.length, 1);
  assert.equal(limpio.contratos[0].peticion, req.contenido.cambio);
  assert.deepEqual(limpio.contratos[0].revisiones[0].contenido.preguntas, []);
  assert.deepEqual(limpio.contratos[0].revisiones[0].contenido.criterios, [
    "Se ve nota.filum",
  ]);
  assert.equal(await readFile(vecino, "utf8"), nuevo("dos"));
});

test("C-024 · proponer en un paso mapeado conserva las fuentes y los destinos observados", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "prueba.filum");
  await writeFile(archivo, mapaHistorico());
  const s = await abrir(t, archivo, "/"),
    p = s.pagina,
    call = await cliente(s.url);
  await p
    .getByText("Pizarra MCP · prueba.filum", { exact: true })
    .waitFor();
  const inicial = JSON.parse(await call("contexto"));
  await call("mostrar_flujo", {
    documento_id: inicial.documento.id,
    version: inicial.version,
    consulta: "¿Hay una sesión compartida vigente?",
    accion_id: "consultar-dibujo-compartido",
    paso_id: "vigencia-sesion",
  });
  const q = await seleccionado(call, "vigencia-sesion");
  assert.ok(q.origen.fuentes.some((f) => f.ruta === "src/codex.rs"));
  assert.ok(
    q.origen.salidas.some(
      (s) => s.resultado === "Pedir que se abra un archivo",
    ),
  );
  await p.getByRole("button", { name: "Proponer cambio" }).click();
  await p.getByLabel("Qué cambia").fill("Explicar la caducidad de la sesión");
  await p.getByRole("button", { name: "Crear borrador" }).click();
  await p
    .getByRole("heading", { name: "Explicar la caducidad de la sesión" })
    .waitFor();
  await guardar(p);
  const d = JSON.parse(await readFile(archivo));
  assert.equal(d.formato, 7);
  assert.deepEqual(d.contratos[0].procedencias[1], { rama:d.mapa.origen.rama, commit:d.mapa.origen.commit });
  assert.equal(
    d.contratos[0].revisiones[0].origenes[0].nivel,
    "interior:consultar-dibujo-compartido",
  );
});

test("C-025 · comparar una salida y aprobar el texto visto, manteniendo r1 con un segundo borrador", async (t) => {
  const { p, call, mostrar, archivo, url } = await conMapa(t);
  const q = await mostrar(
    "consultar-dibujo-compartido",
    "vigencia-sesion",
    "¿Hay una sesión compartida vigente?",
  );
  await call("proponer_contrato", {
    ...identidad(q),
    operacion: "caducidad",
    contenido: acuerdoSesion,
  });
  const ficha = p.getByRole("article", { name: /Contrato · Explicar cómo/ });
  await ficha.waitFor();
  const escenario = p.locator(".papel"),
    scroll = escenario.locator(".scroll");
  const encuadre = () => scroll.evaluate((z) => [z.scrollLeft, z.scrollTop]);
  const antes = await encuadre();
  const comparar = ficha.getByRole("group", {
    name: "Comparar en el pizarrón",
  });
  await comparar.getByRole("button", { name: "Propuesta" }).focus();
  await p.keyboard.press("Enter");
  await escenario
    .getByRole("button", { name: "Conexión Sesión caducada", exact: true })
    .waitFor();
  assert.deepEqual(await encuadre(), antes);
  await comparar.getByRole("button", { name: "Hoy", exact: true }).click();
  assert.equal(
    await escenario
      .getByRole("button", { name: "Conexión Sesión caducada", exact: true })
      .count(),
    0,
  );
  assert.deepEqual(await encuadre(), antes);
  const estado = await seleccionado(call, "vigencia-sesion");
  const req = { ...identidad(estado), contrato_id: "caducidad", revision: 1 };
  const viaTablero = JSON.parse(
    await call("revisar_contrato", { ...req, solicitar_aprobacion: true }),
  );
  assert.equal(viaTablero.estado, "revision_en_el_pizarron");
  const revision = ficha.getByRole("region", { name: "Revisar r1" });
  await revision.waitFor();
  const original = JSON.parse(await call("revisar_contrato", req));
  const { createHash } = await import("node:crypto");
  assert.equal(
    createHash("sha256").update(original.texto).digest("hex"),
    original.sha256,
  );
  await call("proponer_contrato", {
    ...identidad(estado),
    operacion: "corregir",
    contrato_id: "caducidad",
    contenido: { ...acuerdoSesion, cambio: "Explicar la caducidad al volver" },
  });
  await ficha
    .getByRole("heading", { name: "Explicar la caducidad al volver" })
    .waitFor();
  await revision.getByRole("button", { name: "Aprobar r1" }).click();
  await revision
    .getByRole("alert")
    .filter({ hasText: /cambió/ })
    .waitFor();
  assert.equal(
    JSON.parse(await call("contexto", { alcance: "cambio" })).contratos[0]
      .revisiones[0].sello,
    undefined,
  );
  await ficha.getByRole("button", { name: "Revisar para aprobar" }).click();
  await revision.getByRole("button", { name: "Aprobar r1" }).click();
  await ficha.getByText("Aprobado · por implementar · r1").waitFor();
  await ficha.getByText("Acuerdo pendiente de guardar").waitFor();
  const actual = await seleccionado(call, "vigencia-sesion");
  await call("proponer_contrato", {
    ...identidad(actual),
    contrato_id: "caducidad",
    operacion: "otro-acuerdo",
    contenido: {
      ...acuerdoSesion,
      cambio: "Explicar la caducidad en una frase",
    },
  });
  await ficha
    .getByRole("heading", { name: "Explicar la caducidad en una frase" })
    .waitFor();
  await guardar(p);
  const texto = await readFile(archivo, "utf8"),
    sellado = JSON.parse(texto).contratos[0].revisiones[0].sello;
  assert.notEqual(sellado, original.sha256);
  assert.equal(JSON.parse(texto).contratos[0].revisiones[1].sello, undefined);
  await p.reload();
  await p.getByText("Pizarra MCP · filum-prueba.filum").waitFor();
  await mostrar(
    "consultar-dibujo-compartido",
    "vigencia-sesion",
    "¿Hay una sesión compartida vigente?",
  );
  const limpio = await seleccionado(await cliente(url), "vigencia-sesion");
  assert.equal(limpio.vigentes.caducidad, 1);
  assert.equal(
    limpio.contratos[0].revisiones[1].contenido.cambio,
    "Explicar la caducidad en una frase",
  );
});

test("C-025 · el aviso manual se revisa como texto y el cliente interactivo puede declinar o aprobar", async (t) => {
  const { p, mostrar, call, url } = await conMapa(t);
  const q = await mostrar(
    "avance",
    "mismo-mapa",
    "Conservar el dibujo sin pedir que se guarde",
  );
  const req = {
    ...identidad(q),
    operacion: "notificar",
    contenido: {
      cambio: "Al pulsar Actualizar mapa mostrar El mapa ya está al día",
      conservar: "El sondeo de fondo queda en silencio",
      fase: "Entender el mapa",
      etapa: "Confirmar el clic",
      criterios: [
        "El clic que termina con un mapa equivalente muestra el aviso una vez.",
      ],
    },
  };
  await call("proponer_contrato", req);
  const ficha = p.getByRole("article", { name: /Contrato · Al pulsar/ });
  await ficha.waitFor();
  assert.equal(
    await ficha.getByRole("group", { name: "Comparar en el pizarrón" }).count(),
    0,
  );
  await ficha
    .getByText("El sondeo de fondo queda en silencio", { exact: false })
    .waitFor();
  let aceptar = false,
    consultas = 0;
  const interactivo = await cliente(url, async (formulario) => {
    consultas++;
    assert.ok(formulario.message.includes("El mapa ya está al día"));
    assert.ok(
      formulario.message.includes("El sondeo de fondo queda en silencio"),
    );
    return aceptar
      ? { action: "accept", content: { aprobar: true } }
      : { action: "decline" };
  });
  const actual = await seleccionado(interactivo, "mismo-mapa");
  const revision = {
    ...identidad(actual),
    contrato_id: "notificar",
    revision: 1,
    solicitar_aprobacion: true,
  };
  assert.equal(
    JSON.parse(await interactivo("revisar_contrato", revision)).estado,
    "borrador_conservado",
  );
  assert.deepEqual(
    (await seleccionado(interactivo, "mismo-mapa")).vigentes,
    {},
  );
  aceptar = true;
  assert.equal(
    JSON.parse(await interactivo("revisar_contrato", revision)).estado,
    "aprobacion_en_entrega",
  );
  await ficha.getByText("Aprobado · por implementar · r1").waitFor();
  assert.equal(consultas, 2);
});

test("C-025 · la confirmación MCP por rondas se vincula al texto que se presentó", async (t) => {
  const { mostrar, call, p, url } = await conMapa(t);
  const q = await mostrar(
    "consultar-dibujo-compartido",
    "vigencia-sesion",
    "¿Hay una sesión compartida vigente?",
  );
  await call("proponer_contrato", {
    ...identidad(q),
    operacion: "rondas",
    contenido: acuerdoSesion,
  });
  await p.getByRole("heading", { name: acuerdoSesion.cambio }).waitFor();
  const vista = await seleccionado(call, "vigencia-sesion");
  const args = {
    ...identidad(vista),
    contrato_id: "rondas",
    revision: 1,
    solicitar_aprobacion: true,
  };
  const bearer=crypto.randomUUID();
  async function ronda(extra, name="revisar_contrato") {
    const version = "2026-07-28";
    const r = await fetch(url + "/mcp", {
      method: "POST",
      headers: {
        Authorization:"Bearer "+bearer,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": version,
        "Mcp-Method": "tools/call",
        "Mcp-Name": name,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name,
          arguments: name==="capacidades"?{}:args,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": {
              name: "lector-prueba",
              version: "1",
            },
            "io.modelcontextprotocol/clientCapabilities": {
              elicitation: { form: {} },
            },
          },
          ...extra,
        },
      }),
    });
    const texto = await r.text();
    assert.ok(r.ok, texto);
    const paquete = JSON.parse(
      texto.startsWith("{")
        ? texto
        : texto
            .split("\n")
            .find((l) => l.startsWith("data: {"))
            .slice(6),
    );
    assert.ok(!paquete.error, JSON.stringify(paquete.error));
    return paquete.result;
  }
  const permiso=JSON.parse((await ronda({},"capacidades")).content[0].text);
  const aceptar=await fetch(url+"/api/conexion/clientes",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:permiso.id,permiso:"trabajar",dialogos:true})});
  assert.ok(aceptar.ok,await aceptar.text());
  const primera = await ronda({});
  assert.equal(primera.resultType, "input_required");
  assert.ok(
    primera.inputRequests.decision.params.message.includes(
      acuerdoSesion.cambio,
    ),
  );
  const respuesta = {
    inputResponses: {
      decision: { action: "accept", content: { aprobar: true } },
    },
  };
  await assert.rejects(
    ronda({ ...respuesta, requestState: "revision-distinta" }),
    /confirmación/,
  );
  const ultima = await ronda({
    ...respuesta,
    requestState: primera.requestState,
  });
  assert.equal(
    JSON.parse(ultima.content[0].text).estado,
    "aprobacion_en_entrega",
  );
  await p.getByText("Aprobado · por implementar · r1").waitFor();
});

test("Ubicar · elegir a mano la salida de una acción interior y revisar ese vínculo antes de aprobar", async (t) => {
  const { p, mostrar, call, archivo } = await conMapa(t);
  const ctx = await mostrar(
    "consultar-dibujo-compartido",
    "vigencia-sesion",
    "Estado de la sesión",
  );
  const o = ctx.origen;
  const s = o.salidas.find(
    (v) => v.resultado === "Pedir que se abra un archivo",
  );
  assert.ok(s);
  await p.getByRole("button", { name: "Proponer cambio" }).click();
  await p.getByLabel("Qué cambia").fill("Explicar la falta de pizarra.");
  await p.getByText("Detalles del acuerdo", { exact: true }).click();
  await p.getByLabel("Cómo lo comprobaremos").fill("Pide abrir una pizarra.");
  await p
    .getByText("¿Qué parte comprueba cada prueba?", { exact: true })
    .click();
  const combo = p.getByLabel("Ubicación de K1");
  const idx = (await combo.locator("option").allTextContents()).findIndex((x) =>
    x.includes(s.resultado),
  );
  assert.ok(idx > 0);
  await combo.selectOption({ index: idx });
  await p.getByText("Alcance y preguntas", { exact: true }).click();
  await p.getByLabel("Fase", { exact: true }).fill("Lectura");
  await p.getByLabel("Etapa", { exact: true }).fill("Diagnóstico");
  await p.getByRole("button", { name: "Crear borrador" }).click();
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  await p
    .locator(".revision-contrato .punto-criterio")
    .filter({ hasText: s.resultado })
    .first()
    .waitFor();
  await p.getByRole("button", { name: "Aprobar r1", exact: true }).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const doc = JSON.parse(await readFile(archivo, "utf8"));
  assert.equal(doc.formato, 9);
  const u = doc.contratos[0].revisiones[0].contenido.ubicaciones.K1;
  assert.deepEqual(u, {
    nivel: o.nivel,
    elemento: o.elemento,
    salida: s.conexion,
  });
  assert.equal(u.nivel, "interior:consultar-dibujo-compartido");
  assert.deepEqual(
    (await seleccionado(call, o.elemento)).contratos[0].revisiones[0].contenido
      .ubicaciones.K1,
    u,
  );
});
