import { estadoResultado } from "./guardado";
import { avisoMotor } from "./diagnostico";
import { EjemploDelCriterio } from "./cobertura";
import { estadoVisible } from "./resultado";
import { t, ramaVisible } from "./idioma";
import { ContinuarFallo, PuntoDelCriterio } from "./ubicaciones";
import { modos } from "./perfil";
import { etiquetas, tono, textoResultado } from "./resultado";
import { RevisarEntrega } from "./revisar-entrega";
import React, { useState } from "react";
import { api, cambio, doc, mostrar, type Documento } from "./beta";
import { sesionActual } from "./compartir";
export type Recibo = {
  traza?: {
    reclamante?: string;
    entregante?: string;
    modo: import("./perfil").Modo;
    conexion: "filum" | "mcp" | "codex" | "gemini" | "claude" | "api" | "ollama";
    perfil?: string;
    ubicaciones: Record<string, import("./contratos").Ubicacion>;
    copia_aislada?: string;
  };
  captura?: { cuando_ms: number; anterior?: string };
  fuentes_aplicadas?: Record<string, string | null>;
  intento: string;
  contrato: string;
  revision: number;
  sello: string;
  partida: { rama: string; commit: string | null };
  probado: { rama: string; commit: string | null };
  arbol: string | null;
  estado: string;
  diagnosticos?: {accion: "sintaxis_js"|"sintaxis_python"|"revisar_diff"; ruta:string; estado:string}[];
  criterios: {
    id: string;
    criterio: string;
    cobertura?: import("./contratos").Cobertura;
    estado_procedimiento?: string;
    procedimiento: string[];
    entradas?: Record<string, string | null>;
    estado: string;
    detalle: string;
  }[];
  artefactos: Record<string, string>;
  aceptacion_humana?: string;
};
// Las horas ausentes permanecen sin atribuir. El orden de los UUID no da la cronología.
export function porFecha(a: Recibo, b: Recibo) {
  return (b.captura?.cuando_ms ?? 0) - (a.captura?.cuando_ms ?? 0);
}
export function integrar(d: Documento, recibos: Recibo[]) {
  let agregado = false;
  for (const r of recibos) {
    const anteriores = (d.ejecuciones ??= []);
    if (!anteriores.some((v) => v.intento === r.intento)) {
      anteriores.push(r);
      if (r.traza && d.formato < 9) d.formato = 9;
      else if (d.formato < 8 && r.captura) d.formato = 8;
      else if (d.formato < 6) d.formato = 6;
      agregado = true;
    }
  }
  return agregado;
}
export async function recoger(d: Documento) {
  if (!d.contratos?.some((c) => c.revisiones.some((r) => r.sello))) return;
  const recibos = await api<Recibo[]>("/api/ejecuciones/recibos", {
    sesion: sesionActual(),
    documento_id: d.id,
  });
  if (integrar(d, recibos) && d === doc) {
    cambio();
    mostrar();
  }
}
function verAnterior(boton: HTMLElement, intento: string) {
  const panel = boton.closest(".intento-contrato, .historial");
  const recibos = panel?.querySelectorAll<HTMLDetailsElement>(".resultado-contrato");
  const ficha = Array.from(recibos ?? []).find(el => el.dataset.intento === intento);
  if (!ficha) return;
  const grupo = ficha.closest<HTMLDetailsElement>(".otros-recibos");
  if (grupo) grupo.open = true;
  ficha.open = true;
  ficha.querySelector("summary")?.focus();
}

export function FichaRecibo({
  r,
  local = false,
  copia,
}: {
  r: Recibo;
  local?: boolean;
  copia?: boolean | null;
}) {
  const [aviso, decir] = useState("");
  const revision = doc?.contratos
    ?.find((c) => c.id === r.contrato)
    ?.revisiones.find((v) => v.sello === r.sello);
  const anterior = doc?.ejecuciones?.find(v => v.intento === r.captura?.anterior && v.sello === r.sello && v.contrato === r.contrato);
  const impacto = revision?.contenido.impacto ?? [];
  const fallo=r.criterios.find(k=>k.estado_procedimiento==="falló"||k.estado==="falló");
  const aplicadas = Object.keys(r.fuentes_aplicadas ?? {});
  const planeadas = impacto
    .filter((i) => i.uso === "modificar" || i.uso === "crear")
    .map((i) => i.ruta);
  const sinTocar = planeadas.filter((ruta) => !aplicadas.includes(ruta));
  async function exportar() {
    try {
      const v = await api<{ ruta: string }>("/api/ejecuciones/exportar", {
        sesion: sesionActual(),
        documento_id: doc?.id,
        intento: r.intento,
      });
      decir(t("Evidencia guardada en ", "Evidence saved in ") + v.ruta);
    } catch (e) {
      decir(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <>
      <details className="resultado-contrato" data-intento={r.intento} data-estado={tono(r.estado)}>
        <summary>
          <span className="nombre-resultado">
            {t("Resultado de r", "Result for r")}{r.revision} · {r.intento.slice(0, 8)}
          </span>
          <strong>{etiquetas[r.estado] ?? r.estado} {t("· registro original", "· original record")}</strong>
          <span className="recuento-resultado">{textoResultado(r)}</span>
          {doc && <small className="estado-archivo" role="status">{estadoResultado(doc, r)}</small>}
          <span className="pista-recibo">{t("Ver comprobaciones y evidencia", "View checks and evidence")}</span>
        </summary>
        {anterior && <button type="button" onClick={e=>verAnterior(e.currentTarget,anterior.intento)}>
          {t("Ver intento anterior · ", "View previous attempt · ")}{anterior.intento.slice(0,8)}
        </button>}
        {r.traza && (
          <div className="origen-recibo">
            {
              {
                mcp: t("Cliente MCP", "MCP client"),
                filum: t("Filum · solo comprobar", "Filum · checks only"),
                codex: "Codex",
                claude: "Claude Code",
                gemini: "Gemini CLI",
                api: t("API compatible", "Compatible API"),
                ollama: t("Ollama local", "Local Ollama"),
              }[r.traza.conexion]
            }
            {" · "}
            {modos[r.traza.modo]}
            {r.traza.reclamante && <small>{t("Lo tomó el chat", "Claimed by chat")} {r.traza.reclamante}</small>}
            {r.traza.entregante && <small>{t("Entregó el chat", "Submitted by chat")} {r.traza.entregante}</small>}
            {r.traza.perfil && (
              <small>{t("Perfil", "Profile")} {r.traza.perfil.slice(0, 8)}</small>
            )}
            {r.traza.copia_aislada && (
              <small>
                {copia
                  ? t("Propuesta aislada disponible en este equipo.", "Isolated proposal available on this computer.")
                  : !local || copia === false
                    ? t("La copia aislada no está en este equipo o cambió. El resultado se conserva.", "The isolated copy is missing or changed on this computer. The result is preserved.")
                    : t("La copia aislada se conserva en el equipo original.", "The isolated copy remains on the original computer.")}
              </small>
            )}
          </div>
        )}
        <p>
          {ramaVisible(r.probado.rama)} · {r.probado.commit?.slice(0, 7) ?? t("sin commit", "no commit")} ·{" "}
          {r.arbol
            ? t("Copia de trabajo ", "Working copy ") + r.arbol.slice(0, 12)
            : r.traza?.copia_aislada
              ? t("Copia aislada ", "Isolated copy ") + r.traza.copia_aislada.slice(0, 12)
              : t("Sin versión comprobada", "No verified version")}
        </p>
        {aplicadas.length > 0 && (
          <details>
            <summary>{t("Archivos modificados ·", "Changed files ·")} {aplicadas.length}</summary>
            <ul>
              {aplicadas.map((ruta) => (
                <li key={ruta}>
                  <code>{ruta}</code>
                  {impacto.length > 0 && !planeadas.includes(ruta) && (
                    <strong> {t("· Cambio adicional por revisar", "· Additional change to review")}</strong>
                  )}
                </li>
              ))}
            </ul>
            {sinTocar.length > 0 && (
              <p>{t("Previstos sin modificar ·", "Expected but unchanged ·")} {sinTocar.join(", ")}</p>
            )}
          </details>
        )}
        {fallo && <p><strong>{t("Primer fallo","First failure")} · {fallo.id}</strong> · {fallo.criterio}</p>}
        <ul>
          {r.criterios.map((k) => (
            <li key={k.id} data-dictamen={k.estado}>
              <strong>
                {k.id} · {estadoVisible(k.estado)}
              </strong>{" "}
              {k.criterio}
              {k.estado_procedimiento && <div>{t("Procedimiento","Procedure")} · {estadoVisible(k.estado_procedimiento)}</div>}
              <EjemploDelCriterio ejemplo={revision?.contenido.escenarios?.[k.id]} nivel={k.cobertura}/>
              <br />
              {avisoMotor(k.detalle, r.estado)}
              {k.estado === "falló" ? (
                <ContinuarFallo r={r} k={k} />
              ) : (
                revision && (
                  <PuntoDelCriterio
                    origenes={revision.origenes}
                    u={r.traza?.ubicaciones[k.id]}
                  />
                )
              )}
              {k.procedimiento.length > 0 && (
                <details>
                  <summary>{t("Ver procedimiento", "View procedure")}</summary>
                  <pre>{JSON.stringify(k.procedimiento)}</pre>
                </details>
              )}
            </li>
          ))}
        </ul>
        {!!r.diagnosticos?.length && <section>
          <strong>{t("Diagnósticos adicionales","Additional diagnostics")}</strong>
          <ul>{r.diagnosticos.map((d,n)=><li key={n}>
            {d.accion==="revisar_diff"?t("Formato del cambio","Patch formatting"):t("Sintaxis","Syntax")} · <code>{d.ruta}</code> · {estadoVisible(d.estado)}
          </li>)}</ul>
        </section>}
        <label>
          {t("Mi aceptación", "My acceptance")}{" "}
          <select
            value={r.aceptacion_humana ?? "pendiente"}
            onChange={(e) => {
              r.aceptacion_humana = e.target.value;
              cambio();
              decir("");
              mostrar();
            }}
          >
            <option value="pendiente">{estadoVisible("pendiente")}</option>
            <option value="aceptada">{estadoVisible("aceptada")}</option>
            <option value="rechazada">{estadoVisible("rechazada")}</option>
          </select>
        </label>
        {local && (
          <button onClick={() => void exportar()}>
            {t("Guardar evidencia en el repo", "Save evidence in the repository")}
          </button>
        )}
        {aviso && <p role="status">{aviso}</p>}
      </details>
      <RevisarEntrega recibo={r} />
    </>
  );
}
