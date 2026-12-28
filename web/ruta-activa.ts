import type {Conexion, Grafo} from "./beta";
import type {Ficha} from "./mapa";

export type RutaActiva = {pasos:string[]; flechas:string[]; fin:"decisión"|"ciclo"|"resultado"|"límite"|"subacción"};
// Sólo secuencias observadas. Dos aristas con el mismo destino siguen siendo alternativas.
export function trazar(g:Grafo, f:Ficha, inicio:string, primera?:string, guiada=false):RutaActiva {
  const flujo=f.flujo!;
  const pasos=new Map(g.pasos.map(p=>[p.id,p]));
  const saltos=new Map(flujo.relaciones.filter(r=>r.tipo==="secuencia").map(r=>["mapa:relacion:"+r.id,r]));
  const salidas=new Map<string,Conexion[]>();
  for(const c of g.conexiones){
    const r=saltos.get(c.id);
    if(r?.desde!==c.desde || r.hasta!==c.hasta) continue;
    const lista=salidas.get(c.desde)??[];
    lista.push(c);
    salidas.set(c.desde,lista);
  }
  const ruta:RutaActiva={pasos:[inicio], flechas:[],fin:"límite"};
  const visitados=new Set([inicio]);
  const anclas=[...(guiada ? flujo.lectura??[]:[])];
  function alcanza(id:string,hasta:string){
    const cola=[id], vistos=new Set(visitados);
    while(cola.length){
      const p=cola.pop()!;
      if(vistos.has(p)) continue;
      if(p===hasta)return true;
      vistos.add(p);
      for(const c of salidas.get(p)??[])cola.push(c.hasta);
    }
    return false;
  }
  let id=inicio;
  while(pasos.has(id)){
    if(anclas[0]===id) anclas.shift();
    if(!primera){
      if(pasos.get(id)?.tipo==="resultado"){ruta.fin="resultado";break;}
      if(f.profundidad?.limites?.some(l=>l.desde===id))break;
      // Una subacción es un límite salvo que la guía del padre acredite una
      // continuación única hasta su siguiente ancla en este mismo nivel.
      if(flujo.pasos.find(p=>p.id===id)?.accion){
        const siguientes=salidas.get(id)??[];
        if(!guiada || !anclas.length || siguientes.filter(c=>alcanza(c.hasta,anclas[0])).length!==1){
          ruta.fin="subacción";
          break;
        }
      }
    }
    const lista=salidas.get(id)??[];
    let elegidas=lista;
    if(primera) elegidas=lista.filter(c=>c.id===primera);
    else if(lista.length>1 && anclas.length) elegidas=lista.filter(c=>alcanza(c.hasta,anclas[0]));
    if(elegidas.length!==1 || (!primera && !guiada && pasos.get(id)?.tipo==="decision")){
      if(lista.length)ruta.fin="decisión";
      break;
    }
    primera=undefined;
    const c=elegidas[0];
    ruta.flechas.push(c.id);
    id=c.hasta;
    ruta.pasos.push(id);
    if(visitados.has(id)){ruta.fin="ciclo";break;}
    visitados.add(id);
  }
  return ruta;
}
