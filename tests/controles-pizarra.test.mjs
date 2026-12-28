// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {abrir, proyecto} from "./ayudas.mjs";

test("C-122 · Ver todo deja accesible el último paso tras desplegar el minimapa", async t=>{
  const archivo=join(await proyecto(t),"vuelta.filum");
  const pasos=Array.from({length:9}, (_,i)=>({
    id:"p"+i, nombre:"Estación "+(i+1), tipo:"accion", x:100+i*360, y:120+i*105,
  }));
  const conexiones=pasos.slice(1).map((p,i)=>({
    id:"t"+i, desde:pasos[i].id, hasta:p.id, etiqueta:"Tramo "+(i+1),
  }));
  await writeFile(archivo,JSON.stringify({formato:7,id:"travesia",pasos,conexiones}));
  const {pagina:p}=await abrir(t,archivo,"/",{viewport:{width:963,height:580}});
  const boton=p.getByRole("button",{name:"Minimapa",exact:true});
  const plano=p.locator(".mini-plano");
  await plano.waitFor();
  await boton.click();
  await boton.click();
  await plano.press("ArrowRight");
  await p.waitForFunction(()=>document.querySelector(".papel .scroll").scrollLeft>300);
  await p.getByRole("button",{name:"Ver todo",exact:true}).click();
  await p.waitForFunction(()=>!document.querySelector('.zoom [title="Restablecer zoom"]').innerText.includes("100%"));
  const ultimo=p.locator('[data-paso="p8"]');
  const tapa=await ultimo.evaluate(e=>{
    const r=e.getBoundingClientRect();
    const encima=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return encima?.closest(".minimapa,.zoom")?.className??null;
  });
  assert.equal(tapa,null,"Un control tapa el último paso");
  assert.equal(await boton.getAttribute("aria-expanded"),"false");
  await ultimo.click({timeout:3000});
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(),"Estación 9");
  await p.waitForFunction(()=>{
    const e=document.querySelector('[data-paso="p8"]');
    const r=e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  },null,{timeout:2400});
  await boton.click();
  await plano.waitFor({timeout:2400});
});

test("Panel, zoom bajo el puntero y herramientas con teclado en escritorio y móvil", async t => {
  const repo=await proyecto(t);
  const archivo=join(repo,"controles.filum");
  await writeFile(archivo, JSON.stringify({formato:1,id:"controles",pasos:[
    {id:"caja",nombre:"Registro",tipo:"accion",x:450,y:300,regla:"",motivo:"",borrador:"",fuente:""}
  ],conexiones:[]}));
  const {pagina:p}=await abrir(t,archivo,"/");
  await p.getByText("Pizarra MCP · controles.filum").waitFor();
  const caja=p.locator('[data-paso="caja"]');
  await caja.click();
  const panel=p.locator("#detalles-diseno"), borde=p.getByRole("separator",{name:"Tamaño del panel de detalles"});
  const ancho=async()=>(await panel.boundingBox()).width;
  const antes=await ancho();
  const r=await borde.boundingBox(), x=r.x+r.width/2, y=r.y+r.height/2;
  await p.mouse.move(x,y); await p.mouse.down(); await p.mouse.move(x-85,y,{steps:6}); await p.mouse.up();
  assert.ok(Math.abs(await ancho()-antes-85)<2);
  await borde.press("ArrowLeft");
  const ampliado=await ancho();
  assert.ok(Math.abs(ampliado-antes-101)<2);
  if (process.env.FILUM_CAPTURAS_CONTROLES)
    await p.screenshot({path:join(process.env.FILUM_CAPTURAS_CONTROLES,"panel-escritorio.png")});
  await p.reload();
  await caja.click();
  assert.equal(await ancho(),ampliado);
  const nombre=p.getByLabel("Nombre del paso");
  await nombre.fill("Paso "); await nombre.press("5");
  assert.equal(await nombre.inputValue(),"Paso 5");
  await p.locator(".papel .scroll").focus();
  const labels=["Seleccionar","Mover vista","Acción","Decisión","Flecha"];
  for (const [indice, label] of labels.entries()) {
    await p.keyboard.press(String(indice+1));
    if(indice<2){
      const cursor=await p.locator(".papel .scroll").evaluate(e=>getComputedStyle(e).cursor);
      assert.match(cursor,/data:image\/svg/);
      assert.match(decodeURIComponent(cursor),/#392d56/);
      assert.match(cursor,indice===0?/default$/:/grab$/);
    }
    assert.equal(await p.getByRole("button",{name:label,exact:true}).getAttribute("aria-pressed"),"true");
  }
  const centro=async()=>{const b=await caja.boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};
  const punto=await centro();
  await p.mouse.move(punto.x,punto.y); await p.keyboard.down("Control");
  await p.mouse.wheel(0,-90); await p.keyboard.up("Control");
  await p.getByRole("group",{name:"Zoom del lienzo"}).getByTitle("Restablecer zoom").filter({hasText:"120%"}).waitFor();
  const despues=await centro();
  assert.ok(Math.hypot(despues.x-punto.x,despues.y-punto.y)<2);
  await p.setViewportSize({width:390,height:820});
  await p.waitForFunction(()=>document.querySelector("[role=separator][aria-controls]")?.getAttribute("aria-orientation")==="horizontal");
  const alto=(await panel.boundingBox()).height;
  await borde.press("ArrowUp");
  assert.ok(Math.abs((await panel.boundingBox()).height-alto-16)<2);
  assert.ok((await panel.boundingBox()).width <=390);
  if (process.env.FILUM_CAPTURAS_CONTROLES)
    await p.screenshot({path:join(process.env.FILUM_CAPTURAS_CONTROLES,"panel-movil.png")});
});
