// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Sólo para mostrar. El servidor conserva la ruta original al guardar.
export function rutaVisible(ruta: string) {
  if (/^\\\\\?\\UNC\\/i.test(ruta)) return "\\\\" + ruta.slice(8);
  return /^\\\\\?\\[a-z]:\\/i.test(ruta) ? ruta.slice(4) : ruta;
}
