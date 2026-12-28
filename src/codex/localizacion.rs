// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
use super::*;
use rmcp::model::Tool;

pub(super) fn error(idioma: Idioma, mut error: ErrorData) -> ErrorData {
    if idioma == Idioma::En {
        error.message = idioma.diagnostico(&error.message).into();
    }
    error
}

impl Vista {
    pub(super) fn localizar(&self, mut contexto: Value) -> Value {
        contexto["idioma"] = json!(self.idioma);
        contexto["instruccion_idioma"] = json!(self.idioma.instruccion());
        contexto
    }
}

impl Agente {
    // El saludo puede llegar antes de que haya una pizarra. Consultar sólo
    // el idioma no es actividad y no renueva el acceso al documento.
    pub(super) fn idioma(&self) -> Idioma {
        self.taller
            .0
            .read()
            .ok()
            .and_then(|t| {
                let estado = t.as_ref()?.estado().ok()?;
                Some(estado.as_ref()?.vista.idioma)
            })
            .unwrap_or_else(Idioma::local)
    }
}

fn esquema(idioma: Idioma, campos: &mut serde_json::Map<String, Value>) {
    for (clave, valor) in campos {
        match valor {
            Value::String(texto) if clave == "description" => {
                *texto = idioma.mensaje(texto).to_owned();
            }
            Value::Object(sub) => esquema(idioma, sub),
            Value::Array(variantes) => {
                for sub in variantes.iter_mut().filter_map(Value::as_object_mut) {
                    esquema(idioma, sub);
                }
            }
            _ => {}
        }
    }
}

pub(super) fn herramientas(idioma: Idioma, mut herramientas: Vec<Tool>) -> Vec<Tool> {
    if idioma == Idioma::En {
        for herramienta in &mut herramientas {
            if let Some(texto) = &mut herramienta.description {
                *texto = idioma.mensaje(texto).to_owned().into();
            }
            esquema(idioma, Arc::make_mut(&mut herramienta.input_schema));
        }
    }
    herramientas
}
