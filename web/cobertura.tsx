// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React from "react";
import { t } from "./idioma";
import type {Escenario, Cobertura} from "./contratos";

function Valores({texto}:{texto:string}) {
  let datos: unknown;
  try { datos=JSON.parse(texto); } catch { return <>{texto}</>; }
  if(datos===null || typeof datos!=="object")return <>{texto}</>;
  return <pre>{JSON.stringify(datos,null,2)}</pre>;
}

export function EjemploDelCriterio({ejemplo,nivel,antes=false}:{ejemplo?:Escenario;nivel?:Cobertura;antes?:boolean}) {
  if(!ejemplo) return null;
  const texto = nivel==="directa"
    ? (antes?t("Cobertura directa propuesta","Proposed direct coverage"):t("Cobertura directa","Direct coverage"))
    : nivel==="parcial"?t("Cobertura parcial","Partial coverage"):t("Ejemplo pendiente","Example pending");
  return <div className="ejemplo-criterio" data-cobertura={nivel}>
    <b>{texto}</b>
    <div>{t("Entrada","Input")} · {ejemplo.solicitado.unidad} <Valores texto={ejemplo.solicitado.entrada}/></div>
    <div>{t("Resultado esperado","Expected result")} · <Valores texto={ejemplo.solicitado.resultado}/></div>
    {ejemplo.probado && nivel!=="directa" && <span>{t("La prueba usa ","The test uses ")}{ejemplo.probado.entrada} · {ejemplo.probado.unidad} → {ejemplo.probado.resultado}</span>}
    {ejemplo.caso && <small>{ejemplo.caso} · {ejemplo.evidencia}</small>}
  </div>;
}
