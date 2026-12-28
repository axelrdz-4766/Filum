import { avisoMotor } from "./diagnostico";
import { t, ramaVisible } from "./idioma";
import { modoDeSesion, perfiles, type Modo } from "./perfil";
import { aprobarRevision, type LecturaContrato, type Contenido } from "./contratos";
import React, { useEffect, useRef, useState } from "react";
import { VincularProyecto } from "./vincular-proyecto";
import { actualizarActividad } from "./actividad";
import { etiquetas, tono, trabajando } from "./resultado";
import { porFecha, FichaRecibo, integrar, type Recibo } from "./recibos";
import { api, aviso, cambio, doc, mostrar, ErrorLocal } from "./beta";
import { ramaDestino, sondearProyecto, usarRepositorio } from "./vinculo";
import { identidadCompartida, sesionActual } from "./compartir";
export type Intento = {
  recuperacion?: {
    respuesta: boolean;
    entrega: "ausente" | "incierta" | "registrada";
    archivos: number | null;
  };
  reclamante?: string;
  entregante?: string;
  modo?: Modo;
  operacion?: string;
  serie?: { inicio: string; numero: number; limite: number };
  corrigiendo?: boolean;
  id: string;
  contrato: string;
  revision: number;
  sello: string;
  destino: { rama: string; commit: string | null };
  estado: string;
  detalle: string;
  primer_envio?: string;
  aviso_mapa?: string;
};
type Estado = {
  repositorio: string;
  destino: Intento["destino"];
  intento: Intento | null;
  recibo?: Recibo;
  anteriores?: Recibo[];
  copia_aislada?: boolean | null;
  procedimientos: Record<string, string[]>;
  procedimientos_siguientes?: Record<string, string[]>;
  acuerdo: { contenido: Contenido };
};
function falloDeInicio(e: unknown) {
  const texto = e instanceof Error ? e.message : String(e);
  const comparacion = e instanceof ErrorLocal && /^[0-9a-f]{64}$/.test(e.comparacion ?? "")
    ? e.comparacion! : "";
  const sufijo = ": " + comparacion;
  return {
    mensaje: comparacion && texto.endsWith(sufijo) ? texto.slice(0,-sufijo.length) + "." : texto,
    comparacion,
  };
}
export type Pausa = ReturnType<typeof falloDeInicio> & { sello: string; chat?: boolean };
export function Ejecutar({
  contrato,
  revision,
  pausa,
}: {
  contrato: string;
  revision: number;
  pausa?: Pausa;
}) {
  const conProyecto = usarRepositorio();
  const [estado, recibir] = useState<Estado>(),
    [error, fallar] = useState(pausa?.mensaje ?? ""),
    [ocupado, ocupar] = useState(false),
    [revisionFuentes, revisar] = useState(pausa?.comparacion ?? "");
  const sesion = sesionActual(),
    id = doc?.id;
  const [comandos, preparar] = useState<Record<string, string>>({});
  const q = { sesion, documento_id: id, contrato_id: contrato, revision };
  const peticion = useRef(0);
  const [recuperar, recuperando] = useState(false);
  const [guardando, guardar] = useState(false);
  useEffect(() => {
    let montado = true;
    let pendiente = false;
    async function consultar() {
      if (pendiente) return;
      pendiente = true;
      const n = peticion.current;
      try {
        const v = await api<Estado>("/api/ejecuciones/estado", q);
        if (montado && n === peticion.current) {
          recuperando(false);
          const recibos = [...(v.anteriores ?? []), ...(v.recibo ? [v.recibo] : [])];
          if (recibos.length && doc?.id === id && doc && integrar(doc, recibos)) {
            cambio();
            mostrar();
          }
          recibir(v);
        }
      } catch {
        if (montado && n === peticion.current && conProyecto) recuperando(true);
      } finally {
        pendiente = false;
      }
    }
    void consultar();
    const reloj = sondearProyecto(consultar, 2000);
    return () => {
      montado = false;
      clearInterval(reloj);
    };
  }, [sesion, id, contrato, revision, conProyecto]);
  const i = estado?.intento;
  const siguientes = estado?.procedimientos_siguientes ?? estado?.procedimientos ?? {};
  const [alcance, informarAlcance] = useState("");
  const [avisoLocal, decirLocal] = useState("");
  const resultados =
    doc?.ejecuciones?.filter((r) => r.contrato === contrato && r.revision === revision).sort(porFecha) ??
    [];
  // En otro clon el recibo viaja con el dibujo, el directorio privado del intento no.
  const reciboActual = i ? resultados.find((r) => r.intento === i.id) : resultados[0];
  const anteriores = resultados.filter((r) => r !== reciboActual);
  const [diff, verDiff] = useState<Record<string, string>>();
  useEffect(() => verDiff(undefined), [i?.id]);
  const [recuperado, confirmarRecuperacion] = useState("");
  async function reconectar() {
    const n = ++peticion.current;
    ocupar(true);
    fallar("");
    try {
      const v = await api<Estado>("/api/ejecuciones/estado", q);
      if (n !== peticion.current || sesion !== sesionActual() || id !== doc?.id) return;
      recuperando(false);
      recibir(v);
      confirmarRecuperacion(v.intento?.id ?? "");
      if (doc && v.recibo && integrar(doc,[v.recibo])) {
        cambio();
        mostrar();
      }
    } catch (e) {
      fallar(avisoMotor(String(e)));
    } finally { ocupar(false); }
  }
  const informe = i?.recuperacion;
  async function ejecutar() {
    peticion.current++;
    ocupar(true);
    fallar("");
    try {
      const identidad = await identidadCompartida();
      const v = await api<Estado>("/api/ejecuciones/iniciar", {
        ...q,
        ...identidad,
        modo: estado?.acuerdo.contenido.solo_comprobar?"controlado":modoDeSesion(sesion),
        rama: estado?.destino.rama ?? ramaDestino(),
        reintentar: i?.id,
        fuentes_revisadas: revisionFuentes || undefined,
      });
      peticion.current++;
      recibir(v);
      actualizarActividad();
      revisar("");
    } catch (e) {
      const fallo = falloDeInicio(e);
      fallar(fallo.mensaje);
      revisar(fallo.comparacion);
    } finally {
      ocupar(false);
    }
  }
  return (
    <section aria-label={t("Ejecución del contrato", "Contract execution")} className="intento-contrato">
      {(informe || recuperar) && <div className="falta-acuerdo">
        <strong>{recuperar ? t("Sin conexión con el intento", "Attempt disconnected") : etiquetas.interrumpido}</strong>
        {informe && <>
          <p>{t("El proceso anterior ya no comparte su estado. Comprueba si sigue activo antes de volver a ejecutar.","The previous process no longer reports its state. Check whether it is still running before retrying.")}</p>
          <ul>
            {informe.respuesta && <li>{t("El agente devolvió una respuesta.","The agent returned a response.")}</li>}
            <li>{({
              registrada:t("Se registró la primera entrega.","First submission recorded."),
              incierta:t("No se pudo confirmar la primera entrega.","First submission could not be confirmed."),
              ausente:t("No consta una entrega.","No submission on record."),
            })[informe.entrega]}</li>
            <li>{informe.archivos == null ? t("Revisa los archivos de la carpeta.","Check your working files.") :
              t("Archivos que Filum confirmó haber cambiado · ", "Files Filum confirmed changing · ") + informe.archivos}</li>
            {reciboActual && <li>{t("Comprobaciones pendientes · ","Pending checks · ")}{reciboActual.criterios.filter(k=>k.estado==="pendiente").length}</li>}
          </ul>
        </>}
        <button disabled={ocupado} onClick={()=>void reconectar()}>{t("Recuperar ejecución","Recover run")}</button>
        <small role="status">{!recuperar && i && recuperado===i.id
          ? t("Estado recuperado. No se repitió el cambio.","Status recovered. The change was not repeated.")
          : t("Consulta el mismo intento sin iniciar otro.","Check this attempt without starting another.")}</small>
      </div>}
      {!i && estado && pausa?.chat && <p role="status">{t("En espera del chat. Pídele que tome esta revisión.","Waiting for chat. Ask it to claim this revision.")}</p>}
      {i?.serie && (
        <div role="status" className="contador-intentos">
          <strong>{t("Intento", "Attempt")} {i.serie.numero} {t("de", "of")} {i.serie.limite}</strong>
          {i.serie.numero > 1 && <span> {t("· misma revisión r", "· same revision r")}{revision}</span>}
          {reciboActual && i.modo === "asistido" && <p>{avisoMotor(i.detalle, i.estado)}</p>}
        </div>
      )}
      {i && !reciboActual && (
        <div role="status" className="estado-intento" data-estado={tono(i.estado)}>
          <b>
            <span className="estado-senal" aria-hidden="true" />
            {etiquetas[i.estado] ?? i.estado}
          </b>
          {i.reclamante && <span>{t("Lo tomó el chat", "Claimed by chat")} {i.reclamante}</span>}
          {i.detalle && <span>{avisoMotor(i.detalle, i.estado)}</span>}
        </div>
      )}
      {i?.operacion && trabajando(i.estado) && (i.estado === "codex" || i.modo !== "controlado") && !reciboActual && (
        <button type="button" onClick={() => void perfiles({accion:"detener",id:i.operacion})
          .then(()=>decirLocal(t("Deteniendo la ejecución…", "Stopping the run…")))
          .catch((e) => fallar(String(e)))}>{t("Detener ejecución", "Stop run")}</button>
      )}
      {i?.modo === "directo" && reciboActual && (
        <p className="destino-directo"><strong>{t("YOLO directo", "Direct YOLO")} · {ramaVisible(i.destino.rama)}</strong><br/>{avisoMotor(i.detalle, i.estado)}
          <br/><code style={{overflowWrap:"anywhere"}}>{estado?.repositorio}</code></p>
      )}
      {reciboActual && <FichaRecibo key={reciboActual.intento} r={reciboActual} local={!!i} copia={estado?.copia_aislada} />}
      {i?.aviso_mapa && <small className="aviso-mapa-parche">{t("Mapa ·", "Map ·")} {avisoMotor(i.aviso_mapa)}</small>}
      {anteriores.length > 0 && (
        <details className="otros-recibos">
          <summary>{t("Intentos anteriores ·", "Previous attempts ·")} {anteriores.length}</summary>
          {anteriores.map((r) => (
            <FichaRecibo key={r.intento} r={r} local={!!i} />
          ))}
        </details>
      )}
      {!estado && !conProyecto && <VincularProyecto/>}
      {estado && (
        <details>
          <summary>{t("Acceso a los archivos", "File access")}</summary>
          {estado.acuerdo.contenido.impacto?.length ? (
            <ul>{estado.acuerdo.contenido.impacto.map(a =>
              <li key={a.ruta}>{a.uso === "crear" ? t("Crear","Create") : a.uso === "modificar" ? t("Edición", "Editing") : t("Lectura", "Reading")} · <code>{a.ruta}</code></li>)}</ul>
          ) : <p>{t("Este acuerdo permite trabajar en los archivos que admite el inventario. Escribe rutas para limitar el acceso.", "This agreement allows work on files accepted by the inventory. Enter paths to limit access.")}</p>}
          <p>{t("Una ruta por línea. El permiso se suma al acuerdo para los próximos intentos en esta sesión y rama. Si cambia el objetivo, prepara otra revisión.", "One path per line. The permission supplements the agreement for future attempts in this session and branch. Prepare a new revision if the goal changes.")}</p>
          <form onSubmit={async e => {
            e.preventDefault();
            const datos = new FormData(e.currentTarget);
            const rutas = (k:string) => String(datos.get(k) ?? "").split("\n").map(s=>s.trim()).filter(Boolean);
            try {
              const r = await api<{lectura:string[]; escritura:string[]; delimitado:boolean}>("/api/ejecuciones/alcance", {
                solicitud:{...q,rama:estado.destino.rama}, lectura:rutas("lectura"), escritura:rutas("escritura")
              });
              informarAlcance(r.delimitado ? t("Próximo intento · lectura de ", "Next attempt · read ")+r.lectura.length+t(" archivos, edición de ", " files, edit ")+r.escritura.length+"." : t("Se restauró el acceso del acuerdo.", "Agreement access restored."));
            } catch (e) { informarAlcance(falloDeInicio(e).mensaje); }
          }}>
            <label>{t("Lectura adicional", "Additional read access")}<textarea name="lectura" rows={2} /></label>
            {!estado.acuerdo.contenido.solo_comprobar && <label>{t("Edición adicional", "Additional edit access")}<textarea name="escritura" rows={2} /></label>}
            <button type="submit">{t("Confirmar acceso local", "Confirm local access")}</button>
            <small role="status">{alcance}</small>
          </form>
        </details>
      )}
      {estado && (
        <details>
          <summary>{t("Procedimientos de prueba", "Test procedures")}</summary>
          <p>
            {t("Escribe el ejecutable en la primera línea y un argumento por línea. Filum los usará en\n            el próximo intento.", "Enter the executable on the first line and one argument per line. Filum will use them in the next attempt.")}
          </p>
          {estado.acuerdo.contenido.criterios.map((k, n) => {
            const id = "K" + (n + 1);
            return (
              <label key={id}>
                {id} · {k}
                <textarea
                  disabled={guardando}
                  placeholder={"node\n--test\ntests/guardar.test.mjs"}
                  value={comandos[id] ?? siguientes[id]?.join("\n") ?? ""}
                  onChange={(e) => {
                    decirLocal("");
                    preparar({ ...comandos, [id]: e.target.value });
                  }}
                />
              </label>
            );
          })}
          <button
            disabled={guardando}
            onClick={async () => {
              guardar(true);
              try {
                const procedimientos = { ...siguientes };
                for (const [id, s] of Object.entries(comandos)) {
                  if (s.trim()) procedimientos[id] = s.trim().split("\n");
                  else delete procedimientos[id];
                }
                await api("/api/ejecuciones/procedimientos", {
                  ...q,
                  rama: estado.destino.rama,
                  procedimientos,
                });
                peticion.current++;
                recibir(
                  (actual) => actual && { ...actual, procedimientos_siguientes: procedimientos },
                );
                decirLocal(t("Guardadas para el próximo intento. El recibo anterior se conserva.", "Saved for the next attempt. The previous receipt is preserved."));
                preparar({});
                fallar("");
              } catch (e) {
                fallar(String(e));
              } finally {
                guardar(false);
              }
            }}
          >
            {t("Guardar procedimientos locales", "Save local procedures")}
          </button>
          {avisoLocal && <p role="status">{avisoLocal}</p>}
        </details>
      )}
      {estado && (
        <p className="destino-intento" title={estado.repositorio}>
          {t("Destino ·", "Target ·")} {estado.repositorio.split(/[\\/]/).at(-1)} · {ramaVisible(estado.destino.rama)} ·{" "}
          {estado.destino.commit?.slice(0, 7) ?? t("sin commit", "no commit")}
        </p>
      )}
      {(!i || (!trabajando(i.estado) && !i.corrigiendo)) && (
        <button
          disabled={
            ocupado || !estado || guardando || recuperar || Object.keys(comandos).length > 0
          }
          onClick={() => void ejecutar()}
        >
          {revisionFuentes
            ? t("Revisé las diferencias · ejecutar", "I reviewed the differences · run")
            : i
              ? t("Volver a ejecutar", "Run again")
              : t("Ejecutar r", "Run r") + revision + t(" en ", " in ") + ramaVisible(estado?.destino.rama ?? ramaDestino())}
        </button>
      )}
      {Object.keys(comandos).length > 0 && (
        <small>{t("Guarda las comprobaciones antes de ejecutar.", "Save the checks before running.")}</small>
      )}
      {(i?.primer_envio || i?.modo === "directo") && (
        <details
          onToggle={(e) => {
            if (e.currentTarget.open)
              void api<Record<string, string>>("/api/ejecuciones/detalle", {
                ...q,
                intento: i.id,
              })
                .then(verDiff)
                .catch((e) => fallar(String(e)));
          }}
        >
          <summary>{t("Ver cambios del intento", "View attempt changes")}</summary>
          {Object.entries(diff ?? {}).map(
            ([k, v]) =>
              v && (
                <details key={k}>
                  <summary>
                    {
                      {
                        observado: t("Diferencias observadas en tu carpeta", "Differences found in your folder"),
                        primero: t("Primer parche", "First patch"),
                        propio: t("Tus cambios previos", "Your previous changes"),
                        preparado: t("Cambio preparado · escritura sin confirmar", "Prepared change · write unconfirmed"),
                        aplicado: t("Cambio integrado", "Integrated change"),
                      }[k]
                    }
                  </summary>
                  <pre style={{ overflow: "auto", maxHeight: "20rem" }}>{v}</pre>
                </details>
              ),
          )}
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export async function aprobarEnDestino(
  lectura: LecturaContrato,
  contenido: Contenido,
  destinoDeTrabajo: "boton" | "chat",
  ejemplosRevisados?: string,
) {
  const original = doc,
    sesion = sesionActual(),
    rama = ramaDestino();
  if (!original) throw new Error(t("Abre un documento.", "Open a document."));
  const destino = {
    sesion,
    documento_id: original.id,
    contrato_id: lectura.contrato_id,
    revision: lectura.numero,
    rama,
  };
  const conPruebas = Object.keys(contenido.procedimientos ?? {}).length > 0;
  if (conPruebas && !rama) throw new Error(t("Revisa la rama para autorizar las pruebas.", "Review the branch to authorize the tests."));
  await aprobarRevision(lectura, conPruebas ? rama : undefined, ejemplosRevisados);
  // La aprobación entra por la misma entrega confirmada que recibe el chat.
  const fin = Date.now() + 10000;
  while (doc === original && sesionActual() === sesion && Date.now() < fin) {
    const r = original.contratos
      ?.find((c) => c.id === lectura.contrato_id)
      ?.revisiones.find((r) => r.numero === lectura.numero);
    if (r?.sello === lectura.sha256) {
      try {
        await identidadCompartida();
        if (destinoDeTrabajo === "chat") {
          if (conPruebas) aviso(t("Pruebas autorizadas en tu equipo. Pide el cambio en el chat cuando quieras.", "Tests authorized on your computer. Ask for the change in the chat when you are ready."));
          else aviso(t("En espera del chat. No se autorizaron pruebas.", "Waiting for chat. No tests authorized."));
          return {chat:true, mensaje:"", comparacion:"", sello:lectura.sha256};
        }
        await api("/api/ejecuciones/iniciar", {...destino,modo:contenido.solo_comprobar?"controlado":modoDeSesion(sesion)});
        actualizarActividad();
        return;
      } catch (e) {
        const fallo = falloDeInicio(e);
        const mensaje = t("Revisión aprobada. ", "Revision approved. ") + fallo.mensaje;
        aviso(mensaje);
        return { ...fallo, mensaje, sello: lectura.sha256 };
      }
    }
    await new Promise((r) => window.setTimeout(r, 80));
  }
  throw new Error(t("Consulta la revisión aprobada para iniciar la ejecución.", "Open the approved revision to start the run."));
}
