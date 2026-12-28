// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Orientación del chat. Una referencia identifica lo que se presentó, nunca concede permiso.
use super::*;
use crate::contratos::Contrato;

#[derive(Clone, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct Referencia {
    pub contrato_id: String,
    pub revision: u32,
    pub huella: String,
}

fn huella(t: &Taller, v: &Vista, c: &Contrato) -> Option<String> {
    let origen = v.origen.as_ref()?;
    let ultima = c.revisiones.last()?;
    if v.seleccionados.len() > 1 || !ultima.origenes.iter().any(|o| o.mismo_elemento(origen)) {
        return None;
    }
    let repo = t.destino(v).ok()?;
    let rama = registro::rama(&repo).ok()?;
    let lectura = c.lectura(ultima.numero).ok()?;
    let datos = serde_json::to_vec(&(
        &v.sesion,
        &v.documento.id,
        &v.nombre,
        repo,
        rama,
        &origen.nivel,
        &origen.tipo,
        &origen.elemento,
        lectura.sha256,
    ))
    .ok()?;
    Some(crate::procedencia::sha(&datos))
}

pub(super) fn referencia(t: &Taller, v: &Vista, c: &Contrato) -> Option<Referencia> {
    Some(Referencia {
        contrato_id: c.id.clone(),
        revision: c.revisiones.last()?.numero,
        huella: huella(t, v, c)?,
    })
}

impl Referencia {
    pub(super) fn coincide(&self, t: &Taller, v: &Vista, c: &Contrato) -> bool {
        c.id == self.contrato_id
            && c.revisiones
                .last()
                .is_some_and(|r| r.numero == self.revision)
            && huella(t, v, c).as_ref() == Some(&self.huella)
    }
}

pub(super) fn capturar(
    t: &Taller,
    v: &Vista,
    origen: &crate::contratos::Origen,
) -> Result<(String, Option<preparacion::Lectura>), Error> {
    let repo = t.destino(v)?;
    let lectura = preparacion::Lectura::capturar(&repo, origen)?;
    let observado = lectura.as_ref().map_or(origen, |l| &l.observada);
    let datos = serde_json::to_vec(&(
        &v.sesion,
        &v.documento.id,
        &repo,
        registro::rama(&repo)?,
        observado,
    ))
    .map_err(|e| Error::Archivo(e.to_string()))?;
    Ok((crate::procedencia::sha(&datos), lectura))
}

fn pausa(idioma: Idioma, paso: &str, razon: &str) -> Value {
    json!({"paso":paso,"instruccion":idioma.mensaje(razon),"autoriza_ejecucion":false})
}

pub(super) fn guiar(
    t: &Taller,
    a: &Activa,
    q: &AlcanceContexto,
    cap: &Value,
    ctx: &Value,
) -> Result<Value, Error> {
    let v = &a.vista;
    let acceso = cap["permiso"].as_str();
    if a.entrega.is_some() {
        return Ok(pausa(
            v.idioma,
            "confirmar_recepcion",
            "Hay una entrega en curso. Relee contexto antes de continuar.",
        ));
    }
    let Some(origen) = v.origen.as_ref().filter(|_| v.seleccionados.len() <= 1) else {
        return Ok(pausa(
            v.idioma,
            "seleccionar",
            "Pide que seleccionen un solo paso o una flecha en la pizarra.",
        ));
    };
    let Some(rama) = ctx["rama_destino"].as_str() else {
        return Ok(contratos::control(v.idioma, "vincular_repositorio"));
    };
    if let Some(r) = &q.retomar {
        let Some(c) = v.documento.contratos.iter().find(|c| r.coincide(t, v, c)) else {
            return Ok(pausa(
                v.idioma,
                "revisar_referencia",
                "Cambió la selección, la sesión, la copia, la rama o el acuerdo. Revisa con la persona qué versión quiere.",
            ));
        };
        if c.revisiones.last().is_some_and(|rev| rev.rechazada) {
            return Ok(contratos::control(v.idioma, "rechazada"));
        }
        if c.vigente() != Some(r.revision) {
            return Ok(contratos::esperar(v.idioma, &c.lectura(r.revision)?));
        }
        if acceso != Some("trabajar") {
            return Ok(pausa(
                v.idioma,
                "pedir_acceso",
                "Pide acceso a trabajar en MCP local.",
            ));
        }
        return Ok(
            json!({"paso":"consultar_ejecucion","autoriza_ejecucion":false,
          "instruccion":v.idioma.mensaje("Consulta primero. Si ya hay recibo, explica qué pasó y qué quedó pendiente sin reintentar. Una lectura del código no es una prueba. Sólo ante petición de ejecutar inicia o recupera este intento. Usa su encargo y entrega por entregar_parche."),
          "argumentos":{"documento_id":v.documento.id,"sesion":v.sesion,"contrato_id":c.id,"revision":r.revision,"rama":rama,"retomar":r}}),
        );
    }
    if !matches!(acceso, Some("dibujar" | "trabajar")) {
        return Ok(pausa(
            v.idioma,
            "pedir_acceso",
            "Pide acceso a dibujar en MCP local.",
        ));
    }
    let texto = q.peticion.as_deref().unwrap_or_default().trim();
    if texto.is_empty() || texto.len() > 8192 {
        return Err(Error::Entrada(
            "Describe el cambio en una petición breve.".into(),
        ));
    }
    let (captura, _) = capturar(t, v, origen)?;
    if t.rama_destino(v).as_deref() != Some(rama) {
        return Ok(pausa(
            v.idioma,
            "revisar_referencia",
            "La rama cambió. Comprueba el destino antes de proponer.",
        ));
    }
    Ok(
        json!({"paso":"preparar_borrador","autoriza_ejecucion":false,"elemento":origen.elemento,
        "instruccion":v.idioma.mensaje("Si la persona sólo pide reparar y no dijo qué espera, pregunta qué ve y qué esperaba. No inventes el texto de salida. Antes de proponer un cambio del mapa, consulta localizar_cambio con documento_id, version y consulta. Contrasta las fuentes, las pruebas disponibles y los consumidores. Incluye las pruebas pertinentes en impacto como comprobar y en contenido.procedimientos por criterio cuando conozcas el programa y sus argumentos. No las ejecutes. Señala lo que quedará pendiente. Marca modificar sólo donde corresponda. Revisar no permite escribir. Esta plantilla crea un contrato nuevo. Para corregir uno existente usa su ID y contenido, sin captura_chat. Envía proponer_contrato y espera."),
        "argumentos":{"documento_id":v.documento.id,"sesion":v.sesion,"version":v.version,"captura_chat":captura,"operacion":Uuid::new_v4().to_string(),
        "contenido":{"cambio":texto,"fase":v.idioma.mensaje("Cambio en la pizarra"),"etapa":origen.nombre,"conservar":"","criterios":[],"impacto":ctx["impacto_sugerido"]}}}),
    )
}
