// Prueba del mapa distribuido y de las fuentes del sujeto fijado. La muestra predeterminada crea su propio repositorio.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

async function comprobarBordes(p) {
  // Lee el lienzo pintado. Las coordenadas DOM solas también coinciden en la versión averiada.
  const { visibles, faltantes } = await p.evaluate(async () => {
    // Espera a la pintura posterior al montaje y al encuadre del nivel.
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const canvas = document.querySelector(".papel canvas.excalidraw__canvas.static");
    const rect = canvas.getBoundingClientRect();
    const pixeles = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
    let visibles = 0;
    const faltantes = [...document.querySelectorAll(".papel .nodo")].flatMap((n) => {
      const b = n.getBoundingClientRect();
      if (b.x < rect.x || b.right > rect.right || b.y < rect.y || b.bottom > rect.bottom) return [];
      visibles++;
      const y = Math.round((b.y - rect.y) * sy);
      let puntos = 0;
      for (let i = 1; i <= 8; i++) {
        const x = Math.round((b.x - rect.x + b.width * i / 9) * sx);
        for (let dy = -5; dy <= 5; dy++) {
          const offset = 4 * ((y + dy) * canvas.width + x);
          if (pixeles[offset + 3] > 100 && pixeles[offset] < 160) { puntos++; break; }
        }
      }
      return puntos >= 5 ? [] : [n.getAttribute("data-paso")];
    });
    return { visibles, faltantes };
  });
  assert.ok(visibles >= 2, "Se deben contrastar al menos dos cajas visibles");
  assert.deepEqual(faltantes, []);
}

test("Recorrer el mapa histórico y comprobar las salidas de conexión inválida y sesión caducada", async (t) => {
  const repo = await proyecto(t);
  const muestra = process.env.FILUM_MAPA_MUESTRA;
  const bytes = muestra ? await readFile(muestra) : mapaHistorico("completo", repo);
  const { mapa, formato } = JSON.parse(bytes);
  assert.equal(formato, 4);
  const commit = mapa.origen.commit;
  const fuentes = new Map();
  for (const accion of Object.values(mapa.acciones)) {
    for (const f of [
      ...accion.fuentes,
      ...(accion.flujo?.relaciones.flatMap((r) => r.fuentes) ?? []),
      ...(accion.flujo?.pasos.flatMap((p) => p.fuentes ?? []) ?? []),
      ...(accion.flujo?.desenlaces?.flatMap((d) => d.fuentes) ?? []),
    ]) {
      fuentes.set(f.ruta, f.huella);
    }
  }
  for (const r of mapa.relaciones)
    for (const f of r.fuentes) fuentes.set(f.ruta, f.huella);
  for (const [ruta, huella] of fuentes) {
    const contenido = execFileSync("git", ["-C", muestra ? resolve(".") : repo, "show", commit + ":" + ruta]);
    assert.equal(
      createHash("sha256").update(contenido).digest("hex"),
      huella,
      ruta,
    );
  }
  if (muestra) git(repo, "fetch", "-q", resolve("."), commit);
  git(repo, "checkout", "-q", "--detach", commit);
  const archivo = join(repo, "mapa-filum.filum");
  await writeFile(archivo, bytes);
  const { pagina: p } = await abrir(t, archivo, "/");
  const dispuesto = () => p.locator(".papel[data-disposicion=elk]").waitFor();
  const screenshot = async (nombre) => {
    await dispuesto();
    if (!process.env.FILUM_CAPTURAS_MAPA) return;
    await mkdir(process.env.FILUM_CAPTURAS_MAPA, { recursive: true });
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS_MAPA, nombre + ".png"),
    });
  };
  const nodo = (id) => p.locator(".papel [data-paso=" + JSON.stringify(id) + "]");
  const entrar = async (id) => {
    await dispuesto();
    await nodo(id).dblclick();
  };
  await nodo("mapa:responsabilidad:documentos").waitFor();
  assert.equal(await p.locator(".papel .nodo").count(), mapa.responsabilidades.length);
  await nodo("mapa:responsabilidad:mapa").waitFor();
  const ruta = p.getByRole("navigation", { name: "Ruta del mapa" });
  const desarrollo = mapa.responsabilidades.find((r) => r.nombre === "Desarrollar con Filum");
  await entrar("mapa:responsabilidad:" + desarrollo.id);
  await entrar("especificar-encargo");
  await ruta.getByRole("button", { name: desarrollo.nombre, exact: true }).click();
  await dispuesto();
  await comprobarBordes(p);
  await ruta.getByRole("button", { name: "Mapa del repo", exact: true }).click();
  await dispuesto();
  await comprobarBordes(p);
  await screenshot("portada");
  await entrar("mapa:responsabilidad:documentos");
  await entrar("guardar-documento");
  await nodo("validacion").waitFor();
  await entrar("validacion");
  await nodo("flechas").click();
  await nodo("error-flecha").waitFor();
  assert.equal(
    (await nodo("error-flecha").innerText())
      .trim()
      .includes("Informar conexión inválida"),
    true,
  );
  await screenshot("validar");
  for (const [id, final] of [
    ["deshacer-intervencion", "fin"],
    ["presentar-intervencion", "trazar"],
    ["compartir-dibujo", "compartir-dibujo"],
  ]) {
    const nombre = mapa.acciones[id].nombre;
    await p.getByRole("searchbox").fill(nombre);
    await p
      .getByLabel("Resultados de búsqueda")
      .getByRole("button")
      .filter({ has: p.getByText(nombre, { exact: true }) })
      .first()
      .click();
    await p.getByRole("button", { name: mapa.acciones[id].flujo ? "Abrir recorrido" : "Abrir ficha", exact: true }).click();
    await nodo(final).waitFor();
  }
  await ruta.getByRole("button", { name: "Mapa del repo", exact: true }).click();
  await p.getByRole("searchbox").fill("");
  await entrar("mapa:responsabilidad:codex");
  await entrar("consultar-dibujo-compartido");
  await p.getByRole("button", { name: "Seguir recorrido" }).click();
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  await guia.getByRole("button", { name: /^Consultar/ }).click();
  await guia.getByRole("button", { name: /^Disponible/ }).click();
  await guia.getByRole("button", { name: /^Caducada o ausente/ }).click();
  await guia.getByRole("heading", { name: "Pedir que se abra un archivo" }).waitFor();
  await guia.getByText(/Abre un archivo en (?:el taller|la pizarra) local para compartirlo/).waitFor();
  await guia.getByText("Fin del recorrido.").waitFor();
  await guia.getByText("Fuente de esta transición").click();
  const caducidad = mapa.acciones["consultar-dibujo-compartido"].flujo.relaciones
    .find(r => r.desde === "vigencia-sesion" && r.hasta === "abrir-archivo");
  for (const [i, texto] of ["elapsed() < Duration::from_secs(45)", muestra ? "Abre un archivo en la pizarra local para compartirlo." : "Abre un archivo en el taller local para compartirlo."].entries()) {
    const f = caducidad.fuentes[i];
    const cita = guia.getByRole("button", { name: f.ruta + ":" + f.linea, exact: true });
    await cita.click();
    await guia.locator(".linea-citada").filter({ hasText: texto }).waitFor();
    if (i === 0) await cita.click();
  }
  await screenshot("sesion-caducada");
  await guia.getByRole("button", { name: "Volver un paso" }).click();
  await guia.getByRole("button", { name: /^Vigente/ }).click();
  await guia.getByRole("heading", { name: "¿Se puede confirmar la rama compartida?" }).waitFor();
  assert.deepEqual(await readFile(archivo), bytes);
  t.diagnostic(
    JSON.stringify({
      commit,
      archivosConHuella: fuentes.size,
      responsabilidades: mapa.responsabilidades.length,
      acciones: Object.keys(mapa.acciones).length,
    }),
  );
});
