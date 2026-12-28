// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React from "react";
import type {Contenido} from "./contratos";
import {t} from "./idioma";

type Fila = NonNullable<Contenido["impacto"]>[number];

export function AlcanceEditable({valor, cambiar}: {valor:Contenido; cambiar:(c:Contenido)=>void}) {
  const filas=valor.impacto ?? [];
  const usos = {
    crear:t("Crear","Create"), modificar:t("Modificar","Modify"),
    consultar:t("Consultar","Read"), comprobar:t("Comprobar","Check"),
    revisar:t("Por revisar","Needs review"),
  };
  const asignar=(impacto:Fila[])=>cambiar({...valor,impacto,acotado:true});
  const editar=(n:number,v:Partial<Fila>)=>asignar(filas.map((f,i)=>i===n?{...f,...v}:f));
  return <details className="alcance-editable">
    <summary>{t("Archivos y permisos","Files and permissions")} · {filas.length}</summary>
    <p>{t("Crear permite añadir una ruta nueva. Consultar y comprobar permiten leer sin editar.", "Create allows a new file. Read and check allow reading without editing.")}</p>
    {filas.map((f,n)=><fieldset key={n}>
      <legend>{t("Archivo ","File ")}{n+1}</legend>
      <label>{t("Ruta del proyecto","Project path")}<input required value={f.ruta} onChange={e=>editar(n,{ruta:e.target.value})}/></label>
      <label>{t("Permiso","Permission")}<select value={f.uso} onChange={e=>editar(n,{uso:e.target.value as Fila["uso"]})}>
        {Object.entries(usos).map(([uso,nombre])=><option key={uso} value={uso}
          disabled={valor.solo_comprobar && ["crear","modificar"].includes(uso)}>{nombre}</option>)}
      </select></label>
      <label>{t("Para qué","Purpose")}<input required value={f.razon} onChange={e=>editar(n,{razon:e.target.value})}/></label>
      <button type="button" onClick={()=>asignar(filas.filter((_,i)=>n!==i))}>{t("Quitar ruta","Remove path")}</button>
    </fieldset>)}
    <button type="button" onClick={()=>asignar([...filas,{ruta:"",uso:valor.solo_comprobar?"consultar":"crear",razon:""}])}>{t("Añadir archivo","Add file")}</button>
  </details>;
}
