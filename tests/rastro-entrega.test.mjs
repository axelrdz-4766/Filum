// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import test from "node:test";
import { prueba, taller } from "./entrega-ayudas.mjs";
import { abrir } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { identidad, seleccionado } from "./contratos-ayudas.mjs";

test("El contexto elige por acción e intento, conserva una contradicción y pagina sin repetir informes", async (t) => {
  const { repo, archivo, ejecutar, guardar, cerrar } = await taller(t);
  const { recibo } = await ejecutar();
  await guardar();
  await cerrar();
  const fuente = JSON.parse(await readFile(archivo, "utf8"));
  const otra = { ...fuente.pasos[0], x: 510, id: "otra" };
  for (const n of [1, 10, 100]) {
    const d = structuredClone(fuente);
    d.pasos.push(otra);
    const ids = Array.from({ length: n }, () => crypto.randomUUID());
    const elegido = ids[Math.floor(n / 2)];
    d.ejecuciones = ids
      .map((id, i) => {
        const r = structuredClone(recibo);
        r.intento = id;
        r.captura.cuando_ms += i;
        if (i) r.captura.anterior = ids[i - 1];
        if (n === 100 && i === 0) {
          r.criterios[0].estado = "pendiente";
          r.estado = "pruebas_pendientes";
        }
        if (n > 1 && i === n - 1) {
          r.criterios[0].estado = "falló";
          r.estado = "pruebas_fallidas";
          r.criterios[0].detalle = "AVISO_EXCLUSIVO_DEL_FALLO";
        }
        return r;
      })
      .reverse();
    const nuevo = join(repo, n + ".filum");
    await writeFile(nuevo, JSON.stringify(d));
    const s = await abrir(t, nuevo, "/"),
      call = await cliente(s.url);
    await s.pagina.locator("[data-paso=guardar]").click();
    await seleccionado(call, "guardar");
    const q = { alcance: "cambio", intento: elegido };
    const texto = await call("contexto", q),
      ctx = JSON.parse(texto);
    assert.equal(ctx.ejecuciones.length, 1);
    assert.equal(ctx.ejecuciones[0].intento, elegido);
    assert.equal(ctx.historial.total, n);
    if (n === 100)
      assert.equal(ctx.historial.ejemplo_pendiente.intento, ids[0]);
    assert.equal(ctx.historial.contradicciones, n > 1 ? 1 : 0);
    assert.equal(ctx.historial.posteriores, n - 1 - Math.floor(n / 2));
    assert.ok(!texto.includes("AVISO_EXCLUSIVO_DEL_FALLO"));
    assert.deepEqual(ctx.fallos, []);
    const todo = JSON.parse(await call("contexto", { alcance: "cambio" }));
    assert.equal(todo.ejecuciones[0].intento, ids.at(-1));
    if (n > 1) {
      assert.equal(todo.fallos[0].observado, "AVISO_EXCLUSIVO_DEL_FALLO");
      assert.equal(todo.fallos[0].intento, ids.at(-1));
    }
    let pagina = ctx.historial;
    const lista = [];
    while (pagina) {
      lista.push(...pagina.intentos.map((r) => r.intento));
      if (pagina.siguiente == null) break;
      assert.ok(pagina.siguiente > pagina.desde);
      pagina = JSON.parse(
        await call("contexto", { ...q, desde: pagina.siguiente }),
      ).historial;
    }
    assert.equal(lista.length, n);
    assert.deepEqual(new Set(lista), new Set(ids));
    const reconstruida = { ...ctx, ejecuciones: d.ejecuciones };
    delete reconstruida.historial;
    const total = Buffer.byteLength(JSON.stringify(reconstruida));
    const bytes = Buffer.byteLength(texto);
    t.diagnostic(JSON.stringify({ n, total, bytes }));
    if (n === 100) assert.ok(bytes * 10 < total);
    const p = JSON.parse(
      await call("revisar_entrega", {
        documento_id: ctx.documento_id,
        sesion: ctx.sesion,
        intento: elegido,
      }),
    );
    assert.equal(p.historial.contradicciones, n > 1 ? 1 : 0);
    if (n > 1) {
      assert.equal(p.historial.ejemplo_contradiccion.intento, ids.at(-1));
      assert.equal(p.historial.ejemplo_contradiccion.criterio, "K1");
      assert.notEqual(p.destinos.carpeta.balance, "coincide");
    }
    await s.pagina.locator("[data-paso=otra]").click();
    const otro = await seleccionado(call, "otra");
    assert.deepEqual(otro.ejecuciones, []);
    await assert.rejects(call("contexto", q));
    const historia = JSON.parse(
      await call("contexto", { alcance: "historial", intento: elegido }),
    );
    assert.equal(historia.ejecuciones[0].intento, elegido);
    await s.cerrar();
  }
});
test("La ficha sigue el sello de la revisión anterior y sus excepciones mientras otra ocupa su lugar", async (t) => {
  const { p, call, ejecutar, post, guardar } = await taller(t, {
    contenido: {
      salidas: [{ etiqueta: "Sin nombre", resultado: "Decir hola" }],
    },
  });
  const { req, recibo } = await ejecutar();
  await guardar();
  const r = await post("revisar", req);
  assert.equal(r.acuerdo.motivo, "Dar la bienvenida");
  assert.equal(r.acuerdo.origenes[0].elemento, "guardar");
  assert.equal(r.acuerdo.salidas[0].etiqueta, "Sin nombre");
  assert.ok(r.parches.primero && r.parches.aplicado);
  assert.equal(r.destinos.carpeta.balance, "coincide");
  assert.equal(r.destinos.commit.balance, "revisar");
  const ctx = await seleccionado(call, "guardar");
  await call("proponer_contrato", {
    ...identidad(ctx),
    operacion: "otra",
    contrato_id: "prueba",
    contenido: {
      cambio: "Decir buenos días",
      conservar: "Responder",
      criterios: ["Responde de mañana."],
      fase: "Saludo",
      etapa: "Nuevo saludo",
    },
  });
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  await p.getByRole("button", { name: "Aprobar r2" }).click();
  await p.getByText("Aprobado · por implementar · r2").waitFor();
  await guardar();
  const antes = await post("revisar", req);
  assert.equal(antes.sello, recibo.sello);
  assert.equal(antes.acuerdo.vigente, 2);
  assert.equal(antes.acuerdo.cambio, "Decir hola al abrir");
  assert.equal(antes.destinos.carpeta.balance, "historico");
  assert.equal(antes.criterios[0].estado, "pasó");
  assert.equal(antes.destinos.carpeta.estado, "coincide");
  assert.equal(antes.aceptacion_humana, "pendiente");
});
test("Una prueba omitida o un informe alterado no acreditan la entrega", async (t) => {
  const { repo, post, ejecutar } = await taller(t, {
    contenido: {
      criterios: [
        "Dice hola",
        "Conserva la respuesta",
        "La tercera queda pendiente",
      ],
    },
    procedimientos: { K1: prueba, K2: ["node", "--definitivamente-invalido"] },
  });
  const { req } = await ejecutar();
  const revisar = () => post("revisar", req);
  const r = await revisar();
  assert.deepEqual(
    r.destinos.carpeta.cobertura.map((k) => k.estado),
    ["coincide", "fallo_registrado", "sin_prueba"],
  );
  assert.equal(r.destinos.carpeta.balance, "revisar");
  const { ruta } = await post("exportar", req);
  await writeFile(join(repo, ruta, "K1.log"), "alteración");
  const despues = await revisar();
  assert.equal(despues.exportacion.estado, "alterada");
  assert.equal(despues.destinos.carpeta.balance, "revisar");
  assert.equal(despues.criterios[0].estado, "pasó");
});
test("Archivos imprevistos, criterios sin su registro y un intento incompatible permanecen visibles", async (t) => {
  const { q, repo, post, ejecutar, guardar, archivo, cerrar } = await taller(
    t,
    {
      contenido: {
        impacto: [
          {
            ruta: "saludo.js",
            uso: "modificar",
            razon: "Actualizar el idioma",
          },
          { ruta: "otro.js", uso: "modificar", razon: "Mantener el saludo" },
        ],
      },
      configurar: async (dir) => {
        await writeFile(join(dir, "otro.js"), "const x = 1;\n");
        await writeFile(join(dir, "adicional.js"), "const y = 1;\n");
      },
    },
  );
  await post("alcance", {
    solicitud: q,
    lectura: [],
    escritura: ["adicional.js"],
  });
  const { req } = await ejecutar([
    { ruta: "saludo.js", antes: "anterior", despues: "hola" },
    { ruta: "adicional.js", antes: "1", despues: "2" },
  ]);
  const r = await post("revisar", req);
  assert.deepEqual(r.parches.adicionales, ["adicional.js"]);
  assert.deepEqual(r.parches.sin_cambio, ["otro.js"]);
  assert.ok(r.avisos.includes("cambio_adicional"));
  assert.equal(r.destinos.carpeta.balance, "revisar");
  await guardar();
  await cerrar();
  const d = JSON.parse(await readFile(archivo));
  delete d.ejecuciones[0].artefactos["K1.log"];
  const copia = join(repo, "sin-registro.filum");
  await writeFile(copia, JSON.stringify(d));
  const s = await abrir(t, copia, "/"),
    call = await cliente(s.url);
  await s.pagina.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(call, "guardar");
  const otro = JSON.parse(
    await call("revisar_entrega", { ...req, sesion: ctx.sesion }),
  );
  assert.ok(otro.avisos.includes("falta_registro"));
  assert.equal(otro.destinos.carpeta.cobertura[0].estado, "sin_prueba");
});
