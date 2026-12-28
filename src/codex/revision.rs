use super::*;
use crate::contratos::Lectura;
use rmcp::{
    RoleServer,
    model::{
        CallToolResponse, CallToolResult, ContentBlock, ElicitRequest, ElicitRequestParams,
        ElicitationAction, InputRequest, InputRequests, InputRequiredResult, InputResponses,
        ProtocolVersion,
    },
    service::RequestContext,
};

#[derive(Clone, Deserialize, PartialEq, schemars::JsonSchema)]
pub(super) struct Solicitud {
    documento_id: String,
    sesion: String,
    version: String,
    contrato_id: String,
    revision: u32,
    #[serde(default)]
    solicitar_aprobacion: bool,
}

pub(super) struct Confirmacion {
    cliente: String,
    token: String,
    solicitud: Solicitud,
    sha256: String,
}

fn vista<'a>(
    t: &Taller,
    estado: &'a mut Option<Activa>,
    q: &Solicitud,
) -> Result<&'a mut Activa, Error> {
    let a = estado_compartido(t, estado)?;
    if a.vista.documento.id != q.documento_id
        || a.vista.sesion != q.sesion
        || a.vista.version != q.version
        || a.entrega.is_some()
    {
        return Err(Error::Conflicto(
            "La vista o el borrador cambió. Revisa el contenido actual.".into(),
        ));
    }
    Ok(a)
}

fn leer(t: &Taller, q: &Solicitud) -> Result<Lectura, Error> {
    let mut estado = t.estado()?;
    let a = vista(t, &mut estado, q)?;
    let contrato = a
        .vista
        .documento
        .contratos
        .iter()
        .find(|c| c.id == q.contrato_id)
        .ok_or_else(|| Error::Entrada("El contrato ya no está en este documento.".into()))?;
    let mut lectura = contrato.lectura(q.revision)?;
    let revision = contrato
        .revisiones
        .iter()
        .find(|r| r.numero == q.revision && r.sello.is_none())
        .cloned();
    let destino = revision.as_ref().and_then(|_| t.destino(&a.vista).ok());
    let idioma = a.vista.idioma;
    drop(estado);
    if let Some(r) = revision {
        if let Some(motivo) = crate::agentes::contexto::impedimento(&r) {
            lectura.faltan.push(motivo);
        } else if let Some(repo) = destino {
            match crate::ejecuciones::comprobar_destino(&repo, &r) {
                Err(error) => lectura.faltan.push(error.mensaje()),
                Ok(()) => lectura.dependencias = crate::inventario::sugerir(&repo, &r, idioma),
            }
        }
    }
    Ok(lectura)
}

fn aprobar(
    t: &Taller,
    q: &Solicitud,
    sha256: &str,
    rama_pruebas: Option<&str>,
    ejemplos_revisados: Option<&str>,
) -> Result<Value, Error> {
    // El filtro de archivos usa el adaptador externo. Al volver a tomar el
    // bloqueo cotejamos la misma revisión, incluido todo el alcance.
    let previa = leer(t, q)?;
    if !previa.aprobada && !previa.faltan.is_empty() {
        return Err(Error::Entrada(previa.faltan.join(" ")));
    }
    let mut estado = t.estado()?;
    let a = vista(t, &mut estado, q)?;
    let mut contrato = a
        .vista
        .documento
        .contratos
        .iter()
        .find(|c| c.id == q.contrato_id)
        .ok_or_else(|| Error::Entrada("Ya no existe ese contrato.".into()))?
        .clone();
    let lectura = contrato.lectura(q.revision)?;
    if lectura.sha256 != sha256 || lectura.sha256 != previa.sha256 {
        return Err(Error::Conflicto(
            "El texto cambió desde que lo revisaste. Abre la revisión actual.".into(),
        ));
    }
    if lectura.aprobada {
        return Ok(json!({"estado":"ya_aprobada", "revision":lectura.numero, "sha256":sha256}));
    }
    if lectura.requiere_ejemplos && ejemplos_revisados != Some(sha256) {
        return Err(Error::Entrada(
            "Confirma los ejemplos de esta revisión antes de aprobar.".into(),
        ));
    }
    if !lectura.faltan.is_empty() {
        return Err(Error::Entrada(lectura.faltan.join(" ")));
    }
    let r = contrato
        .revisiones
        .last_mut()
        .filter(|r| r.numero == q.revision)
        .ok_or_else(|| Error::Conflicto("Hay otra revisión más reciente.".into()))?;
    // La decisión local se ata al contenido leído. Ningún agente puede ver
    // un acuerdo ejecutable a mitad de preparar las pruebas de esta copia.
    if let Some(rama) = rama_pruebas {
        let repo = t.destino(&a.vista)?;
        registro::confirmar_rama(&repo, rama)?;
        let pruebas = &r.contenido.procedimientos;
        if pruebas.is_empty() {
            return Err(Error::Entrada(
                "Esta revisión no propone pruebas locales.".into(),
            ));
        }
        crate::ejecuciones::verificacion::configurar(
            &repo,
            sha256,
            r.contenido.criterios.len(),
            pruebas,
        )?;
    }
    r.sello = Some(sha256.to_owned());
    let operacion = Uuid::new_v4().to_string();
    contrato.operaciones.insert(operacion.clone(), q.revision);
    a.entrega = Some(Entrega::Contrato {
        version_base: q.version.clone(),
        operacion,
        contrato,
    });
    Ok(json!({"estado":"aprobacion_en_entrega","revision":q.revision,"sha256":sha256}))
}

pub(super) async fn leer_http(
    State(t): State<Taller>,
    Json(q): Json<Solicitud>,
) -> Result<Json<Lectura>, Error> {
    leer(&t, &q).map(Json)
}

#[derive(Deserialize)]
pub(super) struct Aprobacion {
    #[serde(flatten)]
    solicitud: Solicitud,
    sha256: String,
    // Sólo en la vista local. No forma parte de Solicitud ni de los diálogos MCP.
    autorizar_pruebas_en: Option<String>,
    ejemplos_revisados: Option<String>,
}
pub(super) async fn aprobar_http(
    State(t): State<Taller>,
    Json(a): Json<Aprobacion>,
) -> Result<Json<Value>, Error> {
    aprobar(
        &t,
        &a.solicitud,
        &a.sha256,
        a.autorizar_pruebas_en.as_deref(),
        a.ejemplos_revisados.as_deref(),
    )
    .map(Json)
}

fn resultado(v: Value) -> CallToolResponse {
    CallToolResult::success(vec![ContentBlock::text(v.to_string())]).into()
}

fn mostrar(t: &Taller, q: &Solicitud, lectura: Lectura) -> Result<CallToolResponse, ErrorData> {
    let mut estado = t.estado().map_err(error_mcp)?;
    let a = vista(t, &mut estado, q).map_err(error_mcp)?;
    let control = contratos::esperar(a.vista.idioma, &lectura);
    let dependencias = lectura.dependencias.clone();
    a.entrega = Some(Entrega::Revisar {
        version_base: q.version.clone(),
        operacion: Uuid::new_v4().to_string(),
        revisar: lectura,
    });
    Ok(resultado(
        json!({"estado":"revision_en_el_pizarron","revision":q.revision,"control":control,"dependencias":dependencias}),
    ))
}

pub(super) async fn interactiva(
    t: &Taller,
    q: Solicitud,
    ctx: RequestContext<RoleServer>,
    token: Option<String>,
    respuestas: Option<InputResponses>,
) -> Result<CallToolResponse, ErrorData> {
    let lectura = leer(t, &q).map_err(error_mcp)?;
    let idioma = {
        let mut estado = t.estado().map_err(error_mcp)?;
        vista(t, &mut estado, &q).map_err(error_mcp)?.vista.idioma
    };
    let dialogo = t.llamada.as_ref().filter(|c| c.dialogos);
    if let Some(token) = token {
        let confirmacion = {
            let mut estado = t.estado().map_err(error_mcp)?;
            let a = vista(t, &mut estado, &q).map_err(error_mcp)?;
            if !a.confirmacion.as_ref().is_some_and(|c| {
                dialogo.is_some_and(|d| d.id == c.cliente)
                    && c.token == token
                    && c.solicitud == q
                    && c.sha256 == lectura.sha256
            }) {
                return Err(ErrorData::invalid_params(
                    "Esta confirmación ya no corresponde a la revisión.",
                    None,
                ));
            }
            a.confirmacion.take()
        };
        let aceptada = respuestas
            .as_ref()
            .and_then(|r| r.get("decision"))
            .is_some_and(|v| v["action"] == "accept" && v["content"]["aprobar"] == true);
        if aceptada && let Some(c) = confirmacion {
            return aprobar(t, &q, &c.sha256, None, None)
                .map(resultado)
                .map_err(error_mcp);
        }
        return Ok(resultado(json!({"estado":"borrador_conservado"})));
    }
    if !q.solicitar_aprobacion || lectura.aprobada || !lectura.faltan.is_empty() {
        let mut detalle = json!(lectura);
        detalle["faltan"] = json!(
            lectura
                .faltan
                .iter()
                .map(|s| idioma.diagnostico(s))
                .collect::<Vec<_>>()
        );
        detalle["control"] = if lectura.aprobada {
            contratos::control(idioma, "consultar_contexto")
        } else {
            contratos::esperar(idioma, &lectura)
        };
        return Ok(resultado(detalle));
    }
    if dialogo.is_none() || lectura.requiere_ejemplos {
        return mostrar(t, &q, lectura);
    }
    let formulario = ctx
        .client_capabilities()
        .and_then(|c| c.elicitation)
        .is_some_and(|e| e.form.is_some() || e.url.is_none());
    if !formulario {
        return mostrar(t, &q, lectura);
    }
    let esquema = serde_json::from_value(json!({"type":"object","properties":{"aprobar":{"type":"boolean","title":idioma.mensaje("Aprobar esta revisión para implementar")}},"required":["aprobar"]}))
        .map_err(|e| ErrorData::internal_error(e.to_string(),None))?;
    let aviso = lectura.dependencias.as_ref().map(|d| {
        if d.pistas.is_empty() {
            return idioma.texto("No se pudo comprobar todo el contexto.", "Some context could not be checked.").to_owned();
        }
        format!("{}\n{}\n{}",d.aviso,serde_json::json!(d.pistas),idioma.texto(
          "Si hace falta una de estas fuentes, rechaza esta solicitud y añádela como lectura antes de aprobar.",
          "If you need any of these files, decline this request and add read access before approving."
        ))
    }).unwrap_or_default();
    let pregunta = ElicitRequestParams::FormElicitationParams {
        meta: None,
        message: if idioma == Idioma::En {
            format!(
                "Review r{} and decide whether to approve implementation.\n{}\n{}\nSHA-256 {}",
                q.revision, aviso, lectura.texto, lectura.sha256
            )
        } else {
            format!(
                "Revisa r{} y decide si la apruebas para implementar.\n{}\n{}\nSHA-256 {}",
                q.revision, aviso, lectura.texto, lectura.sha256
            )
        },
        requested_schema: esquema,
    };
    if ctx
        .protocol_version()
        .is_some_and(|v| v >= ProtocolVersion::V_2026_07_28)
    {
        let token = Uuid::new_v4().to_string();
        let mut estado = t.estado().map_err(error_mcp)?;
        let activa = vista(t, &mut estado, &q).map_err(error_mcp)?;
        activa.confirmacion = Some(Confirmacion {
            cliente: dialogo
                .map(|d| d.id.clone())
                .ok_or_else(|| error_mcp(conflicto()))?,
            token: token.clone(),
            solicitud: q,
            sha256: lectura.sha256,
        });
        let mut solicitudes = InputRequests::new();
        solicitudes.insert(
            "decision".into(),
            InputRequest::Elicitation(ElicitRequest::new(pregunta)),
        );
        return Ok(InputRequiredResult::new(Some(solicitudes), Some(token)).into());
    }
    let decision = ctx.peer.create_elicitation(pregunta).await;
    match decision {
        Ok(d)
            if d.action == ElicitationAction::Accept
                && d.content.as_ref().is_some_and(|c| c["aprobar"] == true) =>
        {
            aprobar(t, &q, &lectura.sha256, None, None)
                .map(resultado)
                .map_err(error_mcp)
        }
        Ok(_) => Ok(resultado(json!({"estado":"borrador_conservado"}))),
        Err(_) => mostrar(t, &q, lectura),
    }
}
