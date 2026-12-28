// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React from "react";
const dibujos = {
  carpeta: (
    <>
      <path d="M2.6 6a1.5 1.5 0 0 1 1.5-1.5H9l2.4 2.6H20A1.5 1.5 0 0 1 21.5 9v8.7a1.7 1.7 0 0 1-1.7 1.7H4.2a1.6 1.6 0 0 1-1.6-1.6Z" />
      <path d="m3.2 10.1 17.6-.2" />
    </>
  ),
  indice: (
    <>
      <path d="m2.6 8 9.3-4.9L21.6 8 12 13Z" />
      <path d="m3 12 9 4.8 9-4.8M3 16.2 12 21l9-4.8" />
    </>
  ),
  commit: (
    <>
      <circle cx="12" cy="12" r="5.1" />
      <path d="M2 12h4.9m10.2 0H22" />
    </>
  ),
  cerrar: <path d="M6 6l12 12M6 18 18 6" />,
  actualizar: <path d="M20.4 10A8.5 8.5 0 1 0 20 16M21 4v6h-6" />,
  revision: (
    <>
      <path d="M12 3H5a1.7 1.7 0 0 0-1.7 1.7V19A1.7 1.7 0 0 0 5 21h13a1.7 1.7 0 0 0 1.7-1.7V14M7 8h4m-4 5h4m-4 4h7" />
      <path d="m14 7 2.4 2.3L21.5 4" />
    </>
  ),
  continuar: <path d="M9 6l6 6-6 6" />,
};
export function Icono({ tipo }: { tipo: keyof typeof dibujos }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {dibujos[tipo]}
    </svg>
  );
}
