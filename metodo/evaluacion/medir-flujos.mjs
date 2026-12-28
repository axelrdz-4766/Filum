// Uso: node metodo/evaluacion/medir-flujos.mjs <base> <candidato> <checkout con ensayo.filum y floorplan/>
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve, join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const [base, candidato, repo] = process.argv.slice(2).map((p) => resolve(p));
const documento = join(repo, "ensayo.filum");
const hijos = [];
async function servicio(bin, args) {
  const proc = spawn(bin, args, {
    env: { ...process.env, FILUM_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  hijos.push(proc);
  const [linea] = await Promise.race([
    once(createInterface({ input: proc.stdout }), "line"),
    once(proc, "exit").then(() => {
      throw Error("Servicio cerrado");
    }),
  ]);
  return linea.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
}
let browser;
try {
  const urls = {
    base: await servicio(base, [documento]),
    filum: await servicio(candidato, [documento]),
    floorplan: await servicio(process.execPath, [
      join(repo, "floorplan/serve.mjs"),
      "--port",
      "18478",
      "--no-open",
    ]),
  };
  browser = await chromium.launch({
    executablePath: process.env.FILUM_CHROMIUM || undefined,
  });
  console.log(
    JSON.stringify({
      chromium: browser.version(),
      tarea:
        "Abrir Actualizar mapa y explicar con una línea de código por qué un mapa equivalente no pide guardar",
    }),
  );
  for (let vuelta = 0; vuelta < 6; vuelta++) {
    const orden = ["base", "filum", "floorplan"];
    if (vuelta % 2) orden.reverse();
    orden.push(...orden.splice(0, Math.floor(vuelta / 2)));
    for (const producto of orden) {
      const pagina = await browser.newPage({
        viewport: { width: 1366, height: 900 },
        reducedMotion: "reduce",
      });
      pagina.setDefaultTimeout(7000);
      const registro = { vuelta: vuelta + 1, producto, clics: 0 };
      const pulsar = async (locator) => {
        await locator.click();
        registro.clics++;
      };
      try {
        await pagina.goto(
          urls[producto] + (producto === "floorplan" ? "/#tour=0" : "/"),
        );
        const t = () => Math.round(performance.now() - inicio);
        let inicio;
        if (producto === "floorplan") {
          const acceso = pagina.locator('a[data-flow="actualizar"]');
          await acceso.waitFor();
          inicio = performance.now();
          await pulsar(acceso);
          await pagina
            .locator("#flowbar")
            .getByText(/step 1 of 5/i)
            .waitFor();
          registro.apertura_ms = t();
          for (let i = 2; i <= 5; i++) await pulsar(pagina.locator("#fl-next"));
          const final = pagina.locator("#flowbar");
          await final.getByText(/step 5 of 5/i).waitFor();
          registro.fin_guia_ms = t();
          registro.ultimo_texto = await final.locator(".ft").innerText();
          registro.resultado =
            "La guía termina sin condición de equivalencia ni línea citada";
        } else {
          await pagina
            .getByText("Compartido con Codex · ensayo.filum")
            .waitFor();
          inicio = performance.now();
          await pulsar(pagina.locator("#verFlujoMapa"));
          await pagina.locator('[data-paso="actualizar0"]').waitFor();
          registro.apertura_ms = t();
          await pulsar(pagina.locator('[data-paso="actualizar7"]'));
          await pulsar(
            pagina.getByRole("button", { name: "Abrir acción vinculada" }),
          );
          await pulsar(pagina.locator('[data-paso="mismo-mapa"]'));
          const ficha = pagina.getByRole("region", {
            name: "Resultado del flujo",
          });
          await ficha
            .getByRole("heading", {
              name: "Conservar el dibujo sin pedir que se guarde",
            })
            .waitFor();
          registro.desenlace_ms = t();
          await pulsar(
            ficha.getByRole("button", { name: /^web\/mapa\.ts:\d+$/ }).first(),
          );
          await ficha
            .locator(".linea-citada")
            .filter({ hasText: "estable(d.mapa) === estable(nuevo)" })
            .waitFor();
          assert.equal(
            await ficha.getByText(/difiere de la fuente/).count(),
            0,
          );
          registro.fuente_ms = t();
          registro.resultado =
            "Condición, efecto y línea cotejados en la interfaz";
        }
      } catch (e) {
        registro.error = e.message.split("\n").slice(0, 3).join(" ");
      } finally {
        await pagina.close();
        console.log(JSON.stringify(registro));
      }
    }
  }
} finally {
  await browser?.close();
  for (const p of hijos) p.kill();
}
