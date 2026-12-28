// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { mkdtemp, rm, writeFile, chmod, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { recorrido, contestar } from "./banco-agentes.mjs";
import { perfilLocal, finalizado } from "./conexion-ayudas.mjs";
import { taller } from "./entrega-ayudas.mjs";

export async function instalar(t, bin, programa) {
  const temporal = await mkdtemp(join(tmpdir(), "filum-cli-"));
  t.after(() => rm(temporal, { force: true, recursive: true }));
  const archivo = join(temporal, bin);
  await writeFile(
    archivo,
    "#!/usr/bin/env node\n" +
      'const fs=require("node:fs"),args=process.argv.slice(2),assert=require("node:assert/strict");\n' +
      "const valor=k=>args[args.indexOf(k)+1];\n" +
      'const registro=(tipo)=>fs.appendFileSync(__dirname+"/registro",tipo+"\\n");\n' +
      'const texto=fs.readFileSync(0,"utf8");\n' +
      contestar.toString() +
      "\n" +
      programa,
  );
  await chmod(archivo, 0o700);
  return {
    entorno: {
      PATH: temporal + ":" + process.env.PATH,
      FILUM_API_TEST: "nunca exportar",
      HOME: temporal,
      GEMINI_API_KEY: "solo-para-gemini",
      ANTHROPIC_API_KEY: "solo-para-claude",
    },
    registro: async () => readFile(join(temporal, "registro"), "utf8"),
  };
}
export async function ensayoTerminal(t, perfil, programa) {
  const { entorno, registro } = await instalar(t, perfil.tipo, programa);
  await recorrido(t, perfil, undefined, entorno);
  assert.ok(
    (await registro()).split("\n").filter((x) => x === "inferencia").length >=
      4,
  );
}
export async function falloTerminal(t, perfil, programa, detalle) {
  const { entorno, registro } = await instalar(t, perfil.tipo, programa);
  const { q, repo, post, url } = await taller(t, { entorno });
  await perfilLocal(url, perfil);
  await post("iniciar", q);
  const r = await finalizado(post, q);
  assert.equal(r.intento.estado, "fallo");
  assert.match(r.intento.detalle, detalle);
  assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
  return registro();
}

export async function cancelarTerminal(t, perfil, inicio) {
  const { entorno, registro } = await instalar(
    t,
    perfil.tipo,
    inicio + 'registro("peticion");setInterval(()=>{},1000);',
  );
  const { url, q, post, repo } = await taller(t, { entorno });
  const { control } = await perfilLocal(url, perfil);
  await post("iniciar", q);
  for (let i = 0; i < 160; i++) {
    if ((await registro().catch(() => "")).includes("peticion")) break;
    await new Promise((r) => setTimeout(r, 70));
  }
  assert.equal(await registro(), "peticion\n");
  const activa = (await (await fetch(url + "/api/agentes")).json())
    .operaciones[0];
  await control({ accion: "detener", id: activa.id });
  const r = await finalizado(post, q);
  assert.equal(r.intento.estado, "fallo");
  assert.match(r.intento.detalle, /cancel/);
  assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
}
