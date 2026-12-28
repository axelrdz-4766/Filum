// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, identidad, seleccionado } from "./contratos-ayudas.mjs";

const btn = (p, name) => p.getByRole("button", { name, exact: true });
const acuerdo = {
  cambio: "Saludar en español",
  conservar: "Conservar la despedida",
  etapa: "Saludo",
  fase: "Mensajes",
  criterios: ["Aparece hola"],
  preguntas: [],
  impacto: [
    { ruta: "saludo.ts", uso: "modificar", razon: "Contiene el mensaje" },
    { ruta: "uso.ts", uso: "comprobar", razon: "Muestra el saludo" },
  ],
  procedimientos: { K1: ["node", "-e", "process.exit(1)"] },
};
const reemplazo = { ruta: "saludo.ts", antes: "hello", despues: "hola" };
async function preparar(t) {
  const repo = await proyecto(t);
  const bin = await mkdtemp(join(tmpdir(), "filum-impacto-"));
  t.after(() => rm(bin, { recursive: true, force: true }));
  const archivo = join(repo, "parche.filum");
  for (const [file, src] of Object.entries({
    "saludo.ts": "export const saludo='hello';\n",
    "uso.ts":
      "import { saludo } from './saludo';\nconsole.log('Muestro',saludo);\n",
    "adios.ts": "export const adios='bye';\n",
    "parche.filum": JSON.stringify({
      formato: 7,
      id: "impacto",
      pasos: [],
      conexiones: [],
    }),
  }))
    await writeFile(join(repo, file), src);
  await writeFile(
    join(bin, "codex"),
    `#!/usr/bin/env node
const fs=require("node:fs");
const s=fs.readFileSync(0,"utf8");
const q=s.split("\\n").filter(l=>l.startsWith("{")).map(l=>{try{return JSON.parse(l)}catch{}}).find(v=>v?.lote_id);
let respuesta;
const esquema=process.argv.includes("--output-schema") && JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf("--output-schema")+1],"utf8"));
if(esquema?.properties?.cambios){
 respuesta={cambios:[${JSON.stringify(reemplazo)}],pregunta:null};
}else if(!q){
 if(!esquema?.properties?.criterios)process.exit(2);
 respuesta=${JSON.stringify({ conservar: acuerdo.conservar, etapa: acuerdo.etapa, fase: acuerdo.fase, impacto: acuerdo.impacto, preguntas: [], criterios: [{ texto: acuerdo.criterios[0], procedimiento: acuerdo.procedimientos.K1 }] })};
 fs.writeFileSync(__dirname+"/preparacion",s);
}else{
 process.chdir(process.argv[process.argv.indexOf("-C")+1]);
 const nuevo=fs.readFileSync("saludo.ts","utf8").includes("hola");
 const ids=q.archivos.filter(a=>a!=="uso.ts").map(a=>a.slice(0,-3));
 const ficha=id=>({id,nombre:id==="saludo"?(nuevo?"Decir hola":"Decir hello"):"Despedir",entrada:"Comando",resultado:"Texto",
  decisiones:[],subacciones:[],fuentes:[{ruta:id+".ts",simbolo:id,linea:1,rol:"responsable"}],certeza:"observado"});
 const paso=q.accion_pendiente;
 respuesta=paso?{acciones:{[paso]:{profundidad:{tipo:"lineal",actor:"Consola"}}},cobertura:{}}
 :{acciones:Object.fromEntries(ids.map(i=>[i,ficha(i)])),raices:ids,
   cobertura:Object.fromEntries(q.archivos.map(a=>[a,"Mensajes"])),
   responsabilidades:[{id:"mensajes",nombre:"Mensajes",proposito:"Mostrar los textos",acciones:["adios","saludo"]}]};
 fs.appendFileSync(__dirname+"/lotes",JSON.stringify({nuevo,paso,archivos:q.archivos})+"\\n");
}
fs.writeFileSync(process.argv[process.argv.indexOf("-o")+1],JSON.stringify(respuesta));
`,
    { mode: 0o700 },
  );
  const abrirAislado = async () => {
    const anterior = process.env.PATH;
    process.env.PATH = bin + ":" + anterior;
    try {
      return await abrir(t, archivo, "/");
    } finally {
      process.env.PATH = anterior;
    }
  };
  const sesion = await abrirAislado(),
    p = sesion.pagina;
  p.setDefaultTimeout(12000);
  await p.getByText("Pizarra MCP · parche.filum").waitFor();
  const call = await cliente(sesion.url);
  await p.locator("#mapear").click();
  await p
    .waitForFunction(() =>
      document
        .querySelector("#estadoMapa")
        .textContent.includes("Mapa disponible"),
    )
    .catch(async (e) => {
      console.error(
        await p.locator("#estadoMapa").textContent(),
        await readFile(join(bin, "lotes"), "utf8").catch(() => "sin lotes"),
      );
      throw e;
    });
  await p.locator("[data-responsabilidad]").click();
  await btn(p, "Explorar responsabilidad").click();
  await p.locator("[data-paso=saludo]").click();
  const ctx = await seleccionado(call, "saludo");
  assert.equal(ctx.origen.nombre, "Decir hello");
  assert.ok(ctx.impacto_sugerido.some((i) => i.ruta === "saludo.ts"));
  const lotes = async () =>
    (await readFile(join(bin, "lotes"), "utf8"))
      .trim()
      .split("\n")
      .map(JSON.parse);
  return { ...sesion, p, call, ctx, repo, archivo, bin, lotes, abrirAislado };
}

for (const boton of [true, false])
  test(
    "C-054 · " +
      (boton
        ? "el botón aplica y una prueba falla"
        : "el chat modifica dos componentes") +
      " y se actualiza sólo el impacto",
    async (t) => {
      const { p, call, ctx, archivo, bin, lotes, cerrar, abrirAislado } =
        await preparar(t);
      const fallo = async (e) => {
        console.error(
          "Mapa",
          await p.locator("#estadoMapa").textContent(),
          "Estado",
          await p.locator("#actividadEjecucion").textContent(),
          "Lotes",
          await lotes(),
        );
        console.error((await p.locator("aside").innerText()).slice(0, 750));
        throw e;
      };
      if (boton) {
        await btn(p, "Proponer cambio").click();
        await p.getByLabel("Qué cambia").fill(acuerdo.cambio);
        await btn(p, "Preparar cambio").click();
      } else
        await call("proponer_contrato", {
          ...identidad(ctx),
          operacion: "cambio",
          contenido: { ...acuerdo, procedimientos: {} },
        });
      await btn(p, "Revisar para aprobar").click();
      const revision = p.getByRole("region", { name: "Revisar r1" });
      await revision.getByText(/Alcance técnico/).click();
      await revision
        .locator(".impacto-contrato")
        .getByText(/Muestra el saludo/)
        .waitFor();
      const contrato = (await seleccionado(call, "saludo")).contratos[0];
      assert.deepEqual(
        contrato.revisiones[0].contenido.impacto,
        acuerdo.impacto,
      );
      const q = {
        sesion: ctx.sesion,
        documento_id: "impacto",
        contrato_id: contrato.id,
        revision: 1,
        rama: "main",
      };
      if (boton) {
        const instruccion = await readFile(join(bin, "preparacion"), "utf8");
        assert.match(instruccion, /consumidores/);
        await btn(p, "Aprobar y ejecutar").click();
        await p
          .getByText(/Parche aplicado · fallaron las pruebas/)
          .first()
          .waitFor()
          .catch(fallo);
      } else {
        await btn(p, "Aprobar r1").click();
        await p.getByText(/Aprobado · por implementar · r1/).waitFor();
        const permiso = await p.request.post(
          new URL("/api/ejecuciones/alcance", p.url()).href,
          {
            data: { solicitud: q, lectura: [], escritura: ["uso.ts"] },
          },
        );
        assert.ok(permiso.ok(), await permiso.text());
        const a = JSON.parse(await call("iniciar_ejecucion", q));
        assert.deepEqual(a.encargo.revision.contenido.impacto, acuerdo.impacto);
        const entrega = {
          ...q,
          intento: a.intento.id,
          cambios: [
            reemplazo,
            { ruta: "uso.ts", antes: "Muestro", despues: "Mensaje" },
          ],
        };
        const fin = JSON.parse(await call("entregar_parche", entrega));
        assert.equal(fin.estado, "pruebas_pendientes");
        assert.match(fin.aviso_mapa, /acciones afectadas/);
        assert.equal(
          JSON.parse(await call("entregar_parche", entrega)).primer_envio,
          fin.primer_envio,
        );
      }
      await btn(p, "Decir hola").waitFor().catch(fallo);
      await p.waitForFunction(() =>
        document
          .querySelector("#estadoMapa")
          .textContent.includes("Mapa disponible"),
      );
      await p
        .locator(".ficha-contrato")
        .getByText(/Resultado de r1/)
        .first()
        .click();
      await p
        .locator(".ficha-contrato")
        .getByText(/Archivos modificados/)
        .first()
        .click();
      if (!boton)
        await p
          .locator(".ficha-contrato")
          .getByText(/Cambio adicional por revisar/)
          .first()
          .waitFor();
      if (process.env.FILUM_CAPTURAS && !boton)
        await p.screenshot({
          path: process.env.FILUM_CAPTURAS + "/impacto.png",
        });
      const actual = await lotes();
      const posteriores = actual.filter((l) => l.nuevo);
      assert.deepEqual(
        posteriores.map((l) => l.paso || "portada"),
        ["portada", "saludo"],
      );
      assert.ok(!posteriores.flatMap((l) => l.archivos).includes("adios.ts"));
      assert.equal(JSON.parse(await readFile(archivo)).mapa, undefined);
      await guardar(p);
      const d = JSON.parse(await readFile(archivo));
      assert.equal(d.mapa.acciones.adios.nombre, "Despedir");
      assert.equal(
        d.ejecuciones[0].criterios[0].estado,
        boton ? "falló" : "pendiente",
      );
      assert.equal(d.ejecuciones[0].sello, d.contratos[0].revisiones[0].sello);
      await cerrar();
      const otra = await abrirAislado();
      await otra.pagina
        .getByText("Pizarra MCP · parche.filum")
        .waitFor();
      await esperar(2600);
      assert.deepEqual(await lotes(), actual);
    },
  );
