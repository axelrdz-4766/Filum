// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado, guardar } from "./contratos-ayudas.mjs";

test("C-099 · escribir durante la lectura de un paso y preparar una sola vez mientras llega el siguiente", async (t) => {
  const repo = await proyecto(t);
  const dir = await mkdtemp(join(tmpdir(), "filum-entrelazado-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archivo = join(repo, "cine.filum");
  await writeFile(
    archivo,
    JSON.stringify({ id: "cine", formato: 2, pasos: [], conexiones: [] }),
  );
  await writeFile(
    join(repo, "sala.js"),
    "export const aviso=()=> 'Hasta luego';\nexport const leer=()=> 1;\n",
  );
  const ficha = (id, nombre, linea) => ({
    id,
    nombre,
    entrada: "Fin de función",
    resultado: "Se informa a la persona",
    decisiones: [],
    subacciones: [],
    certeza: "observado",
    fuentes: [{ ruta: "sala.js", linea, rol: "responsable", simbolo: id }],
  });
  const mapa = {
    acciones: {
      aviso: ficha("aviso", "Anunciar el cierre", 1),
      leer: ficha("leer", "Consultar plazas", 2),
    },
    raices: ["aviso", "leer"],
    cobertura: { "sala.js": "Estado de la sala" },
    responsabilidades: [
      {
        id: "cine",
        nombre: "Taquilla",
        proposito: "Atender al público",
        acciones: ["aviso", "leer"],
      },
    ],
  };
  const preparado = {
    fase: "Taquilla",
    etapa: "Salida",
    conservar: "El horario",
    impacto: [],
    preguntas: [],
    criterios: [{ texto: "Al cerrar dice Hasta pronto", procedimiento: [] }],
  };
  const liberar = (id) => writeFile(join(dir, id), "");
  await writeFile(join(dir, "orden.json"), JSON.stringify({ mapa, preparado }));
  // Barreras físicas en vez de depender de la velocidad de la máquina.
  const agente = [
    "#!/usr/bin/env node",
    'const fs=require("node:fs"), path=require("node:path"), ruta=s=>path.join(__dirname,s);',
    'const entrada=fs.readFileSync(0,"utf8"), dato=entrada.split("\\n").find(s=>s.startsWith("{")&&s.includes(\'"lote_id"\')&&s.includes(\'"fase"\'));',
    'const lote=dato?JSON.parse(dato):null, id=lote?(lote.accion_pendiente||lote.fase):"preparar";',
    'const {mapa,preparado}=JSON.parse(fs.readFileSync(ruta("orden.json")));',
    'const salida=lote?(lote.accion_pendiente?{acciones:{[id]:{profundidad:{tipo:"lineal",actor:"Taquilla"}}}}:mapa):preparado;',
    'fs.appendFileSync(ruta("llamadas"),id+"\\n");',
    "let vueltas=0;const reloj=setInterval(()=>{if(++vueltas>800)process.exit(1);",
    "if(!lote||lote.accion_pendiente){if(!fs.existsSync(ruta(id)))return;}",
    'fs.writeFileSync(process.argv[process.argv.indexOf("-o")+1],JSON.stringify(salida));clearInterval(reloj)},50);',
  ].join("\n");
  await writeFile(join(dir, "codex"), agente, { mode: 0o700 });
  const { pagina: p, url } = await abrir(
    t,
    archivo,
    "/",
    { reducedMotion: "reduce" },
    { PATH: dir + ":" + process.env.PATH },
  );
  p.setDefaultTimeout(12000);
  const call = await cliente(url);
  const boton = (name) => p.getByRole("button", { name, exact: true });
  const estado = p.locator("#estadoMapa");
  await p.locator("#mapear").click();
  await estado.filter({ hasText: /0\/2 acciones revisadas/ }).waitFor();
  await p.locator("[data-responsabilidad]").click();
  await boton("Explorar responsabilidad").click();
  await p.locator("[data-paso=aviso]").click();
  await seleccionado(call, "aviso");
  await boton("Proponer cambio").click();
  const texto = p.getByLabel("Qué cambia");
  await texto.fill("Despedir con Hasta pronto");
  const preparar = boton("Preparar cambio");
  assert.ok(
    await preparar.isDisabled(),
    "Todavía se está leyendo el paso elegido",
  );
  assert.ok(await boton("Crear borrador").isEnabled());
  await liberar("aviso");
  await estado.filter({ hasText: /1\/2 acciones revisadas/ }).waitFor();
  assert.equal(await texto.inputValue(), "Despedir con Hasta pronto");
  await preparar.click();
  const llamadas = async () =>
    (await readFile(join(dir, "llamadas"), "utf8")).trim().split("\n");
  for (let i = 0; i < 120 && !(await llamadas()).includes("preparar"); i++)
    await p.waitForTimeout(50);
  assert.ok((await llamadas()).includes("preparar"));
  const siguiente = p.waitForResponse(
    async (r) =>
      r.url().includes("/api/mapa/estado?") &&
      r.ok() &&
      (await r.json()).progreso?.revisadas === 2,
  );
  await liberar("leer");
  await siguiente;
  const entrega = p.waitForResponse((r) =>
    r.url().endsWith("/api/contratos/preparar"),
  );
  await liberar("preparar");
  assert.equal((await entrega).status(), 200);
  await boton("Revisar para aprobar").waitFor();
  await estado.filter({ hasText: /2\/2 acciones revisadas/ }).waitFor();
  assert.equal((await llamadas()).filter((x) => x === "preparar").length, 1);
  const q = await seleccionado(call, "aviso");
  assert.equal(q.contratos.length, 1);
  assert.equal(q.contratos[0].vigente, null);
  assert.deepEqual(q.ejecuciones, []);
  await guardar(p);
  assert.equal(
    JSON.parse(await readFile(archivo)).mapa.acciones.leer.profundidad.actor,
    "Taquilla",
  );
});
