// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma";
import React, { useEffect, useState } from "react";
import { api } from "./beta";
import { sesionActual } from "./compartir";

type Resumen = { estado: string; rutas?: string[]; parcial?: boolean };
export function CambiosLocales() {
  const [datos, poner] = useState<Resumen | null>(null);
  const [revision, revisar] = useState(0);
  useEffect(() => {
    const sesion = sesionActual();
    let abierto = true;
    void api<Resumen>("/api/conexion/cambios", { sesion })
      .catch(() => ({ estado: "pendiente" }))
      .then((r) => {
        if (abierto && sesion === sesionActual()) poner(r);
      });
    return () => {
      abierto = false;
    };
  }, [revision]);
  if (
    !datos ||
    datos.estado === "sin_proyecto" ||
    (datos.estado === "consultado" && !datos.rutas?.length && !datos.parcial)
  )
    return null;
  return (
    <section className="cambios-locales">
      <h3>
        {datos.estado === "consultado"
          ? tr("Cambios sin recibo coincidente","Changes without a matching receipt")
          : tr("Cambios locales por revisar","Local changes to review")}
      </h3>
      <p>
        {datos.estado === "consultado"
          ? tr("Git muestra cambios que los recibos de esta pizarra no acreditan. Pueden ser ediciones externas o trabajo anterior.","Git shows changes that this board's receipts do not verify. They may be external edits or earlier work.")
          : datos.estado === "otra_rama"
            ? tr("Vuelve a la rama de la pizarra para comparar.","Return to the board's branch to compare.")
            : tr("No se pudo terminar la comparación con esta copia.","Could not finish comparing this copy.")}
      </p>
      {datos.rutas?.length ? (
        <ul>
          {datos.rutas.map((ruta) => (
            <li key={ruta}>
              <code>{ruta}</code>
            </li>
          ))}
        </ul>
      ) : null}
      {datos.parcial && <p>{tr("Revisión parcial. Comprueba el resto en Git.","Partial review. Check the rest in Git.")}</p>}
      <button type="button" onClick={() => revisar((n) => n + 1)}>
        {tr("Comparar de nuevo","Compare again")}
      </button>
    </section>
  );
}
