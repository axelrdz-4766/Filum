use super::preparacion::Lectura;
use super::*;
use crate::contratos::{Contenido, Contrato, Origen, Vinculo};
use crate::experiencia::{Impacto, Uso};

// El origen es una observación. Sólo una propuesta explícita dice qué se pretende editar.
fn orientar(v: &Vista, origen: &Origen, impacto: &mut Vec<Impacto>) {
    let mut vistas = impacto
        .iter()
        .map(|r| r.ruta.clone())
        .collect::<std::collections::BTreeSet<_>>();
    let mut agregar = |ruta: &str, uso: Uso, razon: &str| {
        let ruta = ruta.trim_start_matches("./");
        if !ruta.is_empty() && vistas.insert(ruta.to_owned()) {
            impacto.push(Impacto {
                ruta: ruta.to_owned(),
                uso,
                razon: razon.to_owned(),
            });
        }
    };
    for fuente in &origen.fuentes {
        agregar(
            &fuente.ruta,
            Uso::Revisar,
            "Fuente del comportamiento seleccionado. Contrasta su responsabilidad.",
        );
    }
    if !v.origen.as_ref().is_some_and(|o| o.mismo_elemento(origen)) {
        return;
    }
    if let Some(f) = &v.ficha {
        for fuente in f["fuentes"].as_array().into_iter().flatten() {
            if fuente["rol"] == "prueba"
                && let Some(ruta) = fuente["ruta"].as_str()
            {
                agregar(
                    ruta,
                    Uso::Comprobar,
                    "Prueba citada por la acción. Comprueba si cubre este cambio.",
                );
            }
        }
        for ruta in f["consumidores_base"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            agregar(
                ruta,
                Uso::Comprobar,
                "Consumidor conocido al mapear. Comprueba que siga funcionando.",
            );
        }
    }
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(super) struct ProponerContrato {
    pub documento_id: String,
    pub sesion: String,
    pub version: String,
    /// Identidad nueva de esta edición. Reutilízala al reintentar la misma entrega.
    pub operacion: String,
    /// Copia sin alterar la referencia a la fuente generada en guia_chat.
    pub captura_chat: Option<String>,
    /// Omitir al crear. Para corregir, utilizar el ID devuelto y el contenido completo.
    pub contrato_id: Option<String>,
    /// Incluye el elemento seleccionado como otro origen del mismo cambio.
    #[serde(default)]
    pub vincular: bool,
    /// Sustituye el origen principal por la selección actual, conservando las revisiones aprobadas.
    #[serde(default)]
    pub reubicar: bool,
    pub contenido: Contenido,
}

pub(super) fn propuestas_del_origen(v: &Vista) -> impl Iterator<Item = &Contrato> {
    v.documento.contratos.iter().filter(|c| {
        c.revisiones.iter().rev().any(|r| {
            r.origenes
                .iter()
                .any(|o| v.origen.as_ref().is_some_and(|a| o.mismo_elemento(a)))
                || v.origen.as_ref().is_some_and(|a| {
                    a.tipo == "conexion"
                        && r.contenido
                            .ubicaciones
                            .values()
                            .any(|u| u.nivel == a.nivel && u.salida.as_ref() == Some(&a.elemento))
                })
        })
    })
}

// Un acuse o una lectura nunca son instrucciones de implementación.
pub(super) fn control(idioma: Idioma, paso: &str) -> Value {
    let instruccion = match paso {
        "confirmar_recepcion" => {
            "Entrega en curso. Confirma contrato_id y revisión en contexto(alcance=cambio) antes de continuar. No reenvíes otra propuesta."
        }
        "vincular_repositorio" => {
            "Sin proyecto. Pide vincular el repositorio a esta misma pizarra y relee contexto. No uses la carpeta del chat como sustituto."
        }
        "esperar_aprobacion" => {
            "Borrador. Revisa con revisar_contrato. Detente y espera la aprobación de la persona antes de implementar."
        }
        "revisar_vigente" => {
            "Comprueba la revisión vigente. Sólo si la persona pidió ejecutar, usa consultar_ejecucion e iniciar_ejecucion en la rama confirmada. Trabaja exclusivamente con encargo y entregar_parche."
        }
        "rechazada" => "Revisión rechazada. Detente.",
        _ => {
            "Consulta contexto(alcance=cambio) y contrasta la revisión vigente antes de continuar."
        }
    };
    json!({"paso":paso,"instruccion":idioma.mensaje(instruccion),"escritura_directa":false,"autoriza_ejecucion":false})
}

// Orientar la elección sin convertir una respuesta del chat en aprobación.
pub(super) fn esperar(idioma: Idioma, lectura: &crate::contratos::Lectura) -> Value {
    let mut guia = control(idioma, "esperar_aprobacion");
    if lectura.faltan.is_empty() && idioma == Idioma::En {
        let option = if lectura.propone_pruebas {
            "“Approve with tests for chat” if available and they trust the reviewed tests"
                .to_owned()
        } else {
            format!("“Approve r{}” without automated tests", lectura.numero)
        };
        guia["instruccion"] = json!(format!(
            "Draft. Stop. Ask the person to select “Review for approval”, read the proposal and choose {option} to continue in this chat. “Approve and run” starts a separate job. Wait for them to return and check approval before acting."
        ));
    } else if lectura.faltan.is_empty() {
        let opcion = if lectura.propone_pruebas {
            "«Aprobar con pruebas para el chat» si aparece y confía en las pruebas que revisó"
                .to_owned()
        } else {
            format!("«Aprobar r{}» sin pruebas automáticas", lectura.numero)
        };
        guia["instruccion"] = json!(format!(
            "Borrador. Detente. Guía a la persona por los nombres de los botones. Si aún ve el borrador en Filum, que pulse «Revisar para aprobar». Con la revisión abierta, que lea la propuesta y elija {opcion} para seguir en este chat. «Aprobar y ejecutar» inicia otro trabajo desde Filum. Espera a que la persona vuelva al chat y comprueba la aprobación antes de actuar."
        ));
    }
    guia
}

fn acuse(idioma: Idioma, estado: &str, contrato: &Contrato, op: &str) -> Value {
    json!({"estado":estado,"contrato_id":contrato.id,"revision":contrato.operaciones[op],
        "control":control(idioma, if estado=="en_entrega" {"confirmar_recepcion"} else {"consultar_contexto"})})
}

pub(super) fn contexto_cambio(t: &Taller, a: &Activa, q: &AlcanceContexto) -> Result<Value, Error> {
    use crate::ejecuciones::rastro;
    let v = &a.vista;
    let historial = q.alcance.as_deref() == Some("historial");
    let contratos = v
        .documento
        .contratos
        .iter()
        .map(|c| (c.id.as_str(), c))
        .collect::<std::collections::HashMap<_, _>>();
    let mut filas =
        v.documento
            .ejecuciones
            .iter()
            .filter(|r| {
                if q.contrato_id.as_ref().is_some_and(|id| id != &r.contrato) {
                    return false;
                }
                historial
                    || contratos.get(r.contrato.as_str()).is_some_and(|c| {
                        v.origen
                            .as_ref()
                            .is_some_and(|o| crate::ejecuciones::traza::pertenece(r, o))
                            || c.revisiones.iter().any(|rev| {
                                rev.numero == r.revision
                                    && rev.sello.as_ref() == Some(&r.sello)
                                    && rev.origenes.iter().any(|o| {
                                        v.origen.as_ref().is_some_and(|a| o.mismo_elemento(a))
                                    })
                            })
                    })
            })
            .collect::<Vec<_>>();
    rastro::ordenar(&mut filas);
    let elegido = if let Some(id) = &q.intento {
        Some(*filas.iter().find(|r| &r.intento == id).ok_or_else(|| {
            Error::Entrada(
                "El intento no corresponde a esta selección. Consulta el historial del documento."
                    .into(),
            )
        })?)
    } else {
        filas
            .iter()
            .find(|r| {
                contratos.get(r.contrato.as_str()).and_then(|c| c.vigente()) == Some(r.revision)
            })
            .or_else(|| filas.first())
            .copied()
    };
    let mut resumen = rastro::pagina(&filas, elegido, q.desde.unwrap_or(0));
    if let Some(r) = elegido {
        resumen["revision_vigente"] =
            json!(contratos.get(r.contrato.as_str()).and_then(|c| c.vigente()));
    }
    let recibo = elegido.as_slice();
    if historial {
        return Ok(
            json!({"documento_id":v.documento.id,"archivo":v.nombre,"sesion":v.sesion,"version":v.version,
            "ejecuciones":recibo,"historial":resumen,"sin_recibo":super::externos::resumir(t,v)}),
        );
    }
    let mut impacto = vec![];
    if let Some(origen) = &v.origen {
        orientar(v, origen, &mut impacto);
    }
    let repo = t.destino(v).ok();
    let tipo = repo
        .as_deref()
        .map(super::fuentes::tipo_proyecto)
        .unwrap_or(if t.rama_destino(v).is_some() {
            "desconocido"
        } else {
            "diseno"
        });
    let destino = repo.and_then(|repo| registro::rama(&repo).ok());
    let pendiente = matches!(a.entrega, Some(Entrega::Contrato { .. }));
    let acuerdos = propuestas_del_origen(v).map(|c| {
        let ultima = c.revisiones.last();
        let paso = if pendiente { "confirmar_recepcion" }
            else if ultima.is_some_and(|r|r.rechazada) { "rechazada" }
            else if destino.is_none() {"vincular_repositorio"}
            else if ultima.is_some_and(|r| r.sello.is_some()) {"revisar_vigente"}
            else {"esperar_aprobacion"};
        json!({"control":control(v.idioma,paso),"id":c.id, "peticion":c.peticion, "vigente":c.vigente(),
            "estado_vigente":c.vigente().map(|n| if v.documento.ejecuciones.iter().any(|r|r.contrato==c.id && r.revision==n) {"Aprobado · ejecución registrada"}else{"Aprobado · por implementar"}),
            "borrador":ultima.filter(|r| r.sello.is_none()).map(|r|r.numero), "revisiones":c.revisiones})
    }).collect::<Vec<_>>();
    let indice = v.documento.contratos.iter().filter_map(|c| c.revisiones.last().map(|r|
        json!({"id":c.id,"revision":r.numero,"vigente":c.vigente(),"cambio":r.contenido.cambio,"origen":r.origenes[0].elemento,"nivel":r.origenes[0].nivel})
    )).collect::<Vec<_>>();
    let fallos = crate::ejecuciones::traza::fallos(
        &v.documento,
        v.origen.as_ref(),
        if q.intento.is_some() { recibo } else { &filas },
    );
    Ok(
        json!({"fallos":fallos,"recorrido":v.camino_elegido(), "impacto_sugerido":impacto, "capa":v.accion.get("capa"),"diseno":v.accion.get("diseno"),"documento_id": v.documento.id, "archivo":v.nombre, "sesion":v.sesion, "version":v.version, "indice_contratos":indice, "ejecuciones":recibo, "historial":resumen,
        "rama":v.rama, "rama_destino":destino,"tipo_proyecto":tipo,"repositorio_disponible":destino.is_some(),
        "control":control(v.idioma,if pendiente {"confirmar_recepcion"} else if destino.is_none() {"vincular_repositorio"} else {"consultar_contexto"}), "origen":v.origen, "vigentes":propuestas_del_origen(v).filter_map(|c| c.vigente().map(|n| (&c.id,n))).collect::<std::collections::BTreeMap<_,_>>(), "contratos":acuerdos}),
    )
}

// La sesión autoriza el acceso, pero no identifica la petición al reabrir.
// Contenido tipado da el mismo orden de campos y mapas con claves ordenadas.
fn huella(v: &Vista, q: &ProponerContrato, asistida: bool) -> Result<String, Error> {
    if v.documento.id != q.documento_id || v.sesion != q.sesion {
        return Err(conflicto());
    }
    let guardado = q
        .contrato_id
        .as_ref()
        .and_then(|id| v.documento.contratos.iter().find(|c| &c.id == id))
        .and_then(|c| c.revisiones.last()?.origenes.first());
    let origen = if q.reubicar || q.vincular {
        v.origen.as_ref()
    } else {
        guardado.or(v.origen.as_ref())
    };
    let datos = serde_json::to_vec(&(
        "propuesta-v1",
        &q.documento_id,
        &q.operacion,
        &q.contrato_id,
        origen.map(|o| (&o.nivel, &o.tipo, &o.elemento)),
        q.vincular,
        q.reubicar,
        &q.captura_chat,
        asistida,
        &q.contenido,
    ))
    .map_err(|e| Error::Archivo(e.to_string()))?;
    Ok(crate::procedencia::sha(&datos))
}

fn distinta() -> Error {
    Error::Conflicto("Esta operación ya identifica una petición distinta. Revisa la anterior y usa otra identidad para el cambio nuevo.".into())
}

fn repetida(a: &Activa, q: &ProponerContrato, h: &str) -> Result<Option<Value>, Error> {
    let v = &a.vista;
    let previa = v
        .documento
        .contratos
        .iter()
        .find(|c| c.operaciones.contains_key(&q.operacion))
        .map(|c| ("incorporado", c))
        .or_else(|| match &a.entrega {
            Some(Entrega::Contrato {
                contrato,
                operacion,
                ..
            }) if operacion == &q.operacion => Some(("en_entrega", contrato)),
            _ => None,
        });
    let Some((estado, c)) = previa else {
        return Ok(None);
    };
    match c.huellas_operaciones.get(&q.operacion) {
        Some(guardada) if guardada == h => Ok(Some(acuse(v.idioma, estado, c, &q.operacion))),
        Some(_) => Err(distinta()),
        None => Err(Error::Conflicto(
            "Operación anterior sin huella. Consulta el contrato antes de volver a proponer."
                .into(),
        )),
    }
}

pub(super) type Preparaciones = Arc<Mutex<std::collections::BTreeMap<(String, String), String>>>;
struct Reserva(Preparaciones, (String, String));
impl Drop for Reserva {
    fn drop(&mut self) {
        if let Ok(mut activas) = self.0.lock() {
            activas.remove(&self.1);
        }
    }
}

pub(super) fn proponer(t: &Taller, q: ProponerContrato) -> Result<Value, Error> {
    entregar(t, q, None, None)
}

fn entregar(
    t: &Taller,
    q: ProponerContrato,
    lectura: Option<Lectura>,
    preparada: Option<String>,
) -> Result<Value, Error> {
    let mut estado = t.estado()?;
    let a = estado_compartido(t, &mut estado)?;
    let v = &a.vista;
    if v.documento.id != q.documento_id || v.sesion != q.sesion {
        return Err(conflicto());
    }
    let h = if let Some(h) = preparada {
        h
    } else {
        let h = huella(v, &q, false)?;
        if t.preparaciones
            .lock()
            .map_err(|_| conflicto())?
            .contains_key(&(q.documento_id.clone(), q.operacion.clone()))
        {
            return Err(distinta());
        }
        h
    };
    if let Some(acuse) = repetida(a, &q, &h)? {
        return Ok(acuse);
    }
    if a.entrega.is_some() || v.version != q.version {
        return Err(Error::ReleerContexto(
            "El borrador o la selección cambió. Vuelve a leer contexto.",
        ));
    }
    let anterior = q
        .contrato_id
        .as_ref()
        .map(|id| {
            v.documento
                .contratos
                .iter()
                .find(|c| c.id == *id)
                .ok_or_else(|| Error::Entrada("Ese contrato ya no está en el archivo.".into()))
        })
        .transpose()?;
    let seleccionado = v.origen.as_ref();
    let guardado = anterior.and_then(|c| c.revisiones.last()?.origenes.first());
    let vinculo = match (q.vincular, q.reubicar) {
        (false, false) => Vinculo::Conservar,
        (true, false) => Vinculo::Agregar,
        (false, true) => Vinculo::Reemplazar,
        (true, true) => {
            return Err(Error::Entrada(
                "Elige entre añadir otro origen o sustituir el principal.".into(),
            ));
        }
    };
    let origen: &Origen = (if vinculo != Vinculo::Conservar {
        seleccionado
    } else {
        guardado.or(seleccionado)
    })
    .ok_or_else(|| {
        Error::Entrada("Selecciona la acción, paso o conexión que quieres cambiar.".into())
    })?;
    if let Some(salidas) = &q.contenido.salidas
        && seleccionado.is_some_and(|s| s.mismo_elemento(origen))
        && (vinculo == Vinculo::Reemplazar || guardado.is_none_or(|g| g.mismo_elemento(origen)))
        && salidas
            .iter()
            .filter_map(|s| s.destino_id.as_ref())
            .any(|id| !v.documento.pasos.iter().any(|p| &p.id == id))
    {
        return Err(Error::Entrada(
            "El destino de la salida ya no está en este nivel.".into(),
        ));
    }
    let lectura = if let Some(solicitada) = &q.captura_chat {
        if anterior.is_some() || lectura.is_some() || t.llamada.is_none() {
            return Err(conflicto());
        }
        let (actual, lectura) = chat::capturar(t, v, origen)?;
        if &actual != solicitada {
            return Err(Error::ReleerContexto(
                "Cambió la fuente o el paso de la propuesta. Vuelve a leer contexto.",
            ));
        }
        lectura
    } else {
        lectura
    };
    let (origen, base) = if let Some(lectura) = &lectura {
        if origen != &lectura.original || anterior.is_some() || t.destino(v)? != lectura.repo {
            return Err(conflicto());
        }
        (&lectura.observada, Some(&lectura.base))
    } else {
        (origen, v.procedencia.as_ref())
    };
    let mut contenido = q.contenido;
    if let Some(previa) = anterior.and_then(|c| c.revisiones.last()) {
        contenido.acotado |= previa.contenido.acotado || !previa.contenido.impacto.is_empty();
    }
    if t.llamada.is_some() {
        if contenido.fase.trim().is_empty() {
            contenido.fase = v.idioma.mensaje("Cambio en la pizarra").into();
        }
        if contenido.etapa.trim().is_empty() {
            contenido.etapa = origen.nombre.clone();
        }
    }
    orientar(v, origen, &mut contenido.impacto);
    let mut contrato = Contrato::proponer(anterior, &q.operacion, origen, contenido, vinculo)?;
    contrato.huellas_operaciones.insert(q.operacion.clone(), h);
    let revision = contrato.operaciones[&q.operacion];
    if let Some(base) = base {
        contrato
            .procedencias
            .entry(revision)
            .or_insert_with(|| base.clone());
    }
    let mut respuesta = acuse(v.idioma, "en_entrega", &contrato, &q.operacion);
    if t.llamada.is_some() {
        respuesta["retomar"] = json!(chat::referencia(t, v, &contrato));
    }
    let idioma = v.idioma;
    let ultima = contrato.revisiones.last().cloned();
    a.entrega = Some(Entrega::Contrato {
        version_base: v.version.clone(),
        operacion: q.operacion,
        contrato,
    });
    drop(estado);
    if let Some(r) = ultima
        && let Some(motivo) = crate::agentes::contexto::impedimento(&r)
    {
        respuesta["impedimento"] = idioma.diagnostico(&motivo).into();
    }
    Ok(respuesta)
}

pub(super) async fn desde_vista(
    State(t): State<Taller>,
    Json(q): Json<ProponerContrato>,
) -> Result<Json<Value>, Error> {
    proponer(&t, q).map(Json)
}

/// Diseña en lectura. La entrega vuelve a validar la identidad original del dibujo.
pub(super) async fn preparar(
    State(t): State<Taller>,
    Json(mut q): Json<ProponerContrato>,
) -> Result<Json<Value>, Error> {
    let (repo, idioma, origen_nuevo, mut contexto, reserva, h) = {
        let mut estado = t.estado()?;
        let a = estado_compartido(&t, &mut estado)?;
        let vista = &a.vista;
        let h = huella(vista, &q, true)?;
        if let Some(acuse) = repetida(a, &q, &h)? {
            return Ok(Json(acuse));
        }
        let clave = (q.documento_id.clone(), q.operacion.clone());
        {
            let mut activas = t.preparaciones.lock().map_err(|_| conflicto())?;
            if let Some(previa) = activas.get(&clave) {
                if previa != &h {
                    return Err(distinta());
                }
                return Ok(Json(
                    json!({"estado":"en_preparacion","contrato_id":q.contrato_id.as_ref().unwrap_or(&q.operacion),
                    "control":control(vista.idioma,"confirmar_recepcion")}),
                ));
            }
            activas.insert(clave.clone(), h.clone());
        }
        let reserva = Reserva(t.preparaciones.clone(), clave);
        if vista.sesion != q.sesion
            || a.entrega.is_some()
            || vista.version != q.version
            || vista.documento.id != q.documento_id
        {
            return Err(conflicto());
        }
        let origen = q
            .contrato_id
            .as_ref()
            .and_then(|id| vista.documento.contratos.iter().find(|c| &c.id == id))
            .and_then(|c| c.revisiones.last()?.origenes.first())
            .or(vista.origen.as_ref())
            .ok_or_else(|| Error::Entrada("Selecciona el origen del cambio.".into()))?;
        let mismo = vista
            .origen
            .as_ref()
            .is_some_and(|o| o.mismo_elemento(origen));
        let ficha = mismo.then_some(vista.ficha.as_ref()).flatten();
        (
            t.destino(vista)?,
            vista.idioma,
            q.contrato_id.is_none().then(|| origen.clone()),
            json!({"origen": origen, "ficha": ficha, "peticion": q.contenido,
            "recorrido":mismo.then(||vista.camino_elegido()),
            "diseno":mismo.then(||vista.accion.get("diseno")),"version":vista.version_fuentes}),
            reserva,
            h,
        )
    };
    let resultado = bloquear(move || {
        let _reserva = reserva;
        let lectura = origen_nuevo
            .as_ref()
            .map(|o| Lectura::capturar(&repo, o))
            .transpose()?
            .flatten();
        if let Some(actual) = &lectura {
            contexto["origen"] = json!(actual.observada);
        }
        if contexto["ficha"].is_object() {
            let consulta = crate::mapa::Consulta {
                ficha: contexto["ficha"].take(),
                consulta: q.contenido.cambio.clone(),
                version: contexto["version"].as_str().unwrap_or_default().to_owned(),
            };
            contexto["ficha"] = crate::mapa::localizar(&repo, consulta)?;
        }
        super::preparacion::completar(
            &repo,
            &contexto,
            &mut q.contenido,
            &t.conexiones.en(idioma),
        )?;
        if let Some(actual) = &lectura {
            actual.comprobar()?;
        }
        entregar(&t, q, lectura, Some(h))
    })
    .await?;
    Ok(Json(resultado))
}
