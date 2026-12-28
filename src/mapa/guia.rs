// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La misma guía alimenta la consulta paginada, la completa y las
//! instrucciones por fase. Un lote ya entregado conserva sus páginas.
use super::{FORMATO, SKILL};
use crate::idioma::Idioma;
use serde_json::{Value, json};

const GUIA_EN: &str = include_str!("../../.agents/skills/filum-mapear/en.md");
const FORMATO_EN: &str = include_str!("../../.agents/skills/filum-mapear/references/batch.en.md");

pub(crate) struct Guia {
    pub idioma: Idioma,
    pub instrucciones: &'static str,
    pub formato: &'static str,
}

impl Guia {
    pub fn en(idioma: Idioma) -> Self {
        Self {
            idioma,
            instrucciones: idioma.texto(SKILL, GUIA_EN),
            formato: idioma.texto(FORMATO, FORMATO_EN),
        }
    }

    pub fn del_lote(lote: &Value) -> Self {
        Self::en(if lote["idioma"] == "en" {
            Idioma::En
        } else {
            Idioma::Es
        })
    }

    pub fn presentar(&self, lote: &mut Value) {
        lote["idioma"] = json!(self.idioma);
        lote["instruccion_idioma"] = json!(self.idioma.instruccion());
        if let Some(encargo) = lote["encargo"].as_str() {
            lote["encargo"] = json!(self.idioma.mensaje(encargo));
        }
        if lote.get("skill").is_some() {
            lote["skill"] = self.instrucciones.into();
        }
    }
}
