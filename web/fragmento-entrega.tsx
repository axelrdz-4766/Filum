// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t } from "./idioma";
import React, { useEffect, useRef } from "react";
import { nombre, type Lugar, type RevisionEntrega } from "./entrega";

type Linea =
  | {
      estado: "disponible";
      linea: number;
      texto: string;
      omitido_antes: number;
      continua: boolean;
      fin: string;
    }
  | {
      estado: "fin" | "no_disponible" | "ausente" | "igual" | "sin_comparacion";
    };

export type ComparacionBreve = {
  destino: Lugar;
  ruta: string;
  distinto: boolean | null;
  probado: Linea;
  elegido: Linea;
};
export type Control = { leyendo?: string; ver: (ruta?: string) => void };

// El tramo entre el prefijo y el final comunes sirve de guía visual, no atribuye la edición.
function resaltar(texto: string, otra: Linea) {
  if (!texto) return t("(línea vacía)", "(empty line)");
  if (otra.estado !== "disponible" || otra.texto === texto) return texto;
  const a = Array.from(texto),
    b = Array.from(otra.texto);
  const limite = Math.min(a.length, b.length);
  let inicio = 0,
    fin = 0;
  while (inicio < limite && a[inicio] === b[inicio]) inicio++;
  while (fin < limite - inicio && a.at(-1 - fin) === b.at(-1 - fin)) fin++;
  const hasta = a.length - fin;
  return (
    <>
      {a.slice(0, inicio).join("")}
      {hasta > inicio && <mark>{a.slice(inicio, hasta).join("")}</mark>}
      {a.slice(hasta).join("")}
    </>
  );
}

function Fila({
  titulo,
  linea,
  otra,
  fin,
}: {
  titulo: string;
  linea: Linea;
  otra: Linea;
  fin: boolean;
}) {
  const observaciones = {
    fin: t("Fin del archivo", "End of file"),
    ausente: t("El archivo no estaba en esta versión.", "The file was absent in this version."),
    igual: t("Mismo texto", "Same text"),
    no_disponible: t("Falta una copia exacta que pueda leerse como texto.", "An exact copy readable as text is missing."),
    sin_comparacion:
      t("Se encontró esta versión. Falta la otra para ubicar el cambio.", "This version was found. The other is needed to locate the change."),
  };
  return (
    <div className="entrega-linea">
      <b>{titulo}</b>
      {linea.estado === "disponible" ? (
        <>
          <span>
            {" "}
            {t("· Línea", "· Line")} {linea.linea}
            {fin && " · " + linea.fin}
          </span>
          <code dir="ltr">
            {linea.omitido_antes > 0 && "…"}
            {resaltar(linea.texto, otra)}
            {linea.continua && "…"}
          </code>
        </>
      ) : (
        <p>{observaciones[linea.estado]}</p>
      )}
    </div>
  );
}

export function Fragmento({
  v,
  lugar,
  ruta,
  control,
}: {
  v: RevisionEntrega;
  lugar: Lugar;
  ruta: string;
  control: Control;
}) {
  const f =
    v.fragmento?.destino === lugar && v.fragmento.ruta === ruta
      ? v.fragmento
      : undefined;
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (f) region.current?.scrollIntoView({ block: "nearest" });
  }, [f]);
  const cargando = control.leyendo === ruta;
  const rotulo = f
    ? t("Ocultar diferencia", "Hide difference")
    : cargando
      ? t("Consultando…", "Reading…")
      : t("Ver diferencia", "View difference");
  const fin =
    !!f &&
    f.probado.estado === "disponible" &&
    f.elegido.estado === "disponible" &&
    f.probado.fin !== f.elegido.fin;
  return (
    <div className="entrega-fragmento">
      <button
        type="button"
        aria-label={rotulo + t(" en ", " in ") + ruta}
        aria-expanded={!!f}
        disabled={cargando}
        onClick={() => control.ver(f ? undefined : ruta)}
      >
        {rotulo}
      </button>
      {f && (
        <div
          ref={region}
          className="entrega-par"
          role="region"
          aria-label={t("Diferencia en ", "Difference in ") + ruta}
        >
          {f.distinto === false ? (
            <p>{t("El texto coincide. Revisa el tipo de archivo y sus permisos.", "The text matches. Review the file type and its permissions.")}</p>
          ) : (
            <>
              <Fila
                titulo={t("En la prueba", "In the test")}
                linea={f.probado}
                otra={f.elegido}
                fin={fin}
              />
              <Fila
                titulo={nombre(lugar, v)}
                linea={f.elegido}
                otra={f.probado}
                fin={fin}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
