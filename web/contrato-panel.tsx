import { t } from "./idioma";
import { usarRepositorio } from "./vinculo";
import { AlcanceEditable } from "./alcance-editable";
import { ProyectoDelCambio, VincularProyecto } from "./vincular-proyecto";
import { nombrePerfil } from "./perfil";
import { VincularCriterios, PuntoDelCriterio } from "./ubicaciones";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { estadoAcuerdo, estadoDiseno } from "./guardado";
import { aviso, cambio, doc, mostrar, ErrorLocal } from "./beta";
import {
  abrirOrigen,
  leerRevision,
  mostrarRevision,
  revisionPedida,
  type LecturaContrato,
  contenidoVacio,
  mismoOrigen,
  proponerContrato,
  type Origen,
  type Contrato,
  type Contenido,
} from "./contratos";
import { porFecha, FichaRecibo } from "./recibos";
import {EntradasDelCriterio,Impacto,RevisionLeida} from "./revisar";
import { Ejecutar, type Pausa } from "./ejecutar-contrato";
import { Fuentes } from "./fuente-codigo";
import "./contrato.css";
import "./cambio.css";
import { canonica, observada, vistaDocumento } from "./mapa";
import { escucharLectura, leyendoAccion, reservarLectura } from "./preparacion-mapa";
import { intencion } from "./diseno-local";

export function Formulario({
  creado,
  inicial,
  contrato,
  origen,
  cerrar,
}: {
  creado?: () => void;
  inicial?: Contenido;
  contrato?: Contrato;
  origen?: Origen;
  cerrar: () => void;
}) {
  const conProyecto=usarRepositorio();
  const manual = origen?.nivel === "pizarra" || origen?.nivel.startsWith("manual:");
  const accion = origen && !manual ? canonica(origen.elemento)?.id : undefined;
  const leyendo = useSyncExternalStore(escucharLectura, () => leyendoAccion(doc, accion));
  const [contenido, escribir] = useState<Contenido>(()=>inicial ?? contrato?.revisiones.at(-1)?.contenido ??
    {...contenidoVacio(),cambio:doc && observada ? intencion(observada,vistaDocumento(doc)) : ""});
  const borrador = !contrato && manual && origen?.tipo==="paso" && doc
    ? vistaDocumento(doc).pasos.find(p=>p.id===origen.elemento)?.borrador?.trim() : undefined;
  const peticion=useRef<HTMLTextAreaElement>(null);
  const [enviando, enviar] = useState(false);
  const espera=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(enviando)espera.current?.scrollIntoView({block:"nearest"});
  },[enviando]);
  const [error, informar] = useState("");
  const [base] = useState(() => JSON.stringify(contrato));
  const envio = useRef<{pedido:string;operacion:string}|null>(null);
  const campo = <K extends keyof Contenido>(k: K, v: Contenido[K]) =>
    escribir((previo) => ({ ...previo, ...(k === "criterios" || k === "cambio" ? { procedimientos: undefined, escenarios:undefined, entradas: undefined, ubicaciones:undefined } : {}), [k]: v }));
  return (
    <form
      className="form-contrato"
      onSubmit={async (e) => {
        e.preventDefault();
        if (JSON.stringify(contrato) !== base) {
          informar(
            t("El borrador cambió. Vuelve a abrirlo para revisar la nueva versión.", "The draft changed. Open it again to review the new version."),
          );
          return;
        }
        const preparar = conProyecto && (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "preparar";
        if (enviando || (preparar && leyendoAccion(doc, accion))) return;
        const liberar = preparar ? reservarLectura(doc, accion) : undefined;
        enviar(true);
        try {
          const original = doc;
          const entradas = Object.fromEntries(Object.entries(contenido.entradas ?? {})
            .map(([k, rutas]) => [k, rutas.map(r => r.trim()).filter(Boolean)] as const)
            .filter(([, rutas]) => rutas.length));
          const propuesta = {...contenido,entradas};
          if(!preparar) {
            if(!propuesta.fase.trim()) propuesta.fase=t("Cambio en la pizarra", "Whiteboard change");
            if(!propuesta.etapa.trim()) propuesta.etapa=origen?.nombre || t("Cambio solicitado", "Requested change");
          }
          const pedido=JSON.stringify([doc?.id,contrato?.id,origen?.nivel,origen?.elemento,preparar,propuesta]);
          if (envio.current?.pedido!==pedido) envio.current={pedido,operacion:crypto.randomUUID()};
          const resultado = await proponerContrato(propuesta, contrato?.id, false, false, preparar,envio.current.operacion);
          // La respuesta HTTP acusa recibo. El botón Revisar sólo puede
          // reaparecer cuando la pizarra haya recibido esta edición concreta.
          const recibida = () => doc?.contratos?.some(c =>
            c.id === resultado.contrato_id && Object.hasOwn(c.operaciones, resultado.operacion));
          const limite = performance.now() + 10000;
          while (original === doc && performance.now() < limite && !recibida()) {
            await new Promise(r => window.setTimeout(r, 60));
          }
          if (original !== doc) return;
          if (!recibida()) {
            informar(t("Aún no llegó el borrador. Revisa el historial antes de volver a enviarlo.", "The draft has not arrived yet. Check the history before sending it again."));
            return;
          }
          if (creado) creado();
          else cerrar();
        } catch (e) {
          const detalle = e instanceof Error ? e.message : String(e);
          informar(preparar && e instanceof ErrorLocal && e.recuperar === "contexto" ?
            t("Cambió el paso mientras preparábamos el acuerdo. Tu idea sigue aquí. Revisa el paso y pulsa Preparar cambio otra vez.", "The step changed while we prepared the agreement. Your idea is still here. Review the step and click Prepare change again.") : detalle);
        } finally {
          liberar?.();
          enviar(false);
        }
      }}
    >
      <fieldset disabled={enviando}>
      {enviando && <div ref={espera} role="status" data-estado="activo" className="estado-intento">
        <b><span className="estado-senal"/>{t("Preparando el acuerdo…", "Preparing the agreement…")}</b>
        <span>{t("Podrás revisarlo antes de que se cambie el código.", "You can review it before any code changes.")}</span>
      </div>}
      {inicial && <p role="status">{t("Lectura añadida a la propuesta. Actualiza el borrador para revisarla antes de aprobar.", "Read access added to the proposal. Update the draft to review it before approval.")}</p>}
      {!contrato && origen && <strong className="paso-peticion">{origen.nombre}</strong>}
      <label>
        {t("¿Qué quieres que pase?", "What do you want to happen?")}
        <textarea
          aria-label={t("Qué cambia", "What changes")}
          ref={peticion}
          autoFocus
          required
          placeholder={t("Cuéntame qué esperas que ocurra aquí.", "Tell me what you expect to happen here.")}
          value={contenido.cambio}
          onChange={(e) => campo("cambio", e.target.value)}
        />
      </label>
      {borrador && !contenido.cambio && (
        <button type="button" className="usar-borrador" onClick={()=>{
            campo("cambio",borrador);
            peticion.current?.focus();
        }}>{t("Usar el borrador del paso", "Use the step's draft")}</button>
      )}
      <p className="guia-peticion" role="status">{leyendo
        ? t("Terminando de leer este paso. Puedes escribir tu idea o dejarla como borrador.", "Finishing reading this step. You can write your idea or leave a draft.")
        : conProyecto ? nombrePerfil()+t(" preparará una propuesta. Tú decides si se aplica.", " will prepare a proposal. You decide whether to apply it.")
        : t("Sin proyecto vinculado. Puedes conservar solo el diseño con «Crear borrador» y «Guardar».", "No project linked. Choose “Create draft” and “Save” to keep just the design.")}</p>
      <ProyectoDelCambio/>
      {conProyecto && <label className="solo-comprobar"><input type="checkbox" checked={contenido.solo_comprobar??false}
        onChange={e=>escribir({...contenido,solo_comprobar:e.target.checked,impacto:e.target.checked?contenido.impacto?.map(f=>["crear","modificar"].includes(f.uso)?{...f,uso:"consultar"}:f):contenido.impacto})}/>
        {t("Solo comprobar · sin cambiar el código", "Checks only · keep the code unchanged")}</label>}
      <AlcanceEditable valor={contenido} cambiar={escribir}/>
      <details open={contrato ? true : undefined}>
        <summary>{t("Detalles del acuerdo", "Agreement details")}</summary>
      <label>
        {t("Qué se conserva", "What stays the same")}
        <textarea
          value={contenido.conservar}
          onChange={(e) => campo("conservar", e.target.value)}
        />
      </label>
      <label>
        {t("Cómo lo comprobaremos", "How we will check it")}
        <textarea
          placeholder={t("Un criterio por línea", "One criterion per line")}
          value={contenido.criterios.join("\n")}
          onChange={(e) => campo("criterios", e.target.value.split("\n"))}
        />
      </label>
      <VincularCriterios contenido={contenido} origenes={contrato?.revisiones.at(-1)?.origenes ?? (origen?[origen]:[])}
        cambiar={v=>campo("ubicaciones",v)}/>
      {contenido.criterios.some(c => c.trim()) && (
        <details className="entradas-criterio">
          <summary>{t("Archivos que necesitan las pruebas", "Files the tests need")}</summary>
          <p>{t("Opcional. Si una prueba lee un archivo generado, añade su ruta para notar si cambia aunque Git lo ignore. Una ruta por línea, sin datos privados.", "Optional. If a test reads a generated file, add its path to detect changes even when Git ignores it. One path per line, with no private data.")}</p>
          {contenido.criterios.map((texto, i) => {
            const id = "K" + (i + 1);
            return texto.trim() && (
              <label key={id}>{id} · {texto}
                <textarea
                  aria-label={t("Archivos generados de ", "Generated files for ") + id}
                  placeholder="dist/objetivo.txt"
                  spellCheck={false}
                  value={contenido.entradas?.[id]?.join("\n") ?? ""}
                  onChange={e => campo("entradas", { ...contenido.entradas, [id]: e.target.value.split("\n") })}
                />
              </label>
            );
          })}
          <small>{t("Hasta 8 por criterio en dist/, build/, out/, target/, generated/ o generados/. Al cambiar la petición o sus criterios, revisa de nuevo las rutas.", "Up to 8 per criterion in dist/, build/, out/, target/, generated/ or generados/. Review the paths again if the request or criteria change.")}</small>
        </details>
      )}
      <label className="activar-salidas">
        <input
          type="checkbox"
          checked={contenido.salidas !== undefined}
          onChange={(e) =>
            campo(
              "salidas",
              e.target.checked
                ? ((
                    contrato?.revisiones.at(-1)?.origenes[0] ?? origen
                  )?.salidas.map((s) => ({
                    etiqueta: s.etiqueta,
                    resultado: s.resultado,
                    destino_id: s.destino_id,
                  })) ?? [])
                : undefined,
            )
          }
        />{" "}
        {t("Cambiar salidas del flujo", "Change flow outcomes")}
      </label>
      {contenido.salidas && (
        <fieldset className="salidas-contrato">
          <legend>{t("Salidas propuestas", "Proposed outcomes")}</legend>
          {contenido.salidas.map((s, i) => (
            <div key={i}>
              <label>
                {t("Etiqueta de salida", "Outcome label")} {i + 1}
                <input
                  required
                  value={s.etiqueta}
                  onChange={(e) =>
                    campo(
                      "salidas",
                      contenido.salidas!.map((v, j) =>
                        i === j ? { ...v, etiqueta: e.target.value } : v,
                      ),
                    )
                  }
                />
              </label>
              <label>
                {t("Resultado de salida", "Outcome result")} {i + 1}
                <input
                  required
                  value={s.resultado}
                  onChange={(e) =>
                    campo(
                      "salidas",
                      contenido.salidas!.map((v, j) =>
                        i === j
                          ? {
                              ...v,
                              resultado: e.target.value,
                              destino_id: null,
                            }
                          : v,
                      ),
                    )
                  }
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  campo(
                    "salidas",
                    contenido.salidas!.filter((_, j) => i !== j),
                  )
                }
              >
                {t("Quitar salida", "Remove outcome")} {i + 1}
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              campo("salidas", [
                ...contenido.salidas!,
                { etiqueta: "", resultado: "" },
              ])
            }
          >
            {t("Añadir salida", "Add outcome")}
          </button>
        </fieldset>
      )}
      <details>
        <summary>{t("Alcance y preguntas", "Scope and questions")}</summary>
        <label>
          {t("Fase", "Phase")}
          <input
            value={contenido.fase}
            onChange={(e) => campo("fase", e.target.value)}
          />
        </label>
        <label>
          {t("Etapa", "Stage")}
          <input
            value={contenido.etapa}
            onChange={(e) => campo("etapa", e.target.value)}
          />
        </label>
        <label>
          {t("Motivo", "Reason")}
          <textarea
            value={contenido.motivo}
            onChange={(e) => campo("motivo", e.target.value)}
          />
        </label>
        <label>
          {t("Preguntas abiertas", "Open questions")}
          <textarea
            value={contenido.preguntas.join("\n")}
            onChange={(e) => campo("preguntas", e.target.value.split("\n"))}
          />
        </label>
      </details>
      </details>

      {error && <p role="alert">{error}</p>}
      <div className="botones-contrato">
        {conProyecto && <button className="accion-principal" value="preparar" disabled={enviando || leyendo}>{t("Preparar cambio", "Prepare change")}</button>}
        <button disabled={enviando} className={conProyecto?"manual":"accion-principal"} title={t("Deja la idea en la pizarra sin llamar al agente", "Leave the idea on the whiteboard without calling the agent")}>
          {contrato ? t("Actualizar borrador", "Update draft") : t("Crear borrador", "Create draft")}
          {conProyecto && <small aria-hidden="true">{t("Sin agente", "Without agent")}</small>}
        </button>
        <button type="button" onClick={cerrar}>
          {t("Cancelar", "Cancel")}
        </button>
      </div>
      </fieldset>
    </form>
  );
}

type Comparacion = { numero: number; id: string } | undefined;
type Comparar = {
  comparacion: Comparacion;
  comparar: (valor: Comparacion) => void;
};

function FichaContrato({
  contrato,
  origen,
  comparacion,
  comparar,
}: { contrato: Contrato; origen?: Origen } & Comparar) {
  const ultima = contrato.revisiones.at(-1)!;
  const vigente = contrato.revisiones
    .slice()
    .reverse()
    .find((r) => !!r.sello);
  const [numero, elegir] = useState<number>();
  const [editando, editar] = useState<boolean | Contenido>(false);
  const [lectura, leer] = useState<LecturaContrato>();
  const [solicitada, solicitar] = useState<number>();
  const leido:Contenido|undefined=lectura && JSON.parse(lectura.texto).acuerdo;
  const ref = useRef<HTMLElement>(null);
  const pedida =
    revisionPedida?.contrato_id === contrato.id ? revisionPedida : undefined;
  useEffect(() => {
    if (pedida) {
      solicitar(undefined);
      elegir(pedida.numero);
      leer(pedida);
      editar(false);
      ref.current?.scrollIntoView({ block: "nearest" });
    }
  }, [pedida]);
  useEffect(() => {
    if (solicitada === undefined) return;
    let vigente = true;
    void leerRevision(contrato.id, solicitada)
      .then((nueva) => { if (vigente) leer(nueva); })
      .catch((error) => { if (vigente) aviso(String(error)); })
      .finally(() => { if (vigente) solicitar(undefined); });
    return () => { vigente = false; };
  }, [contrato.id, solicitada]);
  const revision =
    contrato.revisiones.find((r) => r.numero === numero) ?? ultima;
  const contenido = revision.contenido;
  const alternativa =
    comparacion?.id === contrato.id && comparacion.numero === revision.numero;
  const botonRevision = useRef<HTMLButtonElement>(null);
  const [pausa, detener] = useState<Pausa>();
  function cerrarLectura(fallo?: Pausa) {
    solicitar(undefined);
    detener(fallo);
    requestAnimationFrame(() => {
      botonRevision.current?.focus({preventScroll:true});
      ref.current?.scrollIntoView({block:"start"});
    });
    leer(undefined);
    if (pedida) {
      mostrarRevision();
      elegir(undefined);
    }
  }
  return (
    <article
      ref={ref}
      className="ficha-contrato"
      aria-label={t("Contrato · ", "Contract · ") + contrato.peticion}
    >
      <small className="estado-revision">
        {revision.sello
          ? vigente === revision
            ? doc?.ejecuciones?.some(r=>r.sello===revision.sello) ? t("Aprobado · ejecución registrada", "Approved · run recorded") : t("Aprobado · por implementar", "Approved · awaiting implementation")
            : t("Aprobación anterior", "Previous approval")
          : revision.rechazada ? t("Rechazada", "Rejected") : t("Borrador", "Draft")}{" "}
        · r{revision.numero}
      </small>
      {!revision.sello && !revision.rechazada && !editando && !lectura && solicitada === undefined &&
        <div className="espera-aprobacion">
          <p>{t("Filum espera tu aprobación. Aún no ha ejecutado esta propuesta.", "Filum is waiting for your approval. This proposal has not run yet.")}</p>
          <VincularProyecto/>
        </div>}
      {!revision.sello && vigente && (
        <small className="estado-archivo">
          {t("Sigue vigente r", "Still active r")}{vigente.numero} · {doc?.ejecuciones?.some(r=>r.sello===vigente.sello)?t("ejecución registrada", "run recorded"):t("por implementar", "awaiting implementation")}
        </small>
      )}
      {revision.sello && doc && (
        <small className="estado-archivo" role="status">
          <span>{estadoDiseno(doc)}</span> · <span>{estadoAcuerdo(doc, revision.sello)}</span>
        </small>
      )}
      {contrato.revisiones.length > 1 && (
        <label>
          {t("Revisión", "Revision")}
          <select
            value={revision.numero}
            onChange={(e) => {
              elegir(Number(e.target.value));
              cerrarLectura();
              comparar(undefined);
              editar(false);
            }}
          >
            {contrato.revisiones.map((r) => (
              <option key={r.numero} value={r.numero}>
                r{r.numero} · {r.sello ? t("Aprobada", "Approved") : r.rechazada ? t("Rechazada", "Rejected") : t("Borrador", "Draft")}
              </option>
            ))}
          </select>
        </label>
      )}
      {lectura && leido && <RevisionLeida origenes={revision.origenes} key={lectura.sha256} acuerdo={leido} lectura={lectura} actual={contenido.cambio}
          desdeChat={lectura === pedida}
          cerrar={cerrarLectura}
          editar={revision===ultima&&!revision.sello?(inicial)=>{cerrarLectura();editar(inicial ?? true)}:undefined} />}
      {!lectura && !editando && <>
        {vigente === revision ? <Ejecutar key={revision.sello} contrato={contrato.id} revision={revision.numero}
          pausa={pausa?.sello === revision.sello ? pausa : undefined} /> : doc?.ejecuciones?.filter(r=>r.sello===revision.sello).sort(porFecha).map(r=><FichaRecibo key={r.intento} r={r}/>)}
      </>}
      {solicitada !== undefined && (
        <div className="botones-contrato">
          <span role="status">{t("Leyendo el acuerdo r", "Reading agreement r")}{solicitada}…</span>
          <button onClick={() => cerrarLectura()}>{t("Cancelar lectura", "Cancel reading")}</button>
        </div>
      )}
      {!editando && solicitada === undefined && (!lectura||leido?.cambio!==contenido.cambio) && (
          <div className="botones-contrato acuerdo-acciones">
            {revision === ultima && !lectura && (
              <button
                onClick={() => {
                  cerrarLectura();
                  editar(true);
                }}
              >
                {revision.sello || revision.rechazada ? t("Proponer nueva revisión", "Propose a new revision") : t("Editar borrador", "Edit draft")}
              </button>
            )}
            {!revision.rechazada && <button className={revision.sello?"":"accion-principal"} ref={botonRevision}
              onClick={() => {
                leer(undefined);
                solicitar(revision.numero);
              }}
            >
              {revision.sello ? t("Ver acuerdo", "View agreement") : t("Revisar para aprobar", "Review for approval")}
            </button>}
          </div>
      )}
      {!lectura && !editando && <h3 className={contenido.cambio.length>90?"peticion-larga":undefined}>{contenido.cambio}</h3>}
      {editando ? (
        <Formulario
          inicial={editando === true ? undefined : editando}
          contrato={contrato}
          origen={origen}
          cerrar={() => {
            editar(false);
            elegir(undefined);
          }}
        />
      ) : !lectura && (
        <>
          {revision.origenes.map((o) => (
            <div key={JSON.stringify([o.nivel, o.elemento])}>
              <strong>{t("Hoy ·", "Today ·")} {o.nombre}</strong>
              {(!origen || !mismoOrigen(o, origen)) && (
                <button onClick={() => abrirOrigen(o)}>{t("Ir al origen", "Go to source")}</button>
              )}
              <p>{o.hoy}</p>
              {o.salidas.length > 0 && (
                <ul>
                  {o.salidas.map((s) => (
                    <li key={s.conexion}>
                      {s.etiqueta || t("Continúa", "Continue")} → {s.resultado}
                    </li>
                  ))}
                </ul>
              )}
              {o.fuentes.length > 0 && (
                <details>
                  <summary>{t("Fuentes del paso", "Step sources")}</summary>
                  <Fuentes fuentes={o.fuentes} commit={contrato.procedencias?.[revision.numero]?.commit} />
                </details>
              )}
            </div>
          ))}
          {contenido.salidas && (
            <div>
              <strong>{t("Salidas propuestas", "Proposed outcomes")}</strong>
              {contenido.salidas.length ? (
                <ul>
                  {contenido.salidas.map((s, i) => (
                    <li key={i}>
                      {s.etiqueta} → {s.resultado}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{t("Terminar aquí.", "End here.")}</p>
              )}
              {origen && mismoOrigen(origen, revision.origenes[0]) && (
                <div
                  className="selector-comparacion"
                  role="group"
                  aria-label={t("Comparar en el pizarrón", "Compare on the whiteboard")}
                >
                  <button
                    aria-pressed={!alternativa}
                    onClick={() => comparar(undefined)}
                  >
                    {t("Hoy", "Today")}
                  </button>
                  <button
                    aria-pressed={alternativa}
                    onClick={() =>
                      comparar({ id: contrato.id, numero: revision.numero })
                    }
                  >
                    {t("Propuesta", "Proposal")}
                  </button>
                </div>
              )}
            </div>
          )}
          {contenido.conservar && (
            <p>
              <strong>{t("Qué se conserva", "What stays the same")}</strong>
              <br />
              {contenido.conservar}
            </p>
          )}
          {!!contenido.criterios.length && (
            <div>
              <strong>{t("Cómo lo comprobaremos", "How we will check it")}</strong>
              <ul>
                {contenido.criterios.map((c, i) => (
                  <li key={i}>
                    {c}
                    <PuntoDelCriterio origenes={revision.origenes} u={contenido.ubicaciones?.["K"+(i+1)]}/>
                    <EntradasDelCriterio rutas={contenido.entradas?.["K" + (i + 1)]} />
                    {contenido.procedimientos?.["K" + (i + 1)] && (
                      <details><summary>{t("Procedimiento propuesto", "Proposed procedure")}</summary><pre>{JSON.stringify(contenido.procedimientos["K" + (i + 1)])}</pre></details>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {contenido.preguntas.some(c => c.trim()) && (
            <div>
              <strong>{t("Falta decidir", "Decision needed")}</strong>
              <ul>
                {contenido.preguntas.filter(c => c.trim()).map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {!lectura && <Impacto contenido={contenido}/>}
          <details>
            <summary>{t("Alcance del acuerdo", "Agreement scope")}</summary>
            <p>{t("Petición original ·", "Original request ·")} {contrato.peticion}</p>
            {contenido.fase && <p>{t("Fase ·", "Phase ·")} {contenido.fase}</p>}
            {contenido.etapa && <p>{t("Etapa ·", "Stage ·")} {contenido.etapa}</p>}
            {contenido.motivo && <p>{t("Motivo ·", "Reason ·")} {contenido.motivo}</p>}
          </details>
          <details>
            <summary>{t("Administrar contrato", "Manage contract")}</summary>
            {revision === ultima && !revision.sello && !revision.rechazada && (
              <button onClick={() => {
                revision.rechazada = true;
                cerrarLectura();
                cambio();
                mostrar();
              }}>{t("Rechazar borrador", "Reject draft")}</button>
            )}
            {origen &&
              revision === ultima &&
              !mismoOrigen(revision.origenes[0], origen) && (
                <button
                  onClick={() =>
                    void proponerContrato(
                      contenido,
                      contrato.id,
                      false,
                      true,
                    ).catch((e) => aviso(String(e)))
                  }
                >
                  {t("Usar esta selección como origen", "Use this selection as the source")}
                </button>
              )}
            <button
              onClick={() => {
                if (
                  !doc ||
                  !confirm(
                    t("¿Quitar este contrato y sus revisiones del documento? Se escribirá al guardar.", "Remove this contract and its revisions from the document? This will take effect when you save."),
                  )
                )
                  return;
                doc.contratos = doc.contratos?.filter(
                  (c) => c.id !== contrato.id,
                );
                if (pedida) mostrarRevision();
                if (comparacion?.id === contrato.id) comparar(undefined);
                cambio();
                mostrar();
              }}
            >
              {t("Eliminar contrato", "Delete contract")}
            </button>
          </details>
          {origen &&
            revision === ultima &&
            !revision.origenes.some((o) => mismoOrigen(o, origen)) && (
              <button
                onClick={() =>
                  void proponerContrato(contenido, contrato.id, true).catch(
                    (e) => aviso(String(e)),
                  )
                }
              >
                {t("Vincular este elemento", "Link this element")}
              </button>
            )}
        </>
      )}
    </article>
  );
}

export function PanelContratos({
  origen,
  ...comparar
}: { origen?: Origen } & Comparar) {
  const [nuevo, crear] = useState(false);
  const contratos = doc?.contratos ?? [];
  const propios = contratos.filter(
    (c) =>
      revisionPedida?.contrato_id === c.id ||
      (origen &&
        (c.revisiones.at(-1)?.origenes.some((o) => mismoOrigen(o, origen)) ||
          (origen.tipo==="conexion" && Object.values(c.revisiones.filter(v=>v.sello).at(-1)?.contenido.ubicaciones??{})
            .some(u=>u.nivel===origen.nivel && u.salida===origen.elemento)))),
  );
  const otros = contratos.filter((c) => !propios.includes(c));
  if (!origen && !contratos.length) return null;
  const ficha = (c: Contrato) => (
    <FichaContrato key={c.id} contrato={c} origen={origen} {...comparar} />
  );
  return (
    <section className="contratos-panel" aria-label={t("Cambios acordados", "Agreed changes")}>
      {propios.map(ficha)}
      {origen &&
        (nuevo ? (
          <Formulario origen={origen} cerrar={() => crear(false)} />
        ) : (
          <button className="proponer-cambio" onClick={() => crear(true)}>
            {t("Proponer cambio", "Propose change")}
          </button>
        ))}
      {otros.length > 0 && (
        <details>
          <summary>{t("Otros contratos del documento (", "Other contracts in this document (")}{otros.length})</summary>
          {otros.map(ficha)}
        </details>
      )}
    </section>
  );
}
