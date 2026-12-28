// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El cliente conserva su proceso stdio aunque las pizarras se abran después.
//! Nunca repite una operación si se cortó la respuesta del servidor.
use super::*;
use reqwest::{Client, Response};
use std::{
    collections::BTreeSet,
    io::{BufRead, Read, Write},
};
const LIMITE: usize = 16 * 1024 * 1024;
const AUSENTE: &str =
    "Abre una pizarra y conecta este proyecto en Filum. No abras otra copia ni uses la pantalla.";
const INCIERTO: &str = "Se perdió la respuesta de Filum. Reconecta el proyecto y consulta el estado antes de repetir la operación. No la traslades al editor.";
type Resultado<T> = Result<T, String>;

// En Windows, incluso el rechazo de un puerto local ya cerrado puede tardar
// dos segundos. Un rechazo no equivale a una pizarra viva que dejó de responder.
const CONEXION: Duration = if cfg!(windows) {
    Duration::from_secs(3)
} else {
    Duration::from_millis(450)
};

async fn sondear_puerto(
    http: Client,
    id: String,
    puerto: u16,
) -> Result<Option<(u16, String, Value)>, reqwest::Error> {
    let nonce = Uuid::new_v4().to_string();
    let r = http
        .post(format!("http://127.0.0.1:{puerto}/api/conexion/sonda"))
        .json(&json!({"nonce":nonce,"id":id}))
        .send()
        .await?;
    if !r.status().is_success() || r.content_length().is_none_or(|n| n > 1024) {
        return Ok(None);
    }
    Ok(Some((puerto, nonce, r.json().await?)))
}

struct Enlace {
    cliente: String,
    http: Client,
    sesion: Option<(u16, Uuid, String)>,
    transporte: String,
    protegidos: std::collections::HashMap<String, String>,
    carpeta: PathBuf,
}
impl Enlace {
    fn local(cliente: String) -> Resultado<Self> {
        let http = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(CONEXION)
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|_| "No se pudo preparar el canal local.")?;
        Ok(Self {
            cliente,
            http,
            sesion: None,
            protegidos: Default::default(),
            transporte: Uuid::new_v4().to_string(),
            carpeta: std::env::current_dir().map_err(|_| AUSENTE)?,
        })
    }
    async fn descubrir(
        &self,
        c: &Copia,
        p: &perfil::Preferencias,
    ) -> Resultado<Option<(u16, Uuid)>> {
        let mut puertos = BTreeSet::new();
        let marcas = fs::read_dir(&c.dir).map_err(|_| AUSENTE)?;
        for f in marcas
            .flatten()
            .filter(|f| f.file_name().to_string_lossy().starts_with("ventana-"))
        {
            if let Ok(Some(bytes)) = perfil::archivo(&f.path())
                && let Ok(n) = serde_json::from_slice::<u16>(&bytes)
                && n > 0
            {
                puertos.insert(n);
            }
        }
        let mut confirmado = None;
        let mut sin_respuesta = false;
        // Anuncios antiguos pueden apuntar a varios procesos terminados.
        // Sólo se solapan los retos de identidad, con el mismo plazo global.
        // Esperar todos evita elegir por orden de respuesta entre dos copias.
        let mut sondas = tokio::task::JoinSet::new();
        loop {
            while sondas.len() < 8 {
                let Some(puerto) = puertos.pop_first() else {
                    break;
                };
                sondas.spawn(sondear_puerto(self.http.clone(), c.id.clone(), puerto));
            }
            let Some(sonda) = sondas.join_next().await else {
                break;
            };
            let (puerto, nonce, datos) = match sonda.map_err(|_| INCIERTO.to_owned())? {
                Ok(Some(datos)) => datos,
                Ok(None) => continue,
                Err(e) => {
                    sin_respuesta |= e.is_timeout();
                    continue;
                }
            };
            if let Some(instancia) = datos["instancia"]
                .as_str()
                .and_then(|s| Uuid::parse_str(s).ok())
                && datos["prueba"] == firma(&p.secreto, &format!("reto:{instancia}:{nonce}"))
                && confirmado.replace((puerto, instancia)).is_some()
            {
                return Err("Hay dos instancias de Filum en esta copia. Conserva una o conecta cada chat por su enlace individual.".into());
            }
        }
        if sin_respuesta && confirmado.is_none() {
            return Err(INCIERTO.to_owned());
        }
        Ok(confirmado)
    }
    async fn rpc(&self, puerto: u16, datos: &Value, prueba: &str) -> Resultado<Response> {
        let req = self
            .http
            .post(format!("http://127.0.0.1:{puerto}/mcp"))
            .header("accept", "application/json, text/event-stream")
            .header("mcp-protocol-version", "2025-11-25");
        let req = if let Some((_, _, s)) = &self.sesion {
            req.header("mcp-session-id", s)
        } else {
            req
        };
        let req = if !prueba.is_empty() {
            req.header("x-filum-origen", prueba)
        } else {
            req
        };
        req.json(datos)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|_| INCIERTO.to_owned())
    }

    async fn conectar(&mut self, puerto: u16, instancia: Uuid) -> Resultado<()> {
        if self
            .sesion
            .as_ref()
            .is_some_and(|(p, id, _)| *p == puerto && *id == instancia)
        {
            return Ok(());
        }
        self.sesion = None;
        let saludo = json!({"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":self.cliente,"version":"1"}}});
        let r = self.rpc(puerto, &saludo, "").await?;
        let id = r
            .headers()
            .get("mcp-session-id")
            .and_then(|v| v.to_str().ok())
            .ok_or(INCIERTO)?
            .to_owned();
        leer(r, &json!(0)).await?;
        self.sesion = Some((puerto, instancia, id));
        self.rpc(
            puerto,
            &json!({"jsonrpc":"2.0","method":"notifications/initialized","params":{}}),
            "",
        )
        .await?;
        Ok(())
    }

    async fn llamar(&mut self, paquete: Value) -> Resultado<Value> {
        if paquete["params"]["name"] == "turno_filum" {
            // Si el proceso de Git o la ventana se atascan, emitir una
            // denegación explícita. Nunca repetir una operación tras el corte.
            return tokio::time::timeout(PLAZO_CONTROL, self.resolver(paquete))
                .await
                .map_err(|_| INCIERTO.to_owned())?;
        }
        self.resolver(paquete).await
    }

    async fn resolver(&mut self, mut paquete: Value) -> Resultado<Value> {
        let params = &mut paquete["params"];
        let control = params["name"] == "turno_filum";
        let hilo = params["_meta"]["threadId"].as_str().map(str::to_owned);
        let mut indicado = None;
        let mut ruta = None;
        if control && let Some(a) = params["arguments"].as_object_mut() {
            indicado = a
                .remove("conversacion")
                .and_then(|v| v.as_str().map(str::to_owned));
            ruta = a
                .remove("carpeta")
                .and_then(|v| v.as_str().map(PathBuf::from));
        }
        if let (Some(x), Some(y)) = (&hilo, &indicado)
            && x != y
        {
            return Err("El turno no pertenece a esta conversación.".into());
        }
        let hilo = hilo.or(indicado).unwrap_or_else(|| self.transporte.clone());
        if hilo.trim().is_empty() || hilo.contains('$') || hilo.len() > 512 {
            return Err("Identifica el chat antes de usar Filum.".into());
        }
        let turno = params["arguments"]["turno"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let mensaje = control && params["arguments"]["evento"] == "mensaje";
        let herramienta = control && params["arguments"]["evento"] == "herramienta";
        let protegido = herramienta && self.protegidos.get(&hilo) == Some(&turno);
        if mensaje {
            self.protegidos.remove(&hilo);
        }
        let inactivo = || {
            if protegido {
                return Ok(texto(
                    &json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":Idioma::local().mensaje(INCIERTO)}}),
                ));
            }
            if control {
                Ok(texto(&json!({})))
            } else {
                Err(AUSENTE.into())
            }
        };
        let Ok(c) = Copia::del_cliente(&self.carpeta) else {
            return inactivo();
        };
        if let Some(dir) = ruta
            && Copia::del_cliente(&dir)
                .ok()
                .is_none_or(|otra| otra.id != c.id)
        {
            return inactivo();
        }
        let Some(p) = c.leer().map_err(|e| e.mensaje())? else {
            return inactivo();
        };
        if !p.clientes.contains_key(&self.cliente) {
            return inactivo();
        }
        // Una ventana puede estar comprobando Git cuando llega la sonda.
        // Todas las sondas comparten la mitad del plazo. El resto queda
        // para el control, sin repetir jamás una operación de la pizarra.
        let destino = tokio::time::timeout(PLAZO_CONTROL / 2, self.descubrir(&c, &p))
            .await
            .map_err(|_| INCIERTO.to_owned())??;
        let Some((puerto, instancia)) = destino else {
            self.sesion = None;
            if p.clientes
                .get(&self.cliente)
                .is_some_and(|a| a.modo == Modo::Permanente)
            {
                let v = permanente::consultar(&c, &self.cliente, &sha(hilo.as_bytes()), params)
                    .map_err(|e| e.mensaje())?;
                if mensaje && v.get("hookSpecificOutput").is_some() {
                    self.protegidos.insert(hilo, turno);
                }
                return Ok(texto(&v));
            }
            return inactivo();
        };
        let datos = format!("{}.{}.{}", c.id, self.cliente, sha(hilo.as_bytes()));
        let prueba = format!("{datos}.{}", firma(&p.secreto, &format!("chat:{datos}")));
        self.conectar(puerto, instancia).await?;
        let r = self.rpc(puerto, &paquete, &prueba).await?;
        let resultado = leer(r, &paquete["id"]).await?;
        if mensaje
            && resultado["content"][0]["text"]
                .as_str()
                .is_some_and(|s| s != "{}")
        {
            self.protegidos.insert(hilo, turno);
        }
        Ok(resultado)
    }
}

fn texto(v: &Value) -> Value {
    json!({"content":[{"type":"text","text":v.to_string()}]})
}
async fn leer(mut r: Response, id: &Value) -> Resultado<Value> {
    let mut b = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| INCIERTO)? {
        if b.len() + chunk.len() > LIMITE {
            return Err("Respuesta demasiado grande. Pide sólo la orientación.".into());
        }
        b.extend_from_slice(&chunk);
        while let Some(fin) = b.iter().position(|&n| n == b'\n') {
            let fila = b.drain(..=fin).collect::<Vec<_>>();
            let Some(data) = fila.strip_prefix(b"data:") else {
                continue;
            };
            let Ok(mut obj) = serde_json::from_slice::<Value>(data) else {
                continue;
            };
            if obj["id"] == *id {
                if let Some(msg) = obj["error"]["message"].as_str() {
                    return Err(msg.to_string());
                }
                return Ok(obj["result"].take());
            }
        }
    }
    Err(INCIERTO.into())
}

pub(super) async fn control(
    cliente: &str,
    cwd: &Path,
    a: Value,
    protegido: bool,
) -> Resultado<Value> {
    let mut enlace = Enlace::local(cliente.to_owned())?;
    enlace.carpeta = cwd.to_owned();
    if protegido {
        enlace.protegidos.insert(
            a["conversacion"].as_str().ok_or(AUSENTE)?.into(),
            a["turno"].as_str().ok_or(AUSENTE)?.into(),
        );
    }
    let r=enlace.llamar(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"turno_filum","arguments":a}})).await?;
    let s = r["content"][0]["text"].as_str().ok_or(INCIERTO)?;
    if r["isError"] == true {
        return Err(s.into());
    }
    serde_json::from_str(s).map_err(|_| INCIERTO.to_owned())
}

pub(super) fn herramientas(cliente: &str, idioma: Idioma) -> Value {
    let mut lista = json!(localizacion::herramientas(
        idioma,
        Agente::tool_router().list_all()
    ));
    if cliente != "codex"
        && let Some(l) = lista.as_array_mut()
    {
        l.retain(|t| t["name"] != "turno_filum");
        for t in l {
            // preToolUse puede recibir MCP:<nombre> sin el nombre del servidor.
            if cliente == "cursor"
                && let Some(op) = t["name"].as_str()
            {
                t["name"] = format!("filum_{op}").into();
            }
            t["inputSchema"]["properties"]["filum_vinculo"] = json!({"type":"string","description":idioma.mensaje("Reservado al control del cliente. No inventes este valor.")});
        }
    }
    json!({"tools":lista})
}

pub(crate) async fn stdio() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let cliente = std::env::args()
        .nth(2)
        .ok_or("Indica el cliente de Filum.")?;
    let externo = cliente != "codex";
    if externo {
        clientes::Cliente::de(&cliente).map_err(|_| AUSENTE)?;
    }
    let mut enlace = Enlace::local(cliente)?;
    let cwd = enlace.carpeta.clone();
    let mut input = std::io::stdin().lock();
    let mut out = std::io::stdout().lock();
    let mut linea = Vec::new();
    loop {
        linea.clear();
        if Read::by_ref(&mut input)
            .take((LIMITE + 1) as u64)
            .read_until(b'\n', &mut linea)?
            == 0
        {
            break;
        }
        if linea.len() > LIMITE {
            return Err("Mensaje MCP demasiado grande.".into());
        }
        let Ok(mut m) = serde_json::from_slice::<Value>(&linea) else {
            continue;
        };
        let Some(id) = m.get("id").cloned() else {
            continue;
        };
        let control = m["params"]["name"] == "turno_filum";
        let herramienta = m["params"]["arguments"]["evento"] == "herramienta";
        let result = match m["method"].as_str() {
            Some("initialize") => {
                json!({"protocolVersion":m["params"]["protocolVersion"],"capabilities":{"tools":{}},"serverInfo":{"name":"filum_proyecto","version":"1"},"instructions":Idioma::local().mensaje("Filum sólo interviene en proyectos conectados. Si la pizarra está activa usa contexto y el MCP filum_proyecto. Consulta capacidades para la guía. Para reparar lee contexto con alcance cambio, propone con proponer_contrato y espera la aprobación humana. Sigue guia_chat al retomar. Para saber qué cambió lee resultado_visible en revisar_entrega. No uses la pantalla ni edites fuera del canal. Si no está activa, conserva el trabajo habitual.")})
            }
            Some("tools/list") => herramientas(&enlace.cliente, Idioma::local()),
            Some("ping") => json!({}),
            Some("tools/call") => match async {
                if externo {
                    if enlace.cliente == "cursor" {
                        let op = m["params"]["name"]
                            .as_str()
                            .and_then(|n| n.strip_prefix("filum_"))
                            .ok_or(AUSENTE)?
                            .to_string();
                        m["params"]["name"] = op.into();
                    }
                    let (hilo, dir) =
                        eventos::consumir(&enlace.cliente, Some(&cwd), &mut m["params"])?;
                    enlace.carpeta = dir;
                    m["params"]["_meta"] = json!({"threadId":hilo});
                }
                enlace.llamar(m).await
            }
            .await
            {
                Ok(v) => v,
                Err(e) => {
                    if e == INCIERTO {
                        enlace.sesion = None;
                    }
                    let e = Idioma::local().diagnostico(&e);
                    if control && herramienta {
                        texto(
                            &json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":e}}),
                        )
                    } else if control {
                        texto(&json!({"decision":"block","reason":e}))
                    } else {
                        json!({"isError":true,"content":[{"type":"text","text":e}]})
                    }
                }
            },
            _ => {
                writeln!(
                    out,
                    "{}",
                    json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Método no disponible."}})
                )?;
                out.flush()?;
                continue;
            }
        };
        writeln!(out, "{}", json!({"jsonrpc":"2.0","id":id,"result":result}))?;
        out.flush()?;
    }
    Ok(())
}
