use super::*;
use crate::{
    contratos::Revision,
    ejecuciones::{self as ej, Encargo, Intento, PrimerParche},
    procedencia,
};
use std::path::Path;

#[derive(Clone, Deserialize, schemars::JsonSchema)]
pub(super) struct Solicitud {
    #[serde(default)]
    modo: ej::Modo,
    /// Conserva la referencia de guia_chat en toda la operación.
    retomar: Option<chat::Referencia>,
    sesion: String,
    documento_id: String,
    contrato_id: String,
    revision: u32,
    #[serde(default)]
    rama: Option<String>,
    /// ID del intento anterior, solo para solicitar expresamente otro.
    reintentar: Option<String>,
    /// Huella de las diferencias de fuente revisadas con la persona.
    fuentes_revisadas: Option<String>,
}
fn clave_documento(t: &Taller, v: &Vista) -> String {
    procedencia::sha(
        serde_json::to_string(&(t.repo.join(&v.nombre), &v.documento.id))
            .unwrap()
            .as_bytes(),
    )
}
struct Destino {
    idioma: crate::idioma::Idioma,
    repo: PathBuf,
    doc: String,
    nombre: String,
    version_mapa: String,
    r: Revision,
}
fn resolver(t: &Taller, q: &Solicitud) -> Result<Destino, Error> {
    let mut guard = t.estado()?;
    let a = estado_compartido(t, &mut guard)?;
    let v = &a.vista;
    if v.sesion != q.sesion || v.documento.id != q.documento_id {
        return Err(conflicto());
    }
    if a.entrega.is_some() {
        return Err(Error::Conflicto(
            "Hay una entrega en curso. Relee contexto antes de continuar.".into(),
        ));
    }
    let c = v
        .documento
        .contratos
        .iter()
        .find(|c| c.id == q.contrato_id)
        .ok_or_else(|| Error::Entrada("Contrato desconocido.".into()))?;
    if let Some(r) = &q.retomar
        && (r.revision != q.revision || !r.coincide(t, v, c))
    {
        return Err(Error::Conflicto(
            "Cambió la referencia del chat. Revisa la selección y el acuerdo antes de continuar."
                .into(),
        ));
    }
    if c.vigente() != Some(q.revision) {
        return Err(Error::Conflicto(
            "Solo se puede ejecutar la revisión vigente.".into(),
        ));
    }
    let r = c
        .revisiones
        .iter()
        .find(|r| r.numero == q.revision)
        .ok_or_else(conflicto)?
        .clone();
    if r.sello.as_deref() != Some(&c.lectura(q.revision)?.sha256) {
        return Err(conflicto());
    }
    let doc = clave_documento(t, v);
    Ok(Destino {
        idioma: v.idioma,
        repo: t.destino(v)?,
        doc,
        nombre: v.nombre.clone(),
        version_mapa: v.version_fuentes.clone(),
        r,
    })
}
fn vigencia(
    t: &Taller,
    d: &Destino,
    q: &Solicitud,
    permiso: Option<Uuid>,
) -> impl Fn() -> Result<(), Error> + Send + 'static {
    let taller = t.clone();
    let q = q.clone();
    let nombre = d.nombre.clone();
    let sello = d.r.sello.clone();
    let root = d.repo.clone();
    move || {
        if let Some(id) = permiso {
            taller.comprobar_modo(id, &root)?;
        }
        let comprobar = |doc: &Documento| {
            let valido = doc.id == q.documento_id
                && doc.contratos.iter().any(|c| {
                    c.id == q.contrato_id
                        && c.vigente() == Some(q.revision)
                        && c.revisiones
                            .iter()
                            .any(|r| r.numero == q.revision && r.sello == sello)
                });
            if valido {
                Ok(())
            } else {
                Err(Error::Conflicto("El contrato cambió mientras se preparaba el parche. Revisa su aprobación vigente.".into()))
            }
        };
        {
            let guard = taller.estado()?;
            if let Some(a) = guard.as_ref().filter(|a| a.vista.nombre == nombre) {
                if taller.destino(&a.vista)? != root {
                    return Err(conflicto());
                }
                if matches!(&a.entrega,Some(Entrega::Contrato{contrato,..}) if contrato.id==q.contrato_id && contrato.vigente()!=Some(q.revision))
                {
                    return Err(conflicto());
                }
                return comprobar(&a.vista.documento);
            }
        }
        let p = crate::documentos::ruta(&taller.repo, &nombre)?;
        let doc: Documento = ej::leer(&p)?;
        crate::documentos::validar(&doc)?;
        comprobar(&doc)
    }
}
pub(super) fn gestionar(
    t: &Taller,
    q: Solicitud,
    iniciar: bool,
    boton: bool,
) -> Result<Value, Error> {
    let d = resolver(t, &q)?;
    let destino = procedencia::base(&d.repo)?;
    let i = if iniciar {
        let rama = q
            .rama
            .as_deref()
            .ok_or_else(|| ej::entrada("Consulta el destino y especifica la rama."))?;
        let mapa = if d.version_mapa.is_empty() {
            None
        } else {
            let archivo = crate::mapa::propietario(&d.repo, &t.repo, &d.nombre);
            let trabajo =
                crate::mapa::trabajo_de_archivo(&d.repo, &q.documento_id, &archivo, false)?;
            Some(crate::mapa::Actualizacion {
                archivo,
                documento: q.documento_id.clone(),
                trabajo: trabajo.unwrap_or_default(),
                version: d.version_mapa.clone(),
                rama: rama.into(),
            })
        };
        let permiso = t.permiso_de_boton(q.modo, boton, &q.sesion, &q.documento_id, &d.repo)?;
        Some(ej::comenzar(
            &d.repo,
            Encargo {
                reclamante: t.llamada.as_ref().map(|l| l.id[..6].to_owned()),
                mapa,
                documento: &d.doc,
                contrato: &q.contrato_id,
                revision: &d.r,
                rama,
                automatico: boton,
                modo: q.modo,
                correcciones: permiso.map_or(0, |p| p.1),
                conexiones: t.conexiones.en(d.idioma),
                ampliacion: ampliacion(t, &q, &d, rama)?,
                reintentar: q.reintentar.as_deref(),
                fuentes_revisadas: q.fuentes_revisadas.as_deref(),
            },
            vigencia(t, &d, &q, permiso.map(|p| p.0)),
        )?)
    } else {
        let clave = ej::clave(
            &d.doc,
            &q.contrato_id,
            d.r.sello.as_ref().unwrap(),
            &destino.rama,
        );
        ej::consultar(&d.repo, &clave)?
    };
    let captura = i
        .as_ref()
        .filter(|i| i.estado == "esperando_parche")
        .map(|i| ej::directorio(&d.repo, &i.id).map(|p| p.join("base")))
        .transpose()?;
    let recibo = match &i {
        Some(i) => ej::verificacion::del_intento(&ej::directorio(&d.repo, &i.id)?, i)?,
        None => None,
    };
    let anteriores = i
        .as_ref()
        .map(|i| ej::correccion::anteriores(&d.repo, i))
        .transpose()?
        .unwrap_or_default();
    let copia_aislada = recibo
        .as_ref()
        .filter(|r| r.traza.as_ref().is_some_and(|t| t.copia_aislada.is_some()))
        .map(|r| ej::directorio(&d.repo, &r.intento).is_ok_and(|dir| ej::traza::copia(&dir, r)));
    // El informe del intento siempre describe las órdenes fijadas al empezar.
    // El editor, en cambio, prepara la siguiente comprobación local.
    let siguientes = ej::verificacion::procedimientos(&d.repo, d.r.sello.as_ref().unwrap())?
        .separar()
        .0;
    let (pruebas, encargo) = if let Some(i) = &i {
        let dir = ej::directorio(&d.repo, &i.id)?;
        (
            ej::leer(&dir.join("procedimientos.json"))?,
            if iniciar || captura.is_some() {
                ej::encargo::recuperar(&dir)?
            } else {
                None
            },
        )
    } else {
        (siguientes.clone(), None)
    };
    // El recibo y sus huellas pueden viajar a otra copia. Su lectura en
    // pantalla se entrega aparte para conservar el original en ambos idiomas.
    let mut salida = json!({"destino":destino,"repositorio":d.repo,"intento":i,"acuerdo":d.r,"recibo":recibo,"anteriores":anteriores,"copia_aislada":copia_aislada,"procedimientos":pruebas,"procedimientos_siguientes":siguientes,"captura_de_lectura":captura,"encargo":encargo});
    if d.idioma == crate::idioma::Idioma::En
        && let Some(i) = &i
    {
        let detalle = |texto: &str| {
            if i.estado == "decision_pendiente" {
                texto.to_owned()
            } else {
                d.idioma.diagnostico(texto)
            }
        };
        let criterios = recibo
            .iter()
            .flat_map(|r| &r.criterios)
            .map(|c| (&c.id, detalle(&c.detalle)))
            .collect::<std::collections::BTreeMap<_, _>>();
        salida["lectura_visible"] = json!({
            "idioma": d.idioma, "detalle": detalle(&i.detalle), "criterios": criterios,
            "aviso_mapa": i.aviso_mapa.as_deref().map(detalle)
        });
    }
    Ok(salida)
}
#[derive(Deserialize, schemars::JsonSchema)]
pub(super) struct EntregaParche {
    #[serde(flatten)]
    solicitud: Solicitud,
    intento: String,
    cambios: Vec<ej::Cambio>,
    pregunta: Option<String>,
}
pub(super) fn entregar(t: &Taller, q: EntregaParche) -> Result<Intento, Error> {
    let d = resolver(t, &q.solicitud)?;
    let dir = ej::directorio(&d.repo, &q.intento)?;
    let i: Intento = ej::leer(&dir.join("intento.json"))?;
    if i.documento != d.doc
        || i.contrato != q.solicitud.contrato_id
        || i.revision != q.solicitud.revision
        || Some(&i.sello) != d.r.sello.as_ref()
    {
        return Err(conflicto());
    }
    if i.estado == "codex" {
        return Err(ej::entrada(
            "El botón ya asignó este intento al agente local.",
        ));
    }
    ej::recibir(
        &d.repo,
        &dir,
        PrimerParche {
            comandos: vec![],
            cambios: q.cambios,
            pregunta: q.pregunta,
        },
        t.llamada.as_ref().map(|l| l.id[..6].to_owned()),
        vigencia(t, &d, &q.solicitud, None),
        None,
        &t.conexiones.en(d.idioma),
    )
}
#[derive(Deserialize)]
pub(super) struct Detalle {
    #[serde(flatten)]
    solicitud: Solicitud,
    intento: String,
}
pub(super) async fn detalle(
    State(t): State<Taller>,
    Json(q): Json<Detalle>,
) -> Result<Json<Value>, Error> {
    let d = resolver(&t, &q.solicitud)?;
    let dir = ej::directorio(&d.repo, &q.intento)?;
    let i: Intento = ej::leer(&dir.join("intento.json"))?;
    if i.documento != d.doc
        || i.contrato != q.solicitud.contrato_id
        || i.revision != q.solicitud.revision
        || Some(&i.sello) != d.r.sello.as_ref()
    {
        return Err(conflicto());
    }
    let mut salida = json!({});
    for (clave, ruta) in [
        ("primero", "primer.patch"),
        ("propio", "copia.patch"),
        ("aplicado", "aplicado.patch"),
    ] {
        let path = dir.join(ruta);
        if path.is_file() {
            let clave = if clave == "aplicado" && !i.escritura_confirmada(&dir)? {
                "preparado"
            } else {
                clave
            };
            salida[clave] = json!(std::fs::read_to_string(path)?);
        }
    }
    if i.modo == ej::Modo::Directo && dir.join("directo.json").is_file() {
        let r: Value = ej::leer(&dir.join("directo.json"))?;
        let rutas = r["diferencias"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_else(|| "Comparación incompleta".into());
        let avisos = r["comandos"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|d| {
                Some(format!(
                    "{} · {} · {}",
                    d["orden"]["ruta"].as_str()?,
                    d["orden"]["accion"].as_str()?,
                    d["estado"].as_str()?
                ))
            })
            .collect::<Vec<_>>()
            .join("\n");
        salida["observado"] = json!(format!(
            "{}\n{}\n{}",
            if rutas.is_empty() {
                "Sin diferencias observadas"
            } else {
                &rutas
            },
            avisos,
            "Pueden incluir ediciones de otros programas. Los efectos externos son desconocidos."
        ));
    }
    Ok(Json(salida))
}
pub(super) async fn iniciar(
    State(t): State<Taller>,
    Json(q): Json<Solicitud>,
) -> Result<Json<Value>, Error> {
    tokio::task::spawn_blocking(move || gestionar(&t, q, true, true))
        .await
        .map_err(|e| Error::Archivo(e.to_string()))?
        .map(Json)
}
pub(super) async fn estado(
    State(t): State<Taller>,
    Json(q): Json<Solicitud>,
) -> Result<Json<Value>, Error> {
    gestionar(&t, q, false, false).map(Json)
}

#[derive(Deserialize)]
pub(super) struct Configurar {
    #[serde(flatten)]
    solicitud: Solicitud,
    procedimientos: ej::verificacion::Pruebas,
}
pub(super) async fn configurar(
    State(t): State<Taller>,
    Json(q): Json<Configurar>,
) -> Result<Json<Value>, Error> {
    let d = resolver(&t, &q.solicitud)?;
    registro::confirmar_rama(&d.repo, q.solicitud.rama.as_deref().ok_or_else(conflicto)?)?;
    let ejemplos = |ordenes: &ej::verificacion::Pruebas| {
        ordenes
            .iter()
            .filter(|(_, cmd)| crate::escenarios::exacto(cmd))
            .map(|(k, cmd)| (k.clone(), cmd.clone()))
            .collect::<ej::verificacion::Pruebas>()
    };
    if ejemplos(&d.r.contenido.procedimientos) != ejemplos(&q.procedimientos) {
        return Err(Error::Entrada(
            "Cambiar un ejemplo aprobado requiere otra revisión.".into(),
        ));
    }
    ej::verificacion::configurar(
        &d.repo,
        d.r.sello.as_ref().unwrap(),
        d.r.contenido.criterios.len(),
        &q.procedimientos,
    )?;
    Ok(Json(json!({"guardados":true})))
}
#[derive(Deserialize)]
pub(super) struct ArchivoActivo {
    sesion: String,
    documento_id: String,
}
pub(super) async fn recibos(
    State(t): State<Taller>,
    Json(q): Json<ArchivoActivo>,
) -> Result<Json<Vec<crate::documentos::Recibo>>, Error> {
    let (repo, clave) = {
        let guard = t.estado()?;
        let Some(v) = guard
            .as_ref()
            .map(|a| &a.vista)
            .filter(|v| v.sesion == q.sesion && v.documento.id == q.documento_id)
        else {
            return Ok(Json(vec![]));
        };
        (t.destino(v), clave_documento(&t, v))
    };
    match repo {
        Ok(repo) => ej::verificacion::del_documento(&repo, &clave).map(Json),
        Err(Error::Entrada(_)) => Ok(Json(vec![])),
        Err(e) => Err(e),
    }
}
#[derive(Deserialize, schemars::JsonSchema)]
pub(super) struct Evidencia {
    sesion: String,
    documento_id: String,
    intento: String,
}
// El resumen anterior del MCP y la ficha completa parten de la misma lectura.
pub(super) fn evidencia(t: &Taller, solicitud: Evidencia) -> Result<Value, Error> {
    let v = revisar(
        t,
        RevisionEntrega {
            solicitud,
            commit: None,
            desde: None,
            archivo: None,
        },
    )?;
    let mut resumen = json!({});
    for k in [
        "intento",
        "revision",
        "sello",
        "resultado_original",
        "pruebas_ejecutadas",
        "vigente",
        "copia_coincide",
        "entradas_coinciden",
        "primera_diferencia",
        "material_local",
        "evidencia_local",
        "exportacion",
        "avisos",
        "evidencia",
        "ruta",
    ] {
        resumen[k] = v[k].clone();
    }
    Ok(resumen)
}

pub(super) async fn exportar(
    State(t): State<Taller>,
    Json(q): Json<Evidencia>,
) -> Result<Json<Value>, Error> {
    bloquear(move || {
        let (repo, clave, portable) = vista_evidencia(&t, &q)?;
        let repo = repo.ok_or_else(|| ej::entrada("Vincula un repositorio para comparar."))?;
        let (dir, recibo) = local_evidencia(Some(&repo), &clave, portable.as_ref(), &q)?
            .ok_or_else(|| {
                ej::entrada("Exporta los archivos desde la copia que produjo el intento.")
            })?;
        Ok(json!({"ruta":ej::verificacion::exportar(&repo,&dir,&recibo)?}))
    })
    .await
    .map(Json)
}
pub(super) async fn contrastar(
    State(t): State<Taller>,
    Json(q): Json<Evidencia>,
) -> Result<Json<Value>, Error> {
    bloquear(move || evidencia(&t, q)).await.map(Json)
}

pub(super) async fn actividad(
    State(t): State<Taller>,
    Json(q): Json<ArchivoActivo>,
) -> Result<Json<Value>, Error> {
    let (repo, documento, contratos) = {
        let mut guard = t.estado()?;
        let v = &estado_compartido(&t, &mut guard)?.vista;
        if v.sesion != q.sesion || v.documento.id != q.documento_id {
            return Err(conflicto());
        }
        (
            t.destino(v)?,
            clave_documento(&t, v),
            v.documento.contratos.clone(),
        )
    };
    bloquear(move || {
        let _guard = registro::bloquear(&repo)?;
        let rama = registro::rama(&repo)?;
        let mut intentos = Vec::new();
        for c in contratos {
            if let Some(r) = c.revisiones.iter().rev().find(|r| r.sello.is_some()) {
                let clave = ej::clave(&documento, &c.id, r.sello.as_deref().unwrap(), &rama);
                if let Some(i) = ej::consultar_bloqueado(&repo, &clave)? {
                    intentos.push(i);
                }
            }
        }
        Ok(json!({"intentos":intentos,"recibos":ej::verificacion::del_documento(&repo,&documento)?}))
    }).await.map(Json)
}

#[derive(Deserialize, schemars::JsonSchema)]
pub(super) struct RevisionEntrega {
    #[serde(flatten)]
    solicitud: Evidencia,
    /// SHA completo de un commit local. Si se omite, se consulta HEAD.
    commit: Option<String>,
    /// Primera posición de la página de intentos de este contrato.
    desde: Option<usize>,
    /// Sólo a petición. Usa la ruta del cambio, huella y referencia devueltas por el destino.
    archivo: Option<ej::fragmento::Solicitud>,
}

type VistaEvidencia = (Option<PathBuf>, String, Option<crate::documentos::Recibo>);
fn vista_evidencia(t: &Taller, peticion: &Evidencia) -> Result<VistaEvidencia, Error> {
    let mut guard = t.estado()?;
    let v = &estado_compartido(t, &mut guard)?.vista;
    if v.sesion != peticion.sesion || v.documento.id != peticion.documento_id {
        return Err(conflicto());
    }
    let portable = v
        .documento
        .ejecuciones
        .iter()
        .find(|r| r.intento == peticion.intento)
        .cloned();
    Ok((t.destino(v).ok(), clave_documento(t, v), portable))
}

fn local_evidencia(
    repo: Option<&Path>,
    clave: &str,
    portable: Option<&crate::documentos::Recibo>,
    peticion: &Evidencia,
) -> Result<Option<(PathBuf, crate::documentos::Recibo)>, Error> {
    let Some(repo) = repo else { return Ok(None) };
    let dir = ej::directorio(repo, &peticion.intento)?;
    if !dir.join("intento.json").is_file() {
        return Ok(None);
    }
    let i: Intento = ej::leer(&dir.join("intento.json"))?;
    if i.documento != clave {
        return Ok(None);
    }
    let mut r = ej::verificacion::del_intento(&dir, &i)?
        .ok_or_else(|| ej::entrada("El recibo del intento aún no está disponible."))?;
    if r.intento != peticion.intento || i.id != peticion.intento {
        return Err(conflicto());
    }
    if let Some(p) = portable {
        r.aceptacion_humana = p.aceptacion_humana.clone();
        if *p != r {
            return Err(Error::Conflicto(
                "El recibo guardado difiere del intento local. Revisa su procedencia.".into(),
            ));
        }
    }
    Ok(Some((dir, r)))
}

pub(super) fn revisar(t: &Taller, q: RevisionEntrega) -> Result<Value, Error> {
    let peticion = q.solicitud;
    let vista = || vista_evidencia(t, &peticion);
    let (repo, clave, portable) = vista()?;
    let (local, del_intento) =
        local_evidencia(repo.as_deref(), &clave, portable.as_ref(), &peticion)?.unzip();
    let recibo = del_intento
        .as_ref()
        .or(portable.as_ref())
        .ok_or_else(|| ej::entrada("No hay un recibo de este intento en el documento."))?;
    let mut resultado = ej::entrega::revisar(
        repo.as_deref(),
        local.as_deref(),
        recibo,
        q.commit.as_deref(),
        q.archivo.as_ref(),
    )?;
    let actual = vista()?;
    // El sondeo puede incorporar al dibujo el mismo recibo local durante la consulta.
    // Una aceptación distinta o la retirada del recibo sí invalidan la respuesta.
    if actual.0 != repo
        || actual.1 != clave
        || match actual.2.as_ref() {
            Some(r) => r != recibo,
            None => portable.is_some(),
        }
    {
        return Err(conflicto());
    }
    {
        let mut guard = t.estado()?;
        let v = &estado_compartido(t, &mut guard)?.vista;
        if v.sesion != peticion.sesion
            || v.documento.id != peticion.documento_id
            || clave_documento(t, v) != clave
        {
            return Err(conflicto());
        }
        if let Some(texto) = resultado["evidencia"].as_str() {
            resultado["evidencia"] = v.idioma.diagnostico(texto).into();
        }
        ej::rastro::completar(&v.documento, recibo, q.desde.unwrap_or(0), &mut resultado);
        resultado["resultado_visible"] =
            super::resultado::para_persona(v, recibo, local.as_deref(), &resultado);
    }
    resultado["documento_id"] = json!(peticion.documento_id);
    Ok(resultado)
}
pub(super) async fn revisar_http(
    State(t): State<Taller>,
    Json(q): Json<RevisionEntrega>,
) -> Result<Json<Value>, Error> {
    bloquear(move || revisar(&t, q)).await.map(Json)
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct FuenteIntento {
    solicitud: Solicitud,
    intento: String,
    lectura: crate::agentes::contexto::Lectura,
}

pub(super) fn fuente_intento(t: &Taller, q: FuenteIntento) -> Result<Value, Error> {
    use crate::agentes::contexto::{self, Permisos};
    let d = resolver(t, &q.solicitud)?;
    let dir = ej::directorio(&d.repo, &q.intento)?;
    let i: Intento = ej::leer(&dir.join("intento.json"))?;
    if i.documento != d.doc
        || i.contrato != q.solicitud.contrato_id
        || i.revision != d.r.numero
        || Some(&i.sello) != d.r.sello.as_ref()
        || i.estado != "esperando_parche"
        || procedencia::base(&d.repo)?.rama != i.destino.rama
    {
        return Err(conflicto());
    }
    let permisos: Permisos = ej::leer(&dir.join("permisos.json"))?;
    let archivos: Vec<Value> = ej::leer(&dir.join("inventario.json"))?;
    let fuentes = contexto::indice(&archivos, &permisos);
    contexto::leer(&dir.join("base"), &fuentes, &q.lectura)
}

use crate::agentes::contexto::Permisos;
pub(super) type Alcance = Arc<Mutex<Option<(String, Permisos)>>>;
fn clave_alcance(q: &Solicitud, d: &Destino, rama: &str) -> String {
    procedencia::sha(
        &serde_json::to_vec(&(&q.sesion, &q.contrato_id, &d.doc, &d.repo, &d.r.sello, rama))
            .unwrap(),
    )
}

fn ampliacion(t: &Taller, q: &Solicitud, d: &Destino, rama: &str) -> Result<Permisos, Error> {
    let clave = clave_alcance(q, d, rama);
    Ok(t.ampliacion
        .lock()
        .map_err(|_| conflicto())?
        .as_ref()
        .filter(|(k, _)| k == &clave)
        .map(|(_, p)| p.clone())
        .unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Ampliar {
    solicitud: Solicitud,
    lectura: std::collections::BTreeSet<String>,
    escritura: std::collections::BTreeSet<String>,
}
// Esta autorización local está fuera de MCP y de la pizarra portable.
pub(super) async fn ampliar(
    State(t): State<Taller>,
    Json(q): Json<Ampliar>,
) -> Result<Json<Permisos>, Error> {
    let d = resolver(&t, &q.solicitud)?;
    let rama = q.solicitud.rama.as_deref().ok_or_else(conflicto)?;
    registro::confirmar_rama(&d.repo, rama)?;
    let extra = Permisos {
        lectura: q.lectura,
        escritura: q.escritura,
        delimitado: true,
    };
    let efectivos = Permisos::desde(&d.r, &extra)?;
    *t.ampliacion.lock().map_err(|_| conflicto())? =
        Some((clave_alcance(&q.solicitud, &d, rama), extra));
    Ok(Json(efectivos))
}
