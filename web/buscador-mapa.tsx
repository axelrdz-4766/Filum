// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma";
import React, { useEffect, useRef, useState } from "react";
import { buscarDestinos, type Candidato, type ResultadoBusqueda } from "./busqueda";
import { ubicacionAccion } from "./grafo-mapa";
import type { Camino, Mapa } from "./mapa";

type Lista = ResultadoBusqueda & { consulta: string; mapa: Mapa; nivel?: string; error?: string };

function Coincidencia({ r, consulta }: { r: Candidato; consulta: string }) {
  const cita = r.fuentes[0];
  const directa = cita && (cita.simbolo === consulta.trim() || cita.ruta.includes(consulta.trim()));
  const clase = r.clase ?? (r.relacion_id ? "salida" : r.paso_id ? "paso" : "accion");
  const categoria = {
    accion: tr("Acción","Action"),
    paso: tr("Paso","Step"),
    decision: tr("Decisión","Decision"),
    resultado: tr("Resultado","Outcome"),
    salida: tr("Salida","Outcome"),
  }[clase];
  const rol =
    directa && cita.rol === "consumidor"
      ? tr("Lo usa","Uses it")
      : directa && cita.rol === "prueba"
        ? tr("Prueba disponible","Available test")
        : undefined;
  return (
    <>
      <strong>{r.nombre}</strong>
      {r.relacion_id && (
        <span>
          {r.decision} → {r.consecuencia}
        </span>
      )}
      <small>
        <span data-clase={clase}>{categoria}</span>
        {rol && " · " + rol}
        {r.paso_id && " · " + r.accion_nombre}
        {r.entrada_http && " · " + r.entrada_http}
        {directa && (
          <code>
            {cita.ruta}:{cita.linea}
          </code>
        )}
      </small>
    </>
  );
}

export function BuscadorMapa({
  mapa,
  camino,
  consulta,
  navegar,
  buscar,
}: {
  mapa: Mapa;
  camino: Camino;
  consulta: string;
  navegar: (
    destino: Camino,
    seleccion?: string,
    iluminar?: { accion: string; relaciones: string[] },
  ) => void;
  buscar: (texto: string) => void;
}) {
  const nivel = camino?.at(-1);
  const [abierto, abrir] = useState(false);
  const [lista, mostrar] = useState<Lista>();
  const [desde, paginar] = useState(0);
  const [intencion, pedir] = useState<"abrir" | "primero" | "ultimo">();
  const campo = useRef<HTMLInputElement>(null);
  const resultados = useRef<HTMLDivElement>(null);
  const encontrados =
    lista?.consulta === consulta && lista.mapa === mapa && lista.nivel === nivel
      ? lista
      : undefined;
  const botones = () =>
    Array.from(
      resultados.current?.querySelectorAll("button:not(:disabled)") ?? [],
    ) as HTMLButtonElement[];
  function cerrar() {
    abrir(false);
    pedir(undefined);
    paginar(0);
    mostrar(undefined);
  }
  function cambiar(texto: string) {
    pedir(undefined);
    if (texto !== consulta) mostrar(undefined);
    paginar(0);
    abrir(true);
    buscar(texto);
  }
  function origen(id: string) {
    return camino?.at(-1) === id ? camino : ubicacionAccion(mapa, id);
  }
  function elegir(r: Candidato) {
    cerrar();
    const ruta = origen(r.accion_id);
    if (r.destino.relaciones?.length)
      navegar(ruta, r.paso_id, { accion: r.accion_id, relaciones: r.destino.relaciones });
    else if (r.destino.origen_id) navegar([...ruta, r.destino.accion_id]);
    else if (r.paso_id || r.entrada_http) navegar(ruta, r.paso_id);
    else navegar(ruta.slice(0, -1), r.accion_id);
  }
  useEffect(() => {
    if (!abierto || !consulta.trim()) return;
    let vigente = true;
    const espera = window.setTimeout(
      async () => {
        try {
          const respuesta = await buscarDestinos(consulta, desde);
          if (!vigente) return;
          mostrar((previa) => ({
            ...respuesta,
            consulta,
            mapa,
            nivel,
            resultados:
              desde &&
              previa?.consulta === consulta &&
              previa.mapa === mapa &&
              previa.nivel === nivel
                ? [...previa.resultados, ...respuesta.resultados]
                : respuesta.resultados,
          }));
        } catch (e) {
          if (vigente) mostrar({ consulta, mapa, nivel, resultados: [], error: String(e) });
        }
      },
      desde ? 0 : 60,
    );
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [consulta, mapa, nivel, desde, abierto]);
  useEffect(() => {
    if (!abierto || !encontrados) return;
    if (!intencion) return;
    pedir(undefined);
    if (intencion !== "abrir") {
      botones()
        .at(intencion === "primero" ? 0 : -1)
        ?.focus();
      return;
    }
    const destino = encontrados.destino;
    if (!destino) return;
    cerrar();
    const ruta = destino.origen_id
      ? [...origen(destino.origen_id), destino.accion_id]
      : origen(destino.accion_id);
    navegar(
      ruta,
      destino.paso_id,
      destino.relaciones?.length
        ? { accion: destino.accion_id, relaciones: destino.relaciones }
        : undefined,
    );
  }, [abierto, encontrados, intencion]);
  useEffect(() => {
    if (desde && encontrados?.resultados[desde]) botones()[desde]?.focus();
  }, [desde, encontrados]);
  return (
    <div
      className="busqueda-mapa"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) cerrar();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && abierto) {
          e.preventDefault();
          e.stopPropagation();
          campo.current?.focus();
          cerrar();
        } else if (consulta.trim() && ["ArrowDown", "ArrowUp"].includes(e.key)) {
          e.preventDefault();
          const bajar = e.key === "ArrowDown";
          if (e.target === campo.current) {
            abrir(true);
            pedir(bajar ? "primero" : "ultimo");
          } else {
            const lista = botones();
            const pos = lista.indexOf(e.target as HTMLButtonElement) + (bajar ? 1 : -1);
            (lista[pos] ?? campo.current)?.focus();
          }
        }
      }}
    >
      <input
        ref={campo}
        type="search"
        aria-label={tr("Buscar paso, símbolo o archivo","Search step, symbol or file")}
        placeholder={tr("Buscar un paso, salida o archivo","Search a step, outcome or file")}
        value={consulta}
        onFocus={() => abrir(true)}
        onClick={() => abrir(true)}
        onChange={(e) => cambiar(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && consulta.trim() && !e.nativeEvent.isComposing) {
            e.preventDefault();
            abrir(true);
            pedir("abrir");
          }
        }}
      />
      {abierto && consulta.trim() && (
        <div ref={resultados} className="resultados-mapa" aria-label={tr("Resultados de búsqueda","Search results")}>
          <div className="titulo-resultados" role="status">
            {!encontrados
              ? tr("Buscando…","Searching…")
              : (encontrados.error ??
                (encontrados.total
                  ? encontrados.total === 1
                    ? tr("1 coincidencia","1 match")
                    : encontrados.total + tr(" coincidencias"," matches")
                  : encontrados.sugerencias?.length
                    ? tr("Prueba por separado","Try separately")
                    : tr("No hay coincidencias.","No matches.")))}
          </div>
          {encontrados?.sugerencias?.map((s) => (
            <button
              type="button"
              className="termino-mapa"
              key={s}
              onClick={() => {
                campo.current?.focus();
                cambiar(s);
              }}
            >
              {s}
            </button>
          ))}
          {encontrados?.resultados.map((r) => (
            <button
              type="button"
              key={JSON.stringify([r.accion_id, r.paso_id, r.relacion_id, r.entrada_http])}
              onClick={() => elegir(r)}
            >
              <Coincidencia r={r} consulta={consulta} />
            </button>
          ))}
          {encontrados?.siguiente != null && (
            <button
              type="button"
              className="ampliar-busqueda"
              onClick={() => paginar(encontrados.siguiente!)}
            >
              {tr("Mostrar más resultados","Show more results")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
