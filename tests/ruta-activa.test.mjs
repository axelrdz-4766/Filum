import test from "node:test";
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {abrir,proyecto} from "./ayudas.mjs";

const fuentes=[{ruta:"a.ts",linea:1,rol:"responsable",huella:"a".repeat(64)}];
function mapa(n,m){
  const pasos=Array.from({length:n},(_,i)=>({id:"p"+i,nombre:["Recibir texto","¿Qué quitar?","Recortar el texto","Confirmar el cambio"][i]??("Transformar fragmento "+i),
    tipo:i===1||i===8?"decision":i===n-1?"resultado":"accion"}));
  const relaciones=[];
  function enlace(i,j,etiqueta){
    relaciones.push({id:"e"+relaciones.length,desde:"p"+i,hasta:"p"+j,tipo:"secuencia",etiqueta,fuentes});
  }
  for(let i=0;i<n-1;i++) enlace(i,i+1,i===1?"Sólo el inicio":"Continúa");
  enlace(1,2,"Sólo el final");enlace(1,2,"Ambos extremos");
  enlace(8,1,"Reintentar");
  while(relaciones.length<m) enlace(9+relaciones.length%(n-10),n-1,"Terminar "+relaciones.length);
  const flujo={inicio:"p0",lectura:["p0","p1","p2"],pasos,relaciones};
  return {id:"d",formato:4,pasos:[],conexiones:[],mapa:{version:"1",raices:["a"],acciones:{a:{id:"a",nombre:"Transformar texto",fuentes,flujo}},
    responsabilidades:[{id:"area",nombre:"Edición",acciones:["a"],proposito:"Preparar el contenido"}]}};
}
for(const [width,n,m] of [[1240,39,62],[390,31,47]])test("Ruta · "+width+" px · "+n+" pasos y "+m+" conexiones",async t=>{
  const repo=await proyecto(t), archivo=join(repo,"ejemplo.filum");
  await writeFile(archivo,JSON.stringify(mapa(n,m)));
  const {pagina:p}=await abrir(t,archivo,"/",{viewport:{width,height:850},reducedMotion:"reduce"});
  const campo=p.getByRole("searchbox");
  await campo.fill("Transformar texto");
  await campo.press("Enter");
  await p.locator('.papel[data-disposicion=elk] [data-paso=p1]').waitFor();
  const papel=p.locator(".papel"), mini=p.getByRole("button",{name:"Minimapa"});
  if((await mini.getAttribute("aria-expanded"))==="false")await mini.click();
  const zona=papel.locator(".scroll"),pos=()=>zona.evaluate(e=>[e.scrollLeft,e.scrollTop]);
  const z=papel.getByRole("group",{name:"Zoom del lienzo"}).getByTitle("Restablecer zoom");
  const plano=p.locator(".mini-plano");
  await plano.waitFor();
  assert.ok(parseInt(await z.innerText(),10)>=85);
  assert.equal(await papel.locator(".nodo").count(),n);
  assert.equal(await papel.locator(".edge").count(),m);
  assert.equal(await papel.locator('.edge[data-trayecto="activo"]').count(),1);
  const a=await pos();
  await plano.press("ArrowDown");
  assert.notDeepEqual(await pos(),a);
  const r=await plano.boundingBox();
  await p.mouse.move(r.x+30,r.y+20);await p.mouse.down();
  await p.mouse.move(r.x+r.width/2,r.y+r.height*.7,{steps:4});await p.mouse.up();
  assert.ok((await pos())[1]>a[1]);
  await p.getByRole("button",{name:"Ver todo",exact:true}).click();
  assert.ok(parseInt(await z.innerText(),10)<85);
  await p.getByRole("button",{name:"Volver a la ruta"}).click();
  assert.equal(await z.innerText(),"100%");
  const antes=await pos();
  const salidas=p.getByRole("region",{name:"Ruta activa"});
  await salidas.getByRole("button",{name:/Sólo el final/}).click();
  await papel.locator('[data-paso=p8][aria-pressed=true]').waitFor();
  await papel.locator('[data-conexion="mapa:relacion:e'+(n-1)+'"][data-trayecto=activo]').waitFor();
  assert.equal(await papel.locator('[data-conexion="mapa:relacion:e1"]').getAttribute("data-trayecto"),"alternativa");
  await salidas.getByText("Volver al desvío").click();
  assert.deepEqual(await pos(),antes);
  if(process.env.FILUM_CAPTURAS)await p.screenshot({path:join(process.env.FILUM_CAPTURAS,"ruta-"+width+".png")});
});

for(const locale of ["es-MX","en-US"])test("Ruta móvil · acciones de zoom con la ruta activa en "+locale,async t=>{
  const en = locale.startsWith("en");
  const repo=await proyecto(t), archivo=join(repo,"ruta.filum");
  await writeFile(archivo,JSON.stringify(mapa(31,47)));
  const {pagina:p}=await abrir(t,archivo,"/",{locale,viewport:{width:360,height:810},reducedMotion:"reduce"});
  p.setDefaultTimeout(6500);
  const campo=p.getByRole("searchbox");
  await campo.fill("Transformar texto");
  await campo.press("Enter");
  await p.locator(".papel[data-disposicion=elk] [data-paso=p1]").waitFor();
  const zoom=p.getByRole("group",{name:en?"Canvas zoom":"Zoom del lienzo"});
  const volver=zoom.getByRole("button",{name:en?"Back to path":"Volver a la ruta"});
  const seguir=zoom.getByRole("button",{name:en?"Follow flow":"Seguir recorrido"});
  await volver.waitFor();
  await seguir.waitFor();
  if(process.env.FILUM_CAPTURA)await p.screenshot({path:join(process.env.FILUM_CAPTURA,"ruta-360-"+locale+".png"),animations:"disabled"});
  const ruta=p.getByRole("navigation",{name:en?"Map path":"Ruta del mapa"});
  assert.ok(await ruta.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await ruta.getByRole("button",{name:en?"Repository map":"Mapa del repo"}).waitFor();
  const acceso = await zoom.evaluate(el=>Array.from(el.querySelectorAll("button"),btn=>{
    const r=btn.getBoundingClientRect();
    return {nombre:btn.title||btn.textContent,visible:r.left>=0 && r.right<=innerWidth &&
      btn.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  }));
  assert.ok(acceso.every(b=>b.visible),JSON.stringify(acceso));
  assert.equal(await seguir.locator("span").isVisible(),false);
  const reset=zoom.getByTitle(en?"Reset zoom":"Restablecer zoom");
  await zoom.getByRole("button",{name:en?"Zoom out":"Alejar"}).click();
  await reset.click();
  assert.equal(await reset.innerText(),"100%");
});
