// Procedimiento del contrato de ejemplo. Se ejecuta dentro del clon que recibe el parche.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join, basename } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

test("El clic confirma una vez, el sondeo equivalente conserva el dibujo y uno distinto sí llega", async (t) => {
  execFileSync("npm", ["run", "build"], { stdio: "pipe" });
  const repo = await proyecto(t);
  const bytes = mapaHistorico();
  const { mapa } = JSON.parse(bytes);
  const documento = join(repo, "ensayo.filum");
  await writeFile(documento, bytes);
  const s = await abrir(t, documento),
    p = s.pagina;
  // El servidor Rust es el mismo. Los módulos de la vista son los recién compilados del árbol evaluado.
  await p.route("**/bundle/*.js", (route) =>
    route.fulfill({
      path: resolve(
        "web/dist/bundle",
        basename(new URL(route.request().url()).pathname),
      ),
      contentType: "text/javascript",
    }),
  );
  let sondeos = 0,
    entrega = mapa;
  await p.route("**/api/mapa/estado?**", (route) => {
    sondeos++;
    return route.fulfill({ json: { estado: "listo", mapa: entrega } });
  });
  await p.route("**/api/mapa/iniciar", (route) =>
    route.fulfill({ json: { estado: "listo", mapa } }),
  );
  await p.goto(s.url);
  await p.getByText("Documento abierto.", { exact: true }).waitFor();
  await p.evaluate(() => {
    window.avisosDelEnsayo = [];
    new MutationObserver(() =>
      window.avisosDelEnsayo.push(
        document.querySelector("#estadoBeta").textContent,
      ),
    ).observe(document.querySelector("#estadoBeta"), {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await p.getByRole("button", { name: "Actualizar mapa", exact: true }).click();
  await p
    .getByText("El mapa ya está al día", { exact: true })
    .waitFor({ timeout: 6000 });
  const previo = sondeos;
  while (sondeos < previo + 2)
    await p.waitForResponse((r) => r.url().includes("/api/mapa/estado?"), {
      timeout: 5000,
    });
  assert.equal(
    await p.evaluate(
      () =>
        window.avisosDelEnsayo.filter((x) => x === "El mapa ya está al día")
          .length,
    ),
    1,
  );
  assert.deepEqual(await readFile(documento), bytes);
  entrega = structuredClone(mapa);
  entrega.version += ".renovada";
  await p
    .getByText("Mapa disponible en el pizarrón. Guarda para conservarlo.", {
      exact: true,
    })
    .waitFor({ timeout: 6000 });
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(
    JSON.parse(await readFile(documento)).mapa.version,
    entrega.version,
  );
});
