// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Sin pizarra el propio conector sirve la última versión guardada.
//! No hay un segundo dueño de las ejecuciones ni procesos que arrancar al iniciar sesión.
use super::*;
use accesos::Permiso;

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone)]
pub(super) struct Reserva {
    pub archivo: String,
    documento: String,
    rama: String,
    huella: String,
}

impl Reserva {
    pub fn fijar(t: &Taller, v: &Vista) -> Result<Self, Error> {
        let raiz = t.puerta.raiz().ok_or_else(conflicto)?;
        if t.repo != raiz {
            return Err(entrada("Registra primero la pizarra en el proyecto."));
        }
        let reserva = Self {
            archivo: v.nombre.clone(),
            documento: v.documento.id.clone(),
            rama: v.rama.clone(),
            huella: huella(t, v),
        };
        reserva.leer(raiz)?;
        Ok(reserva)
    }
    fn comprobar_rama(&self, raiz: &Path) -> Result<(), Error> {
        let rama = registro::rama(raiz)?;
        if rama != self.rama {
            return Err(Error::Conflicto(format!(
                "El dibujo guardado pertenece a la rama {}. Ahora estás en {rama}. Vuelve a la rama original o abre la pizarra para revisar la copia.",
                self.rama
            )));
        }
        Ok(())
    }
    fn leer(&self, raiz: &Path) -> Result<(documentos::Documento, String), Error> {
        self.comprobar_rama(raiz)?;
        let (d, base) = documentos::guardado(raiz, &self.archivo)?;
        if d.id != self.documento {
            return Err(entrada(
                "La pizarra fue reemplazada. Vuelve a abrirla y comprueba su identidad.",
            ));
        }
        self.comprobar_rama(raiz)?;
        Ok((d, base))
    }
}

const VOLVER: &str =
    "Abre la pizarra para dibujar, aprobar o ejecutar. Sólo puedes consultar la versión guardada.";
const NOMBRES: [&str; 3] = ["contexto", "buscar_en_mapa", "revisar_contrato"];
fn control(a: &Value, idioma: Idioma) -> Value {
    if a["evento"] == "mensaje" {
        return json!({"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":idioma.mensaje("Filum está en modo permanente. Consulta la versión guardada por el MCP filum_proyecto. Si el usuario quiere aprobar o ejecutar, pide abrir Filum. No edites por fuera.")}});
    }
    let herramienta = a["herramienta"].as_str().unwrap_or_default();
    if matches!(herramienta, "tool_search" | "request_user_input")
        || herramienta
            .strip_prefix("mcp__filum_proyecto__")
            .is_some_and(|n| n == "capacidades" || NOMBRES.contains(&n))
    {
        return json!({});
    }
    json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":idioma.mensaje(VOLVER)}})
}

pub(super) fn consultar(
    c: &Copia,
    cliente: &str,
    hilo: &str,
    params: &Value,
) -> Result<Value, Error> {
    let idioma = Idioma::local();
    let _turno = c.bloquear()?;
    let p = c.leer()?.ok_or_else(conflicto)?;
    let alta = p.clientes.get(cliente).ok_or_else(conflicto)?;
    let r = alta.reserva.as_ref().ok_or_else(conflicto)?;
    let eleccion = p
        .vinculos
        .get(&format!("{cliente}:{hilo}"))
        .cloned()
        .unwrap_or_default();
    let o = Origen {
        id: c.id.clone(),
        cliente: cliente.to_string(),
        hilo: hilo.to_owned(),
        alta: alta.clone(),
        eleccion,
    };
    let op = params["name"].as_str().ok_or_else(conflicto)?;
    let a = &params["arguments"];
    if o.excluida() && op == "turno_filum" {
        return Ok(json!({}));
    }
    if o.destino().is_some_and(|d| d != r.huella) {
        return Err(entrada(
            "Vuelve a abrir la pizarra elegida en esta conversación.",
        ));
    }
    let permiso = o
        .permiso()
        .ok_or_else(|| entrada("Abre Filum para renovar el permiso de este chat."))?;
    if op == "turno_filum" {
        return Ok(control(a, idioma));
    }
    if op == "capacidades" {
        return Ok(
            json!({"modo":"permanente","duracion":alta.duracion,"archivo":r.archivo,"permiso":"explorar","herramientas":NOMBRES.iter().filter(|&n|*n!="revisar_contrato"|| permiso>=Permiso::Dibujar).collect::<Vec<_>>(),"idioma":idioma,"siguiente":idioma.mensaje(VOLVER)}),
        );
    }
    if !NOMBRES.contains(&op) {
        return Err(entrada(VOLVER));
    }
    let (d, version) = r.leer(&c.raiz)?;
    let sesion = sha(format!("{}:{}:{}", alta.revision, hilo, version).as_bytes());
    if op != "contexto" && (a["documento_id"] != d.id || a["version"] != version) {
        return Err(entrada(
            "Cambió la pizarra guardada. Vuelve a leer contexto.",
        ));
    }
    if op == "revisar_contrato" {
        if a["sesion"] != sesion || permiso < Permiso::Dibujar || a["solicitar_aprobacion"] == true
        {
            return Err(entrada(VOLVER));
        }
        let contrato = d
            .contratos
            .iter()
            .find(|v| a["contrato_id"] == v.id)
            .ok_or_else(|| entrada("No existe ese contrato en la pizarra guardada."))?;
        let revision = a["revision"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or_else(conflicto)?;
        let mut lectura = json!(contrato.lectura(revision)?);
        lectura["siguiente"] = idioma.mensaje(VOLVER).into();
        if let Some(Value::Array(faltan)) = lectura.get_mut("faltan") {
            for dato in faltan {
                if let Value::String(texto) = dato {
                    *texto = idioma.diagnostico(texto);
                }
            }
        }
        lectura["vigente"] = json!(contrato.vigente());
        return Ok(lectura);
    }
    if op == "buscar_en_mapa" {
        let texto = a["consulta"].as_str().unwrap_or_default().to_lowercase();
        let encontrados = d
            .mapa
            .iter()
            .flat_map(|m| m.acciones.values())
            .filter(|f| {
                f.nombre.to_lowercase().contains(&texto)
                    || f.id == texto
                    || f.controles
                        .iter()
                        .any(|c| c.to_lowercase().contains(&texto))
            })
            .take(16)
            .map(|f| json!({"id":f.id,"nombre":f.nombre,"resumen":f.resumen}))
            .collect::<Vec<_>>();
        return Ok(
            json!({"coincidencias":encontrados,"idioma":idioma,"siguiente":idioma.mensaje("Abre Filum para señalar un paso.")}),
        );
    }
    let mut res = json!({"archivo":r.archivo,"rama":r.rama,"modo":"permanente","documento_id":d.id,"version":version,"sesion":sesion,"seleccion":null,"estado":"guardado · sin pizarra abierta","estado_visible":idioma.texto("guardado · sin pizarra abierta","saved · board closed"),"instruccion_idioma":idioma.instruccion(),"idioma":idioma,"siguiente":idioma.mensaje(VOLVER),
    "contratos":d.contratos.iter().map(|v|json!({"id":v.id,"vigente":v.vigente(),"ultima":v.revisiones.last().map(|r|r.numero)})).collect::<Vec<_>>()});
    if a["alcance"] != "orientacion" {
        res["documento"] = json!(d);
    }
    Ok(res)
}
