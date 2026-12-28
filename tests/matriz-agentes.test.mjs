// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Comparar el contrato de los cinco adaptadores con respuestas fijas.
// Las comprobaciones, la copia de trabajo, las ediciones y el navegador son reales.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { taller, prueba } from "./entrega-ayudas.mjs";
import {
  agenteHTTP,
  finalizado,
  perfilLocal,
  respuesta,
} from "./conexion-ayudas.mjs";
import { ensayoTerminal, instalar } from "./terminal-ayudas.mjs";
import { modo } from "./autonomia-ayudas.mjs";

const proyectos = [
  {
    nombre: "cine",
    funcion: "cupos => cupos > 0 ? 'Reserva' : 'anterior'",
    caso: "0",
    esperado: "Sala llena",
    testigo: "1",
    sinCambios: "Reserva",
  },
  {
    nombre: "paquetería",
    funcion: "peso => peso <= 2 ? 'Sobre' : 'anterior'",
    caso: "3",
    esperado: "Caja",
    testigo: "2",
    sinCambios: "Sobre",
  },
];
function propuestas(esperado, modo) {
  const antes = "anterior";
  const mal = "pendiente";
  const cambios = (a, b) => ({
    cambios: [{ ruta: "saludo.js", antes: a, despues: b, tramo: null }],
    pregunta: null,
  });
  // Cambiamos el resultado que se observa al terminar cada intento. La segunda
  // entrega en asistido parte del original, aunque la anterior ya exista aparte.
  return [
    cambios(antes, mal),
    cambios(modo === "asistido" ? antes : mal, esperado),
  ];
}
async function preparar(t, tipo, enviar) {
  const perfil = {
    tipo,
    nombre: "Perfil de prueba",
    modelo: "ensayo",
    contexto: 32768,
  };
  if (tipo === "api" || tipo === "ollama") {
    let n = 0;
    const { base } = await agenteHTTP(t, (req, res, b) => {
      if (req.url === "/api/show")
        return res.end(
          JSON.stringify({
            capabilities: ["completion"],
            model_info: { "fam.context_length": 32768 },
          }),
        );
      assert.equal(b.model, "ensayo");
      assert.ok(!JSON.stringify(b).includes("dato-excluido"));
      const valor = enviar[n++];
      if (tipo === "api") respuesta(res, valor);
      else
        res.end(
          JSON.stringify({
            message: { content: JSON.stringify(valor) },
            done: true,
            done_reason: "stop",
            eval_count: 2,
            prompt_eval_count: 10,
          }),
        );
    });
    return {
      perfil: {
        ...perfil,
        destino: base + (tipo === "api" ? "/v1/chat/completions" : "/api/chat"),
      },
      total: async () => n,
    };
  }
  const comandos = {
    codex: 'fs.writeFileSync(valor("-o"),JSON.stringify(respuesta));',
    gemini:
      'console.log(JSON.stringify({type:"init",model:"ensayo"}));console.log(JSON.stringify({type:"message",role:"assistant",content:JSON.stringify(respuesta)}));console.log(JSON.stringify({type:"result",status:"success"}));',
    claude:
      'console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,result:JSON.stringify(respuesta)}));',
  };
  const { entorno, registro } = await instalar(
    t,
    tipo,
    'if(args[0]==="auth"){console.log(JSON.stringify({loggedIn:true}));process.exit(0)}' +
      'assert.ok(!texto.includes("dato-excluido")); const n=fs.existsSync(__dirname+"/registro")?fs.readFileSync(__dirname+"/registro","utf8").trim().split("\\n").length:0;' +
      "const respuesta=" +
      JSON.stringify(enviar) +
      '[n]; registro("inferencia");' +
      comandos[tipo],
  );
  return {
    perfil,
    entorno,
    total: async () => (await registro()).trim().split("\n").length,
  };
}
for (const tipo of ["codex", "claude", "gemini", "api", "ollama"]) {
  for (const caso of proyectos) {
    for (const m of ["controlado", "asistido", "directo"])
      test(
        "Doble · " + tipo + " · " + caso.nombre + " · fallo y testigo · " + m,
        { timeout: 120000 },
        async (t) => {
          const planes = propuestas(caso.esperado, m);
          const { perfil, entorno, total } = await preparar(t, tipo, planes);
          const validar = (arg, esperado) =>
            "require('node:test')('caso',()=>require('node:assert/strict').equal(require('./saludo.js')(" +
            arg +
            ")," +
            JSON.stringify(esperado) +
            "));\n";
          const original = "module.exports = " + caso.funcion + ";\n",
            control = validar(caso.testigo, caso.sinCambios);
          const s = await taller(t, {
            entorno,
            contenido: {
              cambio: "Mostrar " + caso.esperado + " en " + caso.nombre,
              conservar: caso.sinCambios,
              criterios: [
                "Recibir " + caso.esperado,
                "Conservar " + caso.sinCambios,
              ],
              impacto: [
                {
                  ruta: "saludo.js",
                  uso: "modificar",
                  razon: "Aplica la regla del caso.",
                },
              ],
            },
            configurar: async (repo) => {
              await writeFile(join(repo, "saludo.js"), original);
              await writeFile(join(repo, "testigo.cjs"), control);
              await writeFile(join(repo, ".env"), "dato-excluido");
            },
            procedimientos: {
              K1: prueba,
              K2: [...prueba.slice(0, -1), "testigo.cjs"],
            },
            pruebaJS: validar(caso.caso, caso.esperado),
          });
          await perfilLocal(s.url, perfil);
          let previo,
            numero = 0;
          if (m === "asistido" && process.platform !== "linux") {
            t.skip("Requiere Linux con Bubblewrap y prlimit.");
            return;
          }
          await modo(s.url, m);
          for (const fallo of [true, false]) {
            const ini = Date.now();
            const q = { ...s.q, modo: m, reintentar: previo };
            const { intento } = await s.post("iniciar", q);
            const repetido = await s.post("iniciar", q);
            assert.equal(repetido.intento.id, intento.id);
            const r = await finalizado(s.post, s.q);
            assert.equal(r.intento.id, intento.id);
            assert.equal(
              r.intento.estado,
              fallo
                ? m === "asistido"
                  ? "aislado_fallido"
                  : "pruebas_fallidas"
                : "comprobado",
              r.intento.detalle,
            );
            assert.equal(r.recibo.traza.conexion, tipo);
            assert.equal(r.recibo.traza.modo, m);
            assert.deepEqual(
              r.recibo.criterios.map((k) => k.estado),
              [fallo ? "falló" : "pasó", "pasó"],
            );
            const entrega = planes[numero++];
            const fichero = await readFile(join(s.repo, "saludo.js"), "utf8");
            const final = fallo
              ? m === "asistido"
                ? "anterior"
                : entrega.cambios[0].despues
              : caso.esperado;
            assert.equal(fichero, original.replace("anterior", final));
            assert.equal(
              await readFile(join(s.repo, "testigo.cjs"), "utf8"),
              control,
            );
            const primero = JSON.parse(
              await readFile(
                join(
                  s.repo,
                  ".git/filum-ejecuciones",
                  intento.id,
                  "primer-envio.json",
                ),
                "utf8",
              ),
            );
            assert.equal(
              primero.cambios[0].despues,
              entrega.cambios[0].despues,
            );
            assert.equal(await total(), numero);
            t.diagnostic(
              [
                tipo,
                caso.nombre,
                m,
                r.intento.estado,
                r.intento.id,
                Date.now() - ini + "ms",
                Buffer.byteLength(fichero) + "B",
              ].join(" · "),
            );
            previo = intento.id;
          }
          await s.guardar();
          const bytes = await readFile(s.archivo, "utf8");
          assert.ok(!bytes.includes("dato-excluido"));
          assert.equal(JSON.parse(bytes).ejecuciones.length, numero);
        },
      );
  }
}

test("Codex CLI · mapear, preparar y revisar con el mismo perfil del banco", async (t) => {
  await ensayoTerminal(
    t,
    { tipo: "codex", modelo: "ensayo", nombre: "CLI del ensayo" },
    'assert.equal(valor("--model"),"ensayo"); registro("inferencia"); fs.writeFileSync(valor("-o"),JSON.stringify(contestar(texto)));',
  );
});
