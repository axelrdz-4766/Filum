// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { crearTaquilla } from "./cine.mjs";

test("Preparar una taquilla en una carpeta nueva", async (t) => {
  const copia = await crearTaquilla(t, resolve(process.argv[2] ?? tmpdir()));
  t.diagnostic("Abre en Filum el archivo " + join(copia, "taquilla.filum"));
  t.diagnostic("Elige «Avisar si se llena» y pulsa «Revisar entrega».");
});
