// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React from "react";
import type { Documento } from "./beta";
import { t } from "./idioma";
import type { Nivel } from "./mapa";

export type Subflujo = { id: string; padre?: string; paso: string; dibujo: Nivel };
export function hijosDe(d: Documento, padre?: string) {
  return d.subflujos?.filter(s => s.padre === padre) ?? [];
}
export function contextoManual(d: Documento, nivel?: Subflujo) {
  const padre = nivel?.padre && d.subflujos?.find(s=>s.id===nivel.padre);
  const pasos = padre ? padre.dibujo.pasos : d.pasos;
  return {
    manual:true,
    subflujo: nivel && {id:nivel.id, padre:nivel.padre, paso:nivel.paso, nombre:pasos.find(p=>p.id===nivel.paso)?.nombre},
    interiores:hijosDe(d,nivel?.id).map(({id,paso})=>({id,paso})),
  };
}

export function RutaManual({d, actual, ir, deshacer}:{
  d:Documento;
  actual:Subflujo;
  ir:(id?:string,paso?:string)=>void;
  deshacer:()=>void;
}) {
  const ruta: Subflujo[]=[];
  const niveles=new Map(d.subflujos?.map(s=>[s.id,s]));
  for(let s:Subflujo|undefined=actual;s;s=s.padre? niveles.get(s.padre):undefined) ruta.push(s);
  const camino=ruta.reverse();
  const ultimo=d.subflujos?.at(-1)===actual;
  return <nav className="barra-mapa ruta-manual" aria-label={t("Ruta del subflujo","Subflow path")}>
    <button onClick={()=>ir(actual.padre,actual.paso)} aria-label={t("Volver al nivel anterior","Back to parent")}>←</button>
    <div className="niveles-manuales">
      <button onClick={()=>ir()}>{t("Pizarra","Board")}</button>
      {camino.map((s,i)=>{
        const pasos=i ? camino[i-1].dibujo.pasos : d.pasos;
        const nombre=pasos.find(p=>p.id===s.paso)?.nombre;
        return <button key={s.id} aria-current={s===actual?"page":undefined} title={nombre}
          onClick={()=>ir(s.id)}>{nombre}</button>;
      })}
    </div>
    {!hijosDe(d,actual.id).length && <button type="button" className="deshacer-nivel" onClick={()=>{
      if(actual.dibujo.pasos.length && !confirm(t("¿Retirar este subflujo y sus pasos? La figura de origen se conserva.","Remove this subflow and its steps? The parent shape will stay.")))return;
      deshacer();
    }}>{ultimo ? t("Deshacer creación del subflujo","Undo subflow creation") : t("Retirar subflujo", "Remove subflow")}</button>}
  </nav>;
}
