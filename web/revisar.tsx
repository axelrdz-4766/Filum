import { avisoMotor } from "./diagnostico";
import { EjemploDelCriterio } from "./cobertura";
import { t, ramaVisible } from "./idioma";
import { rutaVisible } from "./ruta-visible";
import { PuntoDelCriterio } from "./ubicaciones";
import { modoDeSesion, modos, nombrePerfil, perfiles } from "./perfil";
import { api } from "./beta";
import type { Lista } from "./clientes-mcp";
import { sesionActual } from "./compartir";
import React, { useLayoutEffect, useRef, useState } from "react";
import { ramaDestino, usarRepositorio } from "./vinculo";
import { aprobarRevision, type LecturaContrato, type Contenido } from "./contratos";
import { aprobarEnDestino, type Pausa } from "./ejecutar-contrato";

export function EntradasDelCriterio({ rutas }: { rutas?: string[] }) {
  if (!rutas?.length) return null;
  return (
    <div className="archivos-del-criterio">
      {rutas.map((ruta) => (
        <div key={ruta}>{t("Depende de", "Depends on")} <code>{ruta}</code></div>
      ))}
    </div>
  );
}

export function Impacto({ contenido }: { contenido: Contenido }) {
  const filas = contenido.impacto;
  if (!filas?.length) return null;
  const grupos = (["crear", "modificar", "consultar", "comprobar", "revisar"] as const)
    .map((uso) => ({
      uso,
      titulo: { crear:t("Crear","Create"), consultar:t("Consultar","Read"), modificar: t("Modificar", "Modify"), comprobar: t("Comprobar", "Check"), revisar: t("Por revisar", "Needs review") }[uso],
      rutas: filas.filter((f) => f.uso === uso),
    }))
    .filter((g) => g.rutas.length);
  return (
    <details className="impacto-contrato">
      <summary>
        {t("Alcance técnico ·", "Technical scope ·")} {grupos.map((g) => g.titulo + " " + g.rutas.length).join(" · ")}
      </summary>
      {grupos.map((g) => (
        <div key={g.uso}>
          <strong>{g.titulo}</strong>
          <ul>
            {g.rutas.map((f) => (
              <li key={f.ruta}>
                <code>{f.ruta}</code>
                <br />
                {f.razon}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

function Canales({ solo }: { solo?: boolean }) {
  const [lista, actualizar] = useState<Lista>();
  const sesion = sesionActual();
  React.useEffect(() => {
    let vigente = true;
    async function consultar() {
      try {
        const [valor] = await Promise.all([api<Lista>("/api/conexion/clientes"), perfiles()]);
        if (vigente && sesionActual() === sesion) actualizar(valor);
      } catch {
        if (vigente) actualizar(undefined);
      }
    }
    void consultar();
    const reloj = window.setInterval(consultar, 5000);
    return () => { vigente = false; clearInterval(reloj); };
  }, [sesion]);
  const chats = lista?.clientes.filter(c => c.actividad === "reciente" && c.permiso === "trabajar");
  return <>
    <code className="carpeta-revision">{lista?.carpeta ? rutaVisible(lista.carpeta) : t("Consultando carpeta…", "Checking folder…")}</code>
    <span>{solo ? t("Sólo comprobaciones · Filum", "Checks only · Filum") : t("Desde Filum · ", "From Filum · ") + nombrePerfil()} · {modos[solo ? "controlado" : modoDeSesion(sesion)]}</span>
    <span>{t("Chat · ", "Chat · ")}{!chats ? t("Consultando…", "Checking…") : chats.length
      ? chats.map(c => c.cliente + " " + c.codigo).join(", ") + " · " + modos.controlado
      : t("Sin sesiones recientes con permiso para trabajar", "No recent sessions with work access")}</span>
  </>;
}

export function RevisionLeida({
  origenes,
  lectura,
  actual,
  acuerdo,
  desdeChat,
  cerrar,
  editar,
}: {
  lectura: LecturaContrato;
  origenes: import("./contratos").Origen[];
  actual: string;
  acuerdo: Contenido;
  desdeChat: boolean;
  cerrar: (pausa?: Pausa) => void;
  editar?: (inicial?:Contenido) => void;
}) {
  const [error, informar] = useState("");
  const [ocupada, ocupar] = useState(false);
  const [confirmada, confirmar] = useState<string>();
  const revisarEjemplos = lectura.requiere_ejemplos && confirmada !== lectura.sha256;
  const cabecera = useRef<HTMLElement>(null);
  const decision = useRef<HTMLDivElement>(null);
  const cuantos = Object.keys(acuerdo.procedimientos ?? {}).length;
  const puedeAprobar = !lectura.aprobada && !lectura.faltan.length;
  const destino = usarRepositorio() && puedeAprobar;
  const seguirEnChat = desdeChat && destino;
  useLayoutEffect(() => {
    cabecera.current?.focus({ preventScroll: true });
    cabecera.current?.scrollIntoView({ block: "start" });
  }, [lectura]);
  async function aprobar(accion: "boton" | "chat" | "solo") {
    ocupar(true);
    informar("");
    try {
      if (accion !== "solo") {
        const pausa = await aprobarEnDestino(lectura, acuerdo, accion, confirmada);
        cerrar(pausa);
      } else {
        await aprobarRevision(lectura, undefined, confirmada);
        cerrar();
      }
    } catch (e) {
      informar(e instanceof Error ? e.message : String(e));
    } finally {
      ocupar(false);
    }
  }
  const ejecutarAhora = destino && (
    <button
      className={seguirEnChat ? undefined : "accion-principal"}
      disabled={ocupada}
      onClick={() => void aprobar("boton")}
    >
      {acuerdo.solo_comprobar?t("Aprobar y comprobar", "Approve and check"):t("Aprobar y ejecutar", "Approve and run")}
    </button>
  );
  return (
    <section
      className="revision-contrato"
      aria-label={t("Revisar r", "Review r") + lectura.numero}
      ref={cabecera}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!ocupada && e.key === "Escape") {
          e.stopPropagation();
          cerrar();
        }
      }}
    >
      <div className="cabecera-revision">
        <strong>
          {lectura.aprobada ? t("Acuerdo", "Agreement") : t("Revisar", "Review")} r{lectura.numero}
        </strong>
        {destino && <button type="button" className="saltar-decision"
          aria-label={t("Ir a las opciones de aprobación", "Go to approval options")}
          onClick={()=>{
            decision.current?.focus({preventScroll:true});
            decision.current?.scrollIntoView({block:"start"});
          }}>
          {t("Ver opciones ↓","View options ↓")}
        </button>}
        <button
          type="button"
          onClick={() => cerrar()}
          disabled={ocupada}
          aria-label={t("Cerrar revisión", "Close review")}
          title={t("Cerrar revisión", "Close review")}
        >
          ×
        </button>
      </div>
      {destino && (
        <div className="resumen-destino">
          <span>
            {t("Rama", "Branch")} <strong>{ramaVisible(ramaDestino())}</strong>
          </span>
          <span>
            {cuantos === 1 ? t("1 comprobación local", "1 local check") : cuantos + t(" comprobaciones locales", " local checks")}
          </span>
        </div>
      )}
      {lectura.faltan.length > 0 && (
        <div className="falta-acuerdo">
          <strong>{t("Antes de aprobar", "Before approving")}</strong>
          {editar && <p>{t("Puedes completar los detalles o usar «Preparar cambio» para que el agente los proponga con tu proyecto.", "Complete the details or use “Prepare change” to have the agent propose them using your project.")}</p>}
          <ul>
            {lectura.faltan.map((s) => (
              <li key={s}>{avisoMotor(s)}</li>
            ))}
          </ul>
          {editar && <button onClick={()=>editar()}>{t("Completar borrador", "Complete draft")}</button>}
        </div>
      )}
      {actual !== acuerdo.cambio && (
        <div className="falta-acuerdo">
          <strong>{t("La petición cambió. Esta revisión conserva el texto anterior.", "The request changed. This revision preserves the previous text.")}</strong>
          <h3>{actual}</h3>
        </div>
      )}
      <strong className="objetivo-revision">{t("Objetivo", "Goal")}</strong>
      <h3 className={acuerdo.cambio.length > 90 ? "peticion-larga" : undefined}>
        {acuerdo.cambio}
      </h3>
      {acuerdo.conservar && (
        <>
          <strong>{t("Qué se conserva", "What stays the same")}</strong>
          <p>{acuerdo.conservar}</p>
        </>
      )}
      {!!acuerdo.salidas?.length && (
        <>
          <strong>{t("Salidas propuestas", "Proposed outcomes")}</strong>
          <ul>
            {acuerdo.salidas.map((s, n) => (
              <li key={n}>
                {s.etiqueta || t("Continúa", "Continue")} → {s.resultado}
              </li>
            ))}
          </ul>
        </>
      )}
      {acuerdo.salidas?.length === 0 && <p>{t("El recorrido terminará en este paso.", "The flow will end at this step.")}</p>}
      {!!acuerdo.criterios.length && (
        <>
          <strong>{t("Qué debe ocurrir", "What must happen")}</strong>
          <div className="cuenta-comprobaciones">
            {cuantos} {t("de", "of")} {acuerdo.criterios.length} {acuerdo.criterios.length===1
              ? t("criterio con comprobación","criterion with a check")
              : t("criterios con comprobación","criteria with a check")}
          </div>
          <ol className="objetivos">
            {acuerdo.criterios.map((c, i) => (
              <li key={i}>
                {c}
                <small className="plan-comprobacion" data-pendiente={!acuerdo.procedimientos?.["K"+(i+1)] || undefined}>
                  {acuerdo.procedimientos?.["K"+(i+1)]
                    ? t("Comprobación propuesta","Proposed check")
                    : t("Pendiente de comprobación","Check pending")}
                </small>
                <EjemploDelCriterio antes ejemplo={acuerdo.escenarios?.["K"+(i+1)]} nivel={lectura.cobertura?.["K"+(i+1)]}/>
                <PuntoDelCriterio origenes={origenes} u={acuerdo.ubicaciones?.["K"+(i+1)]}/>
                <EntradasDelCriterio rutas={acuerdo.entradas?.["K"+(i+1)]} />
              </li>
            ))}
          </ol>
        </>
      )}
      <Impacto contenido={acuerdo} />
      {(acuerdo.motivo || acuerdo.fase || acuerdo.etapa) && <details>
        <summary>{t("Notas de implementación", "Implementation notes")}</summary>
        <p>{[acuerdo.fase,acuerdo.etapa].filter(Boolean).join(" › ")}</p>
        {acuerdo.motivo && <p>{acuerdo.motivo}</p>}
      </details>}
      {lectura.dependencias && <div className="falta-acuerdo">
        <strong>{t("Puede faltar contexto", "Some context may be missing")}</strong>
        <p>{lectura.dependencias.aviso}</p>
        {lectura.dependencias.pistas.map(({desde,linea,ruta})=>{
          const razon = desde + (linea ? ":"+linea : "") + t(" importa ", " imports ") + ruta;
          return <p key={ruta}>
            <code>{razon}</code>
            {editar && <button type="button" disabled={ocupada} onClick={()=>editar({
              ...acuerdo, acotado:true,
              impacto:[...acuerdo.impacto??[], {ruta,uso:"consultar",razon}],
            })}>{t("Añadir lectura de ", "Add read access to ")}{ruta}</button>}
          </p>;
        })}
      </div>}
      <details>
        <summary>{t("Texto exacto y huella", "Exact text and hash")}</summary>
        <pre>{lectura.texto}</pre>
        <code>{lectura.sha256}</code>
      </details>
      {destino && (
        <div className="autorizacion-local" ref={decision} tabIndex={-1}
          role="group" aria-label={t("Opciones de aprobación","Approval options")}>
          <strong>{seguirEnChat ? t("Seguir en el chat", "Continue in chat") : t("Ejecutar en ", "Run on ") + ramaVisible(ramaDestino())}</strong>
          <div className="destino-revision">
            <b>{t("Rama · ", "Branch · ")}{ramaVisible(ramaDestino())}</b>
            <Canales solo={acuerdo.solo_comprobar}/>
          </div>
          <p>
            {acuerdo.solo_comprobar
              ? t("Filum comprobará sin editar. ", "Filum will check without editing. ")
              : t("Desde Filum se inicia ahora. Para el chat, un agente autorizado deberá tomar el trabajo. ", "Filum starts now. In chat, an authorized agent must claim the work. ")}
            {cuantos
              ? t("Revisa las pruebas propuestas. Sólo autorízalas si confías en el proyecto y en estos comandos.", "Review the proposed tests. Only authorize them if you trust the project and these commands.")
              : t("Todavía no hay pruebas automáticas. Puedes pedirle al chat que las busque antes de aprobar.", "There are no automated tests yet. You can ask the chat to find them before approving.")}
          </p>
          {Object.entries(acuerdo.procedimientos ?? {}).map(([k, args]) => (
            <div key={k}>
              <strong>{k}</strong>
              <pre>{JSON.stringify(args)}</pre>
            </div>
          ))}
          {cuantos > 0 && cuantos < acuerdo.criterios.length && (
            <p>{t("Los criterios sin procedimiento quedarán pendientes.", "Criteria without a procedure will remain pending.")}</p>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {puedeAprobar && revisarEjemplos && <div className="autorizacion-local">
        <p>{t("¿Coinciden las entradas y los resultados con tu intención? Filum fijará estos ejemplos antes del cambio.","Do the inputs and expected results match your intention? Filum will lock these examples before the change.")}</p>
        <button onClick={()=>confirmar(lectura.sha256)}>{t("Confirmar ejemplos","Confirm examples")}</button>
      </div>}
      {puedeAprobar && !revisarEjemplos && (
        <div className="botones-contrato">
          {!seguirEnChat && ejecutarAhora}
          {destino && cuantos > 0 && (
            <button
              className={seguirEnChat ? "accion-principal" : undefined}
              disabled={ocupada}
              onClick={() => void aprobar("chat")}
            >
              {t("Aprobar con pruebas para el chat", "Approve with tests for chat")}
            </button>
          )}
          <button
            className={seguirEnChat && !cuantos ? "accion-principal" : undefined}
            disabled={ocupada}
            onClick={() => void aprobar("solo")}
          >
            {t("Aprobar r", "Approve r")}{lectura.numero}
          </button>
          {destino && !cuantos && !acuerdo.solo_comprobar && (
            <button disabled={ocupada} onClick={() => void aprobar("chat")}>
              {t("Aprobar para el chat", "Approve for chat")}
            </button>
          )}
          {seguirEnChat && ejecutarAhora}
          {destino && (
            <small>
              {cuantos > 0
                ? <>{t("Aprobar r", "Approve r")}{lectura.numero} {t("deja las pruebas sin autorizar.", "does not authorize tests.")} </>
                : <>{t("Aprobar r", "Approve r")}{lectura.numero} {t("deja el cambio para después.", "saves your approval for later.")} </>}
              {acuerdo.solo_comprobar
                ? t("«Aprobar y comprobar» autoriza estas pruebas.", "“Approve and check” authorizes these tests.")
                : t("Sólo «Aprobar y ejecutar» empieza ahora desde Filum.", "Only “Approve and run” starts now from Filum.")}
            </small>
          )}
        </div>
      )}
    </section>
  );
}
