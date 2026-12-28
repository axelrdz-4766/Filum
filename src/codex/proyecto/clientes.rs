// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Perfiles JSON de usuario. La marca privada contiene únicamente nuestras
//! entradas, nunca una copia del archivo de preferencias ni del texto del chat.
use super::*;
use perfil::{archivo, escribir};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Cliente {
    Claude,
    Gemini,
    Cursor,
}

impl Cliente {
    pub(super) fn de(s: &str) -> Result<Self, Error> {
        match s {
            "claude" => Ok(Self::Claude),
            "gemini" => Ok(Self::Gemini),
            "cursor" => Ok(Self::Cursor),
            _ => Err(entrada("Elige un cliente disponible.")),
        }
    }
    pub(super) fn nombre(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Gemini => "gemini",
            Self::Cursor => "cursor",
        }
    }
    fn destinos(self) -> Result<(PathBuf, PathBuf), Error> {
        let casa = std::env::home_dir()
            .filter(|p| p.is_absolute())
            .ok_or_else(conflicto)?;
        match self {
            Self::Cursor => {
                let dir = casa.join(".cursor");
                Ok((dir.join("mcp.json"), dir.join("hooks.json")))
            }
            Self::Gemini => {
                let dir = std::env::var_os("GEMINI_CLI_HOME")
                    .map(PathBuf::from)
                    .filter(|p| p.is_absolute())
                    .unwrap_or(casa);
                let ruta = dir.join(".gemini/settings.json");
                Ok((ruta.clone(), ruta))
            }
            Self::Claude => {
                let dir = std::env::var_os("CLAUDE_CONFIG_DIR")
                    .map(PathBuf::from)
                    .filter(|p| p.is_absolute());
                let mcp = dir.as_ref().unwrap_or(&casa).join(".claude.json");
                Ok((
                    mcp,
                    dir.unwrap_or_else(|| casa.join(".claude"))
                        .join("settings.json"),
                ))
            }
        }
    }
    fn controles(self, orden: &str) -> Value {
        // Gemini expresa el plazo en milisegundos y Claude en segundos.
        let timeout = if self == Self::Gemini {
            PLAZO_CLIENTE.as_millis()
        } else {
            u128::from(PLAZO_CLIENTE.as_secs())
        };
        let orden = json!({"type":"command","command":orden,"timeout":timeout});
        match self {
            Self::Cursor => {
                json!({"beforeSubmitPrompt":{"command":orden["command"]},"preToolUse":{"command":orden["command"]}})
            }
            Self::Gemini => json!({"BeforeAgent":{"hooks":[orden]},"BeforeTool":{"hooks":[orden]}}),
            Self::Claude => {
                json!({"UserPromptSubmit":{"hooks":[orden]},"PreToolUse":{"hooks":[orden]}})
            }
        }
    }
}

fn orden(programa: &str, c: Cliente) -> Result<String, Error> {
    if programa.contains(['\r', '\n']) {
        return Err(conflicto());
    }
    // No interpolar nombres de proyectos, herramientas o datos del agente.
    let invocar = if cfg!(windows) {
        if programa.contains(['"', '%', '!', '\u{0}']) {
            return Err(entrada(
                "Instala Filum en una ruta sencilla para conectar este cliente.",
            ));
        }
        format!("\"{}\"", programa.replace('\\', "/"))
    } else {
        format!("'{}'", programa.replace('\'', "'\\''"))
    };
    Ok(format!("{invocar} --hook {}", c.nombre()))
}

fn revisar() -> Error {
    entrada(
        "Revisa la configuración del agente. La entrada filum_proyecto o uno de sus controles es ajeno o cambió. Se conservaron tus ajustes.",
    )
}
#[derive(Serialize, Deserialize)]
struct Registro {
    servidor: Value,
    controles: Value,
    mcp_previo: bool,
    hooks_previos: bool,
    eventos_previos: Vec<String>,
    #[serde(default)]
    version_creada: bool,
    perfil: String,
}

struct Cambio {
    path: PathBuf,
    previo: Option<Vec<u8>>,
    nuevo: Option<Vec<u8>>,
}

fn grabar(path: &Path, previo: Option<&[u8]>, nuevo: Option<&[u8]>) -> Result<(), Error> {
    if let Some(datos) = nuevo {
        escribir(path, previo, datos)
    } else if archivo(path)?.as_deref() == previo {
        Ok(fs::remove_file(path)?)
    } else {
        Err(conflicto())
    }
}
fn aplicar(cambios: Vec<Cambio>) -> Result<(), Error> {
    for (i, m) in cambios.iter().enumerate() {
        if let Err(e) = grabar(&m.path, m.previo.as_deref(), m.nuevo.as_deref()) {
            // Revertir sólo lo nuestro, siempre que el archivo no haya vuelto a cambiar.
            for x in cambios[..i].iter().rev() {
                grabar(&x.path, x.nuevo.as_deref(), x.previo.as_deref())?;
            }
            return Err(e);
        }
    }
    Ok(())
}

fn leer(p: &Path) -> Result<(Option<Vec<u8>>, Value), Error> {
    let bytes = archivo(p)?;
    let obj:Value=match &bytes {
        None=>json!({}),
        Some(b)=>serde_json::from_slice(b.strip_prefix(&[0xef,0xbb,0xbf]).unwrap_or(b))
            .map_err(|_|entrada("Revisa el JSON del perfil. Filum conserva el archivo si no puede leerlo sin pérdida."))?,
    };
    if !obj.is_object() {
        return Err(revisar());
    }
    Ok((bytes, obj))
}
fn cambio(path: PathBuf, previo: Option<Vec<u8>>, obj: &Value) -> Result<Cambio, Error> {
    let mut bytes = serde_json::to_vec_pretty(obj).map_err(|_| conflicto())?;
    bytes.push(b'\n');
    Ok(Cambio {
        path,
        previo,
        nuevo: Some(bytes),
    })
}
fn direccion(p: u16) -> Value {
    json!({"url":format!("http://127.0.0.1:{p}/mcp/cursor")})
}
pub(super) fn renovar_direccion(c: &Copia, puerto: u16) -> Result<(), Error> {
    let _lock = c.bloquear()?;
    let clave = Cliente::Cursor;
    if c.leer()?.is_none_or(|p| {
        p.clientes
            .get("cursor")
            .is_none_or(|a| a.modo == Modo::Permanente || !a.vigente(&c.id, ahora()))
    }) {
        return Ok(());
    }
    let marca = escritorio::base()?.join("filum/conectores-v1/cursor.json");
    let Some(anterior) = archivo(&marca)? else {
        return Ok(());
    };
    let r: Registro = serde_json::from_slice(&anterior).map_err(|_| revisar())?;
    if r.servidor.get("url").is_none() || r.servidor == direccion(puerto) {
        return Ok(());
    }
    let exe = instalar::programa()?;
    let path = exe
        .to_str()
        .ok_or_else(conflicto)?
        .trim_start_matches(r"\\?\");
    if r.controles != clave.controles(&orden(path, clave)?) {
        return Err(revisar());
    }
    ajustar(clave, true, Some(puerto))
}

pub(super) fn ajustar(c: Cliente, activar: bool, puerto: Option<u16>) -> Result<(), Error> {
    let (mcp, hooks) = c.destinos()?;
    let registro = escritorio::base()?
        .join("filum/conectores-v1")
        .join(format!("{}.json", c.nombre()));
    let anterior = archivo(&registro)?;
    let perfil = sha(serde_json::to_string(&(&mcp, &hooks))
        .map_err(|_| conflicto())?
        .as_bytes());
    let gestionado: Option<Registro> = anterior
        .as_deref()
        .map(serde_json::from_slice)
        .transpose()
        .map_err(|_| revisar())?;
    if gestionado.as_ref().is_some_and(|r| r.perfil != perfil) {
        return Err(revisar());
    }
    if gestionado.is_none() && !activar {
        return Ok(());
    }
    let (a, mut servidor) = leer(&mcp)?;
    let (b, mut eventos) = if hooks == mcp {
        (None, servidor.clone())
    } else {
        leer(&hooks)?
    };
    let exe = instalar::programa()?;
    let exe = exe
        .to_str()
        .ok_or_else(conflicto)?
        .trim_start_matches(r"\\?\");
    let version_creada = c == Cliente::Cursor
        && gestionado
            .as_ref()
            .map_or(eventos.get("version").is_none(), |x| x.version_creada);
    if c == Cliente::Cursor {
        if eventos.get("version").is_some_and(|x| x != 1) {
            return Err(revisar());
        }
        if activar {
            eventos["version"] = json!(1);
        }
    }
    let mut propio = Registro {
        version_creada,
        servidor: if let Some(port) = puerto {
            direccion(port)
        } else {
            json!({"command":exe,"args":["--mcp",c.nombre()],"env":{"XDG_CONFIG_HOME":escritorio::base()?}})
        },
        controles: c.controles(&orden(exe, c)?),
        mcp_previo: gestionado
            .as_ref()
            .map_or(servidor.get("mcpServers").is_some(), |r| r.mcp_previo),
        hooks_previos: gestionado
            .as_ref()
            .map_or(eventos.get("hooks").is_some(), |r| r.hooks_previos),
        eventos_previos: vec![],
        perfil,
    };
    let tabla = servidor
        .as_object_mut()
        .ok_or_else(revisar)?
        .entry("mcpServers")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(revisar)?;
    let anterior_entrada = tabla.remove("filum_proyecto");
    if anterior_entrada.as_ref() != gestionado.as_ref().map(|r| &r.servidor) {
        return Err(revisar());
    }
    if activar {
        tabla.insert("filum_proyecto".into(), propio.servidor.clone());
    }
    if tabla.is_empty() && !propio.mcp_previo {
        servidor
            .as_object_mut()
            .ok_or_else(revisar)?
            .remove("mcpServers");
    }
    let tabla = eventos
        .as_object_mut()
        .ok_or_else(revisar)?
        .entry("hooks")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(revisar)?;
    for (nombre, orden) in propio.controles.as_object().ok_or_else(revisar)? {
        let previo = gestionado.as_ref().map_or(tabla.contains_key(nombre), |r| {
            r.eventos_previos.contains(nombre)
        });
        if previo {
            propio.eventos_previos.push(nombre.clone());
        }
        let grupo = tabla
            .entry(nombre.clone())
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .ok_or_else(revisar)?;
        if let Some(r) = &gestionado {
            let i = grupo
                .iter()
                .position(|x| x == &r.controles[nombre])
                .ok_or_else(revisar)?;
            if activar {
                grupo[i] = orden.clone()
            } else {
                grupo.remove(i);
            }
        } else {
            if grupo.iter().any(|x| x == orden) {
                return Err(revisar());
            }
            grupo.push(orden.clone());
        }
        if grupo.is_empty() && !previo {
            tabla.remove(nombre);
        }
    }
    if tabla.is_empty() && !propio.hooks_previos {
        eventos.as_object_mut().ok_or_else(revisar)?.remove("hooks");
    }
    if version_creada && !activar && eventos.get("hooks").is_none() {
        eventos
            .as_object_mut()
            .ok_or_else(revisar)?
            .remove("version");
    }
    let mut cambios = vec![];
    if mcp == hooks {
        if let Some(v) = eventos.get("hooks") {
            servidor["hooks"] = v.clone();
        } else {
            servidor
                .as_object_mut()
                .ok_or_else(revisar)?
                .remove("hooks");
        }
    } else {
        cambios.push(cambio(hooks, b, &eventos)?);
    }
    cambios.push(cambio(mcp, a, &servidor)?);
    cambios.push(Cambio {
        path: registro,
        previo: anterior,
        nuevo: if activar {
            Some(serde_json::to_vec(&propio).map_err(|_| conflicto())?)
        } else {
            None
        },
    });
    cambios.retain(|x| x.previo != x.nuevo);
    aplicar(cambios)
}
