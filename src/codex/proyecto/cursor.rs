// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Cursor puede cargar HTTP local aun cuando no consigue arrancar procesos MCP.
//! La dirección pública no acredita identidad. Para cada llamada se consume
//! la referencia que el control preparó en el perfil de la conversación.
use super::*;
use rmcp::{
    RoleServer,
    model::{CallToolRequestParams, CallToolResponse, ListToolsResult, PaginatedRequestParams},
    service::RequestContext,
};

pub(in crate::codex) struct Cursor(pub(in crate::codex) Agente);
impl ServerHandler for Cursor {
    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        serde_json::from_value(puente::herramientas("cursor", self.0.idioma()))
            .map_err(|_| error_mcp(conflicto()))
    }
    async fn call_tool(
        &self,
        mut q: CallToolRequestParams,
        mut ctx: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let op = q
            .name
            .strip_prefix("filum_")
            .filter(|n| *n != "turno_filum")
            .ok_or_else(|| error_mcp(conflicto()))?
            .to_owned();
        let mut params = json!({"name":op,"arguments":q.arguments.take()});
        let (hilo, dir) =
            eventos::consumir("cursor", None, &mut params).map_err(|e| error_mcp(entrada(&e)))?;
        let c = Copia::del_cliente(&dir).map_err(error_mcp)?;
        let copia = buscar(&self.0.taller, &c.id).map_err(error_mcp)?;
        let p = copia
            .leer()
            .map_err(error_mcp)?
            .ok_or_else(|| error_mcp(conflicto()))?;
        let origen =
            super::para_hilo(&p, &c.id, "cursor", &sha(hilo.as_bytes())).map_err(error_mcp)?;
        ctx.extensions.insert(origen);
        q.name = op.into();
        q.arguments = params["arguments"].as_object_mut().map(std::mem::take);
        self.0.call_tool(q, ctx).await
    }
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
        .with_instructions(self.0.idioma().mensaje("En una conversación vinculada a Filum usa filum_contexto. Todas las herramientas del proyecto llevan el prefijo filum_. Sigue guia_chat y espera la aprobación de la persona antes de ejecutar. Si falta un control pide revisar MCP local. No abras otro archivo ni edites por fuera. Otros proyectos conservan su funcionamiento habitual."))
    }
}
