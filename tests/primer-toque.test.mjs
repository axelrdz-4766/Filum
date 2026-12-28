// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, identidad, paso, seleccionado } from "./contratos-ayudas.mjs";

function dibujo(inicio={x:54,y:420}) {
  const pasos=Array.from({length:9},(_,i)=>({...paso,id:"p"+i,nombre:i===0?"Registrar entrada":"Estación "+(i+1),
    ...i===0?inicio:{x:54+i*280, y:80+Math.floor(i/3)*260}}));
  const conexiones=pasos.slice(1).map((p,i)=>({id:"c"+i,desde:pasos[i].id,hasta:p.id,etiqueta:"Continuar"}));
  const resultado={pasos,conexiones};
  return JSON.stringify({id:"estaciones",formato:7,...resultado,ultima:{id:"cambio",resumen:"Recorrido",
    base:{pasos:[],conexiones:[]},resultado,editados:{}}});
}

async function medir(primero) {
  return primero.evaluate(e=>{
    const caja=e.getBoundingClientRect();
    let libres=0;
    for(let i=0;i<10;i++)for(let j=0;j<10;j++){
      if(e.contains(document.elementFromPoint(caja.x+(i+.5)*caja.width/10,caja.y+(j+.5)*caja.height/10))) libres++;
    }
    const interferencias=[...document.querySelectorAll(".herramientas button,.zoom button,.minimapa button,.ultimo-cambio button")]
      .filter(b=>{
        const r=b.getBoundingClientRect();
        return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }).map(b=>b.getAttribute("aria-label")||b.textContent);
    return {libres,interferencias,centro:e.contains(document.elementFromPoint(caja.x+caja.width/2,caja.y+caja.height/2)),ancho:caja.width,alto:caja.height};
  });
}

const pantallas=[[320,640],[360,640],[360,720],[375,667],[390,844],[412,915],[1240,900]];
for(const [width,height] of pantallas) test("C-171 · primer toque y controles a "+width+" × "+height,async t=>{
  const archivo=join(await proyecto(t),"estaciones.filum"), bytes=dibujo(width===1240?{x:1000,y:72}:undefined);
  await writeFile(archivo,bytes);
  const {pagina:p}=await abrir(t,archivo,"/",{viewport:{width,height},hasTouch:true,reducedMotion:"reduce"});
  p.setDefaultTimeout(5500);
  const primero=p.locator('.nodo[data-paso="p0"]');
  await primero.waitFor();
  await p.locator(".ultimo-cambio").waitFor();
  const area=await medir(primero);
  t.diagnostic(JSON.stringify({width,height,...area}));
  if(process.env.FILUM_CAPTURA)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"inicio-"+width+"-"+height+".png")});
  assert.ok(area.centro);
  assert.equal(area.libres,100);
  assert.deepEqual(area.interferencias,[]);
  assert.ok(area.alto>=44 && area.ancho>=44);
  await primero.tap({timeout:1800});
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(),"Registrar entrada");
  if (width<800) assert.equal((await medir(primero)).libres,100,"La selección debe verse con el panel abierto");
  if(process.env.FILUM_CAPTURA && width===320)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"panel.png")});
  const zoom=p.getByRole("button",{name:"Ver todo",exact:true});
  await zoom.tap({timeout:1800});
  await p.waitForFunction(()=>!document.querySelector('[title="Restablecer zoom"]').innerText.includes("100%"));
  await p.getByRole("button",{name:"Minimapa",exact:true}).tap({timeout:1800});
  await p.locator(".mini-plano").waitFor();
  await p.locator(".mini-plano").press("Home");
  await p.locator(".mini-plano").waitFor({state:"hidden"});
  assert.deepEqual((await medir(primero)).interferencias,[]);
  assert.equal(await readFile(archivo,"utf8"),bytes);
});

test("C-171 · la revisión cuenta qué se verá, los detalles quedan al alcance del teclado y Escape restaura el foco",async t=>{
  const archivo=join(await proyecto(t),"registro.filum");
  await writeFile(archivo,dibujo());
  const {pagina:p,url}=await abrir(t,archivo,"/",{viewport:{width:375,height:667},hasTouch:true,reducedMotion:"reduce"});
  p.setDefaultTimeout(6000);
  const call=await cliente(url);
  await p.locator('[data-paso="p0"]').press("Enter");
  await call("proponer_contrato",{...identidad(await seleccionado(call,"p0")),operacion:"entradas",
    contenido:{cambio:"Mostrar el saldo",conservar:"El historial",criterios:["Quedan ocho unidades","Se conserva la fecha"],
      procedimientos:{K1:["node","--test","saldo.test.mjs"]},motivo:"Ver el saldo al recibir"}});
  const boton=p.getByRole("button",{name:"Revisar para aprobar"});
  await boton.press("Enter");
  const revision=p.locator(".revision-contrato");
  await revision.waitFor();
  assert.ok(await revision.evaluate(e=>e===document.activeElement));
  assert.match(await revision.innerText(),/Mostrar el saldo/);
  assert.match(await revision.innerText(),/El historial/);
  assert.match(await revision.innerText(),/Quedan ocho unidades/);
  await revision.getByText("1 de 2 criterios con comprobación", {exact:false}).waitFor();
  if(process.env.FILUM_CAPTURA)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"revisar.png")});
  const hash=revision.getByText("Texto exacto y huella",{exact:true});
  const detalle=revision.locator("details").filter({has:p.getByText("Texto exacto y huella",{exact:true})});
  assert.equal(await detalle.locator("pre").isVisible(),false);
  await hash.press("Enter");
  await detalle.locator("pre").waitFor();
  assert.match(await detalle.innerText(),/saldo.test.mjs/);
  await revision.getByRole("button",{name:"Ir a las opciones de aprobación"}).press("Enter");
  const destino=revision.locator(".autorizacion-local").first();
  assert.ok(await destino.evaluate(e=>document.activeElement===e));
  assert.match(await destino.innerText(),/saldo.test.mjs/);
  if(process.env.FILUM_CAPTURA)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"decision.png")});
  await p.keyboard.press("Escape");
  await revision.waitFor({state:"hidden"});
  await p.waitForFunction(()=>document.activeElement?.textContent==="Revisar para aprobar");
  await guardar(p);
  const copia=await readFile(archivo,"utf8");
  for(const [width,height] of pantallas.slice(0,6)){
    await p.setViewportSize({width,height});
    await p.reload();
    await p.locator(".ultimo-cambio").waitFor();
    const primero=p.locator('[data-paso="p0"]');
    const area=await medir(primero);
    t.diagnostic(JSON.stringify({borrador:true,width,height,...area}));
    if(process.env.FILUM_CAPTURA)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"borrador-"+width+"-"+height+".png")});
    assert.ok(area.alto>=44 && area.centro);
    assert.deepEqual(area.interferencias,[]);
    assert.equal(area.libres,100);
    await primero.tap({timeout:1800});
    await boton.tap();
    await revision.waitFor();
    await p.keyboard.press("Escape");
    await p.waitForFunction(()=>document.activeElement?.textContent==="Revisar para aprobar");
  }
  assert.equal(await readFile(archivo,"utf8"),copia);
});
