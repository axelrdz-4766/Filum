// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Los controles de Codex envían el turno y el nombre de la herramienta.
//! No interpolar el texto del cliente, pizarra o proyecto en instrucciones privilegiadas.
use super::*;

#[derive(Clone, Default, Serialize)]
pub(super) struct Canal {
    pub(super) escritorio: bool,
    mensajes: u64,
    controles: u64,
    bloqueos: u64,
    #[serde(skip)]
    turno: Option<Turno>,
}
#[derive(Clone)]
struct Turno {
    id: String,
    origen: String,
    leyo: bool,
    preparadas: HashMap<String, u8>,
}
impl Canal {
    pub(super) fn nuevo(escritorio: bool) -> Self {
        Self {
            escritorio,
            ..Default::default()
        }
    }
    pub(super) fn desvincular(&mut self) {
        self.turno = None;
    }
    pub(super) fn actual(&self) -> Option<&str> {
        self.turno.as_ref().map(|t| t.id.as_str())
    }
    pub(super) fn observados(&self) -> bool {
        self.escritorio && self.mensajes > 0 && self.controles > 0
    }
    pub(super) fn lectura_actual(&self) -> bool {
        self.turno.as_ref().is_some_and(|t| t.leyo)
    }
    // El proyecto de Desktop exige ambos controles. Si Codex no los ha cargado,
    // no degradar la conexión a la de un cliente MCP convencional.
    pub(super) fn consumir(&mut self, nombre: &str, vista: &Vista) -> Result<(), Error> {
        if !self.escritorio || matches!(nombre, "capacidades" | "turno_filum") {
            return Ok(());
        }
        if let Some(turno) = &mut self.turno
            && let Some(cantidad) = turno.preparadas.get_mut(nombre)
            && *cantidad > 0
        {
            *cantidad -= 1;
            if escribe(nombre) && turno.origen != seleccion(vista)? {
                return Err(entrada("La selección cambió. Inicia otro mensaje."));
            }
            return Ok(());
        }
        self.bloqueos = self.bloqueos.saturating_add(1);
        Err(entrada(
            "Faltan los controles de Codex para este mensaje. Revisa los dos hooks del proyecto de Filum en Codex y abre un chat nuevo. No uses otras herramientas.",
        ))
    }
}

pub(in crate::codex) fn leido(t: &Taller) -> Result<(), Error> {
    let Some(llamada) = &t.llamada else {
        return Ok(());
    };
    let Some(id) = &llamada.turno else {
        return Ok(());
    };
    let mut lista = t.accesos.0.lock().map_err(|_| conflicto())?;
    let turno = lista
        .get_mut(&llamada.clave)
        .filter(|c| c.id == llamada.id)
        .and_then(|c| c.canal.turno.as_mut())
        .filter(|turno| turno.id == *id)
        .ok_or_else(conflicto)?;
    turno.leyo = true;
    Ok(())
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
enum Evento {
    Mensaje,
    Herramienta,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(in crate::codex) struct Consulta {
    evento: Evento,
    turno: String,
    herramienta: Option<String>,
}

fn seleccion(v: &Vista) -> Result<String, Error> {
    let datos = serde_json::to_vec(&(&v.nivel, &v.seleccion, &v.seleccionados, &v.elemento))
        .map_err(|e| Error::Archivo(e.to_string()))?;
    Ok(sha(&datos))
}

fn escribe(nombre: &str) -> bool {
    matches!(
        nombre,
        "proponer_contrato"
            | "proponer"
            | "iniciar_ejecucion"
            | "entregar_parche"
            | "revisar_contrato"
    )
}

fn prefijo(c: &Cliente) -> &'static str {
    if c.origen.is_some() {
        "mcp__filum_proyecto__"
    } else {
        "mcp__filum__"
    }
}
fn impedimento(
    c: &Cliente,
    turno: &str,
    herramienta: &str,
    v: &Vista,
) -> Result<Option<&'static str>, Error> {
    let Some(actual) = &c.canal.turno else {
        return Ok(Some("Inicia un mensaje nuevo desde el chat de Filum."));
    };
    if actual.id != turno {
        return Ok(Some("El turno cambió. Continúa en un mensaje nuevo."));
    }
    // El cliente puede diferir las herramientas hasta que el modelo las busque.
    if matches!(herramienta, "tool_search" | "request_user_input") {
        return Ok(None);
    }
    let Some(nombre) = herramienta.strip_prefix(prefijo(c)) else {
        return Ok(Some(
            "Este chat trabaja sólo con el MCP filum. Lee contexto. Si falta la conexión, detente y pide abrir MCP local.",
        ));
    };
    if nombre == "capacidades" {
        return Ok(None);
    }
    let Some(necesario) = permiso(nombre) else {
        return Ok(Some(
            "Usa sólo las herramientas declaradas por Filum. Empieza por contexto.",
        ));
    };
    if c.permiso < Some(necesario) {
        return Ok(Some(
            "El chat no tiene ese acceso. Pide revisarlo en MCP local.",
        ));
    }
    if c.canal.escritorio && !actual.leyo && nombre != "contexto" {
        return Ok(Some("Primero lee contexto de Filum para esta petición."));
    }
    if escribe(nombre) && actual.origen != seleccion(v)? {
        return Ok(Some(
            "Cambió la selección de la pizarra. Detente y confirma el paso en un mensaje nuevo.",
        ));
    }
    Ok(None)
}

pub(in crate::codex) fn consultar(t: &Taller, id: &str, q: Consulta) -> Result<Value, Error> {
    if q.turno.trim().is_empty() || q.turno.len() > 160 || q.turno.contains('$') {
        return Err(entrada("Falta el identificador de turno de Codex."));
    }
    let mut estado = t.estado()?;
    let a = estado_compartido(t, &mut estado)?;
    let mut lista = t.accesos.0.lock().map_err(|_| conflicto())?;
    let c = lista
        .values_mut()
        .find(|c| {
            c.id == id
                && c.sesion == a.vista.sesion
                && c.documento == a.vista.documento.id
                && c.vigente(Instant::now())
        })
        .ok_or_else(conflicto)?;
    if c.origen
        .as_ref()
        .is_some_and(|o| o.excluida() || (o.individual() && c.permiso.is_none()))
    {
        return Ok(json!({}));
    }
    let idioma = a.vista.idioma;
    let turno = sha(q.turno.as_bytes());
    match (q.evento, q.herramienta) {
        (Evento::Mensaje, None) => {
            if c.origen.is_some() {
                c.canal.escritorio = true;
            }
            c.canal.desvincular();
            if c.permiso.is_none() {
                return Ok(
                    json!({"decision":"block","reason":idioma.diagnostico(&format!("En Filum abre MCP local y pulsa Conectar junto al código {}. Después repite el mensaje.",&c.id[..6]))}),
                );
            }
            c.canal.turno = Some(Turno {
                id: turno,
                origen: seleccion(&a.vista)?,
                leyo: false,
                preparadas: HashMap::new(),
            });
            c.canal.mensajes = c.canal.mensajes.saturating_add(1);
            let servidor = if c.origen.is_some() {
                "filum_proyecto"
            } else {
                "filum"
            };
            let instrucciones = idioma.texto(
                "Chat de Filum. La pizarra está conectada. Antes de responder consulta el MCP {servidor}, herramienta contexto. Para «repara esto» usa alcance cambio con peticion. Sigue guia_chat. Si no dijo qué esperaba, pregunta antes de proponer. En el mapa, revisa pruebas con localizar_cambio. Sólo con el resultado claro envía proponer_contrato y espera aprobación humana. Para continuar el mismo cambio usa alcance cambio con retomar del acuse. Si falta información pregunta. No controles la pantalla ni edites por fuera.",
                "Filum chat. The board is connected. Before answering, call contexto through MCP {servidor}. For “fix this” use alcance cambio with peticion. Follow guia_chat. Ask about the expected outcome if it is missing. Use localizar_cambio to review checks in the map. Once the outcome is clear, call proponer_contrato and wait for human approval. To resume the same change use alcance cambio with retomar from the acknowledgement. Ask for missing information. Do not control the screen or edit outside Filum.",
            ).replace("{servidor}", servidor);
            Ok(
                json!({"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":instrucciones}}),
            )
        }
        (Evento::Herramienta, Some(nombre)) => {
            c.canal.controles = c.canal.controles.saturating_add(1);
            if let Some(motivo) = impedimento(c, &turno, &nombre, &a.vista)? {
                c.canal.bloqueos = c.canal.bloqueos.saturating_add(1);
                return Ok(
                    json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":idioma.mensaje(motivo)}}),
                );
            }
            if c.canal.escritorio
                && let Some(n) = nombre.strip_prefix(prefijo(c))
                && permiso(n).is_some()
                && let Some(actual) = &mut c.canal.turno
            {
                let cantidad = actual.preparadas.entry(n.to_owned()).or_default();
                *cantidad = cantidad.saturating_add(1);
            }
            // Sin decisión propia se conservan los permisos y diálogos del cliente.
            Ok(json!({}))
        }
        _ => Err(entrada("Evento de Codex incompleto o inesperado.")),
    }
}
