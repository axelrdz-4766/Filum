import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

function paso(id, nombre, x, y, tipo = "accion") {
  return {
    id,
    tipo,
    nombre,
    x,
    y,
    regla: "",
    motivo: "",
    fuente: "",
    borrador: "",
  };
}

test("15 pasos y 17 conexiones se dibujan completos, incluso si llega otra entrega", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "inicio.filum");
  await writeFile(
    archivo,
    JSON.stringify({ formato: 1, id: "inicio", pasos: [], conexiones: [] }),
  );
  const destino = process.env.FILUM_VIDEO_LOTE;
  const viewport = { width: 1280, height: 840 };
  const { pagina: p, url } = await abrir(t, archivo, "/", {
    viewport,
    ...(destino ? { recordVideo: { dir: repo, size: viewport } } : {}),
  });
  await p.getByText("Pizarra MCP · inicio.filum").waitFor();
  const call = await cliente(url);
  const filas = [
    ["Abrir el formulario", 2, 0],
    ["Introducir credenciales", 2, 1],
    ["¿Campos completos?", 2, 2],
    ["Marcar campos", 0, 2],
    ["Consultar cuenta", 2, 3],
    ["¿Respondió?", 2, 4],
    ["Avisar del fallo", 0, 4],
    ["¿Existe la cuenta?", 2, 5],
    ["Invitar a registrarse", 4, 5],
    ["Verificar contraseña", 2, 6],
    ["¿Coincide?", 2, 7],
    ["Permitir reintento", 0, 7],
    ["Crear sesión", 2, 8],
    ["Abrir el panel", 2, 9],
    ["Mostrar bienvenida", 2, 10],
  ];
  const pasos = filas.map(([nombre, x, y], i) =>
    paso(
      "p" + i,
      nombre,
      100 + x * 232,
      150 + y * 172,
      nombre.startsWith("¿") ? "decision" : "accion",
    ),
  );
  const conexiones = [
    [0, 1],
    [1, 2],
    [2, 3, "No"],
    [3, 1],
    [2, 4, "Sí"],
    [4, 5],
    [5, 6, "No"],
    [6, 4],
    [5, 7, "Sí"],
    [7, 8, "No"],
    [7, 9, "Sí"],
    [9, 10],
    [10, 11, "No"],
    [11, 1],
    [10, 12, "Sí"],
    [12, 13],
    [13, 14],
  ].map(([a, b, etiqueta = ""], i) => ({
    id: "e" + i,
    desde: "p" + a,
    hasta: "p" + b,
    etiqueta,
  }));
  await p.evaluate(() => {
    window.trazos = [];
    new MutationObserver(() => {
      const svg = document.querySelector(".trazo-codex");
      if (!svg) return;
      const id = svg.dataset.elemento;
      if (id !== window.trazos.at(-1)) window.trazos.push(id);
    }).observe(document.querySelector("#espacio"), {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-elemento"],
    });
  });
  async function enviar(datos) {
    const { version } = JSON.parse(await call("contexto"));
    await call("proponer", {
      documento_id: "inicio",
      version,
      resumen: "Diseñar el inicio de sesión",
      ...datos,
    });
  }
  await enviar({ pasos, conexiones });
  await p.waitForFunction(() => window.trazos.length >= 4);
  assert.ok((await p.locator(".rotulo-trazo.nodo").count()) < 15);
  assert.ok(
    parseInt(await p.locator('.zoom [title="Restablecer zoom"]').innerText()) < 100,
  );
  await p.getByRole("button", { name: "Ver todo" }).click();
  const encuadrado = await p.locator(".papel .scroll").evaluate((z) => {
    const figuras = [...z.querySelectorAll("button.nodo")].map((n) =>
      n.getBoundingClientRect(),
    );
    const centro =
      (Math.min(...figuras.map((r) => r.left)) +
        Math.max(...figuras.map((r) => r.right))) /
      2;
    return (
      Math.abs(centro - z.getBoundingClientRect().left - z.clientWidth / 2) < 3
    );
  });
  assert.ok(encuadrado, "El flujo alto queda centrado en la vista");
  await p.locator("#save").click();
  await p.waitForSelector('#save[data-estado="listo"]');
  const guardado = JSON.parse(await readFile(archivo));
  assert.equal(guardado.pasos.length, 15);
  assert.equal(guardado.conexiones.length, 17);
  await enviar({ pasos: [{ ...pasos[14], nombre: "Dar la bienvenida" }] });
  await p.waitForFunction(() => window.trazos.length === 33, null, {
    timeout: 65000,
  });
  await p.locator(".trazo-codex").waitFor({ state: "detached" });
  const vistos = await p.evaluate(() => window.trazos);
  assert.deepEqual(
    vistos.slice(0, -1).sort(),
    [...pasos, ...conexiones].map((v) => v.id).sort(),
  );
  assert.equal(vistos.at(-1), "p14");
  assert.ok(vistos.indexOf("e0") < vistos.indexOf("p14"));
  await p
    .getByRole("button", { name: "Dar la bienvenida", exact: true })
    .waitFor();
  t.diagnostic(
    "32 gestos observados, seguidos del cambio de nombre de la segunda entrega.",
  );
  if (destino) {
    const video = p.video();
    await p.context().close();
    await video.saveAs(destino);
  }
});

test("Al recorrer el límite del pizarrón se pintan caja, rombo y flecha junto a sus etiquetas", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "extremo.filum");
  const pasos = [
    paso("caja", "Origen", 19500, 20000),
    paso("rombo", "¿Llegó?", 20000, 20000, "decision"),
  ];
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 1,
      id: "lejano",
      pasos,
      conexiones: [
        { id: "flecha", desde: "caja", hasta: "rombo", etiqueta: "Sí" },
      ],
    }),
  );
  const { pagina: p } = await abrir(t, archivo, "/");
  await p.getByText("Pizarra MCP · extremo.filum").waitFor();
  for (const escala of [1, 0.75]) {
    if (escala < 1) await p.getByRole("button", { name: "Alejar" }).click();
    await p
      .locator(".papel .scroll")
      .evaluate((e, z) => e.scrollTo(19250 * z, 19800 * z), escala);
    await p.waitForFunction(
      () => {
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        const a = rect('[data-paso="caja"]'),
          b = rect('[data-paso="rombo"]');
        const puntos = [
          [a.left, a.top + a.height / 2],
          [b.left + b.width / 2, b.top],
          [a.right + (b.left - a.right) * 0.25, a.top + a.height / 2],
        ];
        return [...document.querySelectorAll(".motor canvas")].some((c) => {
          const r = c.getBoundingClientRect(),
            ctx = c.getContext("2d");
          if (
            !ctx ||
            !r.width ||
            c.width > window.innerWidth * devicePixelRatio + 4
          )
            return false;
          return puntos.every(([x, y]) => {
            const px = Math.round(((x - r.x) * c.width) / r.width),
              py = Math.round(((y - r.y) * c.height) / r.height);
            const { data } = ctx.getImageData(px - 5, py - 5, 11, 11);
            for (let i = 0; i < data.length; i += 4)
              if (data[i + 3] > 130 && data[i] < 150) return true;
            return false;
          });
        });
      },
      null,
      { timeout: 6000 },
    );
    const fondo = await p
      .locator(".motor")
      .evaluate((e) => getComputedStyle(e).backgroundImage);
    assert.match(fondo, /radial-gradient/);
  }
});
