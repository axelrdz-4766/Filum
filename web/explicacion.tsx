import { t as tr } from "./idioma";
import { nombrePerfil } from "./perfil";
import React, {useEffect, useRef, useState} from "react";
import {api, doc} from "./beta";
import {aplicarLenguaje, type Ficha, type Lenguaje, type Mapa} from "./mapa";

function actual(f:Ficha, clave:string) {
  if (clave==="accion") return f.nombre;
  if (clave.startsWith("paso:")) return f.flujo?.pasos.find(p=>p.id===clave.slice(5))?.nombre;
  return f.flujo?.relaciones.find(r=>r.id===clave.slice(9))?.etiqueta;
}

export function MejorarLenguaje({mapa,accion}:{mapa:Mapa;accion:Ficha}){
  const dialogo=useRef<HTMLDialogElement>(null);
  const turno=useRef(0);
  const [progreso,estado]=useState("");
  const [lote,ver]=useState<Map<string,Lenguaje>>(new Map());
  useEffect(()=>()=>{ turno.current++; },[mapa,accion]);
  async function proponer(todas:boolean){
    const n=++turno.current;
    const lista=todas ? Object.values(mapa.acciones) : [accion];
    const propuestas=new Map<string,Lenguaje>();
    ver(propuestas);
    dialogo.current?.showModal();
    try {
      for(const f of lista) {
        estado(tr("Revisando ","Reviewing ")+(propuestas.size+1)+tr(" de "," of ")+lista.length+" · "+f.nombre);
        const l=await api<Lenguaje>("/api/mapa/lenguaje",{ficha:f,automatico:true});
        if (n!==turno.current || doc?.mapa!==mapa) return;
        propuestas.set(f.id,l);
      }
      ver(new Map(propuestas));
      estado(tr("Compara los rótulos. La regla y sus fuentes se conservan.","Compare the labels. The rule and its sources are preserved."));
    }catch(e){if(n===turno.current)estado(tr("Se conservó el dibujo. ","The drawing was preserved. ")+String(e));}
  }
  return <details className="pulir-lenguaje">
    <summary>{tr("Mejorar lenguaje","Improve wording")}</summary>
    <p>{nombrePerfil()} {tr("leerá el texto del mapa. Podrás revisar los cambios antes de incorporarlos.","will read the map text. You can review changes before applying them.")}</p>
    <button onClick={()=>proponer(false)}>{tr("Esta acción","This action")}</button>
    <button onClick={()=>proponer(true)}>{tr("Todo el mapa","Entire map")}</button>
    <dialog ref={dialogo} className="ver-lenguaje" aria-label={tr("Revisar lenguaje","Review wording")}
      onClose={()=>{turno.current++;ver(new Map());}}>
      <h2>{tr("Mejorar lenguaje","Improve wording")}</h2>
      <p role="status">{progreso}</p>
      {[...lote].map(([id,l])=><section key={id}>
        <h3>{mapa.acciones[id].nombre}</h3>
        {Object.entries(l.textos).map(([clave,t])=><div key={clave}>
          <span>{actual(mapa.acciones[id],clave)}</span> → <strong>{t.nombre}</strong>
          {t.explicacion && <p>{t.explicacion}</p>}
        </div>)}
      </section>)}
      <footer>
        <button onClick={()=>dialogo.current?.close()}>{tr("Descartar","Discard")}</button>
        {!!lote.size && <button className="primario" onClick={()=>{
          dialogo.current?.close();
          aplicarLenguaje(mapa,lote);
        }}>{tr("Aplicar al dibujo","Apply to drawing")}</button>}
      </footer>
    </dialog>
  </details>;
}
