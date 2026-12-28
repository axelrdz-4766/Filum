// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { ejemplo } from "../../../tests/autonomia-ayudas.mjs";

const carpeta = (repo) => join(repo, ".git", "filum-ejecuciones");
const candado = (repo) => join(carpeta(repo), "escritor.lock");

// Abrir el mismo archivo con acceso compartido distingue la reserva de Filum
// de un fallo al abrir el archivo. Sólo el error 33 indica región ocupada.
function intentarReserva(ruta) {
  const programa = join(
    process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe",
  );
  const orden = `
    $ErrorActionPreference = "Stop"
    $f = [IO.File]::Open($env:FILUM_RESERVA, "Open", "ReadWrite", "ReadWrite, Delete")
    try {
      try {
        $f.Lock(0, 1)
      } catch {
        if (($_.Exception.GetBaseException().HResult -band 65535) -ne 33) { throw }
        "ocupada"
        return
      }
      $f.Unlock(0, 1)
      "libre"
    } finally {
      $f.Dispose()
    }
  `;
  return execFileSync(
    programa,
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", orden],
    {
      encoding: "utf8",
      env: { ...process.env, FILUM_RESERVA: ruta },
      windowsHide: true,
      timeout: 15_000,
    },
  ).trim();
}

test(
  "Windows · otro proceso encuentra la reserva sólo durante la entrega directa",
  { skip: process.platform !== "win32" },
  async (t) => {
    const lecturas = [];
    const s = await ejemplo(t, {
      antesDeResponder({ repo }) {
        lecturas.push(intentarReserva(candado(repo)));
      },
    });
    const ruta = candado(s.repo);
    await mkdir(carpeta(s.repo), { recursive: true });
    await writeFile(ruta, "", { flag: "a" });
    assert.equal(intentarReserva(ruta), "libre");
    await s.activar("directo");
    await s.arrancar("directo");
    const { intento } = await s.resultado();
    assert.equal(intento.estado, "comprobado", intento.detalle);
    assert.deepEqual(lecturas, ["ocupada"]);
    assert.equal(intentarReserva(ruta), "libre");
    t.diagnostic("Antes libre · durante ocupada · después libre");
  },
);
