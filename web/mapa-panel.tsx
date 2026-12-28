import { avisoMotor } from "./diagnostico";
import { t as tr } from "./idioma";
import { BuscadorMapa } from "./buscador-mapa";
import React, { useEffect, useMemo, useState } from "react";
import { MejorarLenguaje } from "./explicacion";
import { api } from "./beta";
import { usarRepositorio } from "./vinculo";
import { clasesDesenlace, entradasHttp, lecturaDe } from "./lenguaje-mapa";
import { conexionesAccion, nombresRelacion, nombreNivel, responsabilidad, type ElementoMapa } from "./grafo-mapa";
import type { Conexion, Paso } from "./beta";
import { FuenteCodigo, Fuentes } from "./fuente-codigo";
import {
  camino, nombreAccion, texto, tieneRecorrido,
  type Camino,
  type Ficha,
  type Fuente,
  type Mapa,

} from "./mapa";

type Navegar = (destino: Camino, seleccion?: string, iluminar?:{accion:string,relaciones:string[]}) => void;
export function NavegacionMapa({
  mapa,
  camino,
  consulta,
  navegar,
  buscar,
}: {
  mapa: Mapa;
  camino: Camino;
  consulta: string;
  navegar: Navegar;
  buscar: (texto: string) => void;
}) {
  const nivel = camino?.at(-1);
  const rutaActual=React.useRef<HTMLElement>(null);
  useEffect(()=>{
    const nav=rutaActual.current;
    if(nav)nav.scrollLeft=nav.scrollWidth;
  },[nivel]);
  return (
    <div className="barra-mapa">
      <nav ref={rutaActual} aria-label={tr("Ruta del mapa","Map path")} className="ruta-mapa">
        <button
          type="button"
          aria-current={camino === null ? "page" : undefined}
          onClick={() => navegar(null)}
        >
          {tr("Pizarra","Whiteboard")}
        </button>
        <button
          type="button"
          aria-label={tr("Mapa del repo","Repository map")}
          aria-current={camino?.length === 0 ? "page" : undefined}
          onClick={() => navegar([])}
        >
          <span className="mapa-largo">{tr("Mapa del repo","Repository map")}</span>
          <span className="mapa-breve">{tr("Mapa","Map")}</span>
        </button>
        {camino?.map((id, i) => (
          <button
            key={i + ":" + id}
            type="button"
            aria-current={i === camino.length - 1 ? "page" : undefined}
            onClick={() => navegar(camino.slice(0, i + 1))}
          >
            {nombreNivel(mapa, id)}
          </button>
        ))}
      </nav>
      {camino !== null && <BuscadorMapa key={nivel} mapa={mapa} camino={camino} consulta={consulta} navegar={navegar} buscar={buscar}/>}
    </div>
  );
}

type RutaHttp = {
  metodo: string;
  ruta: string;
  manejador?: string;
  registro: string;
  linea: number;
};
type Consulta = Pick<
  Ficha,
  "nombre" | "entrada" | "resultado" | "decisiones"
> & {
  fuentes: (Fuente & { estado?: string })[];
  consumidores?: string[];
  pendientes?: string[];
  certeza?: string;
  rutas_http?: {
    del_recorrido: RutaHttp[];
    otras_con_el_mismo_nombre: RutaHttp[];
  };
  otras_pruebas_del_gesto?: {
    ruta: string;
    casos: { nombre: string; linea: number }[];
  }[];
};
export function FichaMapa({
  accion,
  version,
  consulta,
  entrar,
  mapa,
  abrirAccion,
}: {
  accion: Ficha;
  version: string;
  consulta: string;
  entrar?: () => void;
  mapa?: Mapa;
  abrirAccion?: (id: string) => void;
}) {
  const conProyecto = usarRepositorio();
  const [respuesta, setRespuesta] = useState<Consulta | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let vigente = true;
    setRespuesta(null);
    setError("");
    if (!conProyecto) return;
    const espera = window.setTimeout(() => {
      void api<Consulta>("/api/mapa/consultar", {
        ficha: accion,
        consulta,
        version,
      }).then(
        (r) => {
          if (vigente) setRespuesta(r);
        },
        (e: Error) => {
          if (vigente) setError(e.message);
        },
      );
    }, 150);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [accion, consulta, version, conProyecto]);
  const contenido = respuesta ?? accion;
  return (
    <section className="inspector ficha-mapa" aria-label={tr("Ficha de acción","Action details")}>
      <h2>{mapa ? nombreAccion(mapa,accion) : accion.nombre}</h2>
      {texto(accion)?.explicacion && <p>{texto(accion)?.explicacion}</p>}
      {accion.lenguaje?.revisar && <details><summary>{tr("Explicación por revisar · cambió la ficha","Explanation needs review · the action changed")}</summary>
        {Object.entries(accion.lenguaje.textos).map(([k,t])=><p key={k}>{t.nombre} · {t.explicacion}</p>)}</details>}
      {mapa && <MejorarLenguaje key={accion.id+version} mapa={mapa} accion={accion}/>}
      {accion.error_revision && <p>{tr("Revisión por reintentar ·","Review needs retrying ·")} {accion.error_revision}</p>}
      {mapa?.revision_por_accion && !accion.profundidad && !accion.error_revision && <p>{tr("Desglose pendiente de revisión. Puedes explorar las fuentes disponibles mientras se prepara el recorrido.","The breakdown is awaiting review. You can explore the available sources while the flow is being prepared.")}</p>}
      {accion.preguntas_abiertas?.map(p => <div key={p.pregunta}><p>{tr("Pendiente ·","Pending ·")} {p.pregunta}</p><Fuentes fuentes={p.fuentes}/></div>)}
      {accion.profundidad && <p>{tr("Participante ·","Participant ·")} <strong>{accion.profundidad.actor}</strong> · {tr(accion.profundidad.tipo, { lineal: "direct", recorrido: "flow", documental: "documented" }[accion.profundidad.tipo])}</p>}
      {entradasHttp(mapa, accion.id).map(ruta => <p key={ruta}><code>{ruta}</code></p>)}
      {entrar && (
        <button type="button" onClick={entrar}>
          {mapa ? tieneRecorrido(accion) ? tr("Abrir recorrido","Open flow") : tr("Abrir ficha","Open details") : tr("Abrir flujo","Open flow")}
        </button>
      )}
      {mapa && abrirAccion && <ParticipantesAccion mapa={mapa} accion={accion} abrir={abrirAccion} />}
      <dl>
        {respuesta?.certeza && (
          <>
            <dt>{tr("Evidencia","Evidence")}</dt>
            <dd>
              {(
                {
                  observado: tr("Observado en el código","Observed in code"),
                  inferido: tr("Inferido","Inferred"),
                  ejecutado: tr("Observado en ejecución","Observed during execution"),
                } as Record<string, string>
              )[respuesta.certeza] ?? respuesta.certeza}
            </dd>
          </>
        )}
        {contenido.entrada && (
          <>
            <dt>{tr("Entrada","Input")}</dt>
            <dd>{contenido.entrada}</dd>
          </>
        )}
        {contenido.resultado && (
          <>
            <dt>{tr("Resultado","Outcome")}</dt>
            <dd>{contenido.resultado}</dd>
          </>
        )}
        {accion.ejemplo && <><dt>{tr("Ejemplo del ensayo","Test example")}</dt><dd>{accion.ejemplo}</dd></>}
        {!!contenido.decisiones?.length && (
          <>
            <dt>{mapa ? tr("Notas de decisiones","Decision notes") : tr("Decisiones","Decisions")}</dt>
            <dd>
              {mapa && !accion.flujo?.pasos.some((p) => p.tipo === "decision") &&
                <p>{tr("Estas notas aún requieren revisión para identificar sus ramas en el pizarrón.","These notes need review to identify their branches on the board.")}</p>}
              <ul>
                {contenido.decisiones.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {!!contenido.fuentes?.length && (
          <>
            <dt>{tr("Fuentes","Sources")}</dt>
            <dd>
              <ul>
                {contenido.fuentes.map((f: Fuente & { estado?: string }, i) => (
                  <li key={JSON.stringify([f.ruta, f.linea, f.huella, i])}><FuenteCodigo fuente={f} /></li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {!!contenido.consumidores?.length && (
          <>
            <dt>{tr("Consumidores","Consumers")}</dt>
            <dd>
              <ul>
                {contenido.consumidores.map((v, i) => (
                  <li key={i}>
                    <code>{v}</code>
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {!!respuesta?.pendientes?.length && (
          <>
            <dt>{tr("Pendientes","Open questions")}</dt>
            <dd>
              <ul>
                {respuesta.pendientes.map((v, i) => (
                  <li key={i}>{avisoMotor(v)}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
      {respuesta?.rutas_http &&
        (
          [
            [tr("Rutas del recorrido","Flow routes"), respuesta.rutas_http.del_recorrido],
            [
              tr("Otras rutas con el mismo nombre","Other routes with the same name"),
              respuesta.rutas_http.otras_con_el_mismo_nombre,
            ],
          ] as const
        ).map(
          ([titulo, rutas]) =>
            rutas.length > 0 && (
              <details key={titulo}>
                <summary>{titulo}</summary>
                <ul>
                  {rutas.map((r) => (
                    <li key={r.metodo + r.ruta}>
                      <code>
                        {r.metodo} {r.ruta}
                      </code>{" "}
                      · {r.manejador ?? r.registro}
                    </li>
                  ))}
                </ul>
              </details>
            ),
        )}
      {!!respuesta?.otras_pruebas_del_gesto?.length && (
        <details>
          <summary>{tr("Pruebas relacionadas","Related tests")}</summary>
          <ul>
            {respuesta.otras_pruebas_del_gesto.map((p) => (
              <li key={p.ruta}>
                <code>{p.ruta}</code>
                <ul>
                  {p.casos.map((c) => (
                    <li key={c.linea}>{c.nombre}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  );
}

function ParticipantesAccion({
  mapa, accion, abrir,
}: {
  mapa: Mapa;
  accion: Ficha;
  abrir: (id: string) => void;
}) {
  const { llamadores, entrantes, salientes } = useMemo(
    () => conexionesAccion(mapa, accion), [mapa, accion],
  );
  const relacionadas = accion.flujo?.relaciones.filter(r => r.tipo !== "secuencia") ?? [];
  const nombre = (id: string) => accion.flujo?.pasos.find(p => p.id === id)?.nombre ?? nombreNivel(mapa, id);
  return <>
    {!!accion.subacciones?.length && <section className="referencias-mapa">
      <h3>{tr("Subacciones","Subactions")}</h3>{accion.subacciones.map(id => <button key={id} onClick={() => abrir(id)}>{nombreNivel(mapa,id)}</button>)}
    </section>}
    {!!relacionadas.length && <section><h3>{tr("Relaciones del recorrido","Flow relationships")}</h3>{relacionadas.map(r =>
      <details key={r.id}><summary>{nombre(r.desde)} · {nombresRelacion[r.tipo]} · {nombre(r.hasta)}</summary>
        <p>{r.etiqueta}</p><Fuentes fuentes={r.fuentes}/></details>)}</section>}
    {!!llamadores.length && <section className="referencias-mapa" aria-label={tr("Acciones que llaman","Calling actions")}>
      <h3>{tr("Quién llama","Who calls it")}</h3>
      <ul>{llamadores.map((id) => <li key={id}>
        <button onClick={() => abrir(id)}>{nombreNivel(mapa, id)}</button>
        {entrantes.filter((r) => r.desde === id).map((r) =>
          <details key={r.id}><summary>{r.etiqueta}</summary><Fuentes fuentes={r.fuentes} /></details>
        )}
      </li>)}</ul>
    </section>}
    {!!salientes.length && <section className="referencias-mapa" aria-label={tr("Relaciones de salida","Outgoing relationships")}>
      <h3>{tr("Qué usa o activa","What it uses or triggers")}</h3>
      <ul>{salientes.map((r) => <li key={r.id}>
        <button onClick={() => abrir(r.hasta)}>{nombreNivel(mapa, r.hasta)}</button>
        <details><summary>{r.etiqueta}</summary><Fuentes fuentes={r.fuentes} /></details>
      </li>)}</ul>
    </section>}
  </>;
}

export function LecturaAccion({ ficha, pasos, elegir }: {
  ficha: Ficha; pasos: Paso[]; elegir: (id: string) => void;
}) {
  const lectura = lecturaDe(ficha, pasos);
  const desenlaces = ficha.flujo?.desenlaces ?? [];
  const revision = ficha.profundidad;
  if (!lectura.length && !desenlaces.length && !revision) return null;
  return <section className="inspector lectura-accion" aria-label={tr("Quién hace qué","Who does what")}>
    {revision && <p>{tr("Participante ·","Participant ·")} <strong>{revision.actor}</strong> · {revision.tipo}</p>}
    {revision?.limites?.map(l => <div key={l.desde + ":" + l.salida}>
      <strong>{tr("Pendiente ·","Pending ·")} {l.salida}</strong><p>{l.pregunta}</p>
      <button onClick={() => elegir(l.desde)}>{tr("Ver último paso acreditado","View last evidenced step")}</button>
    </div>)}
    {lectura.length > 0 && <><h2>{tr("Quién hace qué","Who does what")}</h2>
      <ol>{lectura.map(p => <li key={p.id}><button onClick={() => elegir(p.id)}>
        <strong>{p.actor}</strong><span>{p.nombre}</span>
      </button></li>)}</ol></>}
    {desenlaces.length > 0 && <details><summary>{tr("Desenlaces (","Outcomes (")}{desenlaces.length})</summary>
      <ul>{desenlaces.map((d, i) => {
        const destino = pasos.find(p => p.id === d.paso);
        return <li key={i}><strong>{clasesDesenlace[d.clase]}</strong><p>{d.condicion}</p>
          {destino ? <button onClick={() => elegir(destino.id)}>{destino.nombre}</button> : <span>{tr("Por documentar","Not documented")}</span>}
          <Fuentes fuentes={d.fuentes}/></li>;
      })}</ul></details>}
  </section>;
}

function AccionesDelGrupo({mapa, ids, abrir}: {
  mapa: Mapa;
  ids: string[];
  abrir: (id: string) => void;
}) {
  const [limite, ampliar] = useState(8);
  return <nav aria-label={tr("Acciones del grupo","Group actions")} className="acciones-grupo">
    {ids.slice(0, limite).map(id => {
      const accion = mapa.acciones[id];
      if (!accion) return null;
      const nombre = nombreAccion(mapa, accion);
      return <button type="button" key={id} aria-label={tr("Abrir ","Open ") + nombre} onClick={() => abrir(id)}>
        {nombre}<span aria-hidden="true">›</span>
      </button>;
    })}
    {ids.length > limite && <button type="button" onClick={() => ampliar(n => n + 8)}>
      {tr("Más acciones (","More actions (")}{ids.length - limite})
    </button>}
  </nav>;
}

export function InspectorMapa({
  mapa, elemento, paso, conexion, inicio, abrir,
}: {
  mapa: Mapa;
  elemento: ElementoMapa;
  paso?: Paso;
  conexion?: Conexion;
  inicio?: string;
  abrir: (id: string, miembro?: string) => void;
}) {
  if (elemento.tipo === "responsabilidad" && paso) {
    const grupo = responsabilidad(mapa, paso.id);
    if (!grupo) return null;
    return <section className="inspector ficha-mapa" aria-label={tr("Responsabilidad","Responsibility")}>
      <h2>{paso.nombre}</h2>
      {paso.motivo && (grupo.id || paso.motivo !== grupo.proposito) && <p>{paso.motivo}</p>}
      <button onClick={() => abrir(paso.id)}>{grupo.id ? tr("Explorar responsabilidad","Explore responsibility") : tr("Ver el grupo en el mapa","View group on map")}</button>
      <h3>{grupo.acciones.length} {grupo.acciones.length === 1 ? tr("acción","action") : tr("acciones","actions")}</h3>
      <AccionesDelGrupo key={paso.id} mapa={mapa} ids={grupo.acciones} abrir={id => abrir(paso.id, id)}/>
    </section>;
  }
  if (elemento.tipo === "paso" && paso) {
    const humano=texto(mapa.acciones[camino?.at(-1) ?? ""],"paso:"+paso.id);
    const clase = { accion: tr("Acción","Action"), decision: tr("Decisión","Decision"), resultado: tr("Resultado","Outcome") }[elemento.paso.tipo];
    return <section className="inspector ficha-mapa" aria-label={tr(clase + " del flujo", "Flow " + clase.toLowerCase())}>
      <h2>{paso.nombre}</h2>
      <p className="tipo-paso">{clase}{inicio === paso.id && tr(" · Inicio"," · Start")}{elemento.paso.actor && <> · <strong>{elemento.paso.actor}</strong></>}</p>
      {mapa.acciones[camino?.at(-1) ?? ""]?.flujo?.desenlaces?.filter(d => d.paso === paso.id)
        .map((d,i) => <p key={i}><strong>{clasesDesenlace[d.clase]}</strong> · {d.condicion}</p>)}
      {mapa.acciones[camino?.at(-1) ?? ""]?.profundidad?.limites?.filter(l => l.desde === paso.id)
        .map(l => <p key={l.salida}><strong>{tr("Pendiente ·","Pending ·")} {l.salida}</strong> {l.pregunta}</p>)}

      {humano?.explicacion && <p>{humano.explicacion}</p>}
      {humano ? <details><summary>{tr("Regla exacta","Exact rule")}</summary><p>{elemento.paso.nombre}</p><p>{paso.regla}</p></details> : paso.regla && <p>{paso.regla}</p>}
      {!!elemento.paso.fuentes?.length && <Fuentes fuentes={elemento.paso.fuentes}/>}
      {elemento.paso.accion && <button onClick={() => abrir(elemento.paso.accion!)}>{tr("Abrir acción vinculada","Open linked action")}</button>}
    </section>;
  }
  if (elemento.tipo === "relacion" && conexion) {
    const titulo = conexion.etiqueta || nombresRelacion[elemento.clase];
    return <section className="inspector ficha-mapa" aria-label={tr("Relación del mapa","Map relationship")}>
      <h2>{titulo}</h2>
      <p>{nombresRelacion[elemento.clase]}</p>
      {elemento.relaciones.map(r=><p key={r.id}>{texto(mapa.acciones[camino?.at(-1) ?? ""],"relacion:"+r.id)?.explicacion}</p>)}
      <ul className="referencias-mapa">
        {elemento.relaciones.map((r) => <li key={r.id}>
          <strong>{r.etiqueta}</strong>
          <p>{mapa.acciones[camino?.at(-1)??""]?.flujo?.pasos.find(p=>p.id===r.desde)?.nombre??nombreNivel(mapa,r.desde)} → {mapa.acciones[camino?.at(-1)??""]?.flujo?.pasos.find(p=>p.id===r.hasta)?.nombre??nombreNivel(mapa,r.hasta)}</p>
          <Fuentes fuentes={r.fuentes} />
        </li>)}
      </ul>
    </section>;
  }
  return null;
}
