import test from "node:test";
import assert from "node:assert/strict";
import {readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {proyecto,abrir} from "./ayudas.mjs";
import {mapaHistorico} from "./mapas-historicos.mjs";
import {cliente} from "./cliente-mcp.mjs";

async function preparar(t){
 const repo=await proyecto(t), archivo=join(repo,"portada.filum");
 await writeFile(archivo,JSON.stringify({formato:1,id:"portada",pasos:[],conexiones:[]}));
 const {pagina:p,url}=await abrir(t,archivo,"/",{reducedMotion:"no-preference"});
 const {mapa}=JSON.parse(mapaHistorico());
 await p.route("**/api/mapa/iniciar",r=>r.fulfill({json:{mapa,estado:"listo",revision:"0"}}));
 return {p,url,archivo,mapa};
}

test("En una portada con codos ELK la punta sigue el trazo y se guarda el mapa entero",async t=>{
 const {p,url,archivo,mapa}=await preparar(t);
 await p.locator("#mapear").click();
 await p.waitForFunction(()=>{
    const svg=document.querySelector('.trazo-codex[data-gesto="conectar"]');
    const path=svg?.querySelector("path");
    if(!path || path.getAttribute("d").split("L").length<3)return false;
    const largo=path.getTotalLength();
    const avance=largo-parseFloat(path.style.strokeDashoffset);
    const punto=path.getPointAtLength(avance);
    const matriz=svg.querySelector(".punta-codex").transform.baseVal.getItem(0).matrix;
    return avance>4 && avance<largo-3 && Math.hypot(matriz.e-punto.x,matriz.f-punto.y)<.1;
 });
 if(process.env.FILUM_CAPTURAS)await p.screenshot({path:join(process.env.FILUM_CAPTURAS,"lapiz-elk.png")});
 await p.locator("#save").click();
 await p.locator('#save[data-estado="listo"]').waitFor();
 assert.deepEqual(JSON.parse(await readFile(archivo)).mapa.relaciones,mapa.relaciones);
 const call=await cliente(url);
 const {documento_id,version}=JSON.parse(await call("contexto",{alcance:"orientacion"}));
 await call("mostrar_flujo",{documento_id,version,consulta:"consultar-dibujo-compartido",accion_id:"consultar-dibujo-compartido",paso_id:"vigencia-sesion"});
 await p.locator(".guia-mcp").waitFor();
 assert.equal(await p.locator(".trazo-codex").count(),0);
});

test("La preferencia local sobrevive a recargar y mantiene visibles las figuras sin lápiz",async t=>{
 const {p}=await preparar(t);
 await p.locator("#estadoMcp").click();
 await p.locator("#conexionLocal").getByText("Más opciones", {exact:true}).click();
 await p.locator("#reducirMovimiento").check();
 await p.keyboard.press("Escape");
 await p.reload();
 await p.locator("#mapear").click();
 await p.locator(".nodo.resaltado").first().waitFor();
 assert.equal(await p.locator(".trazo-codex").count(),0);
 assert.equal(await p.locator("html[data-reducir]").count(),1);
});
