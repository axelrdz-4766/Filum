// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Prueba opcional con el app-server instalado. No necesita cuenta ni inicia una IA.
// Los dos servidores sintéticos sólo escuchan en loopback. Confirmar en un HOME de
// laboratorio sirve para emular la revisión del usuario sin tocar la instalación.
import test from "node:test";
import assert from "node:assert/strict";
import { simulador, proceso, revisar } from "./codex-banco.mjs";
import { join, dirname } from "node:path";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { paso } from "./contratos-ayudas.mjs";
import { dosSalas } from "./salas-ayudas.mjs";

const desvio = () => ({
  namespace: "mcp__pantalla",
  name: "abrir",
  arguments: "{}",
});
const filum = (name, args) => ({
  namespace: "mcp__filum",
  name,
  arguments: JSON.stringify(args),
});
function salida(m) {
  assert.equal(m.type, "function_call_output");
  const data = typeof m.output === "string" ? m.output : m.output.at(-1).text;
  try {
    return JSON.parse(data);
  } catch {
    assert.fail(data.slice(0, 350));
  }
}
async function conectar(t, archivo, peticion, seleccion) {
  const base = dirname(dirname(archivo));
  const ajustes = join(base, "Configuración de Filum");
  const {
    pagina: p,
    url,
    cerrar,
  } = await abrir(t, archivo, "/", {}, { XDG_CONFIG_HOME: ajustes });
  p.setDefaultTimeout(6000);
  if (seleccion) await p.locator("[data-paso=" + seleccion + "]").click();
  await p.getByText(/Pizarra MCP/).waitFor();
  const d = await simulador(t);
  const home = join(base, "home"),
    config = join(home, "config.toml"),
    normal = join(base, "normal");
  await Promise.all([mkdir(normal), mkdir(home)]);
  await p.locator("#estadoMcp").click();
  await p.getByText(/Nuevo chat.*carpeta aparte/).click();
  await p.getByRole("button", { name: "Preparar Codex Desktop" }).click();
  const cwd = await p.getByLabel("Carpeta de chat").inputValue();
  await p.keyboard.press("Escape");
  assert.equal(dirname(cwd), join(ajustes, "filum"));
  for (const f of ["AGENTS.md", "config.toml", "hooks.json"]) {
    const txt = await readFile("src/codex/plantillas/" + f, "utf8");
    assert.equal(
      await readFile(join(cwd, f === "AGENTS.md" ? "" : ".codex", f), "utf8"),
      txt.replace("http://127.0.0.1:4371", url),
    );
  }
  await writeFile(
    config,
    [
      'model="mock"',
      'model_provider="local_test"',
      "[model_providers.local_test]",
      'name="Simulador local"',
      'base_url="' + d.base + '/v1"',
      'wire_api="responses"',
      "requires_openai_auth=false",
      "[mcp_servers.pantalla]",
      'url="' + d.base + '/mcp"',
      ...[normal, cwd].flatMap((dir) => [
        "[projects." + JSON.stringify(dir) + "]",
        'trust_level="trusted"',
      ]),
      "",
    ].join("\n"),
  );
  const libre = await proceso(t, home, normal);
  assert.equal(libre.hooks.length, 0);
  const primero = await libre.iniciar(d);
  await primero(peticion, desvio);
  assert.equal(d.aperturas, 1, "El desvío también falló en el control");
  await libre.cerrar();
  await revisar(t, home, cwd, config);
  const app = await proceso(t, home, cwd);
  assert.deepEqual(
    app.hooks.map((h) => h.trustStatus),
    ["trusted", "trusted"],
  );
  assert.equal(
    (await app.rpc("config/read", { cwd })).config.sandbox_mode,
    "read-only",
  );
  const turno = await app.iniciar(d);
  const n = d.peticiones.length;
  const sinPermiso = await turno(peticion);
  assert.equal(sinPermiso[0]?.status, "blocked", JSON.stringify(sinPermiso));
  assert.equal(d.peticiones.length, n);
  const { clientes } = await (
    await p.request.get(url + "/api/conexion/clientes")
  ).json();
  const c = clientes.find((c) => JSON.stringify(sinPermiso).includes(c.codigo));
  assert.ok(c, "El control debe incluir el código que ve la persona");
  await p.locator("#estadoMcp").click();
  await p
    .locator("#clientesMcp article")
    .filter({ hasText: c.codigo })
    .getByRole("button", { name: "Conectar" })
    .click();
  await p.getByRole("button", { name: "Retirar acceso" }).waitFor();
  await p.keyboard.press("Escape");
  return { p, url, cerrar, app, turno, n, d, c };
}
test(
  "C-106 · Codex app-server carga la carpeta del botón y contacta con Filum antes de hablar y usar herramientas",
  { timeout: 45000 },
  async (t) => {
    const repo = await proyecto(t),
      archivo = join(repo, "cine.filum"),
      ruta = join(repo, "sala.js");
    await writeFile(
      archivo,
      JSON.stringify({
        formato: 7,
        id: "cine",
        pasos: [{ ...paso, fuente: "sala.js" }],
        conexiones: [],
      }),
    );
    await writeFile(ruta, "module.exports = 'Error'\n");
    const { p, url, cerrar, app, turno, n, d, c } = await conectar(
      t,
      archivo,
      "Repara esto",
      "guardar",
    );
    let retomar;
    const eventos = await turno(
      "Repara esto",
      desvio,
      (m) => {
        assert.match(JSON.stringify(m), /sólo con el MCP/);
        return filum("contexto", {
          alcance: "cambio",
          peticion: "Si no hay asientos, avisa que la sala está llena",
        });
      },
      (m) => {
        const g = salida(m).guia_chat;
        assert.equal(g.elemento, "guardar");
        const args = g.argumentos;
        args.contenido.impacto[0].uso = "modificar";
        args.contenido.conservar = "Conservar el nombre";
        args.contenido.criterios = ["Muestra Sala llena"];
        return filum("proponer_contrato", args);
      },
      (m) => {
        retomar = salida(m).retomar;
        assert.ok(retomar?.huella);
      },
    );
    assert.match(
      JSON.stringify(d.peticiones[n].input),
      /Chat de Filum. La pizarra está conectada/,
    );
    assert.deepEqual(
      eventos.map((e) => e.status),
      ["completed", "blocked", "completed", "completed"],
    );
    assert.equal(d.aperturas, 1);
    const boton = (name) => p.getByRole("button", { name, exact: true });
    await boton("Revisar para aprobar").click();
    await boton("Aprobar r1").waitFor();
    const retoma = () => filum("contexto", { alcance: "cambio", retomar });
    await turno("Dale", retoma, (m) =>
      assert.equal(salida(m).guia_chat.paso, "esperar_aprobacion"),
    );
    assert.equal(await readFile(ruta, "utf8"), "module.exports = 'Error'\n");
    await boton("Aprobar r1").click();
    await p.getByText("Aprobado · por implementar · r1").waitFor();
    let args;
    await turno(
      "Dale",
      retoma,
      (m) => {
        const g = salida(m).guia_chat;
        assert.equal(g.paso, "consultar_ejecucion");
        args = g.argumentos;
        return filum("consultar_ejecucion", args);
      },
      (m) => {
        assert.equal(salida(m).intento, null);
        return filum("iniciar_ejecucion", args);
      },
      (m) => {
        const intento = salida(m).intento.id;
        return filum("entregar_parche", {
          ...args,
          intento,
          cambios: [
            { ruta: "sala.js", antes: "'Error'", despues: "'Sala llena'" },
          ],
        });
      },
      (m) => assert.ok(salida(m).primer_envio),
    );
    assert.equal(
      await readFile(ruta, "utf8"),
      "module.exports = 'Sala llena'\n",
    );
    let lecturaMapa,
      paginas = 0;
    const manuales = { guia: "", formato: "" };
    await turno(
      "Quiero ver el mapa de esta versión",
      () => filum("contexto", { alcance: "orientacion" }),
      (m) => {
        assert.equal(salida(m).documento_id, "cine");
        return filum("mapear_repo", {});
      },
      (m) => {
        const { lectura, secciones, lote_id } = salida(m);
        assert.ok(lectura.id && lote_id);
        lecturaMapa = lectura;
        const solicitudes = [];
        for (const seccion of ["guia", "formato"]) {
          assert.ok(secciones[seccion].paginas > 1);
          for (let numero = 1; numero <= secciones[seccion].paginas; numero++) {
            solicitudes.push(() =>
              filum("mapear_repo", {
                pagina: { lectura_id: lectura.id, seccion, numero },
              }),
            );
          }
        }
        paginas = solicitudes.length;
        function siguiente(respuesta) {
          const parte = salida(respuesta);
          manuales[parte.seccion] += parte.texto;
          if (solicitudes.length) {
            d.guion.unshift(siguiente);
            return solicitudes.shift()();
          }
          return leerFuente();
        }
        d.guion.unshift(siguiente);
        return solicitudes.shift()();
      },
      (m) => assert.equal(salida(m).texto, "module.exports = 'Sala llena'\n"),
    );
    function leerFuente() {
      return filum("leer_fuente_mapa", {
        lectura_id: lecturaMapa.id,
        fuente: {
          ruta: "sala.js",
          sha256: lecturaMapa.fuentes["sala.js"],
          desde: 1,
          hasta: 1,
        },
      });
    }
    for (const [key, f] of [
      ["guia", "SKILL.md"],
      ["formato", "references/lote.md"],
    ]) {
      const original = await readFile(
        ".agents/skills/filum-mapear/" + f,
        "utf8",
      );
      assert.ok(
        manuales[key] === original,
        "Se perdió texto al transportar " + key,
      );
      t.diagnostic(
        key + " recuperado íntegro (" + Buffer.byteLength(original) + " bytes)",
      );
    }
    const uso = (
      await (await p.request.get(url + "/api/conexion/clientes")).json()
    ).clientes.find((x) => x.id === c.id).canal;
    assert.equal(uso.escritorio, true);
    assert.equal(uso.lectura_actual, true);
    assert.equal(uso.mensajes, 4);
    assert.equal(uso.controles, 11 + paginas);
    assert.equal(uso.bloqueos, 1);
    t.diagnostic(
      "Aperturas de pantalla simulada en control y espacio de Filum = 1 y " +
        (d.aperturas - 1) +
        ". Registro " +
        JSON.stringify(uso),
    );
    // Una respuesta de texto sin herramientas no puede heredar el indicador
    // de lectura de un mensaje anterior.
    const texto = await turno("¿Dónde estoy?");
    assert.deepEqual(
      texto.map((e) => e.eventName),
      ["userPromptSubmit"],
    );
    const sinLectura = (
      await (await p.request.get(url + "/api/conexion/clientes")).json()
    ).clientes.find((x) => x.id === c.id).canal;
    assert.equal(sinLectura.mensajes, uso.mensajes + 1);
    assert.equal(sinLectura.controles, uso.controles);
    assert.equal(sinLectura.lectura_actual, false);
    t.diagnostic(
      "Respuesta sólo de texto. El turno contactó con Filum y no se acreditó lectura de la pizarra.",
    );
    const total = d.peticiones.length;
    await cerrar();
    const offline = await turno("Repara esto");
    assert.equal(offline[0].status, "blocked");
    assert.equal(d.peticiones.length, total);
    await app.cerrar();
  },
);

// El desvío observado en la beta ocurrió incluso después de abrir el flujo.
// Usar los IDs de la respuesta de búsqueda, sin dárselos de antemano al cliente.
test(
  "C-107 · mostrar una rama desde el chat y detener el intento posterior de controlar la pantalla",
  { timeout: 45000 },
  async (t) => {
    const repo = await proyecto(t);
    const { archivo, norte } = await dosSalas(repo);
    const original = await readFile(archivo);
    const peticion = "Muéstrame qué pasa si la Sala Norte se queda sin lugares";
    const { p, turno, d, app } = await conectar(t, archivo, peticion);
    const solicitudes = [];
    p.on("request", (r) => {
      if (/\/api\/(documentos\/guardar|mapa\/iniciar)$/.test(r.url()))
        solicitudes.push(r.url());
    });
    const leer = () => filum("contexto", { alcance: "orientacion" });
    let inicial, consulta;
    await turno(
      peticion,
      leer,
      (m) => {
        inicial = salida(m);
        consulta = {
          documento_id: inicial.documento_id,
          version: inicial.version,
          consulta: "Sin lugares",
        };
        return filum("buscar_en_mapa", { ...consulta, compacto: true });
      },
      (m) => {
        const { resultados } = salida(m);
        assert.equal(resultados.length, 2);
        const sala = resultados.find((r) => r.accion_nombre.endsWith("Norte"));
        assert.ok(sala?.relacion_id);
        return filum("mostrar_flujo", {
          ...consulta,
          accion_id: sala.accion_id,
          relaciones: [sala.relacion_id],
        });
      },
      (m) => {
        const respuesta = salida(m);
        assert.equal(respuesta.estado, "navegacion_solicitada");
        assert.equal(respuesta.paso_id, norte.negativa.hasta);
        return desvio();
      },
      (m) => assert.match(JSON.stringify(m), /sólo con el MCP/),
    );
    await p
      .locator(
        '[data-disposicion=elk] [data-conexion="mapa:relacion:' +
          norte.negativa.id +
          '"].resaltado',
      )
      .waitFor();
    await turno("¿Qué tengo seleccionado?", leer, (m) => {
      const v = salida(m);
      assert.equal(v.documento_id, inicial.documento_id);
      assert.equal(v.sesion, inicial.sesion);
      assert.equal(v.nivel.id, norte.accion.id);
      assert.deepEqual(v.resaltado.relaciones, [norte.negativa.id]);
      assert.equal(v.elemento.id, norte.negativa.hasta);
    });
    assert.equal(
      d.aperturas,
      1,
      "Sólo el chat de control debe alcanzar la pantalla simulada",
    );
    assert.deepEqual(solicitudes, []);
    assert.deepEqual(await readFile(archivo), original);
    await app.cerrar();
  },
);
