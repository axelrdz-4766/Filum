// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React, { useId } from "react";
import { t } from "./idioma";

const niveles = ["explorar", "dibujar", "trabajar"] as const;
export type Permiso = (typeof niveles)[number];

export function nombrePermiso(valor: Permiso) {
  switch (valor) {
    case "explorar": return t("Ver flujos", "View flows");
    case "dibujar": return t("Editar la pizarra", "Edit the board");
    case "trabajar": return t("Trabajar con código", "Work with code");
  }
}

export function alcance(valor: Permiso) {
  switch (valor) {
    case "explorar":
      return t("Puede leer y mostrarte los flujos sin modificar la pizarra.", "It can read and show you flows without changing the board.");
    case "dibujar":
      return t("Puede ver, dibujar y mapear flujos. Propone cambios sin ejecutarlos.", "It can view, draw and map flows and propose changes without running them.");
    case "trabajar":
      return t("Puede dibujar, mapear, leer el código vinculado y proponer cambios. Ejecuta solo cambios aprobados.", "It can draw, map, read linked code and propose changes. It runs only approved changes.");
  }
}

export function PermisoChat({ titulo, cliente, valor, maximo = "trabajar", elegir, ocupado }: {
  titulo: string;
  cliente?: string;
  valor: Permiso;
  maximo?: Permiso;
  elegir: (valor: Permiso) => void;
  ocupado: boolean;
}) {
  const ayuda = useId();
  return (
    <section className="permiso-chat">
      <label>
        {titulo}
        <select
          aria-label={cliente && titulo + " · " + cliente}
          aria-describedby={ayuda}
          value={valor}
          disabled={ocupado}
          onChange={e => elegir(e.target.value as Permiso)}
        >
          {niveles.slice(0, niveles.indexOf(maximo) + 1).map(nivel => (
            <option key={nivel} value={nivel}>{nombrePermiso(nivel)}</option>
          ))}
        </select>
      </label>
      <p id={ayuda} aria-live="polite">{alcance(valor)}</p>
    </section>
  );
}

const duraciones = ["sesion", "minutos", "indefinida"] as const;
export type Duracion = (typeof duraciones)[number];

export function nombreDuracion(valor: Duracion) {
  switch (valor) {
    case "sesion": return t("Mientras Filum esté abierto", "While Filum is open");
    case "minutos": return t("30 minutos", "30 minutes");
    case "indefinida": return t("Hasta que lo desconecte", "Until I disconnect it");
  }
}

export function DuracionChat({ valor, elegir, ocupado, proyecto, lecturaAlCerrar = false, cliente }: {
  valor: Duracion;
  elegir: (valor: Duracion) => void;
  ocupado: boolean;
  proyecto: boolean;
  lecturaAlCerrar?: boolean;
  cliente?: string;
}) {
  const titulo = t("Duración del acceso", "Access duration");
  const opciones = duraciones.filter(d =>
    (proyecto || d !== "indefinida") && (!lecturaAlCerrar || d !== "sesion")
  );
  return (
    <section className="permiso-chat">
      <label>
        {titulo}
        <select
          aria-label={cliente ? titulo + " · " + cliente : titulo}
          value={valor}
          disabled={ocupado}
          onChange={e => {
            const opcion = opciones.find(d => d === e.target.value);
            if (opcion) elegir(opcion);
          }}
        >
          {opciones.map(d => <option key={d} value={d}>{nombreDuracion(d)}</option>)}
        </select>
      </label>
    </section>
  );
}
