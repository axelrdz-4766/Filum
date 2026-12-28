// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// El mismo ejercicio para cada transporte. El doble traduce, el navegador
// elige y aprueba, y una prueba Node independiente decide el resultado.
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";
import { finalizado, perfilLocal, sinOperaciones } from "./conexion-ayudas.mjs";

export function contestar(texto) {
  const partes = texto
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const q = partes.find((a) => a.lote_id);
  const meta = partes.findLast((a) => a.operacion);
  if (q) {
    if (q.accion_pendiente)
      return {
        acciones: {
          [q.accion_pendiente]: {
            profundidad: { tipo: "lineal", actor: "Consola" },
          },
        },
        cobertura: {},
      };
    const accion = {
      id: "aviso",
      nombre: "Anunciar el cierre",
      entrada: "Una persona solicita cerrar",
      resultado: "El programa despide a la persona",
      decisiones: [],
      subacciones: [],
      fuentes: [
        { ruta: "aviso.cjs", simbolo: "mensaje", linea: 1, rol: "responsable" },
      ],
      certeza: "observado",
    };
    return {
      acciones: { aviso: accion },
      raices: ["aviso"],
      cobertura: Object.fromEntries(
        q.archivos.map((r) => [r, "Recibir el cierre"]),
      ),
      responsabilidades: [
        {
          id: "taquilla",
          nombre: "Atender la taquilla",
          proposito: "Responder a quien llega.",
          acciones: ["aviso"],
        },
      ],
    };
  }
  if (meta?.operacion === "ejecutar" || texto.includes('"sello_verificado"'))
    return {
      cambios: [
        {
          ruta: "aviso.cjs",
          antes: "Adiós",
          despues: "Hasta pronto",
          tramo: null,
        },
      ],
      pregunta: null,
    };
  return {
    conservar: "No cambia la entrada.",
    fase: "Atención",
    etapa: "Cierre",
    impacto: [
      { ruta: "aviso.cjs", uso: "modificar", razon: "Contiene la despedida" },
      {
        ruta: "prueba.cjs",
        uso: "comprobar",
        razon: "Prueba el saludo anterior y el nuevo",
      },
    ],
    preguntas: [],
    criterios: [
      {
        texto: "Al cerrar dice Hasta pronto",
        procedimiento: ["node", "--test", "--test-reporter=tap", "prueba.cjs"],
        entradas: [],
      },
    ],
  };
}

export async function recorrido(t, perfil, clave, entorno = {}, locale="es-MX") {
  const repo = await proyecto(t),
    archivo = join(repo, "taquilla.filum");
  await writeFile(
    archivo,
    JSON.stringify({ id: "cine", formato: 8, pasos: [], conexiones: [] }),
  );
  const prueba =
    "require('node:test')('despedida',()=>require('node:assert/strict').equal(require('./aviso.cjs')(),'Hasta pronto'));\n";
  await writeFile(
    join(repo, "aviso.cjs"),
    "const mensaje=()=> 'Adiós';module.exports=mensaje;\n",
  );
  await writeFile(join(repo, "prueba.cjs"), prueba);
  await writeFile(join(repo, ".env"), "SECRETO=privado-del-cine");
  git(repo, "add", "aviso.cjs", "prueba.cjs");
  git(repo, "commit", "-qm", "Taquilla");
  const { pagina: p, url } = await abrir(t, archivo, "/", {locale}, entorno);
  const tr = (es,en) => locale.startsWith("en") ? en : es;
  p.setDefaultTimeout(12000);
  const call = await cliente(url);
  await p.locator("#mapear").waitFor();
  await perfilLocal(url, perfil, clave);
  const btn = (name) => p.getByRole("button", { name, exact: true });
  await p.locator("#mapear").click();
  try {
    await p.locator("[data-responsabilidad]").click();
    await btn(tr("Explorar responsabilidad", "Explore responsibility")).click();
    await p.locator("[data-paso=aviso]").click();
    const ctx = await seleccionado(call, "aviso");
    await btn(tr("Proponer cambio", "Propose change")).click();
    await p.getByLabel(tr("Qué cambia", "What changes")).fill("Despedir con Hasta pronto");
    await btn(tr("Preparar cambio", "Prepare change")).click();
    await btn(tr("Revisar para aprobar", "Review for approval")).click();
    const c = (await seleccionado(call, "aviso")).contratos[0];
    const q = {
      sesion: ctx.sesion,
      documento_id: "cine",
      contrato_id: c.id,
      revision: 1,
      rama: "main",
    };
    const post = async (ruta, data) => {
      const r = await fetch(url + "/api/ejecuciones/" + ruta, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const texto = await r.text();
      assert.ok(r.ok, texto.slice(0, 150));
      return JSON.parse(texto);
    };
    const empieza = p.waitForResponse((r) =>
      r.url().endsWith("/api/ejecuciones/iniciar"),
    );
    await btn(tr("Aprobar y ejecutar", "Approve and run")).click();
    const inicio = await empieza;
    assert.ok(inicio.ok(), (await inicio.text()).slice(0, 180));
    const r = await finalizado(post, q);
    assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
    assert.equal(r.recibo.criterios[0].estado, "pasó");
    assert.match(
      await readFile(join(repo, "aviso.cjs"), "utf8"),
      /Hasta pronto/,
    );
    assert.equal(await readFile(join(repo, "prueba.cjs"), "utf8"), prueba);
    const revision = await post("revisar", {
      sesion: q.sesion,
      documento_id: "cine",
      intento: r.intento.id,
    });
    assert.equal(revision.criterios[0].estado, "pasó");
    assert.equal(
      JSON.parse(await call("consultar_ejecucion", q)).intento.id,
      r.intento.id,
    );
    if (locale.startsWith("en")) {
      const resultado = p.locator(".resultado-contrato").first();
      await resultado.locator("summary").first().click();
      const texto = await resultado.innerText();
      const panel = p.locator("aside");
      const info = panel.getByRole("region", { name: "Action details" });
      await info.getByText("prueba.cjs", { exact: true }).first().waitFor();
      const ficha = await panel.innerText();
      if (process.env.FILUM_CAPTURA) {
        await p.screenshot({path:join(process.env.FILUM_CAPTURA, "receipt-en.png")});
        await writeFile(join(process.env.FILUM_CAPTURA,"receipt-en.txt"),ficha);
      }
      assert.match(texto, /Show Hasta pronto on exit/);
      assert.match(texto, /Node tests passed|agreed (?:procedure|check)/i);
      assert.doesNotMatch(texto, /Pruebas de Node|El procedimiento acordado|Se solicitó actualizar/);
      assert.match(revision.resultado_visible.resumen, /passed/);
      if (revision.resultado_visible.recorrido.estado === "pendiente")
        assert.match(revision.resultado_visible.recorrido.resumen, /comparison/i);
      const consultado = JSON.parse(await call("consultar_ejecucion", q));
      assert.match(consultado.lectura_visible.criterios.K1, /Node tests passed/);
      assert.equal(consultado.lectura_visible.idioma, "en");
      assert.equal(consultado.recibo.criterios[0].detalle, r.recibo.criterios[0].detalle);
      assert.match(consultado.recibo.criterios[0].detalle, /Pruebas de Node/);
      assert.equal(consultado.recibo.sello, r.recibo.sello);
      assert.match(ficha, /Consumers/);
      assert.doesNotMatch(ficha, /Describe the change you want/);
      // A real change, not an empty search, must produce the review notice.
      await sinOperaciones(url);
      await writeFile(join(repo,"aviso.cjs"),"module.exports=()=> 'Next';\n");
      await btn("Close properties").click();
      await info.waitFor({state:"hidden"});
      await p.locator("[data-paso=aviso]").click();
      await info.getByText("Open questions", { exact: true }).waitFor();
      await info.getByText("Review aviso.cjs", { exact:true }).waitFor();
      assert.doesNotMatch(ficha, /· lineal|Precisar el cambio|Se solicitó actualizar/);
    }
    await sinOperaciones(url);
  } catch (e) {
    t.diagnostic((await p.locator("#estadoMapa").textContent()).slice(0, 240));
    t.diagnostic(
      (
        await p
          .locator("aside")
          .innerText({ timeout: 1500 })
          .catch(() => "")
      ).slice(-440),
    );
    throw e;
  }
}
