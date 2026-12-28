// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { once } from "node:events";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { git } from "./ayudas.mjs";
import { laboratorio, boton, instalar, stdio } from "./canal-proyecto.mjs";

test("C-119 · una edición conserva el vínculo y otro clon en la misma ruta no lo hereda", async (t) => {
  const { repo, otro, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await instalar(f.pagina);
  await writeFile(join(repo, "cambio.tmp"), "nuevo");
  await rename(join(repo, "cambio.tmp"), join(repo, "cambio.txt"));
  git(repo, "add", "cambio.txt");
  await t.test("otro proceso recupera la selección", async (s) => {
    const x = await stdio(s, repo, env);
    assert.equal(
      (await x("contexto", { alcance: "orientacion" })).seleccion,
      "guardar",
    );
  });
  await f.cerrar();
  await rename(repo, repo + " anterior");
  await rename(otro, repo);
  await abrirEn();
  const y = await stdio(t, repo, env);
  await assert.rejects(y("contexto"), /proyecto|pizarra/i);
  assert.deepEqual(
    await y("turno_filum", {
      evento: "mensaje",
      turno: "inicio",
      carpeta: repo,
      conversacion: "chat-prueba",
    }),
    {},
  );
});

test(
  "C-119 · una pizarra ocupada conserva la selección tras una pausa breve",
  { skip: process.platform === "win32" },
  async (t) => {
    const { repo, env, abrirEn } = await laboratorio(t);
    const f = await abrirEn();
    await instalar(f.pagina);
    const x = await stdio(t, repo, env);
    const consulta = () => x("contexto", { alcance: "orientacion" });
    const primera = await consulta();
    const args = {
      turno: "continuar",
      carpeta: repo,
      conversacion: "chat-prueba",
    };
    // Pausar sólo el servicio de esta prueba, sin cambiar el puerto, el
    // origen HTTP ni la respuesta firmada de la pizarra.
    assert.ok(f.proceso.kill("SIGSTOP"));
    const reanudar = esperar(1250).then(() => f.proceso.kill("SIGCONT"));
    const r = await x("turno_filum", { ...args, evento: "mensaje" }).finally(
      () => reanudar,
    );
    assert.match(
      r.hookSpecificOutput?.additionalContext ?? "",
      /filum_proyecto/,
      r.reason,
    );
    const control = await x("turno_filum", {
      ...args,
      evento: "herramienta",
      herramienta: "mcp__filum_proyecto__contexto",
    });
    assert.deepEqual(control, {});
    const segunda = await consulta();
    assert.equal(segunda.sesion, primera.sesion);
    assert.equal(segunda.seleccion, "guardar");
  },
);

test("C-119 · una ventana sin respuesta detiene el mensaje, el cierre normal libera el chat", async (t) => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await instalar(f.pagina);
  const x = await stdio(t, repo, env);
  const mensaje = () =>
    x("turno_filum", {
      evento: "mensaje",
      turno: "uno",
      carpeta: repo,
      conversacion: "chat-prueba",
    });
  const root = join(env.XDG_CONFIG_HOME, "filum", "copias-v1");
  const dir = (await readdir(root)).find((n) => n.length === 64);
  const marcas = () => readdir(join(root, dir)).then(
    (archivos) => archivos.filter((n) => n.startsWith("ventana-")),
  );
  assert.equal((await marcas()).length, 1);
  const espera = createServer((req) => req.resume());
  espera.listen(0, "127.0.0.1");
  await once(espera, "listening");
  t.after(() => {
    espera.closeAllConnections();
    espera.close();
  });
  await f.cerrar();
  // Terminar el proceso evita que se ejecute Drop. En Windows el sistema
  // debe retirar su propio anuncio incluso en ese caso.
  if (process.platform === "win32") assert.deepEqual(await marcas(), []);
  // Las versiones antiguas pudieron dejar varios anuncios interrumpidos.
  await writeFile(join(root, dir, "ventana-anterior.json"), new URL(f.url).port);
  await writeFile(
    join(root, dir, "ventana-lenta.json"),
    String(espera.address().port),
  );
  assert.equal((await mensaje()).decision, "block");
  espera.closeAllConnections();
  await new Promise((r) => espera.close(r));
  assert.deepEqual(await mensaje(), {});
});

test("C-119 · los controles del editor localizan la copia sin Git en su PATH", async (t) => {
  const { repo, home, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await instalar(f.pagina);
  // El editor puede heredar un PATH distinto del de la aplicación. El
  // servicio que recibe la llamada todavía debe verificar Git por sí mismo.
  const dir = join(repo, "fuentes");
  await mkdir(dir);
  const cliente = { ...env, PATH: home };
  const x = await stdio(t, dir, cliente);
  const q = { carpeta: repo, conversacion: "chat-prueba", turno: "inicio" };
  const inicio = await x("turno_filum", { ...q, evento: "mensaje" });
  assert.match(
    inicio.hookSpecificOutput?.additionalContext ?? "",
    /filum_proyecto/,
  );
  const control = (herramienta) =>
    x("turno_filum", { ...q, evento: "herramienta", herramienta });
  for (const nombre of ["mcp__pantalla__abrir", "Edit"]) {
    const r = await control(nombre);
    assert.equal(r.hookSpecificOutput.permissionDecision, "deny");
  }
  await control("mcp__filum_proyecto__contexto");
  assert.equal(
    (await x("contexto", { alcance: "orientacion" })).seleccion,
    "guardar",
  );
  git(dir, "init", "-q", "-b", "main");
  await assert.rejects(x("contexto"), /proyecto|pizarra/i);
  const externo = await stdio(t, dir, cliente);
  assert.deepEqual(
    await externo("turno_filum", { ...q, carpeta: dir, evento: "mensaje" }),
    {},
  );
  git(repo, "switch", "-q", "-c", "otra");
  const y = await stdio(t, repo, cliente);
  const aviso = await y("turno_filum", { ...q, evento: "mensaje" });
  assert.equal(aviso.decision, "block");
});

test(
  "C-111 · el canal reaparece sin conocer el puerto y sólo sirve a esta copia",
  { timeout: 32000 },
  async (t) => {
    const { repo, otro, config, env, abrirEn } = await laboratorio(t);
    const previo = "# No perder\n[features]\nweb_search_request = false\n";
    await writeFile(config, previo);
    const f = await abrirEn();
    await instalar(f.pagina, "Codex Desktop", "indefinida");
    const instalado = await readFile(config, "utf8");
    assert.ok(instalado.startsWith(previo));
    assert.match(instalado, /filum_proyecto/);
    assert.doesNotMatch(
      instalado,
      /trusted|approval_policy|sandbox_mode|127\.0\.0\.1/,
    );
    assert.equal(git(repo, "status", "--porcelain"), "");
    const x = await stdio(t, repo, env);
    const v = await x("contexto", { alcance: "orientacion" });
    assert.equal(v.archivo, "pagos.filum");
    assert.equal(v.seleccion, "guardar");
    const copias = join(env.XDG_CONFIG_HOME, "filum", "copias-v1");
    const [copia] = (await readdir(copias)).filter((n) => n.length === 64);
    assert.ok(copia);
    const b = await abrirEn(otro);
    const ajeno = await stdio(t, otro, env);
    await assert.rejects(ajeno("contexto"), /proyecto|pizarra/i);
    await f.cerrar();
    const envios = [];
    const falso = createServer((req, res) => {
      let s = "";
      req.on("data", (c) => (s += c));
      req.on("end", () => {
        envios.push([req.url, req.headers, s]);
        res.end('{"prueba":"inventada"}');
      });
    });
    falso.listen(+new URL(f.url).port, "127.0.0.1");
    await once(falso, "listening");
    t.after(() => falso.close());
    // Reproduce un anuncio antiguo incluso si Windows ya retiró el original.
    await writeFile(
      join(copias, copia, "ventana-anterior.json"),
      new URL(f.url).port,
      { flag: "wx" },
    );
    await assert.rejects(x("contexto", { peticion: "mensaje privado" }));
    assert.ok(envios.length > 0, "El control debe haber recibido el reto");
    const g = await abrirEn();
    assert.notEqual(g.url, f.url);
    const despues = await x("contexto", { alcance: "orientacion" });
    assert.notEqual(despues.sesion, v.sesion);
    assert.equal(despues.archivo, "pagos.filum");
    assert.ok(envios.every(([url]) => url === "/api/conexion/sonda"));
    assert.doesNotMatch(
      JSON.stringify(envios),
      /pagos|mensaje privado|authorization|herramienta|chat-prueba|contexto|mcp-session-id/i,
    );
    assert.equal(await readFile(config, "utf8"), instalado);
    await g.pagina.locator("#estadoMcp").click();
    await boton(g.pagina, "Desconectar proyecto").click();
    await boton(g.pagina, "Conectar mi agente").waitFor();
    assert.equal(await readFile(config, "utf8"), previo);
    await assert.rejects(x("contexto"));
    await b.cerrar();
  },
);

test("C-111 · un conflicto en el perfil no toca las preferencias ni activa permisos", async (t) => {
  const { repo, config, env, abrirEn } = await laboratorio(t);
  const previo = '[mcp_servers.filum_proyecto]\ncommand="conservar"\n';
  await writeFile(config, previo);
  const f = await abrirEn();
  const p = f.pagina;
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await boton(p, "Activar para este proyecto").click();
  await p.locator(".enlace-proyecto [role=alert]").waitFor();
  assert.equal(await readFile(config, "utf8"), previo);
  const x = await stdio(t, repo, env);
  await assert.rejects(x("contexto"), /proyecto|pizarra/);
  const q = await p.request.post(f.url + "/api/conexion/proyecto", {
    data: { cliente: "codex", activar: true, permiso: "trabajar" },
  });
  assert.equal(q.status(), 409);
  assert.equal(git(repo, "status", "--porcelain"), "");
});

test(
  "C-111 · arrancar antes de Filum y reconectar con el mismo puerto sin repetir la petición",
  { timeout: 24000 },
  async (t) => {
    const { repo, env, abrirEn } = await laboratorio(t);
    const x = await stdio(t, repo, env);
    await assert.rejects(x("contexto"), /pizarra/);
    const f = await abrirEn();
    await instalar(f.pagina, "Codex Desktop", "indefinida");
    const v = await x("contexto", { alcance: "orientacion" });
    env.FILUM_PORT = new URL(f.url).port;
    await f.cerrar();
    const g = await abrirEn();
    assert.equal(g.url, f.url);
    const otro = await x("contexto", { alcance: "orientacion" });
    assert.notEqual(otro.sesion, v.sesion);
    assert.equal(otro.archivo, v.archivo);
  },
);

test("El perfil de prueba con .git vacío en HOME conserva el alcance de la copia conectada", async t => {
  const { repo, home, otro, env, abrirEn } = await laboratorio(t);
  await mkdir(join(home, ".git"));
  const f = await abrirEn();
  await instalar(f.pagina);
  const permitido = await stdio(t, repo, env);
  const externo = await stdio(t, otro, env);
  assert.equal((await permitido("contexto", {alcance:"orientacion"})).seleccion, "guardar");
  await assert.rejects(externo("contexto"), /proyecto|pizarra/i);
});

test("C-173 · el permiso del proyecto limita lo que ofrece cada chat", async t => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const { pagina: p } = await abrirEn();
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.getByLabel("Activación").selectOption("individual");
  const lista = p.getByLabel("Permiso en Filum");
  assert.deepEqual(await lista.locator("option").allTextContents(), [
    "Ver flujos", "Editar la pizarra", "Trabajar con código",
  ]);
  await lista.selectOption("explorar");
  await p.getByText(/sin modificar la pizarra/).waitFor();
  await boton(p, "Activar para este proyecto").click();
  await p.getByText("Proyecto conectado", { exact: true }).waitFor();
  const chat = await stdio(t, repo, env);
  const { codigo, permiso } = await chat("capacidades");
  assert.equal(permiso, null);
  const tarjeta = p.locator("#clientesMcp article").filter({ hasText: codigo });
  const acceso = tarjeta.getByRole("combobox");
  await acceso.waitFor();
  assert.deepEqual(await acceso.locator("option").allTextContents(), ["Ver flujos"]);
  assert.equal(await tarjeta.getByRole("checkbox").count(), 0);
  await boton(tarjeta, "Conectar").click();
  await boton(tarjeta, "Retirar acceso").waitFor();
  assert.equal((await chat("capacidades")).permiso, "explorar");
  assert.equal((await chat("contexto", { alcance: "orientacion" })).seleccion, "guardar");
  await assert.rejects(chat("proponer", {}), /permiso/i);
});
