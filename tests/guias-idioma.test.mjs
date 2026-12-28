// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { carpetaTemporal } from "./ayudas.mjs";

const programa=resolve(process.env.FILUM_BIN??"target/debug/filum");
for(const skill of ["filum-usar","filum-mapear"]) {
  test("La guía "+skill+" coincide con lo distribuido en los dos idiomas",async t=>{
    const config=await carpetaTemporal(t,"filum-guia-");
    const guia=(idioma,region)=>execFileSync(programa,["--"+skill,...(idioma?[idioma]:[])],{
      encoding:"utf8",cwd:config,env:{...process.env,XDG_CONFIG_HOME:config,LC_ALL:region}
    });
    const es=readFileSync(".agents/skills/"+skill+"/SKILL.md","utf8");
    const en=readFileSync(".agents/skills/"+skill+"/en.md","utf8");
    assert.equal(guia("en","es_MX"),en);
    assert.equal(guia("es","en_US"),es);
    assert.equal(guia(null,"es_AR"),es);
    assert.equal(guia(null,"ES-mx"),es);
    assert.equal(guia(null,"de_DE"),en);
    mkdirSync(resolve(config, "filum"), { recursive: true });
    const elegir = valor => writeFileSync(resolve(config, "filum", "idioma.json"), JSON.stringify(valor));
    elegir("es");
    assert.equal(guia(null,"en_US"),es);
    assert.equal(guia("en","es_MX"),en);
    elegir("en");
    assert.equal(guia(null,"es_MX"),en);
    elegir("auto");
    assert.equal(guia(null,"es_MX"),es);
    for(const body of [es,en]) {
      assert.ok(body.startsWith("---\nname: "+skill+"\n"));
      for(const herramienta of ["contexto","mostrar_flujo","mapear_repo","leer_fuente_mapa","entregar_mapa"])assert.ok(body.includes(herramienta),herramienta);
    }
  });
}

test("El agente puede descubrir en inglés las seis guías sin alterar herramientas ni nombres", () => {
  const acciones = {
    usar: ["capacidades", "contexto", "mostrar_flujo", "proponer_contrato"],
    mapear: ["contexto", "leer_fuente_mapa", "entregar_mapa"],
    disenar: ["contexto", "detalle_mapa", "proponer", "recorrido.ciclo"],
    especificar: ["proponer_contrato", "revisar_contrato", "contenido.impacto"],
    ejecutar: ["consultar_ejecucion", "entregar_parche", "sha256"],
    verificar: ["revisar_entrega", "historial", "criterio"],
  };
  for (const [accion, claves] of Object.entries(acciones)) {
    const ruta = ".agents/skills/filum-" + accion;
    const principal = readFileSync(ruta + "/SKILL.md", "utf8");
    assert.match(principal, /\[English guide\]\(en\.md\)/);
    const guia = readFileSync(ruta + "/en.md", "utf8");
    assert.ok(guia.startsWith("---\nname: filum-" + accion + "\n"));
    for (const clave of claves) assert.ok(guia.toLowerCase().includes(clave), accion + " " + clave);
    for (const ref of guia.matchAll(/\]\(([^)#]+\.md)\)/g))
      assert.ok(readFileSync(resolve(ruta, ref[1]), "utf8").trim());
  }
});
