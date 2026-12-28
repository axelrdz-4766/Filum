import assert from "node:assert/strict";
export async function cliente(
  url,
  confirmar,
  { nombre = "Codex", autorizar = true, bearer, enlace = "" } = {},
) {
  let id = 0;
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
  };
  async function rpc(method, params, notification = false) {
    const packet = { jsonrpc: "2.0", method, params };
    if (!notification) packet.id = ++id;
    const r = await fetch(url + "/mcp" + enlace, {
      method: "POST",
      headers,
      body: JSON.stringify(packet),
    });
    if (r.headers.has("mcp-session-id"))
      headers["mcp-session-id"] = r.headers.get("mcp-session-id");
    assert.ok(r.ok, r.ok ? "" : await r.text());
    if (notification) return;
    let body;
    if (r.headers.get("content-type")?.includes("text/event-stream")) {
      let buffer = "";
      for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
        buffer += chunk;
        let fin;
        while ((fin = buffer.indexOf("\n")) >= 0) {
          const linea = buffer.slice(0, fin).trimEnd();
          buffer = buffer.slice(fin + 1);
          if (!linea.startsWith("data: {")) continue;
          const mensaje = JSON.parse(linea.slice(6));
          if (mensaje.method === "elicitation/create") {
            assert.ok(confirmar, "El cliente no declaró confirmaciones");
            const result = await confirmar(mensaje.params);
            const confirmacion = await fetch(url + "/mcp" + enlace, {
              method: "POST",
              headers,
              body: JSON.stringify({ jsonrpc: "2.0", id: mensaje.id, result }),
            });
            assert.ok(confirmacion.ok);
            await confirmacion.text();
          } else if (mensaje.id === packet.id) body = mensaje;
        }
        if (body) break;
      }
    } else body = await r.json();
    assert.ok(body, "La conexión terminó antes de recibir la respuesta");
    assert.ok(!body.error, JSON.stringify(body.error));
    return body.result;
  }
  const saludo = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: confirmar ? { elicitation: { form: {} } } : {},
    clientInfo: { name: nombre, version: "1" },
  });
  headers["mcp-protocol-version"] = "2025-11-25";
  await rpc("notifications/initialized", {}, true);
  const tools = await rpc("tools/list", {});
  assert.deepEqual(tools.tools.map((x) => x.name).sort(), [
    "buscar_en_mapa",
    "capacidades",
    "comparar_fuente",
    "consultar_ejecucion",
    "contexto",
    "contrastar_evidencia",
    "detalle_mapa",
    "entregar_mapa",
    "entregar_parche",
    "iniciar_ejecucion",
    "leer_fuente_intento",
    "leer_fuente_mapa",
    "localizar_cambio",
    "mapear_repo",
    "mostrar_flujo",
    "proponer",
    "proponer_contrato",
    "revisar_contrato",
    "revisar_entrega",
    "turno_filum",
  ]);
  const llamar = async (name, args = {}) => {
    const r = await rpc("tools/call", { name, arguments: args });
    assert.ok(!r.isError, JSON.stringify(r));
    return r.content[0].text;
  };

  // En regresiones previas la persona de prueba otorga acceso al abrir el
  // documento. Los casos de permisos prueban el diálogo sin esta ayuda.
  const clienteConAcceso = async (name, args = {}) => {
    try {
      return await llamar(name, args);
    } catch (e) {
      if (!autorizar || !/(Falta permiso para |Permission missing for )/.test(String(e))) throw e;
      const v = JSON.parse(await llamar("capacidades"));
      const r = await fetch(url + "/api/conexion/clientes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: v.id,
          permiso: "trabajar",
          dialogos: !!confirmar,
        }),
      });
      assert.ok(r.ok, await r.text());
      return llamar(name, args);
    }
  };
  return Object.assign(clienteConAcceso,{
    instrucciones:saludo.instructions, herramientas:tools.tools,
    cerrar:async()=>{
      const respuesta=await fetch(url+"/mcp"+enlace,{method:"DELETE",headers});
      assert.ok(respuesta.ok,await respuesta.text());
    }
  });
}
