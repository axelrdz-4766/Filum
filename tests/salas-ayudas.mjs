// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// En cada ensayo cambian los IDs y las respuestas de dos salas homónimas.
// El cliente tiene que pedirlos a Filum a partir de lo que lee la persona.
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";

async function sala(repo, nombre) {
  const id = randomUUID(),
    codigo = randomUUID().slice(0, 8);
  const ruta = nombre + ".js",
    programa = "module.exports = n => n > 0 ? 'Reserva' : '" + codigo + "';\n";
  await writeFile(join(repo, ruta), programa);
  const fuentes = [
    {
      ruta,
      huella: createHash("sha256").update(programa).digest("hex"),
      linea: 1,
      rol: "responsable",
    },
  ];
  const paso = (nombre, tipo) => ({ id: randomUUID(), nombre, tipo, fuentes });
  const entrada = paso("¿Hay asientos?", "decision");
  const libre = paso("Reserva confirmada", "resultado");
  const lleno = paso("Sala llena · " + codigo, "resultado");
  const unir = (etiqueta, destino) => ({
    id: randomUUID(),
    desde: entrada.id,
    hasta: destino.id,
    tipo: "secuencia",
    etiqueta,
    fuentes,
  });
  const negativa = unir("Sin lugares", lleno);
  const accion = {
    id,
    nombre: "Reservar en la Sala " + nombre,
    fuentes,
    subacciones: [],
    entrada: "Solicitud de reserva",
    resultado: "Respuesta según el cupo",
    flujo: {
      inicio: entrada.id,
      pasos: [entrada, libre, lleno],
      relaciones: [unir("Queda uno", libre), negativa],
    },
  };
  return { accion, codigo, negativa };
}

export async function dosSalas(repo) {
  const sur = await sala(repo, "Sur"),
    norte = await sala(repo, "Norte");
  const archivo = join(repo, "cine.filum");
  const acciones = Object.fromEntries(
    [sur, norte].map((v) => [v.accion.id, v.accion]),
  );
  const raices = Object.keys(acciones);
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 4,
      id: "cine",
      pasos: [],
      conexiones: [],
      mapa: {
        version: "ensayo",
        acciones,
        raices,
        relaciones: [],
        responsabilidades: [
          {
            id: "taquilla",
            nombre: "Taquilla",
            proposito: "Vender entradas",
            acciones: raices,
          },
        ],
      },
    }),
  );
  return { sur, norte, archivo, raices };
}
