// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Las respuestas están programadas. Codex y las herramientas son los binarios
// reales. Los identificadores de acciones y de intento cambian en cada prueba.
import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { simulador, proceso } from "./codex-banco.mjs";
import { dosSalas } from "./salas-ayudas.mjs";
import { git, abrir } from "./ayudas.mjs";
import { instalar, laboratorio, boton } from "./canal-proyecto.mjs";
import { prueba, taller, saludo } from "./entrega-ayudas.mjs";

const usar = (name, args) => ({
  namespace: "mcp__filum_proyecto",
  name,
  arguments: JSON.stringify(args),
});
function salida(m) {
  assert.equal(m.type, "function_call_output");
  const s = typeof m.output === "string" ? m.output : m.output.at(-1).text;
  try {
    return JSON.parse(s);
  } catch {
    assert.fail(s.slice(0, 450));
  }
}
const orientar = () => usar("contexto", { alcance: "orientacion" });

test(
  "C-115 · el chat del proyecto señala, prepara, espera y devuelve evidencia de la sala correcta",
  { timeout: 65000 },
  async (t) => {
    const { repo, env, config } = await laboratorio(t),
      d = await simulador(t);
    const { archivo, sur, norte } = await dosSalas(repo);
    const destino = join(repo, "Norte.js"),
      vecino = join(repo, "Sur.js");
    const intacto = await readFile(vecino, "utf8"),
      antes = await readFile(destino, "utf8");
    const resultado = "Sin asientos";
    await writeFile(
      join(repo, "prueba.cjs"),
      "require('node:test')('sin cupo',()=>{const sala=require('./Norte.js'); const assert=require('node:assert/strict');assert.equal(sala(0),'Sin asientos');assert.equal(sala(2),'Reserva')});\n",
    );
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "Dos taquillas");
    await writeFile(
      config,
      [
        'model="mock"',
        'model_provider="ensayo"',
        "[model_providers.ensayo]",
        'name="Ensayo"',
        'base_url="' + d.base + '/v1"',
        'wire_api="responses"',
        "requires_openai_auth=false",
        "[mcp_servers.pantalla]",
        'url="' + d.base + '/mcp"',
        "[projects." + JSON.stringify(repo) + "]",
        'trust_level="trusted"',
        "",
      ].join("\n"),
    );
    const { pagina: p, url } = await abrir(t, archivo, "/", {}, env);
    p.setDefaultTimeout(8500);
    await p.getByText(/Pizarra MCP/).waitFor();
    await instalar(p);
    const pre = await proceso(t, dirname(config), repo);
    assert.equal(pre.hooks.length, 2);
    for (const h of pre.hooks)
      await appendFile(
        config,
        "[hooks.state." +
          JSON.stringify(h.key) +
          "]\ntrusted_hash=" +
          JSON.stringify(h.currentHash) +
          "\n",
      );
    await pre.cerrar();
    const app = await proceso(t, dirname(config), repo),
      pedir = await app.iniciar(d);
    const inicio = performance.now();
    let v, consulta;
    await pedir(
      "Muéstrame Sin lugares de Sala Norte",
      orientar,
      (m) => {
        v = salida(m);
        consulta = {
          documento_id: v.documento_id,
          version: v.version,
          consulta: "Sin lugares",
        };
        return usar("buscar_en_mapa", { ...consulta, compacto: true });
      },
      (m) => {
        const lista = salida(m).resultados;
        assert.equal(lista.length, 2);
        const sala = lista.find((r) => r.accion_nombre.endsWith("Norte"));
        return usar("mostrar_flujo", {
          ...consulta,
          accion_id: sala.accion_id,
          relaciones: [sala.relacion_id],
        });
      },
      (m) => assert.equal(salida(m).paso_id, norte.negativa.hasta),
    );
    await p
      .locator(
        '[data-conexion="mapa:relacion:' + norte.negativa.id + '"].resaltado',
      )
      .waitFor();
    t.diagnostic(
      "Hasta resaltar la salida en la pizarra: " +
        Math.round(performance.now() - inicio) +
        " ms",
    );
    let retomar, args;
    const peticion = "Cuando no hay asientos, muestra Sin asientos";
    await pedir(
      "Repara esto. " + peticion,
      () => usar("contexto", { alcance: "cambio", peticion }),
      (m) => {
        const ctx = salida(m);
        assert.equal(ctx.sesion, v.sesion);
        assert.equal(ctx.origen.elemento, norte.negativa.hasta);
        const propuesta = ctx.guia_chat.argumentos;
        propuesta.contenido.impacto.find((i) => i.ruta === "Norte.js").uso =
          "modificar";
        propuesta.contenido.conservar = "La Sala Sur y las reservas con cupo";
        propuesta.contenido.criterios = [
          "Cero asientos muestra Sin asientos y con cupo se conserva Reserva",
        ];
        return usar("proponer_contrato", propuesta);
      },
      (m) => {
        retomar = salida(m).retomar;
        assert.ok(retomar.huella);
      },
    );
    await boton(p, "Revisar para aprobar").click();
    await boton(p, "Aprobar r1").waitFor();
    const retoma = () => usar("contexto", { alcance: "cambio", retomar });
    await pedir("Dale", retoma, (m) =>
      assert.equal(salida(m).guia_chat.paso, "esperar_aprobacion"),
    );
    assert.equal(await readFile(destino, "utf8"), antes);
    await boton(p, "Aprobar r1").click();
    await p.getByText("Aprobado · por implementar · r1").waitFor();
    const solicitud = {
      contrato_id: retomar.contrato_id,
      revision: 1,
      documento_id: v.documento_id,
      rama: "main",
      sesion: v.sesion,
    };
    const r = await p.request.post(url + "/api/ejecuciones/procedimientos", {
      data: { ...solicitud, procedimientos: { K1: prueba } },
    });
    assert.equal(r.status(), 200, await r.text());
    let intento, parche, primero;
    await pedir(
      "Dale",
      retoma,
      (m) => {
        const g = salida(m).guia_chat;
        assert.equal(g.paso, "consultar_ejecucion");
        args = g.argumentos;
        return usar("consultar_ejecucion", args);
      },
      (m) => {
        assert.equal(salida(m).intento, null);
        return usar("iniciar_ejecucion", args);
      },
      (m) => {
        const { intento: i, encargo } = salida(m);
        intento = i.id;
        assert.ok(encargo.guia);
        assert.deepEqual(encargo.permisos.escritura, ["Norte.js"]);
        return usar("leer_fuente_intento", {
          solicitud: args,
          intento,
          lectura: {
            ruta: "Norte.js",
            sha256: encargo.fuentes["Norte.js"],
            desde: 1,
            hasta: 1,
          },
        });
      },
      (m) => {
        const texto = JSON.stringify(salida(m));
        assert.ok(texto.includes(norte.codigo));
        assert.ok(!texto.includes(sur.codigo));
        const anterior = texto.match(/'([a-f0-9]{8})'/)[1];
        parche = {
          ...args,
          intento,
          cambios: [{ ruta: "Norte.js", antes: anterior, despues: resultado }],
        };
        return usar("entregar_parche", parche);
      },
      (m) => {
        primero = salida(m).primer_envio;
        assert.ok(primero);
        return usar("entregar_parche", parche);
      },
      (m) => assert.equal(salida(m).primer_envio, primero),
    );
    assert.equal(
      await readFile(destino, "utf8"),
      antes.replace(norte.codigo, resultado),
    );
    assert.equal(await readFile(vecino, "utf8"), intacto);
    let informe;
    await pedir(
      "¿Qué cambió?",
      retoma,
      (m) => usar("consultar_ejecucion", salida(m).guia_chat.argumentos),
      (m) => {
        const { recibo } = salida(m);
        assert.equal(recibo.intento, intento);
        assert.equal(recibo.criterios[0].estado, "pasó");
        return usar("revisar_entrega", {
          sesion: v.sesion,
          documento_id: v.documento_id,
          intento,
        });
      },
      (m) => {
        informe = salida(m);
      },
    );
    assert.equal(informe.destinos.carpeta.estado, "coincide");
    assert.equal(informe.resultado_visible.verificacion, "pasó");
    assert.equal(informe.resultado_visible.recorrido.estado, "pendiente");
    assert.deepEqual(informe.resultado_visible.archivos, ["Norte.js"]);
    assert.equal(d.aperturas, 0);
    assert.equal(git(repo, "diff", "--name-only"), "Norte.js");
    t.diagnostic(
      JSON.stringify({
        herramientas: app.resultados.map((r) => r.herramienta),
        intento,
        primero,
        resultado: informe.resultado_visible,
      }),
    );
    await app.cerrar();
  },
);
test("C-115 · fallo, reintento y edición posterior no cambian el primer resultado", async (t) => {
  const s = await taller(t);
  const primero = await s.ejecutar([{ ...saludo, despues: "holaa" }]);
  assert.equal(primero.recibo.criterios[0].estado, "falló");
  const segundo = await s.ejecutar(
    [{ ...saludo, antes: "holaa" }],
    primero.recibo.intento,
  );
  assert.notEqual(segundo.recibo.intento, primero.recibo.intento);
  assert.equal(segundo.recibo.criterios[0].estado, "pasó");
  const revisar = async (info) =>
    JSON.parse(await s.call("revisar_entrega", info.req));
  const uno = await revisar(primero),
    dos = await revisar(segundo);
  assert.equal(uno.resultado_visible.verificacion, "falló");
  assert.equal(uno.resultado_visible.copia, "difiere");
  assert.equal(dos.resultado_visible.verificacion, "pasó");
  assert.equal(dos.resultado_visible.copia, "coincide");
  await writeFile(join(s.repo, "saludo.js"), "module.exports = 'externo';\n");
  const externo = await revisar(segundo);
  assert.equal(externo.resultado_visible.copia, "difiere");
  assert.equal(externo.resultado_visible.verificacion, "pasó");
  assert.equal((await revisar(primero)).parches.primero, uno.parches.primero);
  t.diagnostic(
    JSON.stringify({
      fallo: uno.resultado_visible,
      segundo: dos.resultado_visible,
      posterior: externo.resultado_visible,
    }),
  );
});
