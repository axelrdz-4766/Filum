import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, git, proyecto, abrirDetallesPaso } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const enlace = {
  desde: "guardar",
  hasta: "registro",
  etiqueta: "A continuación",
};
function mapa(version) {
  const ficha = (id, nombre, subacciones = [], fuentes = []) => ({
    id,
    nombre,
    subacciones,
    fuentes,
  });
  return {
    version,
    raices: ["http", "cli"],
    acciones: {
      http: {
        ...ficha("http", "Tramitar desde HTTP", ["guardar", "registro"]),
        conexiones: [enlace],
      },
      cli: ficha("cli", "Tramitar desde terminal", ["guardar"]),
      guardar: {
        ...ficha(
          "guardar",
          version === "revision-a"
            ? "Guardar solicitud"
            : "Guardar nueva solicitud",
          [],
          [
            {
              ruta: "servicio.ts",
              simbolo: "guardarSolicitud",
              linea: 1,
              rol: "responsable",
              huella: "huella-fixture",
            },
          ],
        ),
        entrada: "Solicitud validada",
        resultado: "Fila persistida",
        decisiones: ["Confirmar identidad"],
      },
      registro: ficha("registro", "Registrar resultado"),
    },
  };
}
const guardar = async (p) => {
  await p.getByRole("button", { name: "Guardar", exact: true }).click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
};
const nodo = (p, id) => p.locator(`.papel [data-paso="${id}"]`);
const ruta = (p, name) =>
  p
    .getByRole("navigation", { name: "Ruta del mapa" })
    .getByRole("button", { name, exact: true });
const ficha = (p) => p.getByRole("region", { name: "Ficha de acción" });
async function entrar(p, id) {
  await nodo(p, id).click();
  await ficha(p).getByRole("button", { name: "Abrir flujo" }).click();
}
async function contexto(call, condicion) {
  for (let i = 0; i < 80; i++) {
    const v = JSON.parse(await call("contexto"));
    if (condicion(v)) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("El contexto no se sincronizó");
}

test("C-013 · recorrido, edición canónica, consulta, lápiz y guardado portable", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "recorrido.filum");
  const inicial = { formato: 1, id: "recorrido", pasos: [], conexiones: [] };
  const vecino = join(repo, "vecino.filum");
  const previo = JSON.stringify({ ...inicial, formato: 2, id: "vecino" });
  await writeFile(archivo, JSON.stringify(inicial));
  await writeFile(vecino, previo);
  await writeFile(
    join(repo, "servicio.ts"),
    "export function guardarSolicitud() { return 1; }\n",
  );
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(8000);
  let ejecuciones = 0;
  let sondeos = 0;
  await p.route("**/api/mapa/iniciar", async (route) => {
    assert.deepEqual(route.request().postDataJSON(), {
      documento_id: "recorrido",
      automatico: true,
      rama: "main",
    });
    ejecuciones++;
    await route.fulfill({
      json: { estado: "en_curso", detalle: "Reconociendo fuentes" },
    });
  });
  await p.route("**/api/mapa/estado?*", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    assert.equal(q.get("documento_id"), "recorrido");
    if (!ejecuciones) return route.fulfill({ json: { estado: "disponible" } });
    sondeos++;
    const revision = ejecuciones === 1 ? "revision-a" : "revision-b";
    await route.fulfill({
      json: {
        estado: "listo",
        detalle: "Terminado",
        revision,
        ...(q.get("revision") !== revision && { mapa: mapa(revision) }),
      },
    });
  });
  await p.route("**/api/mapa/consultar", async (route) => {
    const { ficha, consulta, version } = route.request().postDataJSON();
    await route.fulfill({
      json: {
        ...ficha,
        consulta,
        version,
        fuentes: ficha.fuentes.map((f) => ({ ...f, estado: "vigente" })),
      },
    });
  });
  await p.getByRole("button", { name: "Mapear repo", exact: true }).click();
  await nodo(p, "http").waitFor();
  assert.ok(sondeos > 0);
  assert.deepEqual(JSON.parse(await readFile(archivo)), inicial);
  await entrar(p, "http");
  await nodo(p, "guardar").click();
  await p.locator('.papel [aria-label="Conexión A continuación"]').waitFor();
  await p.getByLabel("Nombre del paso").fill("Guardar pedido revisado");
  await abrirDetallesPaso(p);
  await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).fill("Decisión humana");
  await p.getByRole("button", { name: "Acercar" }).click();
  const zona = p.locator(".papel .scroll");
  await zona.evaluate((elemento) => elemento.scrollTo(65, 40));
  assert.deepEqual(
    await zona.evaluate((e) => [e.scrollLeft, e.scrollTop]),
    [65, 40],
  );
  await ficha(p).getByRole("button", { name: "Abrir flujo" }).click();
  await ficha(p).getByText("Fila persistida").waitFor();
  await p.getByRole("button", { name: "Decisión", exact: true }).click();
  await p.locator(".papel .plano").click({ position: { x: 265, y: 270 } });
  await p.getByLabel("Nombre del paso").fill("Revisar recibo");
  await ruta(p, "Tramitar desde HTTP").click();
  await p.getByRole("button", { name: "125%", exact: true }).waitFor();
  assert.deepEqual(
    await zona.evaluate((e) => [e.scrollLeft, e.scrollTop]),
    [65, 40],
  );
  assert.equal(await nodo(p, "guardar").getAttribute("aria-pressed"), "true");

  await ruta(p, "Mapa del repo").click();
  await entrar(p, "cli");
  await nodo(p, "guardar").click();
  assert.equal(
    await p.getByLabel("Nombre del paso").inputValue(),
    "Guardar pedido revisado",
  );
  await abrirDetallesPaso(p);
  assert.equal(
    await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).inputValue(),
    "Decisión humana",
  );
  await ficha(p).getByRole("button", { name: "Abrir flujo" }).click();
  await p
    .getByRole("button", { name: "Revisar recibo", exact: true })
    .waitFor();
  await ruta(p, "Tramitar desde terminal").click();
  const consulta = p.waitForRequest(
    (req) =>
      req.url().endsWith("/api/mapa/consultar") &&
      req.postDataJSON().consulta === "guardarSolicitud",
  );
  const compartida = p.waitForRequest((req) => {
    if (!req.url().endsWith("/api/sesion")) return false;
    const vista = req.postDataJSON().vista;
    return (
      vista.accion?.id === "guardar" &&
      vista.accion?.consulta === "guardarSolicitud" &&
      vista.documento.pasos.length === 2
    );
  });
  await p.getByRole("searchbox").fill("guardarSolicitud");
  await p
    .getByRole("button", { name: /Guardar pedido revisado.*servicio.ts/ })
    .click();
  const req = (await consulta).postDataJSON();
  assert.equal(req.ficha.id, "guardar");
  assert.equal(req.version, "revision-a");
  await p.getByText("servicio.ts:1", { exact: true }).waitFor();
  const vista = (await compartida).postDataJSON().vista;
  assert.equal(vista.ficha.id, "guardar");
  assert.equal(vista.version_fuentes, "revision-a");
  assert.equal(vista.documento.mapa, undefined);

  const call = await cliente(url);
  const v = await contexto(
    call,
    (v) => v.seleccion === "guardar" && v.documento.pasos.length === 2,
  );
  assert.equal(v.documento.mapa, undefined);
  assert.deepEqual(v.documento.pasos.map((p) => p.id).sort(), [
    "guardar",
    "registro",
  ]);
  await call("proponer", {
    version: v.version,
    documento_id: v.documento.id,
    resumen: "Añadir revisión",
    pasos: [
      {
        id: "revision",
        tipo: "accion",
        nombre: "Revisar resultado",
        x: 355,
        y: 225,
      },
    ],
  });
  await p.locator('.trazo-codex[data-elemento="revision"]').waitFor();
  await p
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  await nodo(p, "revision").waitFor({ state: "detached" });

  await p.getByRole("button", { name: "Actualizar mapa", exact: true }).click();
  await p.getByText("Mapa disponible · Terminado", { exact: true }).waitFor();
  assert.equal(
    await p.getByLabel("Nombre del paso").inputValue(),
    "Guardar pedido revisado",
  );
  assert.deepEqual(JSON.parse(await readFile(archivo)), inicial);
  await guardar(p);
  const persistido = JSON.parse(await readFile(archivo));
  assert.equal(persistido.formato, 7);
  assert.equal(persistido.mapa.version, "revision-b");
  assert.equal(persistido.mapa.acciones.guardar.motivo, "Decisión humana");
  assert.equal(await readFile(vecino, "utf8"), previo);

  git(repo, "add", "recorrido.filum", "servicio.ts");
  git(repo, "commit", "-qm", "Recorrido portable");
  const clon = repo + "-clon";
  git(repo, "clone", "-q", repo, clon);
  const q = (await abrir(t, join(clon, "recorrido.filum"), "/")).pagina;
  await entrar(q, "cli");
  await nodo(q, "guardar").click();
  await ficha(q).getByText("Guardar pedido revisado").waitFor();
  await abrirDetallesPaso(q);
  assert.equal(
    await q.getByRole("textbox", { name: "Por qué se hace así", exact: true }).inputValue(),
    "Decisión humana",
  );
  assert.deepEqual(
    JSON.parse(await readFile(join(clon, "recorrido.filum"))),
    persistido,
  );
});

test("C-016 · figuras interiores y enlaces explícitos hacia la ficha padre", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "interior.filum");
  const reconocido = mapa("revision-a");
  Object.assign(reconocido.acciones.http, {
    entrada: "Solicitud de la persona",
    resultado: "Respuesta de Filum",
    decisiones: ["Validar versión", "Conservar las ediciones"],
    conexiones: [
      enlace,
      { desde: "http", hasta: "guardar", etiqueta: "Recibir solicitud" },
      { desde: "registro", hasta: "http", etiqueta: "Devolver respuesta" },
    ],
  });
  const paso = (id, nombre, x, y, motivo = "") => ({
    id,
    nombre,
    x,
    y,
    motivo,
    tipo: "accion",
    regla: "",
    borrador: "",
    fuente: "",
  });
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 3,
      id: "interior",
      pasos: [],
      conexiones: [],
      mapa: reconocido,
      niveles: {
        "accion:http": {
          pasos: [
            {
              ...paso(
                "guardar",
                "Guardar con revisión",
                600,
                425,
                "Detalle personal",
              ),
              fuente: "servicio.ts",
            },
            paso("registro", "Registrar resultado", 248, 105),
            paso("nota", "Pendiente personal", 450, 580),
          ],
          conexiones: [{ id: 'mapa:["guardar","registro"]:0', ...enlace }],
        },
      },
    }),
  );
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(8000);
  await entrar(p, "http");
  const papel = p.locator(".papel");
  const entrada = papel.getByRole("button", { name: "Solicitud de la persona", exact: true });
  const resultado = papel.getByRole("button", {
    name: "Respuesta de Filum",
    exact: true,
  });
  await entrada.waitFor();
  await resultado.waitFor();
  assert.equal(await papel.locator(".nodo.decision").count(), 0);
  await ficha(p).getByText("Validar versión", {exact:true}).waitFor();
  await ficha(p).getByText("Conservar las ediciones", {exact:true}).waitFor();
  assert.equal(await nodo(p, "nota").textContent(), "Pendiente personal");
  assert.deepEqual(
    await nodo(p, "guardar").evaluate((e) => [e.style.left, e.style.top]),
    ["600px", "425px"],
  );

  await entrada.click();
  await abrirDetallesPaso(p);
  assert.equal(
    await p.getByRole("textbox", { name: "Idea para después", exact: true }).inputValue(),
    "Solicitud de la persona",
  );
  const call = await cliente(url);
  const inicio = await entrada.getAttribute("data-paso");
  const fin = await resultado.getAttribute("data-paso");
  const v = await contexto(call, (v) => v.seleccion === inicio);
  assert.deepEqual(
    v.documento.conexiones.map(({ desde, hasta, etiqueta }) => [
      desde,
      hasta,
      etiqueta,
    ]),
    [
      ["guardar", "registro", "A continuación"],
      [inicio, "guardar", "Recibir solicitud"],
      ["registro", fin, "Devolver respuesta"],
    ],
  );
  await nodo(p, "nota").click();
  await p.getByLabel("Nombre del paso").fill("Nota revisada");
  await guardar(p);
  const guardado = JSON.parse(await readFile(archivo));
  assert.equal(guardado.mapa.figuras_interiores, true);
  assert.equal(
    guardado.niveles["accion:http"].pasos.find((p) => p.id === "guardar")
      .motivo,
    "Detalle personal",
  );
  await p.reload();
  await entrar(p, "http");
  assert.equal(await entrada.getAttribute("data-paso"), inicio);
  assert.equal(await resultado.getAttribute("data-paso"), fin);
  assert.equal(await papel.locator(".nodo.decision").count(), 0);
  assert.equal(await nodo(p, "nota").textContent(), "Nota revisada");
  await ficha(p).getByText("Conservar las ediciones", {exact:true}).waitFor();
});

test("C-016 · las ramas y sus rótulos ocupan espacios distintos", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "ramas.filum");
  const reconocido = mapa("revision-a");
  Object.assign(reconocido.acciones.http, {
    entrada: "Solicitud de la persona",
    resultado: "Respuesta de Filum",
    conexiones: [
      {
        desde: "http",
        hasta: "guardar",
        etiqueta: "Valida los datos antes de escribirlos",
      },
      {
        desde: "http",
        hasta: "registro",
        etiqueta: "Actualiza la biblioteca tras guardar",
      },
      {
        desde: "guardar",
        hasta: "http",
        etiqueta: "Devuelve la nueva base del documento",
      },
      {
        desde: "registro",
        hasta: "http",
        etiqueta: "Muestra la lista actualizada al terminar",
      },
    ],
  });
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 3,
      id: "ramas",
      pasos: [],
      conexiones: [],
      mapa: reconocido,
    }),
  );
  const { pagina: p } = await abrir(t, archivo, "/", {
    viewport: { width: 1440, height: 940 },
  });
  await entrar(p, "http");
  const papel = p.locator(".papel");
  const cajas = await papel.locator(".nodo").all();
  const rotulos = await papel.locator(".edge").all();
  assert.equal(cajas.length, 4);
  assert.equal(rotulos.length, 4);
  const geometria = async (elementos) =>
    Promise.all(
      elementos.map(async (e) => [
        await e.textContent(),
        await e.boundingBox(),
      ]),
    );
  const figuras = await geometria(cajas);
  const etiquetas = await geometria(rotulos);
  const seCruzan = (a, b) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;
  for (const [i, [texto, rectangulo]] of etiquetas.entries()) {
    assert.ok(rectangulo, texto);
    for (const [otroTexto, otro] of [...figuras, ...etiquetas.slice(i + 1)]) {
      assert.ok(otro, otroTexto);
      assert.equal(
        seCruzan(rectangulo, otro),
        false,
        `${texto} invade ${otroTexto}`,
      );
    }
  }
  const posiciones = new Map(figuras);
  const entrada = posiciones.get("Solicitud de la persona");
  const salida = posiciones.get("Respuesta de Filum");
  assert.ok(entrada.y < posiciones.get("Guardar solicitud").y);
  assert.ok(posiciones.get("Registrar resultado").y < salida.y);
});
