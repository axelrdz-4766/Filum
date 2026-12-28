// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React, { useState } from "react";
import { t } from "./idioma";
import type { Paso } from "./beta";

type Campo = "regla" | "motivo" | "borrador" | "fuente";

function mostrarCampo({ currentTarget }: React.SyntheticEvent<HTMLDetailsElement>) {
  if (currentTarget.open) {
    currentTarget.querySelector("textarea, select")?.scrollIntoView({ block: "nearest" });
  }
}

export function DetallesPaso({ paso, pasos, escribir, conectar }: {
  paso: Paso;
  pasos: Paso[];
  escribir: (campo: Campo, texto: string) => void;
  conectar: (destino: string, etiqueta: string) => void;
}) {
  const [destino, elegir] = useState("");
  const [etiqueta, nombrar] = useState("");
  const opciones = pasos.filter(p => p.id !== paso.id);
  const hasta = opciones.some(p => p.id === destino) ? destino : opciones[0]?.id;
  const notas = [
    { campo: "regla", titulo: t("Qué debe pasar", "What should happen"),
      ejemplo: t("Pedir el dato que falta.", "Ask for the missing value.") },
    { campo: "motivo", titulo: t("Por qué se hace así", "Why it works this way"),
      ejemplo: t("Conservar lo ya escrito.", "Keep previous answers.") },
    { campo: "borrador", titulo: t("Idea para después", "Idea for later"),
      ejemplo: t("Sugerir una respuesta.", "Suggest an answer.") },
  ] as const;
  const presentes = [
    paso.regla && t("Comportamiento", "Behavior"),
    paso.motivo && t("Motivo", "Reason"),
    paso.borrador && t("Idea", "Idea"),
    paso.fuente && t("Código", "Code"),
  ].filter(Boolean);
  return (
    <div className="detalles-paso">
      <details onToggle={mostrarCampo}>
        <summary>
          <span>{t("Detalles del paso", "Step details")}</span>
          {presentes.length > 0 && <small>{presentes.join(" · ")}</small>}
        </summary>
        <div className="propiedades">
          {notas.map(({ campo, titulo, ejemplo }) => (
            <label key={campo}>
              {titulo}
              <textarea
                rows={2}
                placeholder={t("Ej. ", "e.g. ") + ejemplo}
                value={paso[campo]}
                onChange={e => escribir(campo, e.target.value)}
              />
            </label>
          ))}
          <label>
            {t("Archivo de código", "Code file")}
            <input
              placeholder={t("Ej. src/form.ts", "e.g. src/form.ts")}
              value={paso.fuente}
              onChange={e => escribir("fuente", e.target.value)}
            />
          </label>
        </div>
      </details>
      {hasta && (
        <details onToggle={mostrarCampo}>
          <summary>{t("Añadir flecha", "Add arrow")}</summary>
          <div className="conectar">
            <label>
              {t("Conectar con", "Connect to")}
              <select value={hasta} onChange={e => elegir(e.target.value)}>
                {opciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </label>
            <label>
              {t("Texto de la flecha (opcional)", "Arrow label (optional)")}
              <input
                placeholder={t("Ej. Falta un dato", "e.g. Missing value")}
                value={etiqueta}
                onChange={e => nombrar(e.target.value)}
              />
            </label>
            <button type="button" onClick={() => {
              conectar(hasta, etiqueta);
              nombrar("");
            }}>{t("Conectar", "Connect")}</button>
          </div>
        </details>
      )}
    </div>
  );
}
