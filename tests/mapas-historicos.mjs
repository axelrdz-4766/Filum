// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function muestra(nombre) {
  return readFileSync(new URL("./muestras/" + nombre + ".json", import.meta.url));
}

function prepararFuentes(repo) {
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  for (const [ruta, texto] of Object.entries(JSON.parse(muestra("citas")))) {
    if (!/^(src|web|tests|metodo)\/(?:[\w-]+\/)*[\w.-]+$/.test(ruta)) {
      throw new Error("Ruta de prueba inválida");
    }
    const archivo = join(repo, ruta);
    mkdirSync(dirname(archivo), { recursive: true });
    writeFileSync(archivo, texto, { flag: "wx" });
    git("add", "--", ruta);
  }
  git("-c", "commit.gpgSign=false", "commit", "-qm", "Preparar fuentes del ensayo");
  return git("rev-parse", "HEAD");
}

export function mapaHistorico(tipo = "completo", repo) {
  if (!["completo", "actualizar"].includes(tipo)) throw new Error("Muestra desconocida");
  const datos = muestra(tipo);
  const mapa = JSON.parse(datos);
  mapa.version = createHash("sha256").update(datos).digest("hex");
  mapa.origen = { rama: "main", commit: repo ? prepararFuentes(repo) : "4".repeat(40), locales: [], omitidos: {} };
  return Buffer.from(JSON.stringify({ formato: 4, id: "muestra-" + tipo, pasos: [], conexiones: [], mapa }));
}
