// Verifica el transporte y la recuperación sin depender de una cuenta/modelo remoto.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

test("Botón y chat comparten los lotes, reanudan el trabajo y comprueban la copia local", async (t) => {
  const repo = await proyecto(t);
  const trabajo = await mkdtemp(join(tmpdir(), "filum-trabajo-"));
  t.after(() => rm(trabajo, { recursive: true, force: true }));
  await writeFile(join(repo, "accion.ts"), "export const entrada = true;\n");
  await writeFile(
    join(repo, "vista.ts"),
    "import { entrada } from './accion';\n",
  );
  const vecino = '{"documento":"vecino"}';
  await writeFile(join(repo, "vecino.filum"), vecino);
  const ficha = {
    id: "entrada",
    nombre: "Leer la entrada",
    entrada: "Petición",
    resultado: "Valor",
    decisiones: [],
    subacciones: [],
    fuentes: [
      { ruta: "accion.ts", linea: 1, simbolo: "entrada", rol: "responsable" },
    ],
    certeza: "observado",
  };
  const primera = {
    acciones: { entrada: ficha },
    raices: ["entrada"],
    cobertura: { "accion.ts": "Define la entrada" },
    pendientes: [],
  };
  await writeFile(
    join(trabajo, "codex"),
    [
      "#!/usr/bin/env node",
      "const fs=require('node:fs');const p=require('node:path');",
      "const archivo=p.join(process.env.FILUM_PRUEBA,'invocaciones');",
      "fs.appendFileSync(archivo,'lote\\n');fs.readFileSync(0);",
      "if (fs.readFileSync(archivo,'utf8').trim().split('\\n').length>1)process.exit(2);",
      "setTimeout(()=>fs.writeFileSync(process.argv[process.argv.indexOf('-o')+1]," +
        JSON.stringify(JSON.stringify(primera)) +
        "),1200);",
    ].join("\n"),
    { mode: 0o700 },
  );
  async function abrir() {
    const child = spawn(
      resolve(process.env.FILUM_BIN ?? "target/debug/filum"),
      [repo],
      {
        env: {
          ...process.env,
          FILUM_PORT: "0",
          FILUM_PRUEBA: trabajo,
          PATH: trabajo + ":" + process.env.PATH,
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const fin = once(child, "exit");
    const cerrar = async () => {
      if (child.exitCode === null && !child.killed) child.kill();
      await fin;
    };
    t.after(cerrar);
    const [linea] = await once(
      createInterface({ input: child.stdout }),
      "line",
    );
    const url = linea.split(" · ")[1];
    const post = async (path, data) => {
      const r = await fetch(url + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      assert.ok(r.ok, await r.clone().text());
      return r.json();
    };
    await post("/api/sesion", {
      activar: true,
      vista: {
        sesion: "s",
        version: "v",
        nombre: "prueba.filum",
        rama: "main",
        seleccion: null,
        documento: { id: "prueba", formato: 2, pasos: [], conexiones: [] },
      },
    });
    return { url, post, call: await cliente(url), cerrar };
  }
  const s = await abrir();
  await s.post("/api/mapa/iniciar", {
    documento_id: "prueba",
    automatico: true,
  });
  assert.equal(JSON.parse(await s.call("mapear_repo")).estado, "en_curso");
  await s.post("/api/mapa/iniciar", {
    documento_id: "prueba",
    automatico: true,
  });
  let estado;
  for (let i = 0; i < 100; i++) {
    estado = await (
      await fetch(s.url + "/api/mapa/estado?documento_id=prueba")
    ).json();
    if (estado.estado === "interrumpido") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(estado.estado, "interrumpido");
  assert.equal(estado.faltan, 1);
  assert.equal(
    (await readFile(join(trabajo, "invocaciones"), "utf8")).trim(),
    "lote\nlote",
  );
  const { ultima } = await (await fetch(s.url + "/api/agentes")).json();
  assert.equal(ultima.operacion, "mapear");
  assert.equal(ultima.uso.llamadas, 2);
  assert.equal(ultima.uso.tokens_entrada, null);
  await s.cerrar();
  const nuevo = await abrir();
  const siguiente = JSON.parse(await nuevo.call("mapear_repo"));
  assert.deepEqual(siguiente.archivos, ["vista.ts"]);
  const entrega = {
    documento_id: "prueba",
    version: siguiente.version,
    lote_id: siguiente.lote_id,
    contenido: {
      acciones: {},
      raices: [],
      cobertura: { "vista.ts": "Consume la entrada." },
      pendientes: [],
    },
  };
  await nuevo.call("entregar_mapa", {
    ...entrega,
    contenido: JSON.stringify(entrega.contenido),
  });
  await nuevo.call("entregar_mapa", entrega);
  const sintesis = JSON.parse(await nuevo.call("mapear_repo"));
  assert.equal(sintesis.fase, "sintesis");
  assert.equal(sintesis.fichas_sintesis.entrada.id, "entrada");
  await nuevo.call("entregar_mapa", {
    documento_id: "prueba",
    version: sintesis.version,
    lote_id: sintesis.lote_id,
    contenido: {
      acciones: {
        entrada: {
          ...ficha,
          flujo: {
            inicio: "recibir",
            pasos: [
              { id: "recibir", nombre: "Leer petición", tipo: "accion", actor: "Servicio", fuentes: ficha.fuentes },
              { id: "emitir", nombre: "Entregar valor", tipo: "resultado", actor:"Servicio", fuentes:ficha.fuentes },
            ],
            lectura: ["recibir"],
            desenlaces: [{clase:"efecto", condicion:"Se lee el valor", paso:"emitir", fuentes:ficha.fuentes}],
            relaciones: [
              {
                id: "lectura",
                desde: "recibir",
                hasta: "emitir",
                tipo: "secuencia",
                etiqueta: "Exporta el valor",
                fuentes: ficha.fuentes,
              },
            ],
          },
        },
      },
      cobertura: {},
      responsabilidades: [
        {
          id: "consulta",
          nombre: "Consulta",
          proposito: "Exponer el valor de entrada",
          acciones: ["entrada"],
        },
      ],
    },
  });
  const paso = JSON.parse(await nuevo.call("mapear_repo"));
  assert.equal(paso.fase, "profundidad");
  assert.equal(paso.accion_pendiente, "entrada");
  const antes = await (await fetch(nuevo.url + "/api/mapa/estado?documento_id=prueba")).json();
  assert.equal(antes.publicable, true);
  assert.deepEqual(antes.progreso,{total:1,revisadas:0,con_limites:0,fallidas:0});
  const identidad = {documento_id:"prueba", version:paso.version, lote_id:paso.lote_id};
  await assert.rejects(nuevo.call("entregar_mapa",{...identidad,contenido:{acciones:{otra:{}},cobertura:{}}}), /exclusivamente/);
  const revision = {...identidad,contenido:{acciones:{entrada:{profundidad:{tipo:"recorrido",actor:"Servicio"}}},cobertura:{}}};
  await nuevo.call("entregar_mapa", revision);
  await nuevo.call("entregar_mapa", revision);
  const terminado = await (
    await fetch(nuevo.url + "/api/mapa/estado?documento_id=prueba")
  ).json();
  assert.equal(terminado.estado, "listo");
  assert.deepEqual(terminado.mapa.raices, ["entrada"]);
  assert.equal(terminado.mapa.responsabilidades[0].id, "consulta");
  const guardada = terminado.mapa.acciones.entrada;
  assert.equal(guardada.flujo.relaciones[0].fuentes[0].huella, guardada.fuentes[0].huella);
  await writeFile(join(repo, "accion.ts"), "export const entrada = false;\n");
  await assert.rejects(
    nuevo.call("entregar_mapa", entrega),
    /copia de trabajo/,
  );
  assert.equal(await readFile(join(repo, "vecino.filum"), "utf8"), vecino);
});
