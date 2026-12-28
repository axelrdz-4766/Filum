// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Los hooks se ejecutan en procesos independientes del cliente MCP.
//! La reserva local identifica raíz, cliente y turno mediante una huella de
//! sesión. Las operaciones conservan su nombre e identificador, nunca el
//! prompt, el código o el contenido de la herramienta.
use super::*;
use clientes::Cliente;
use std::io::Read;

const REPETIR: &str = "Falta el vínculo de este turno con Filum. Revisa ambos controles del cliente y envía otro mensaje. Si el cliente no admite controles, usa el enlace individual de MCP local.";
const CAMBIO: &str =
    "El chat, la herramienta o la pizarra cambiaron. Envía un mensaje nuevo y consulta contexto.";
#[derive(Serialize, Deserialize)]
struct Turno {
    raiz: PathBuf,
    cliente: String,
    turno: String,
    #[serde(default)]
    generacion: Option<String>,
    revision: String,
    hasta: u64,
    activo: bool,
    operaciones: Vec<(String, String)>,
}
fn ruta(hilo: &str) -> Result<PathBuf, Error> {
    if !hex(hilo) {
        return Err(conflicto());
    }
    Ok(escritorio::base()?
        .join("filum/turnos-v1")
        .join(format!("{hilo}.json")))
}
fn cargar(path: &Path) -> Result<Option<Turno>, Error> {
    perfil::archivo(path)?
        .map(|s| serde_json::from_slice(&s).map_err(|_| conflicto()))
        .transpose()
}
fn guardar(path: &Path, s: &Turno) -> Result<(), Error> {
    let previo = perfil::archivo(path)?;
    perfil::escribir(
        path,
        previo.as_deref(),
        &serde_json::to_vec(s).map_err(|_| conflicto())?,
    )
}

// Llamar bajo el candado de la instalación. Revocar el perfil siempre
// invalida el turno incluso si el sistema no permite retirar un archivo.
pub(super) fn retirar(c: &Copia, cliente: &str) {
    let Ok(base) = escritorio::base() else { return };
    let dir = base.join("filum/turnos-v1");
    if !escritorio::directorio(&dir) {
        return;
    }
    let Ok(entradas) = fs::read_dir(dir) else {
        return;
    };
    for f in entradas.flatten() {
        if f.file_name()
            .to_str()
            .and_then(|n| n.strip_suffix(".json"))
            .is_some_and(hex)
            && let Ok(Some(t)) = cargar(&f.path())
            && t.cliente == cliente
            && t.raiz == c.raiz
        {
            let _ = fs::remove_file(f.path());
        }
    }
}

// La referencia de una llamada no equivale a un permiso. El motor comprueba otra
// vez la copia, la autorización, la selección y la revisión antes de escribir.
pub(super) fn consumir(
    c: &str,
    cwd: Option<&Path>,
    params: &mut Value,
) -> Result<(String, PathBuf), String> {
    let referencia = params["arguments"]
        .as_object_mut()
        .and_then(|o| o.remove("filum_vinculo"))
        .ok_or(REPETIR)?;
    let (hilo, id) = referencia
        .as_str()
        .and_then(|s| s.split_once('.'))
        .ok_or(REPETIR)?;
    let archivo = ruta(hilo).map_err(|_| CAMBIO)?;
    let anterior = cargar(&archivo).map_err(|_| CAMBIO)?.ok_or(CAMBIO)?;
    let copia = Copia::del_cliente(&anterior.raiz).map_err(|_| CAMBIO)?;
    if let Some(dir) = cwd
        && let Ok(otra) = Copia::del_cliente(dir)
        && copia.id != otra.id
    {
        return Err(CAMBIO.into());
    }
    let _lock = copia.bloquear().map_err(|_| CAMBIO)?;
    let mut actual = cargar(&archivo).map_err(|_| CAMBIO)?.ok_or(CAMBIO)?;
    let p = copia.leer().map_err(|_| CAMBIO)?.ok_or(CAMBIO)?;
    let alta = p.clientes.get(c).ok_or(CAMBIO)?;
    if actual.cliente != c
        || actual.raiz != copia.raiz
        || actual.hasta <= ahora()
        || alta.revision != actual.revision
        || actual.turno != anterior.turno
    {
        return Err(CAMBIO.into());
    }
    let i = actual
        .operaciones
        .iter()
        .position(|(r, n)| r == id && params["name"] == *n)
        .ok_or(CAMBIO)?;
    actual.operaciones.swap_remove(i);
    guardar(&archivo, &actual).map_err(|_| CAMBIO)?;
    Ok((hilo.into(), copia.raiz))
}

impl Cliente {
    fn normalizar<'a>(self, n: &'a str, datos: &Value) -> Option<&'a str> {
        match self {
            Self::Cursor => n.strip_prefix("MCP:filum_").filter(|_| {
                datos
                    .get("mcp_server_name")
                    .is_none_or(|s| s == "filum_proyecto")
            }),
            Self::Claude => n.strip_prefix("mcp__filum_proyecto__"),
            Self::Gemini => n.strip_prefix("mcp_filum_proyecto_").filter(|op| {
                let m = &datos["mcp_context"];
                m.is_null() || (m["server_name"] == "filum_proyecto" && m["tool_name"] == *op)
            }),
        }
    }
    fn mensaje(self) -> &'static str {
        match self {
            Self::Cursor => "beforeSubmitPrompt",
            Self::Claude => "UserPromptSubmit",
            Self::Gemini => "BeforeAgent",
        }
    }
    fn previo(self) -> &'static str {
        match self {
            Self::Cursor => "preToolUse",
            Self::Claude => "PreToolUse",
            Self::Gemini => "BeforeTool",
        }
    }
    fn emitir(self, mensaje: bool, r: Value, datos: &Value, ref_op: Option<String>) -> Value {
        if self == Self::Cursor {
            if let Some(motivo) = r["reason"]
                .as_str()
                .or(r["hookSpecificOutput"]["permissionDecisionReason"].as_str())
            {
                return if mensaje {
                    json!({"continue":false,"user_message":motivo})
                } else {
                    json!({"permission":"deny","user_message":motivo,"agent_message":motivo})
                };
            }
            if let Some(texto) = r["hookSpecificOutput"]["additionalContext"].as_str() {
                return json!({"continue":true,"additional_context":format!("{texto} {}", Idioma::local().texto("En Cursor las herramientas del servidor filum_proyecto llevan el prefijo filum_. Empieza por filum_contexto.", "In Cursor, tools on filum_proyecto have the filum_ prefix. Start with filum_contexto."))});
            }
        }
        if self == Self::Gemini {
            if let Some(razon) = r["reason"]
                .as_str()
                .or(r["hookSpecificOutput"]["permissionDecisionReason"].as_str())
            {
                return json!({"decision":"deny","reason":razon});
            }
            if let Some(texto) = r["hookSpecificOutput"]["additionalContext"].as_str() {
                return json!({"hookSpecificOutput":{"hookEventName":self.mensaje(),"additionalContext":texto}});
            }
        }
        if mensaje {
            return r;
        }
        if let Some(id) = ref_op {
            let mut args = datos["tool_input"].clone();
            if self == Self::Cursor
                && let Some(txt) = args.as_str()
            {
                args = serde_json::from_str(txt).unwrap_or(Value::Null);
            }
            if self == Self::Cursor && !args.is_null() && !args.is_object() {
                return json!({"permission":"deny","agent_message":Idioma::local().mensaje(REPETIR)});
            }
            if !args.is_object() {
                args = json!({})
            }
            args["filum_vinculo"] = id.into();
            if self == Self::Cursor {
                return json!({"updated_input":args});
            }
            if self == Self::Gemini {
                return json!({"hookSpecificOutput":{"hookEventName":self.previo(),"tool_input":args}});
            }
            return json!({"hookSpecificOutput":{"hookEventName":self.previo(),"updatedInput":args}});
        }
        r
    }
}
fn denegar(mensaje: bool, motivo: &str) -> Value {
    if mensaje {
        json!({"decision":"block","reason":motivo})
    } else {
        json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":motivo}})
    }
}
// Cursor identifica las carpetas como rutas URI. En Windows puede enviar
// /C:/... en lugar de una ruta nativa. Una ventana multirraíz necesita cwd.
fn ruta_cursor(valor: &str) -> Option<PathBuf> {
    if valor.starts_with("file:") {
        return url::Url::parse(valor).ok()?.to_file_path().ok();
    }
    let valor = if cfg!(windows) && valor.starts_with('/') && valor.as_bytes().get(2) == Some(&b':')
    {
        &valor[1..]
    } else {
        valor
    };
    let p = PathBuf::from(valor);
    p.is_absolute().then_some(p)
}
fn carpeta(cli: Cliente, datos: &Value) -> Result<Option<PathBuf>, String> {
    let cwd = datos["cwd"].as_str().and_then(ruta_cursor);
    if cli != Cliente::Cursor {
        return Ok(cwd);
    }
    let Some(raices) = datos["workspace_roots"].as_array() else {
        return Ok(cwd);
    };
    let candidatas = raices
        .iter()
        .filter_map(Value::as_str)
        .filter_map(ruta_cursor)
        .filter_map(|p| Copia::del_cliente(&p).ok())
        .collect::<Vec<_>>();
    if let Some(ref dir) = cwd
        && let Ok(real) = Copia::del_cliente(dir)
    {
        if candidatas.is_empty() || candidatas.iter().any(|r| r.id == real.id) {
            return Ok(cwd);
        }
        return Err(
            "El proyecto del chat no coincide con la carpeta de Cursor. Abre la carpeta correcta."
                .into(),
        );
    }
    if raices.len() == 1 {
        return Ok(candidatas.first().map(|x| x.raiz.clone()));
    }
    if candidatas.iter().any(|r| {
        r.leer()
            .ok()
            .flatten()
            .is_some_and(|p| p.clientes.contains_key("cursor"))
    }) {
        return Err("Hay varias carpetas en esta ventana. Abre sólo la carpeta del proyecto que quieras usar con Filum.".into());
    }
    Ok(None)
}
async fn ejecutar(
    cli: Cliente,
    datos: &Value,
    mensaje: bool,
) -> Result<(Value, Option<String>), String> {
    let neutro = || Ok((json!({}), None));
    let cliente = cli.nombre();
    let Some(cwd) = carpeta(cli, datos)? else {
        return neutro();
    };
    let Ok(c) = Copia::del_cliente(&cwd) else {
        return neutro();
    };
    let Some(p) = c.leer().map_err(|_| REPETIR)? else {
        return neutro();
    };
    let Some(alta) = p.clientes.get(cliente) else {
        return neutro();
    };
    let generacion = datos["generation_id"].as_str().map(|s| sha(s.as_bytes()));
    let id = if cli == Cliente::Cursor {
        datos.get("conversation_id").unwrap_or(&datos["session_id"])
    } else {
        &datos["session_id"]
    }
    .as_str()
    .filter(|id| !id.trim().is_empty() && id.len() < 1024)
    .ok_or(REPETIR)?;
    let hilo = sha(format!("{cliente}\0{}\0{id}", c.id).as_bytes());
    let archivo = ruta(&hilo).map_err(|_| CAMBIO)?;
    let n = datos["tool_name"].as_str().unwrap_or("");
    let op = cli.normalizar(n, datos);
    let mut turno = {
        let _lock = c.bloquear().map_err(|_| CAMBIO)?;
        if mensaje {
            let turno = Turno {
                raiz: c.raiz.clone(),
                cliente: cliente.into(),
                turno: Uuid::new_v4().to_string(),
                generacion,
                revision: alta.revision.clone(),
                hasta: ahora() + 1800,
                activo: true,
                operaciones: vec![],
            };
            guardar(&archivo, &turno).map_err(|_| CAMBIO)?;
            turno
        } else {
            let algunos = cargar(&archivo).map_err(|_| CAMBIO)?;
            let Some(turno) = algunos else {
                return neutro();
            };
            if turno.revision != alta.revision
                || turno.hasta <= ahora()
                || turno.generacion != generacion
            {
                if turno.activo || op.is_some() {
                    return Err(REPETIR.into());
                }
                return neutro();
            }
            if !turno.activo && op.is_none() {
                return neutro();
            }
            turno
        }
    };
    let mut a = json!({"evento":if mensaje{"mensaje"}else{"herramienta"},"turno":turno.turno,"conversacion":hilo,"carpeta":cwd});
    if !mensaje {
        let herramienta = match op {
            Some("turno_filum") => return Err(REPETIR.into()),
            Some(nombre) => format!("mcp__filum_proyecto__{nombre}"),
            None => match n {
                "ToolSearch" => "tool_search".into(),
                "AskUserQuestion" => "request_user_input".into(),
                _ => "externa".into(),
            },
        };
        a["herramienta"] = herramienta.into();
    }
    let r = puente::control(cliente, &c.raiz, a, !mensaje && turno.activo).await?;
    let _lock = c.bloquear().map_err(|_| CAMBIO)?;
    let ultimo = cargar(&archivo).map_err(|_| CAMBIO)?.ok_or(CAMBIO)?;
    if turno.turno != ultimo.turno {
        return Err(CAMBIO.into());
    }
    turno = ultimo;
    let mut ref_op = None;
    if mensaje {
        turno.activo = r != json!({});
    } else if let Some(op) = op
        && r == json!({})
    {
        let id = Uuid::new_v4().to_string();
        if turno.operaciones.len() >= 32 {
            return Err(REPETIR.into());
        }
        turno.operaciones.push((id.clone(), op.into()));
        ref_op = Some(format!("{hilo}.{id}"));
    } else {
        return Ok((r, None));
    }
    guardar(&archivo, &turno).map_err(|_| CAMBIO)?;
    Ok((r, ref_op))
}

pub(crate) async fn hook() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let c = Cliente::de(&std::env::args().nth(2).unwrap_or_default()).map_err(|_| REPETIR)?;
    let datos: Value = serde_json::from_reader(std::io::stdin().lock().take(16 * 1024 * 1024))?;
    let evento = datos["hook_event_name"].as_str().unwrap_or_default();
    let mensaje = evento == c.mensaje();
    if !mensaje && evento != c.previo() {
        println!("{{}}");
        return Ok(());
    }
    let (r, id) = ejecutar(c, &datos, mensaje)
        .await
        .unwrap_or_else(|e| (denegar(mensaje, &Idioma::local().diagnostico(&e)), None));
    println!("{}", c.emitir(mensaje, r, &datos, id));
    Ok(())
}
