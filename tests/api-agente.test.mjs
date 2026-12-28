// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { taller, saludo } from "./entrega-ayudas.mjs";
import {
  agenteHTTP,
  perfilLocal,
  finalizado,
  respuesta,
} from "./conexion-ayudas.mjs";
const parche = { cambios: [saludo], pregunta: null };
const config = (base) => ({
  tipo: "api",
  nombre: "Ensayo remoto",
  modelo: "ficticio",
  destino: base + "/v1/chat/completions",
  credencial: "temporal",
});
const permiso = {
  impacto: [
    { ruta: "saludo.js", uso: "modificar", razon: "Cambio de mensaje" },
  ],
};
for (const fragmentos of [true, false]) {
  test(
    "Chat Completions · conserva identidad y verifica el primer parche " +
      (fragmentos ? "por fragmentos" : "completo"),
    async (t) => {
      const clave = crypto.randomUUID(),
        privado = crypto.randomUUID();
      const { base, peticiones } = await agenteHTTP(t, (req, res, body, n) => {
        assert.equal(req.url, "/v1/chat/completions");
        assert.equal(req.headers.authorization, "Bearer " + clave);
        assert.equal(body.model, "ficticio");
        assert.ok(!JSON.stringify(body).includes(privado));
        assert.ok(!JSON.stringify(body).includes(clave));
        const info = JSON.parse(body.messages[1].content.split("\n").at(-1));
        assert.equal(info.operacion, "ejecutar");
        const f = info.indice.find((x) => x.ruta === "saludo.js");
        assert.ok(f);
        if (n === 1)
          return respuesta(
            res,
            { leer: { ...f, desde: 1, hasta: 1 } },
            { fragmentos },
          );
        assert.match(body.messages.at(-1).content, /anterior/);
        respuesta(res, parche, { fragmentos });
      });
      const { url, repo, q, post } = await taller(t, {
        contenido: permiso,
        configurar: async (d) => {
          await writeFile(join(d, ".env"), privado);
          await writeFile(join(d, "otro.js"), privado);
        },
      });
      await perfilLocal(url, { ...config(base), fragmentos }, clave);
      await post("iniciar", q);
      const r = await finalizado(post, q);
      assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
      assert.equal(peticiones.length, 2);
      assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /hola/);
      assert.ok(!JSON.stringify(r).includes(clave));
      assert.equal(r.recibo.criterios[0].estado, "pasó");
    },
  );
}
test("Una herramienta nativa recibe la lectura, conserva la pregunta y cuenta el uso", async (t) => {
  const ruta = "src/mensajes/despedida.js";
  const { base, peticiones } = await agenteHTTP(t, (_, res, body, n) => {
    assert.doesNotMatch(JSON.stringify(body), /vecino-privado/);
    if (n === 1) {
      const { indice } = JSON.parse(body.messages[1].content.split("\n").at(-1));
      const f = indice.find((fuente) => fuente.ruta === ruta);
      assert.ok(f, "El índice debe incluir la fuente permitida dentro de la carpeta");
      assert.equal(body.tools[0].function.name, "leer_fuente");
      res.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                tool_calls: [
                  {
                    type: "function",
                    id: "t1",
                    function: {
                      name: "leer_fuente",
                      arguments: JSON.stringify({ ...f, desde: 1, hasta: 1 }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      );
    } else {
      assert.equal(body.messages.at(-1).tool_call_id, "t1");
      assert.match(body.messages.at(-1).content, /hasta pronto/);
      respuesta(res, { pregunta: "¿Conservar la despedida?", cambios: [] });
    }
  });
  const { q, post, url, repo } = await taller(t, {
    contenido: {
      impacto: [...permiso.impacto, { ruta, uso: "revisar", razon: "Conservar la despedida" }],
    },
    configurar: async (dir) => {
      const carpeta = join(dir, "src", "mensajes");
      await mkdir(carpeta, { recursive: true });
      await writeFile(join(dir, ruta), "module.exports = 'hasta pronto';\n");
      await writeFile(join(carpeta, "vecino-privado.js"), "vecino-privado");
    },
  });
  await perfilLocal(
    url,
    { ...config(base), herramientas: true },
    crypto.randomUUID(),
  );
  await post("iniciar", q);
  const r = await finalizado(post, q);
  assert.equal(r.intento.estado, "decision_pendiente");
  assert.equal(peticiones.length, 2);
  assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
  const estado = await (await fetch(url + "/api/agentes")).json();
  assert.equal(estado.ultima.uso.llamadas, 2);
  assert.equal(estado.ultima.uso.usos_informados, 1);
  assert.equal(estado.ultima.uso.tokens_entrada, 36);
});
test("Los rechazos de API no aplican resultados dudosos ni buscan otro modelo", async (t) => {
  const clave = crypto.randomUUID();
  const casos = [
    [
      "autenticación",
      (_, r) => {
        r.writeHead(401);
        r.end(clave);
      },
      /credencial/,
    ],
    [
      "cuota",
      (_, r) => {
        r.writeHead(429);
        r.end(clave);
      },
      /saldo/,
    ],
    [
      "redirección",
      (req, r) => {
        r.writeHead(307, {
          Location: "http://" + req.headers.host + "/redireccion",
        });
        r.end();
      },
      /redirección/,
    ],
    ["desconectado", (req) => req.socket.destroy(), /interrumpió/],
    [
      "eco",
      (_, r) => respuesta(r, { pregunta: clave, cambios: [] }),
      /autorización/,
    ],
    [
      "truncada",
      (_, r) => respuesta(r, parche, { fragmentos: true, truncada: true }),
      /interrumpió/,
    ],
    [
      "extra",
      (_, r) => respuesta(r, { ...parche, aprobado: true }),
      /inválida/,
    ],
    [
      "privada",
      (_, r) =>
        respuesta(r, {
          leer: { ruta: ".env", sha256: "c".repeat(64), desde: 1, hasta: 1 },
        }),
      /alcance/,
    ],
    [
      "llamadas",
      (_, r, body) =>
        respuesta(r, {
          leer: {
            ...JSON.parse(body.messages[1].content.split("\n").at(-1))
              .indice[0],
            desde: 1,
            hasta: 1,
          },
        }),
      /límite/,
    ],
  ];
  let fallo;
  const { base, peticiones } = await agenteHTTP(t, (...args) => fallo(...args));
  const { url, q, post, repo } = await taller(t, { contenido: permiso });
  let reintentar;
  for (const [nombre, callback, detalle] of casos) {
    fallo = callback;
    await perfilLocal(
      url,
      {
        ...config(base),
        nombre,
        max_llamadas: 1,
        fragmentos: nombre === "truncada",
      },
      clave,
    );
    const n = peticiones.length;
    await post("iniciar", { ...q, reintentar });
    const r = await finalizado(post, q);
    t.diagnostic(nombre + " · " + r.intento.estado);
    assert.equal(r.intento.estado, "fallo");
    assert.ok(!JSON.stringify(r).includes(clave));
    assert.match(r.intento.detalle, detalle);
    assert.equal(peticiones.length, n + 1);
    reintentar = r.intento.id;
    assert.match(await readFile(join(repo, "saludo.js"), "utf8"), /anterior/);
  }
});
test("Se puede detener también entre fragmentos sin perder una edición", async (t) => {
  const { base, peticiones } = await agenteHTTP(t, (_, r) => {
    r.writeHead(200, { "content-type": "text/event-stream" });
    r.write("data: {");
  });
  const { q, post, url, repo } = await taller(t, { contenido: permiso });
  const { control } = await perfilLocal(
    url,
    { ...config(base), fragmentos: true },
    crypto.randomUUID(),
  );
  await post("iniciar", q);
  for (let k = 0; k < 70 && !peticiones.length; k++)
    await new Promise((r) => setTimeout(r, 80));
  assert.equal(peticiones.length, 1);
  const trabajo = (await (await fetch(url + "/api/agentes")).json())
    .operaciones[0];
  await writeFile(join(repo, "saludo.js"), "edición de la persona");
  await control({ accion: "detener", id: trabajo.id });
  const fin = await finalizado(post, q);
  assert.match(fin.intento.detalle, /cancel/);
  assert.equal(
    await readFile(join(repo, "saludo.js"), "utf8"),
    "edición de la persona",
  );
});
test("API configurable · de mapear a revisar la entrega con una sola identidad", async (t) => {
  const { contestar, recorrido } = await import("./banco-agentes.mjs");
  const { base, peticiones } = await agenteHTTP(t, (_, res, b) => {
    const texto = b.messages[1].content;
    assert.ok(!texto.includes("privado-del-cine"));
    respuesta(res, contestar(texto));
  });
  await recorrido(t, { ...config(base), contexto: 65536 }, crypto.randomUUID());
  assert.ok(peticiones.length >= 4);
});

test("English board · mapping, planning and execution use the board language and preserve literal output", async t=>{
  const {contestar,recorrido}=await import("./banco-agentes.mjs");
  const {base,peticiones}=await agenteHTTP(t,(_,res,b)=>{
    const texto=b.messages[1].content;
    const lote=contestar(texto);
    if (lote.acciones?.aviso?.nombre) {
      Object.assign(lote.acciones.aviso,{nombre:"Say goodbye",entrada:"The customer closes the app",resultado:"Show a farewell."});
      Object.assign(lote.responsabilidades[0],{nombre:"Close the box office",proposito:"End the visit."});
    }
    if(lote.criterios) {
      Object.assign(lote,{conservar:"Keep the input.",fase:"Exit",etapa:"Close the app"});
      lote.criterios[0].texto="Show Hasta pronto on exit";
    }
    respuesta(res,lote);
  });
  await recorrido(t,{...config(base),contexto:65536},crypto.randomUUID(),{},"en-GB");
  const operaciones = new Set();
  for (const b of peticiones) {
    const {messages}=b;
    const datos=JSON.parse(messages[1].content.split("\n").at(-1));
    operaciones.add(datos.operacion);
    assert.equal(datos.idioma,"en");
    assert.match(messages[0].content,/in English/);
    assert.doesNotMatch(messages[0].content,/Escribe en español/);
    assert.ok(!messages[1].content.includes("privado-del-cine"));
    if(datos.operacion==="mapear"){
      const usuario=messages[1].content;
      const q=JSON.parse(usuario.trimEnd().split("\n").at(-2));
      assert.equal(q.idioma,"en");
      assert.match(usuario,/## Action algorithm/);
      assert.doesNotMatch(usuario,/Trabajas para la pizarra|Entrega solo el parche|Algoritmo por acción/);
      if(q.fase==="profundidad"){
        assert.match(usuario,/### Depth batch/);
        assert.doesNotMatch(usuario,/# Deliver a batch/);
      }
    }
    if(datos.operacion==="preparar"){
      assert.match(messages[1].content, /# Draft a change/);
      assert.match(messages[1].content, /one row per behavior/);
      assert.doesNotMatch(messages[1].content,/Prepara un borrador|Especificar un encargo/);
    }
    if(datos.operacion==="ejecutar"){
      const tarea=JSON.parse(messages[1].content.slice(0,messages[1].content.lastIndexOf("\n")));
      assert.equal(tarea.idioma,"en");
      const guia=await readFile(".agents/skills/filum-ejecutar/references/attempt.en.md","utf8");
      const consumidores=await readFile(".agents/skills/filum-ejecutar/references/consumers.en.md","utf8");
      assert.equal(tarea.guia,guia);
      assert.equal(tarea.canal,"fragmentos");
      assert.doesNotMatch(messages[1].content,/leer_fuente_intento|entregar_parche|sha256sum|comprobar\.py/);
      assert.equal(tarea.consumidores,consumidores);
      assert.equal(tarea.guia_sha256,createHash("sha256").update(JSON.stringify([guia,consumidores,tarea.formato])).digest("hex"));
      assert.match(tarea.formato,/approval/);
      assert.match(tarea.lecturas,/200 lines/);
      assert.equal(tarea.aprobacion.estado,"aprobada");
      assert.equal(tarea.revision.contenido.criterios[0],"Show Hasta pronto on exit");
    }
  }
  assert.deepEqual([...operaciones].sort(),["ejecutar","mapear","preparar"]);
});

test("El cambio de idioma en medio del mapa afecta al siguiente encargo y respeta los lotes en curso", async t=>{
  const {abrir,proyecto,git}=await import("./ayudas.mjs");
  const {contestar}=await import("./banco-agentes.mjs");
  const repo=await proyecto(t);
  await writeFile(join(repo,"aviso.cjs"),"module.exports=()=> 'Adiós';\n");
  git(repo,"add","aviso.cjs");
  git(repo,"commit","-qm","Aviso");
  const archivo=join(repo,"cine.filum");
  await writeFile(archivo,JSON.stringify({id:"cine",formato:8,pasos:[],conexiones:[]}));
  const {pagina:p,url}=await abrir(t,archivo,"/",{locale:"en"});
  p.setDefaultTimeout(10000);
  const inicio=Promise.withResolvers();
  const continuar=Promise.withResolvers();
  const {base,peticiones}=await agenteHTTP(t,async(_,res,b,n)=>{
    if(n===1){
      inicio.resolve();
      await continuar.promise;
    }
    respuesta(res,contestar(b.messages[1].content));
  });
  await perfilLocal(url,{...config(base),contexto:65536},crypto.randomUUID());
  await p.locator("#mapear").click();
  const alerta=setTimeout(()=>inicio.reject(new Error("No llegó el primer lote")),12000);
  try {
    await inicio.promise;
    await p.locator("#configuracion").click();
    await p.locator("#idioma").selectOption("es");
    await p.waitForFunction(()=>document.documentElement.matches(":lang(es)"));
    await p.keyboard.press("Escape");
  } finally {
    clearTimeout(alerta);
    continuar.resolve();
  }
  await p.locator("[data-responsabilidad]").waitFor();
  const {sinOperaciones}=await import("./conexion-ayudas.mjs");
  await sinOperaciones(url);
  assert.ok(peticiones.length>=2);
  assert.ok(peticiones.every(b=>b.messages[0].content.includes("in English")));
  assert.equal(await p.locator("html:lang(es)").count(),1);
  const f=JSON.parse(await readFile(archivo,"utf8"));
  assert.equal(f.mapa,undefined);
});
