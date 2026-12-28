// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una URL de bucle local identifica el servidor, no el lugar de inferencia.
use super::{
    Control, Peticion,
    chat::Conversacion,
    perfiles::{EnCurso, Perfil},
    red,
};
use crate::{ejecuciones::entrada, registro::Error};
use serde_json::{Value, json};

struct Modelo {
    contexto: u32,
    herramientas: bool,
    piensa: bool,
    declarado: bool,
}
impl Modelo {
    fn leer(p: &Perfil, v: &Value) -> Result<Self, Error> {
        let nombre = p.modelo.to_ascii_lowercase();
        if nombre.ends_with(":cloud")
            || nombre.contains("-cloud")
            || ["remote_model", "remote_host"]
                .iter()
                .any(|k| v[k].as_str().is_some_and(|s| !s.is_empty()))
        {
            return Err(entrada(
                "Ollama identifica un modelo remoto. Elige uno descargado en este equipo.",
            ));
        }
        let limites = v["model_info"].as_object().and_then(|m| {
            m.iter()
                .filter(|(k, _)| k.ends_with(".context_length"))
                .filter_map(|(_, v)| v.as_u64())
                .min()
        });
        let contexto = limites
            .unwrap_or(u64::from(p.contexto))
            .min(u64::from(p.contexto)) as u32;
        if contexto < 2048 || contexto <= p.max_salida {
            return Err(entrada(
                "El contexto anunciado no admite esa salida. Reduce la salida o elige otro modelo.",
            ));
        }
        let funciones = v["capabilities"].as_array();
        let tiene = |s: &str| funciones.is_some_and(|l| l.iter().any(|v| v == s));
        if funciones.is_some() && !tiene("completion") {
            return Err(entrada("El modelo no anuncia generación de texto."));
        }
        if !v.is_object() || v.get("error").is_some() || funciones.is_none() && limites.is_none() {
            return Err(entrada(
                "No se pudieron comprobar las capacidades del modelo local.",
            ));
        }
        Ok(Self {
            contexto,
            herramientas: tiene("tools"),
            piensa: tiene("thinking"),
            declarado: limites.is_some(),
        })
    }
}

async fn identificar(cliente: &reqwest::Client, p: &Perfil, c: &Control) -> Result<Modelo, Error> {
    let raiz = p
        .destino
        .strip_suffix("/api/chat")
        .ok_or_else(|| entrada("Dirección de Ollama incompleta."))?;
    let solicitud = cliente
        .post(format!("{raiz}/api/show"))
        .json(&json!({"model":p.modelo}));
    let bytes=red::enviar(solicitud,c).await.map_err(|e|match e{
        Error::Entrada(msg) if msg.contains("No se encuentra")=>entrada(&format!("El modelo no está disponible en este servidor. Para descargarlo en tu terminal usa ollama pull {}.",p.modelo)),
        otro=>otro
    })?;
    Modelo::leer(p, &red::valor(&bytes)?)
}

pub(super) fn comprobar(p: &Perfil) -> Result<String, Error> {
    let c = Control::default();
    red::ejecutar(&c, async {
        let cliente = red::cliente(p).await?;
        let m = identificar(&cliente, p, &c).await?;
        Ok(format!(
            "{} · {} tokens de contexto {}. {}. El servidor responde en este equipo. Su dirección local por sí sola no acredita que trabaje sin red.",
            p.modelo,
            m.contexto,
            if m.declarado {
                "efectivo"
            } else {
                "configurado, sin límite anunciado"
            },
            if m.herramientas {
                "Anuncia herramientas"
            } else {
                "Lectura mediante JSON"
            }
        ))
    })
}

/// Las gramáticas locales pueden fijar los campos del lote que el motor
/// ya conoce. El agente decide la interpretación y debe aportar las citas.
/// Cuando faltan fuentes tiene que poder pedir lecturas en vez de mapear a ciegas.
fn formato_lote(lote: &Value) -> Option<Value> {
    let texto = json!({"type":"string"});
    let lista = json!({"type":"array","items":texto});
    let campos = match lote["fase"].as_str()? {
        "fuentes"
            if lote["fichas_previas"]
                .as_object()
                .is_none_or(|o| o.is_empty()) =>
        {
            let rutas = lote["archivos"].as_array()?;
            let cobertura = rutas
                .iter()
                .filter_map(Value::as_str)
                .map(|r| (r, &texto))
                .collect::<std::collections::BTreeMap<_, _>>();
            let fuente = json!({"type":"object","properties":{"ruta":texto,"simbolo":texto,"linea":{"type":"integer"},"rol":texto},
                "required":["ruta","simbolo","linea","rol"],"additionalProperties":false});
            let ficha = json!({"type":"object","properties":{"id":texto,"nombre":texto,"entrada":texto,"resultado":texto,
                "decisiones":lista,"subacciones":lista,"fuentes":{"type":"array","items":fuente},"certeza":{"enum":["observado","inferido"]},
                "controles":lista,"proposito":texto,"motivo":texto},
                "required":["id","nombre","entrada","resultado","decisiones","subacciones","fuentes","certeza"],"additionalProperties":false});
            let grupo = json!({"type":"object","properties":{"id":texto,"nombre":texto,"proposito":texto,"acciones":lista},
                "required":["id","nombre","proposito","acciones"],"additionalProperties":false});
            return Some(json!({"type":"object","properties":{
                "acciones":{"type":"object","additionalProperties":ficha},
                "raices":lista,"responsabilidades":{"type":"array","items":grupo},
                "cobertura":{"type":"object","properties":cobertura,"required":rutas,"additionalProperties":false},
                "pendientes":lista,"relaciones":{"type":"array","items":{"type":"object"}}},
                "required":["acciones","raices","responsabilidades","cobertura"],"additionalProperties":false}));
        }
        "profundidad" => {
            let id = lote["accion_pendiente"].as_str()?;
            let revision = json!({"type":"object","properties":{"tipo":{"enum":["lineal","documental","recorrido"]},"actor":texto,
                "condiciones":{"type":"object","additionalProperties":texto},"propiedades":lista,"disparadores":lista,"limites":{"type":"array","items":{"type":"object"}}},
                "required":["tipo","actor"],"additionalProperties":false});
            let ficha = json!({"type":"object","properties":{"profundidad":revision,"flujo":{"type":"object"},"decisiones":lista,
                "entrada":texto,"resultado":texto,"fuentes":{"type":"array","items":{"type":"object"}},"textos":{"type":"object"}},
                "required":["profundidad"],"additionalProperties":false});
            json!({"acciones":{"type":"object","properties":{(id):ficha},"required":[id],"additionalProperties":false},
                "cobertura":{"type":"object","properties":{},"additionalProperties":false}})
        }
        _ => return None,
    };
    Some(
        json!({"type":"object","properties":campos,"required":["acciones","cobertura"],"additionalProperties":false}),
    )
}

pub(super) fn invocar(s: &EnCurso, p: &Peticion<'_>) -> Result<String, Error> {
    let c = &s.control;
    red::ejecutar(c, async {
        let cfg = &s.perfil;
        let cliente = red::cliente(cfg).await?;
        let modelo = identificar(&cliente, cfg, c).await?;
        let mut dialogo = Conversacion::nueva(s, p, modelo.contexto, cfg.max_salida)?;
        loop {
            c.comprobar()?;
            dialogo.validar()?;
            let mut cuerpo = json!({
                "model":cfg.modelo,
                "messages":dialogo.mensajes,
                "stream":false,"keep_alive":"3m",
                "options":{"num_ctx":modelo.contexto,"num_predict":cfg.max_salida,"temperature":0}
            });
            if modelo.piensa {
                cuerpo["think"] = json!(false)
            }
            let tools = modelo.herramientas && cfg.herramientas && !dialogo.fuentes.is_empty();
            if tools {
                cuerpo["tools"] = json!([super::chat::lectura()]);
            } else {
                cuerpo["format"] = if dialogo.fuentes_completas {
                    p.lote
                        .and_then(formato_lote)
                        .or_else(|| dialogo.esquema.clone())
                } else {
                    None
                }
                .unwrap_or(json!("json"));
            }
            c.reservar(cfg.max_llamadas)?;
            let v = red::valor(&red::enviar(cliente.post(&cfg.destino).json(&cuerpo), c).await?)?;
            c.uso(&json!({"prompt_tokens":v["prompt_eval_count"],"completion_tokens":v["eval_count"]}));
            if v["done"] != true
                || v["error"].is_string()
                || v["done_reason"].as_str().is_some_and(|r| r != "stop")
            {
                return Err(entrada(
                    "Ollama dejó una respuesta parcial. Revisa el contexto y el límite de salida antes de retomar.",
                ));
            }
            if v["model"]
                .as_str()
                .is_some_and(|r| r != cfg.modelo && r != format!("{}:latest", cfg.modelo))
            {
                return Err(entrada(
                    "Ollama respondió con otro modelo. Revisa el perfil.",
                ));
            }
            if !tools
                && v["message"]["tool_calls"]
                    .as_array()
                    .is_some_and(|a| !a.is_empty())
            {
                return Err(entrada(
                    "El modelo pidió una herramienta no habilitada para esta operación.",
                ));
            }
            let mut mensaje = v["message"].clone();
            // Algunos modelos locales separan un prefijo de razonamiento. Solo
            // se considera la salida final después del cierre completo.
            if let Some(t) = mensaje["content"]
                .as_str()
                .and_then(|s| s.trim_start().strip_prefix("<think>"))
                .and_then(|s| s.split_once("</think>"))
            {
                mensaje["content"] = json!(t.1.trim());
            }
            if let Some(salida) = dialogo.resolver(mensaje)? {
                c.comprobar()?;
                return Ok(salida);
            }
        }
    })
}
