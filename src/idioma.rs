// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
mod diagnostico;
use crate::registro::Error;
use axum::{Json, response::Html};
pub(crate) use diagnostico::{SOLICITUD, actual};
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::PathBuf};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Preferencia {
    #[default]
    Auto,
    Es,
    En,
}

fn archivo() -> Result<PathBuf, Error> {
    Ok(crate::configuracion()?.join("idioma.json"))
}

pub fn preferencia() -> Preferencia {
    let Ok(ruta) = archivo() else {
        return Preferencia::Auto;
    };
    if !fs::symlink_metadata(&ruta).is_ok_and(|m| m.is_file() && m.len() <= 16) {
        return Preferencia::Auto;
    }
    fs::read(ruta)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

pub fn guardar(preferencia: Preferencia) -> std::io::Result<()> {
    let dir = crate::configuracion().map_err(|e| std::io::Error::other(e.mensaje()))?;
    fs::create_dir_all(&dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(&dir)?;
    serde_json::to_writer(&mut temp, &preferencia)?;
    temp.flush()?;
    temp.persist(dir.join("idioma.json"))?;
    Ok(())
}

pub(crate) async fn elegir(Json(p): Json<Preferencia>) -> Result<Json<Preferencia>, Error> {
    guardar(p)?;
    Ok(Json(p))
}

pub(crate) fn pagina(plantilla: &str) -> Html<String> {
    let valor = match preferencia() {
        Preferencia::Auto => "auto",
        Preferencia::Es => "es",
        Preferencia::En => "en",
    };
    Html(plantilla.replacen(
        "data-idioma=\"auto\"",
        &format!("data-idioma=\"{valor}\""),
        1,
    ))
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Idioma {
    // Las vistas de clientes anteriores se presentaban en español.
    #[default]
    Es,
    En,
}

impl Idioma {
    pub fn texto<'a>(self, es: &'a str, en: &'a str) -> &'a str {
        match self {
            Self::Es => es,
            Self::En => en,
        }
    }

    pub(crate) fn de_cabecera(headers: &axum::http::HeaderMap) -> Self {
        match headers.get("x-filum-idioma").and_then(|h| h.to_str().ok()) {
            Some("en") => Self::En,
            _ => Self::Es,
        }
    }

    pub fn local() -> Self {
        match preferencia() {
            Preferencia::Es => Self::Es,
            Preferencia::En => Self::En,
            Preferencia::Auto => {
                // Antes de tener una vista, un proceso de escritorio puede no
                // heredar ninguna variable de región de la terminal.
                let region = ["LC_ALL", "LC_MESSAGES", "LANG"]
                    .into_iter()
                    .filter_map(|clave| std::env::var(clave).ok())
                    .find(|v| !v.is_empty())
                    .or_else(sys_locale::get_locale)
                    .unwrap_or_default();
                match region.split(['-', '_', '.']).next() {
                    Some(idioma) if idioma.eq_ignore_ascii_case("es") => Self::Es,
                    _ => Self::En,
                }
            }
        }
    }
}

// El catálogo describe mensajes emitidos por el motor. El contenido de una
// pizarra, las pruebas y las claves de JSON nunca pasan por este diccionario.
static MENSAJES: std::sync::LazyLock<std::collections::BTreeMap<String, String>> =
    std::sync::LazyLock::new(|| {
        let mut mensajes: std::collections::BTreeMap<String, String> =
            serde_json::from_str(include_str!("idioma/mcp.json"))
                .expect("valid embedded MCP translations");
        let motor: std::collections::BTreeMap<String, String> =
            serde_json::from_str(include_str!("idioma/motor.json"))
                .expect("valid embedded engine translations");
        mensajes.extend(motor);
        mensajes
    });

impl Idioma {
    pub(crate) fn mensaje(self, original: &str) -> &str {
        match self {
            Self::Es => original,
            Self::En => MENSAJES.get(original).map_or(original, String::as_str),
        }
    }

    pub(crate) fn instruccion(self) -> &'static str {
        self.texto(
            "Redacta rótulos nuevos, explicaciones y acuerdos en español. Mantén literales, código, nombres existentes, IDs y claves de protocolo.",
            "Write new labels, explanations and agreements in English. Preserve literal quotes, code, existing names, IDs and protocol keys.",
        )
    }
}
