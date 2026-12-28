// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El fichero de usuario contiene descripciones de conexiones. La autorización
//! para este proyecto y las claves temporales viven en la instancia abierta.
use super::{Control, Operacion};
use crate::{
    ejecuciones::{entrada, json},
    procedencia::sha,
    registro::Error,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex, Weak, atomic::Ordering},
};
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Tipo {
    Codex,
    Claude,
    Gemini,
    Api,
    Ollama,
}
#[derive(Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Credencial {
    #[default]
    Ninguna,
    Entorno,
    Llavero,
    Temporal,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Perfil {
    #[serde(default)]
    pub id: String,
    pub nombre: String,
    pub tipo: Tipo,
    #[serde(default)]
    pub modelo: String,
    #[serde(default)]
    pub destino: String,
    #[serde(default)]
    pub credencial: Credencial,
    #[serde(default)]
    pub referencia: String,
    #[serde(default)]
    pub proveedor: String,
    #[serde(default)]
    pub fragmentos: bool,
    #[serde(default)]
    pub herramientas: bool,
    #[serde(default = "llamadas")]
    pub max_llamadas: u32,
    #[serde(default = "salida")]
    pub max_salida: u32,
    #[serde(default = "contexto")]
    pub contexto: u32,
}
fn salida() -> u32 {
    4096
}
fn llamadas() -> u32 {
    8
}
fn contexto() -> u32 {
    16384
}

fn origen(destino: &str, local: bool) -> Result<url::Url, Error> {
    let error = || {
        entrada(
            "Indica el destino HTTPS completo o una dirección local en 127.0.0.1, sin claves, parámetros ni redirecciones.",
        )
    };
    let url = url::Url::parse(destino).map_err(|_| error())?;
    let loopback = matches!(url.host_str(), Some("127.0.0.1" | "[::1]"));
    if destino.len() > 512
        || destino != url.as_str()
        || url.password().is_some()
        || !url.username().is_empty()
        || url.fragment().is_some()
        || url.query().is_some()
        || !url.has_host()
        || url.port() == Some(0)
        || (url.scheme() != "https" && !(url.scheme() == "http" && loopback))
        || (local && !loopback)
        || (!loopback
            && url
                .host()
                .is_some_and(|h| !matches!(h, url::Host::Domain(_))))
    {
        return Err(error());
    }
    Ok(url)
}
impl Default for Perfil {
    fn default() -> Self {
        Self {
            id: "codex".into(),
            nombre: "Codex".into(),
            tipo: Tipo::Codex,
            modelo: String::new(),
            destino: String::new(),
            credencial: Credencial::Ninguna,
            referencia: String::new(),
            proveedor: String::new(),
            fragmentos: false,
            herramientas: false,
            max_llamadas: llamadas(),
            max_salida: salida(),
            contexto: contexto(),
        }
    }
}
impl Perfil {
    fn validar(&self) -> Result<(), Error> {
        let identificador = |s: &str| {
            s.len() <= 140
                && !s.starts_with('-')
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || "_-.:/@+".contains(c))
        };
        if self.nombre.trim().is_empty()
            || self.nombre.chars().count() > 42
            || self.nombre.chars().any(char::is_control)
            || !identificador(&self.modelo)
            || !identificador(&self.proveedor)
            || !(1..=32).contains(&self.max_llamadas)
            || !(128..=32768).contains(&self.max_salida)
            || !(2048..=262144).contains(&self.contexto)
            || self.max_salida >= self.contexto
        {
            return Err(entrada(
                "Revisa el nombre, el modelo y los límites de la conexión.",
            ));
        }
        let api = matches!(self.tipo, Tipo::Api | Tipo::Ollama);
        if api {
            let u = origen(&self.destino, self.tipo == Tipo::Ollama)?;
            let sufijo = if self.tipo == Tipo::Ollama {
                "/api/chat"
            } else {
                "/chat/completions"
            };
            if self.modelo.is_empty() || !u.path().ends_with(sufijo) {
                return Err(entrada("Falta el modelo o la ruta final de la API."));
            }
            if u.host_str() == Some("openrouter.ai")
                && (self.proveedor.is_empty()
                    || self.modelo.contains(":free")
                    || self.modelo.contains("/auto"))
            {
                return Err(entrada(
                    "Fija un modelo y un proveedor concreto de OpenRouter para evitar sustituciones.",
                ));
            }
        } else if !self.destino.is_empty() || !self.proveedor.is_empty() {
            return Err(entrada(
                "La terminal usa el destino de su propia configuración.",
            ));
        }
        if self.tipo != Tipo::Api && self.credencial != Credencial::Ninguna {
            return Err(entrada("Esta conexión no usa una clave de Filum."));
        }
        match self.credencial {
            Credencial::Entorno | Credencial::Llavero => {
                if self.referencia.is_empty()
                    || self.referencia.len() > 48
                    || !self
                        .referencia
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'_')
                {
                    return Err(entrada(
                        "Usa un nombre de referencia corto, con letras, números o guion bajo. Nunca escribas aquí la clave.",
                    ));
                }
            }
            _ if !self.referencia.is_empty() => {
                return Err(entrada("Esta opción no usa referencia."));
            }
            _ => (),
        }
        Ok(())
    }

    pub fn destino_visible(&self) -> &str {
        match self.tipo {
            Tipo::Codex => "Codex CLI",
            Tipo::Claude => "Claude Code",
            Tipo::Gemini => "Gemini CLI",
            _ => &self.destino,
        }
    }
    fn nombre_secreto(&self) -> String {
        let id = &sha(self.destino.as_bytes())[..16];
        if self.credencial == Credencial::Entorno {
            return format!("FILUM_API_{id}_{}", self.referencia).to_ascii_uppercase();
        }
        format!("{id}_{}", self.referencia)
    }
    fn clave(&self, temporal: Option<&str>) -> Result<Option<String>, Error> {
        let s = match self.credencial {
            Credencial::Ninguna => return Ok(None),
            Credencial::Temporal => temporal.map(String::from),
            Credencial::Entorno => std::env::var(self.nombre_secreto()).ok(),
            Credencial::Llavero => {
                let nombre = self.nombre_secreto();
                Command::new("/usr/bin/secret-tool")
                    .args(["lookup", "aplicacion", "filum", "perfil", &nombre])
                    .stdin(Stdio::null())
                    .stderr(Stdio::null())
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .and_then(|o| String::from_utf8(o.stdout).ok())
                    .map(|s| s.trim_end_matches(['\n', '\r']).to_string())
            }
        };
        s.filter(|s| !s.is_empty() && s.len()<=4096 && s.bytes().all(|c|c.is_ascii_graphic())).map(Some)
            .ok_or_else(||entrada("Falta la credencial local. Comprueba el llavero, la variable o la clave de sesión."))
    }
}

#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Catalogo {
    perfiles: Vec<Perfil>,
    favorito: Option<String>,
}
static CAMBIOS: Mutex<()> = Mutex::new(());
fn archivo() -> Result<PathBuf, Error> {
    Ok(crate::configuracion()?.join("agentes.json"))
}

impl Catalogo {
    fn leer() -> Result<Self, Error> {
        let ruta = archivo()?;
        let c: Self = if ruta.try_exists()? {
            if ruta.is_symlink() || fs::metadata(&ruta)?.len() > 131072 {
                return Err(entrada("Revisa el archivo de conexiones local."));
            }
            crate::ejecuciones::leer(&ruta)?
        } else {
            Self::default()
        };
        for p in &c.perfiles {
            if Uuid::parse_str(&p.id).is_err() {
                return Err(entrada("Identificador de perfil inválido."));
            }
            p.validar()?;
        }
        Ok(c)
    }
    fn obtener(&self, id: &str) -> Result<Perfil, Error> {
        if id == "codex" {
            return Ok(Perfil::default());
        }
        self.perfiles
            .iter()
            .find(|p| p.id == id)
            .cloned()
            .ok_or_else(|| entrada("Vincula un perfil local en Configuración."))
    }
    fn guardar(&self) -> Result<(), Error> {
        json(&archivo()?, self)
    }
}

#[derive(Default)]
struct Estado {
    // Ninguna ausencia o desconexión permite elegir a otro proveedor.
    seleccionado: Option<Perfil>,
    destino: Option<PathBuf>,
    temporales: BTreeMap<String, String>,
    operaciones: BTreeMap<String, Weak<EnCurso>>,
    ultima: Arc<Mutex<Option<Value>>>,
}
#[derive(Clone, Default)]
pub(crate) struct Conexiones {
    estado: Arc<Mutex<Estado>>,
    pub idioma: crate::idioma::Idioma,
}
pub(crate) struct EnCurso {
    pub idioma: crate::idioma::Idioma,
    pub perfil: Perfil,
    pub control: Control,
    pub(super) clave: Option<String>,
    pub(super) inventario: std::sync::OnceLock<super::contexto::Fuentes>,
    ultima: Arc<Mutex<Option<Value>>>,
    pub operacion: Operacion,
    pub id: String,
}
pub(crate) type Sesion = Arc<EnCurso>;

#[derive(Deserialize)]
#[serde(tag = "accion", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Cambio {
    Agregar {
        perfil: Perfil,
        clave: Option<String>,
    },
    Probar {
        id: String,
    },
    Elegir {
        id: String,
        confirmado: bool,
        clave: Option<String>,
    },
    Quitar {
        id: String,
    },
    Detener {
        id: String,
    },
}

impl Estado {
    fn activo(&self, c: &Catalogo, repo: &Path) -> Option<Perfil> {
        if self.destino.as_ref().is_some_and(|d| d != repo) {
            return None;
        }
        match &self.seleccionado {
            Some(p) => c.obtener(&p.id).ok().filter(|x| json!(x) == json!(p)),
            None if c.favorito.as_deref().unwrap_or("codex") == "codex" => Some(Perfil::default()),
            _ => None,
        }
    }
    fn trabajos(&mut self) -> Vec<Sesion> {
        self.operaciones.retain(|_, w| w.strong_count() > 0);
        self.operaciones
            .values()
            .filter_map(Weak::upgrade)
            .collect()
    }
    fn estado(&mut self, c: Catalogo, repo: &Path, mensaje: &str) -> Value {
        let activo = self.activo(&c, repo);
        let operaciones = self
            .trabajos()
            .into_iter()
            .map(|o| {
                json!({
                    "id":o.id,"agente":o.perfil.nombre,"operacion":o.operacion,
                    "uso":o.control.metricas(),"detenido":o.control.detenido.load(Ordering::Acquire)
                })
            })
            .collect::<Vec<_>>();
        let perfiles = std::iter::once(Perfil::default())
            .chain(c.perfiles)
            .map(|p| {
                let mut v = json!(p);
                if matches!(p.credencial, Credencial::Llavero | Credencial::Entorno) {
                    v["ubicacion"] = json!(p.nombre_secreto());
                }
                v["destino_visible"] = json!(p.destino_visible());
                v["temporal_presente"] = json!(self.temporales.contains_key(&p.id));
                v
            })
            .collect::<Vec<_>>();
        json!({"perfiles":perfiles,"activo":activo.map(|p|p.id),"preferido":c.favorito,
            "proyecto":repo,"modo":"controlado","operaciones":operaciones,"mensaje":mensaje,"ultima":self.ultima.lock().ok().and_then(|v|v.clone())})
    }
}
impl Conexiones {
    // La operación conserva el idioma de partida aunque cambie la vista.
    // El registro y las cancelaciones se comparten entre todas las vistas.
    pub fn en(&self, idioma: crate::idioma::Idioma) -> Self {
        Self {
            estado: self.estado.clone(),
            idioma,
        }
    }
    pub fn iniciar(&self, operacion: Operacion, repo: &Path) -> Result<Sesion, Error> {
        let mut e = self
            .estado
            .lock()
            .map_err(|_| entrada("Conexiones ocupadas."))?;
        e.trabajos();
        let perfil = e
            .activo(&Catalogo::leer()?, repo)
            .ok_or_else(|| entrada("Vincula el perfil local a este proyecto en Configuración."))?;
        let clave = perfil.clave(e.temporales.get(&perfil.id).map(String::as_str))?;
        let o = Arc::new(EnCurso {
            idioma: self.idioma,
            inventario: Default::default(),
            clave,
            ultima: e.ultima.clone(),
            perfil,
            operacion,
            id: Uuid::new_v4().to_string(),
            control: Control::default(),
        });
        e.operaciones.insert(o.id.clone(), Arc::downgrade(&o));
        Ok(o)
    }
    pub fn consultar(&self, repo: &Path, q: Option<Cambio>) -> Result<Value, Error> {
        if let Some(Cambio::Probar { id }) = &q {
            let p = Catalogo::leer()?.obtener(id)?;
            let mensaje = match p.tipo {
                Tipo::Ollama => Some(super::ollama::comprobar(&p)?),
                Tipo::Claude => Some(super::terminal::comprobar_claude()?),
                Tipo::Gemini => Some(super::terminal::gemini::comprobar()?),
                _ => None,
            };
            if let Some(msg) = mensaje {
                let mut e = self
                    .estado
                    .lock()
                    .map_err(|_| entrada("Conexiones ocupadas."))?;
                return Ok(e.estado(Catalogo::leer()?, repo, &msg));
            }
        }
        let mut e = self
            .estado
            .lock()
            .map_err(|_| entrada("Conexiones ocupadas."))?;
        let _lock = CAMBIOS
            .lock()
            .map_err(|_| entrada("Configuración ocupada."))?;
        let mut c = Catalogo::leer()?;
        let msg = match q {
            None => "",
            Some(Cambio::Detener { id }) => {
                let o = e
                    .operaciones
                    .get(&id)
                    .and_then(Weak::upgrade)
                    .ok_or_else(|| entrada("La operación ya acabó."))?;
                o.control.detenido.store(true, Ordering::Release);
                "Deteniendo la operación…"
            }
            Some(Cambio::Agregar { mut perfil, clave }) => {
                perfil.validar()?;
                let n = perfil.nombre.trim().to_lowercase();
                if c.perfiles.len() >= 32
                    || n == "codex"
                    || c.perfiles.iter().any(|p| p.nombre.to_lowercase() == n)
                {
                    return Err(entrada(
                        "Elige un nombre único. Se admiten hasta 32 perfiles.",
                    ));
                }
                perfil.id = Uuid::new_v4().to_string();
                perfil.nombre = perfil.nombre.trim().to_string();
                if perfil.credencial == Credencial::Temporal {
                    let v = perfil
                        .clave(clave.as_deref())?
                        .ok_or_else(|| entrada("Indica una clave temporal."))?;
                    e.temporales.insert(perfil.id.clone(), v);
                }
                c.perfiles.push(perfil);
                c.guardar()?;
                "Perfil guardado en este equipo. Elígelo para vincularlo a esta carpeta."
            }
            Some(Cambio::Probar { id }) => {
                let p = c.obtener(&id)?;
                let bin = match p.tipo {
                    Tipo::Codex => Some("codex"),
                    Tipo::Claude => Some("claude"),
                    Tipo::Gemini => Some("gemini"),
                    _ => None,
                };
                if let Some(bin) = bin {
                    if !crate::plataforma::disponible(bin) {
                        return Err(entrada("No encuentro el programa en el PATH del servidor."));
                    }
                    "Programa encontrado. La sesión se comprobará en el primer uso."
                } else {
                    p.clave(e.temporales.get(&id).map(String::as_str))?;
                    "Configuración local válida. Todavía no se ha contactado con el servidor."
                }
            }
            Some(Cambio::Elegir {
                id,
                confirmado,
                clave,
            }) => {
                if !confirmado {
                    return Err(entrada("Revisa el destino y el acceso antes de vincular."));
                }
                if !e.trabajos().is_empty() {
                    return Err(entrada("Detén primero la operación en curso."));
                }
                let p = c.obtener(&id)?;
                let k = p.clave(
                    clave
                        .as_deref()
                        .or_else(|| e.temporales.get(&id).map(String::as_str)),
                )?;
                c.favorito = Some(id.clone());
                c.guardar()?;
                if p.credencial == Credencial::Temporal
                    && let Some(v) = k
                {
                    e.temporales.insert(id, v);
                }
                e.destino = Some(repo.to_owned());
                e.seleccionado = Some(p);
                "Perfil vinculado a esta sesión. Autonomía controlada."
            }
            Some(Cambio::Quitar { id }) => {
                if id == "codex" {
                    return Err(entrada("Codex es el perfil integrado."));
                }
                c.obtener(&id)?;
                if e.trabajos().iter().any(|o| o.perfil.id == id) {
                    return Err(entrada("Detén primero la operación en curso."));
                }
                c.perfiles.retain(|p| p.id != id);
                c.guardar()?;
                e.temporales.remove(&id);
                "Perfil retirado. Las credenciales del sistema se administran por separado."
            }
        };
        Ok(e.estado(c, repo, msg))
    }
}

impl Drop for EnCurso {
    fn drop(&mut self) {
        if let Ok(mut ultima) = self.ultima.lock() {
            *ultima = Some(
                json!({"operacion":self.operacion,"id":self.id,"perfil":self.perfil.nombre,
               "modelo":self.perfil.modelo,"uso":self.control.metricas()}),
            );
        }
    }
}
impl EnCurso {
    pub fn invocar(&self, p: super::Peticion<'_>) -> Result<String, Error> {
        if self.operacion != p.operacion {
            return Err(entrada("El encargo no corresponde a esta operación."));
        }
        let copia = if p.operacion == Operacion::Preparar && self.perfil.tipo != Tipo::Codex {
            Some(super::contexto::captura_preparacion(p.carpeta)?)
        } else {
            None
        };
        let p = super::Peticion {
            carpeta: copia.as_ref().map_or(p.carpeta, |d| d.path()),
            ..p
        };
        match self.perfil.tipo {
            Tipo::Api => super::chat::invocar(self, &p),
            Tipo::Ollama => super::ollama::invocar(self, &p),
            Tipo::Claude | Tipo::Gemini => super::terminal::invocar(self, &p),
            Tipo::Codex => {
                // El perfil integrado siempre ha podido terminar mapas de
                // muchos lotes. Contar sus llamadas sin cortarlo a los ocho.
                let limite = if self.perfil.id == "codex" && self.operacion == Operacion::Mapear {
                    u32::MAX
                } else {
                    self.perfil.max_llamadas
                };
                self.control.reservar(limite)?;
                super::resolver(&super::Codex(&self.perfil.modelo), &p, &self.control)
            }
        }
    }
}
