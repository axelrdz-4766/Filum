import { t as tr, ramaVisible } from "./idioma";
import React, { useState } from "react";
import type { Fuente } from "./mapa";
import { usarRepositorio } from "./vinculo";
import { VincularProyecto } from "./vincular-proyecto";
import { api, doc } from "./beta";
import { identidadCompartida } from "./compartir";
import "./fuente-codigo.css";

type Extracto = { primera: number; lineas: string[] };
type Comparacion = {
  estado: string;
  historica?: Extracto;
  actual?: Extracto;
  copia: { rama: string; commit: string | null };
};
function Codigo({ fragmento, linea }: { fragmento: Extracto; linea?: number }) {
  return (
    <pre>
      {fragmento.lineas.map((texto, i) => (
        <span
          key={i}
          className={fragmento.primera + i === linea ? "linea-citada" : ""}
        >
          {fragmento.primera + i} {texto}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}
export function FuenteCodigo({
  fuente,
  commit,
}: {
  fuente: Fuente & { estado?: string };
  commit?: string | null;
}) {
  const [abierta, abrir] = useState(false),
    [datos, ver] = useState<Comparacion>(),
    [error, fallar] = useState(""),
    [comparar, alternar] = useState(false);
  const disponible = usarRepositorio();
  const recibo = doc?.ejecuciones?.slice().reverse().find(r => Object.hasOwn(r.fuentes_aplicadas ?? {}, fuente.ruta));
  const revisar = recibo && recibo.fuentes_aplicadas?.[fuente.ruta] !== fuente.huella;
  async function consultar() {
    abrir(true);
    fallar("");
    ver(undefined);
    alternar(false);
    try {
      const { sesion } = await identidadCompartida();
      ver(
        await api<Comparacion>("/api/fuentes/comparar", {
          sesion,
          ruta: fuente.ruta,
          linea: fuente.linea ?? 1,
          huella: fuente.huella ?? "",
          commit: commit ?? doc?.mapa?.origen?.commit,
        }),
      );
    } catch (e) {
      fallar(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <>
      <button
        className="cita-codigo"
        aria-expanded={abierta}
        onClick={() => (abierta ? abrir(false) : void consultar())}
        disabled={!disponible}
      >
        <code>
          {fuente.ruta}
          {fuente.linea ? ":" + fuente.linea : ""}
        </code>
      </button>
      {revisar && <span>{tr("El parche afectó esta cita · revisar en la copia actual","The patch affected this citation · review in the current copy")}</span>}
      {fuente.simbolo && <code>{fuente.simbolo}</code>}
      {(fuente.rol || fuente.estado) && (
        <span>{[fuente.rol, fuente.estado].filter(Boolean).map(v => ({responsable:tr("responsable","owner"),consumidor:tr("consumidor","consumer"),prueba:tr("prueba","test"),vigente:tr("vigente","current"),revisar:tr("revisar","needs review"),ausente:tr("ausente","missing")})[v ?? ""] ?? v).join(" · ")}</span>
      )}
      {!disponible && (
        <>
          <span>
            {tr("Referencia guardada · abre el repositorio para contrastarla.","Saved reference · open the repository to check it.")}
          </span>
          <VincularProyecto alVincular={() => void consultar()} />
        </>
      )}
      {abierta && (
        <div className="fragmento-codigo" aria-live="polite">
          {error ||
            (!datos ? (
              tr("Leyendo fuente…","Reading source…")
            ) : (
              <>
                <p>
                  {datos.estado === "coincide"
                    ? tr("Copia actual coincide","Current copy matches")
                    : datos.estado === "historica"
                      ? tr("Fuente cambió · Ver código citado","Source changed · View cited code")
                      : tr("Original no disponible","Original unavailable")}{" "}
                  · {ramaVisible(datos.copia.rama)} ·{" "}
                  {datos.copia.commit?.slice(0, 7) ?? tr("sin commit","no commit")}
                </p>
                {(datos.historica ||
                  (datos.estado === "coincide" && datos.actual)) && (
                  <Codigo
                    fragmento={(datos.historica ?? datos.actual)!}
                    linea={fuente.linea}
                  />
                )}
                {datos.estado !== "coincide" && datos.actual && (
                  <>
                    <button
                      onClick={() => alternar(!comparar)}
                      aria-expanded={comparar}
                    >
                      {tr("Comparar con mi copia","Compare with my copy")}
                    </button>
                    {comparar && (
                      <Codigo fragmento={datos.actual} />
                    )}
                  </>
                )}
              </>
            ))}
        </div>
      )}
    </>
  );
}
export function Fuentes({
  fuentes,
  commit,
}: {
  fuentes: Fuente[];
  commit?: string | null;
}) {
  return (
    <ul className="fuentes-mapa">
      {fuentes.map((f, i) => (
        <li key={JSON.stringify([f.ruta, f.linea, f.huella, i])}>
          <FuenteCodigo fuente={f} commit={commit} />
        </li>
      ))}
    </ul>
  );
}
