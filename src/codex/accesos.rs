// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Un saludo MCP descubre las herramientas. Solo la persona ante la pizarra
//! otorga acceso al documento de esta ventana. El nombre declarado es una pista.
pub(super) mod canal;
mod ventanas;
use super::*;
use crate::{ejecuciones::entrada, procedencia::sha};
use proyecto::Duracion;
use std::{
    collections::HashMap,
    sync::{RwLock, Weak},
};

const VIGENCIA: Duration = Duration::from_secs(1800);
const PENDIENTE: Duration = Duration::from_secs(180);

// La URL contiene una invitación de un uso. Sólo se guarda su huella en la
// vista activa, nunca en el documento, el perfil ni la lista de clientes.
pub(super) struct Invitacion {
    huella: String,
    creada: Instant,
}
impl Invitacion {
    fn coincide(&self, clave: &str, ahora: Instant) -> bool {
        ahora.saturating_duration_since(self.creada) < PENDIENTE
            && sha(clave.as_bytes()) == self.huella
    }
}

pub(super) async fn invitar(
    State(t): State<Taller>,
    headers: axum::http::HeaderMap,
) -> Result<impl axum::response::IntoResponse, Error> {
    let mut estado = t.estado()?;
    let a = estado_compartido(&t, &mut estado)?;
    if headers.get("X-Filum-Sesion").map(|s| s.as_bytes()) != Some(a.vista.sesion.as_bytes()) {
        return Err(conflicto());
    }
    let clave = Uuid::new_v4().to_string();
    a.invitacion = Some(Invitacion {
        huella: sha(clave.as_bytes()),
        creada: Instant::now(),
    });
    Ok((
        [("cache-control", "no-store")],
        Json(json!({"clave":clave})),
    ))
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Permiso {
    Explorar,
    Dibujar,
    Trabajar,
}
fn permiso(nombre: &str) -> Option<Permiso> {
    Some(match nombre {
        "contexto"
        | "detalle_mapa"
        | "buscar_en_mapa"
        | "mostrar_flujo"
        | "comparar_fuente"
        | "localizar_cambio"
        | "revisar_entrega"
        | "contrastar_evidencia" => Permiso::Explorar,
        "proponer" | "mapear_repo" | "entregar_mapa" | "proponer_contrato" | "revisar_contrato" => {
            Permiso::Dibujar
        }
        "consultar_ejecucion"
        | "iniciar_ejecucion"
        | "leer_fuente_mapa"
        | "leer_fuente_intento"
        | "entregar_parche" => Permiso::Trabajar,
        _ => return None,
    })
}

#[derive(Clone)]
struct Cliente {
    origen: Option<proyecto::Origen>,
    movil: bool,
    canal: canal::Canal,
    lectura: Option<Arc<crate::mapa::lectura::Ventana>>,
    id: String,
    nombre: String,
    sesion: String,
    documento: String,
    permiso: Option<Permiso>,
    duracion: Duracion,
    fecha: Instant,
    consulta: Option<(Instant, Weak<()>)>,
    dialogos: bool,
}
impl Cliente {
    fn nuevo(nombre: &str, sesion: &str, documento: &str, movil: bool) -> Self {
        Self {
            origen: None,
            movil,
            canal: Default::default(),
            lectura: None,
            id: Uuid::new_v4().to_string(),
            nombre: nombre.into(),
            sesion: sesion.into(),
            documento: documento.into(),
            permiso: None,
            dialogos: false,
            duracion: Duracion::Sesion,
            fecha: Instant::now(),
            consulta: None,
        }
    }

    fn duracion(&self) -> Duracion {
        self.origen
            .as_ref()
            .map_or(self.duracion, |o| o.alta.duracion)
    }
    fn vigente(&self, ahora: Instant) -> bool {
        let edad = ahora.saturating_duration_since(self.fecha);
        let Some(permiso) = self.permiso else {
            return edad < PENDIENTE;
        };
        if let Some(o) = &self.origen {
            return o.permiso() >= Some(permiso);
        }
        self.duracion == Duracion::Sesion || edad < VIGENCIA
    }
    fn actividad(&self, ahora: Instant) -> &'static str {
        match &self.consulta {
            None => "sin_consulta",
            Some((_, sesion)) if sesion.upgrade().is_none() => "cerrada",
            Some((fecha, _))
                if ahora.saturating_duration_since(*fecha) < Duration::from_secs(60) =>
            {
                "reciente"
            }
            _ => "inactiva",
        }
    }
    fn publico(&self) -> Value {
        let mut datos = json!({"movil":self.movil,"canal":self.canal,"id":self.id,"cliente":self.nombre,"permiso":self.permiso,"codigo":&self.id[..6],"dialogos":self.dialogos});
        let ahora = Instant::now();
        datos["actividad"] = json!(self.actividad(ahora));
        datos["hace_segundos"] = json!(
            self.consulta
                .as_ref()
                .map(|(t, _)| ahora.saturating_duration_since(*t).as_secs())
        );
        datos["duracion"] = json!(self.duracion());
        let edad = ahora.saturating_duration_since(self.fecha);
        let restantes = if self.permiso.is_none() {
            Some(PENDIENTE.saturating_sub(edad).as_secs())
        } else if self.duracion() != Duracion::Minutos {
            None
        } else {
            Some(self.origen.as_ref().map_or_else(
                || VIGENCIA.saturating_sub(edad).as_secs(),
                proyecto::Origen::vigencia_segundos,
            ))
        };
        datos["vigencia_segundos"] = json!(restantes);
        if let Some(o) = &self.origen {
            datos["permiso"] = json!(self.permiso.min(o.permiso()));
            datos["integracion"] = o.cliente.clone().into();
            datos["excluido"] = o.excluida().into();
            datos["maximo"] = json!(o.alta.permiso);
        }
        datos["controles_observados"] = self.canal.observados().into();
        datos["canal"]["lectura_actual"] = self.canal.lectura_actual().into();
        datos
    }
}
#[derive(Clone, Default)]
pub(super) struct Accesos(Arc<Mutex<HashMap<String, Cliente>>>);
impl Accesos {
    pub(super) fn limpiar(&self) -> Result<(), Error> {
        self.0.lock().map_err(|_| conflicto())?.clear();
        Ok(())
    }
}
#[derive(Clone)]
pub(super) struct Llamada {
    origen: Option<proyecto::Origen>,
    clave: String,
    turno: Option<String>,
    pub id: String,
    permiso: Permiso,
    foco: Weak<RwLock<Option<Taller>>>,
    pub nombre: String,
    pub dialogos: bool,
}
impl Llamada {
    pub fn validar(&self, t: &Taller, estado: Option<&Activa>) -> Result<(), Error> {
        if let Some(o) = &self.origen {
            o.validar(t)?;
            if o.permiso() < Some(self.permiso) {
                return Err(entrada("El permiso de este proyecto ya no está activo."));
            }
        }
        let foco = self.foco.upgrade().ok_or_else(conflicto)?;
        if !foco
            .read()
            .map_err(|_| conflicto())?
            .as_ref()
            .is_some_and(|a| Arc::ptr_eq(&a.activa, &t.activa))
        {
            return Err(conflicto());
        }
        let a = estado
            .filter(|a| a.ultimo.elapsed() < Duration::from_secs(45))
            .ok_or_else(conflicto)?;
        let accesos = t.accesos.0.lock().map_err(|_| conflicto())?;
        if !accesos.get(&self.clave).is_some_and(|c| {
            c.id == self.id
                && c.vigente(Instant::now())
                && c.permiso >= Some(self.permiso)
                && self
                    .turno
                    .as_deref()
                    .is_none_or(|id| Some(id) == c.canal.actual())
                && (!self.dialogos || c.dialogos)
                && c.sesion == a.vista.sesion
                && c.documento == a.vista.documento.id
        }) {
            return Err(entrada(
                "El acceso de este chat cambió. Consulta capacidades y vuelve a vincularlo desde MCP local.",
            ));
        }
        Ok(())
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Decision {
    #[serde(default)]
    cambiar: bool,
    #[serde(default)]
    excluir: bool,
    #[serde(default)]
    dialogos: bool,
    duracion: Option<Duracion>,
    id: String,
    permiso: Option<Permiso>,
}
pub(super) async fn clientes(State(t): State<Taller>) -> Result<Json<Value>, Error> {
    let multiples = ventanas::grupo(&t)
        .and_then(|g| g.lock().ok().map(|v| v.len() > 1))
        .unwrap_or(false);
    let estado = t.estado()?;
    let Some(a) = estado
        .as_ref()
        .filter(|a| a.ultimo.elapsed() < Duration::from_secs(45))
    else {
        return Ok(Json(json!({"clientes":[],"archivo":null})));
    };
    let carpeta = t.destino(&a.vista).unwrap_or_else(|_| t.repo.clone());
    let mut llaves = t.accesos.0.lock().map_err(|_| conflicto())?;
    llaves.retain(|_, c| {
        c.origen.as_ref().is_none_or(|o| o.vigente(&t))
            && c.vigente(Instant::now())
            && c.sesion == a.vista.sesion
            && c.documento == a.vista.documento.id
    });
    let mut lista = llaves.values().collect::<Vec<_>>();
    lista.sort_by_key(|c| c.fecha);
    Ok(Json(
        json!({"carpeta":carpeta,"proyecto":proyecto::datos(&t),"multiples":multiples,"clientes":lista.iter().map(|c|c.publico()).collect::<Vec<_>>(),"archivo":a.vista.nombre}),
    ))
}
pub(super) async fn decidir(
    State(t): State<Taller>,
    Json(q): Json<Decision>,
) -> Result<Json<Value>, Error> {
    let grupo = ventanas::grupo(&t).unwrap_or_default();
    let ventanas = grupo.lock().map_err(|_| conflicto())?;
    if q.cambiar {
        return ventanas::cambiar(&ventanas, &t, &q.id);
    }
    let mut estado = t.estado()?;
    let a = estado_compartido(&t, &mut estado)?;
    let mut llaves = t.accesos.0.lock().map_err(|_| conflicto())?;
    if q.excluir && q.permiso.is_some() {
        return Err(conflicto());
    }
    if q.permiso.is_none() {
        if let Some((clave, c)) = llaves.iter_mut().find(|(_, c)| {
            c.id == q.id && c.sesion == a.vista.sesion && c.documento == a.vista.documento.id
        }) {
            if c.movil {
                ventanas::quitar_otras(&ventanas, &t, clave)?;
            }
            if let Some(o) = &mut c.origen {
                o.decidir(&t, &a.vista, None, q.excluir)?;
                c.permiso = None;
                c.canal.desvincular();
                c.lectura = None;
                c.dialogos = false;
                c.fecha = Instant::now();
            } else {
                llaves.retain(|_, c| c.id != q.id);
            }
        }
        return Ok(Json(json!({"retirado":true})));
    }
    let (clave, c) = llaves
        .iter_mut()
        .find(|(_, c)| {
            c.vigente(Instant::now())
                && c.id == q.id
                && c.sesion == a.vista.sesion
                && c.documento == a.vista.documento.id
        })
        .ok_or_else(|| entrada("La petición caducó. Solicita otra desde el chat."))?;
    if let Some(o) = &mut c.origen {
        o.decidir(&t, &a.vista, q.permiso, false)?;
    } else {
        let plazo = q.duracion.unwrap_or_default();
        if plazo == Duracion::Indefinida {
            return Err(entrada(
                "Para recordar este acceso, conecta el agente al proyecto.",
            ));
        }
        c.duracion = plazo;
    }
    if c.movil {
        ventanas::quitar_otras(&ventanas, &t, clave)?;
    }
    c.canal.desvincular();
    c.lectura = None;
    c.permiso = q.permiso;
    c.dialogos = q.permiso == Some(Permiso::Trabajar) && q.dialogos;
    c.fecha = Instant::now();
    Ok(Json(c.publico()))
}

fn identificar(
    ctx: &rmcp::service::RequestContext<rmcp::RoleServer>,
) -> Result<(String, String), ErrorData> {
    let h = &ctx
        .extensions
        .get::<axum::http::request::Parts>()
        .ok_or_else(|| ErrorData::invalid_request("Se necesita transporte HTTP.", None))?
        .headers;
    let clave = if let Some(token) = h
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .filter(|s| (32..=192).contains(&s.len()))
    {
        format!("credencial:{token}")
    } else if let Some(s) = h
        .get("mcp-session-id")
        .and_then(|h| h.to_str().ok())
        .filter(|s| !s.is_empty())
    {
        format!("sesion:{s}")
    } else {
        return Err(ErrorData::invalid_params(
            "Configura un identificador Bearer aleatorio exclusivo de este cliente para MCP sin sesión. No uses una clave de proveedor.",
            None,
        ));
    };
    let nombre = ctx
        .peer
        .peer_info()
        .map(|i| i.client_info.name.to_owned())
        .unwrap_or_default()
        .chars()
        .filter(|c| c.is_alphanumeric() || " ._-".contains(*c))
        .take(40)
        .collect::<String>();
    Ok((
        sha(clave.as_bytes()),
        if nombre.trim().is_empty() {
            "Cliente MCP".into()
        } else {
            nombre
        },
    ))
}

pub(super) fn enlazar(
    servidor: &Agente,
    herramienta: &str,
    ctx: &rmcp::service::RequestContext<rmcp::RoleServer>,
) -> Result<Agente, ErrorData> {
    let (clave, nombre) = identificar(ctx)?;
    let consulta = ctx
        .extensions
        .get::<axum::http::request::Parts>()
        .and_then(|p| p.uri.query());
    let mut origen = if let Some(o) = ctx.extensions.get::<proyecto::Origen>() {
        Some(o.clone())
    } else {
        ctx.extensions
            .get::<axum::http::request::Parts>()
            .map(|r| proyecto::identificar(&servidor.taller, &r.headers))
            .transpose()
            .map_err(error_mcp)?
            .flatten()
    };
    let nombre = origen.as_ref().map(|o| o.cliente.clone()).unwrap_or(nombre);
    let grupo = servidor
        .taller
        .1
        .lock()
        .map_err(|_| error_mcp(conflicto()))?;
    let clave = if let Some(o) = &origen {
        o.clave()
    } else if grupo.is_empty() {
        clave
    } else {
        format!("ventanas:{clave}")
    };
    let (mut t, ventana) = if grupo.is_empty() {
        (servidor.taller.actual()?, servidor.taller.0.clone())
    } else {
        ventanas::resolver(&grupo, &clave, &nombre, consulta, origen.as_ref()).map_err(error_mcp)?
    };
    let c = {
        let mut e = t.estado().map_err(error_mcp)?;
        let a = activo(&t, &mut e)?;
        if let Some(o) = &origen {
            o.validar(&t).map_err(error_mcp)?;
            if t.destino(&a.vista).map_err(error_mcp)?
                != t.puerta.raiz().ok_or_else(|| error_mcp(conflicto()))?
            {
                return Err(error_mcp(conflicto()));
            }
        }
        let mut lista = t.accesos.0.lock().map_err(|_| error_mcp(conflicto()))?;
        let ahora = Instant::now();
        lista.retain(|_, c| {
            c.vigente(ahora) && c.sesion == a.vista.sesion && c.documento == a.vista.documento.id
        });
        if lista.len() >= 32 && !lista.contains_key(&clave) {
            return Err(error_mcp(entrada(
                "Hay demasiados clientes. Revisa MCP local.",
            )));
        }
        if let Some(o) = &origen
            && lista
                .get(&clave)
                .and_then(|c| c.origen.as_ref())
                .is_some_and(|antes| antes != o)
        {
            lista.remove(&clave);
        }
        let nuevo = !lista.contains_key(&clave);
        let c = lista.entry(clave.clone()).or_insert_with(|| {
            Cliente::nuevo(
                &nombre,
                &a.vista.sesion,
                &a.vista.documento.id,
                !grupo.is_empty(),
            )
        });
        if c.nombre != nombre {
            return Err(error_mcp(conflicto()));
        }
        c.consulta = Some((ahora, Arc::downgrade(&servidor.transporte)));
        if let Some(o) = &mut origen {
            // Una referencia emitida por un control externo puede sobrevivir
            // al cierre del proceso. Nunca inicia un turno en la nueva vista.
            if o.cliente != "codex"
                && !matches!(herramienta, "turno_filum" | "capacidades")
                && c.canal.actual().is_none()
            {
                return Err(error_mcp(entrada(
                    "La sesión cambió. Inicia otro mensaje para confirmar esta pizarra.",
                )));
            }
            if o.destino()
                .is_some_and(|d| d != proyecto::huella(&t, &a.vista))
            {
                return Err(error_mcp(entrada(
                    "Vuelve a abrir la pizarra elegida. Si quieres cambiarla, elige otra desde el panel de conexión.",
                )));
            }
            if nuevo && grupo.is_empty() || c.permiso.is_some() {
                c.permiso = o.permiso();
            }
            if c.permiso.is_some() {
                o.recordar(&t, &a.vista).map_err(error_mcp)?;
            }
            c.origen = Some(o.clone());
            if o.excluida() && !matches!(herramienta, "turno_filum" | "capacidades") {
                return Err(error_mcp(entrada("Chat excluido de este proyecto.")));
            }
        }
        c.canal.escritorio |= consulta == Some("canal=codex");
        if origen.is_none()
            && let Some(clave) = consulta.and_then(|q| q.strip_prefix("vinculo="))
            && a.invitacion
                .as_ref()
                .is_some_and(|i| i.coincide(clave, ahora))
        {
            a.invitacion = None;
            c.duracion = Duracion::Minutos;
            c.permiso = Some(Permiso::Trabajar);
            c.dialogos = false;
            c.fecha = ahora;
        }
        if c.permiso.is_some() {
            c.canal.consumir(herramienta, &a.vista).map_err(error_mcp)?;
        }
        c.clone()
    };
    if !matches!(herramienta, "capacidades" | "turno_filum") {
        let permiso =
            permiso(herramienta).ok_or_else(|| error_mcp(entrada("Herramienta desconocida.")))?;
        if c.permiso < Some(permiso) {
            return Err(error_mcp(entrada(&format!(
                "Falta permiso para {herramienta}. Pide a la persona conectar este chat en MCP local con el código {}. Detente. No controles la pantalla ni abras otro archivo. Después consulta capacidades.",
                &c.id[..6]
            ))));
        }
        t.llamada = Some(Llamada {
            origen,
            turno: c.canal.actual().map(str::to_owned),
            nombre: c.nombre.clone(),
            id: c.id.clone(),
            dialogos: c.dialogos,
            permiso,
            clave,
            foco: Arc::downgrade(&ventana),
        });
    }
    let mut salida = c.publico();
    salida["herramientas"] = json!(
        servidor
            .tool_router
            .list_all()
            .into_iter()
            .filter_map(|h| {
                let p = permiso(&h.name)?;
                (c.permiso >= Some(p)).then_some(h.name)
            })
            .collect::<Vec<_>>()
    );
    let copia = TallerActivo::default();
    *copia.0.write().map_err(|_| error_mcp(conflicto()))? = Some(t);
    Ok(Agente {
        transporte: servidor.transporte.clone(),
        taller: copia,
        tool_router: servidor.tool_router.clone(),
        capacidad: salida,
    })
}

fn con_cliente<T>(
    t: &Taller,
    f: impl FnOnce(&mut Cliente, &std::path::Path) -> Result<T, Error>,
) -> Result<T, Error> {
    let l = t.llamada.as_ref().ok_or_else(conflicto)?;
    let mut e = t.estado()?;
    let repo = t.destino(&estado_compartido(t, &mut e)?.vista)?;
    let mut lista = t.accesos.0.lock().map_err(|_| conflicto())?;
    let c = lista
        .get_mut(&l.clave)
        .filter(|c| c.id == l.id && c.permiso == Some(Permiso::Trabajar))
        .ok_or_else(conflicto)?;
    f(c, &repo)
}

pub(super) fn ofrecer(t: &Taller, ventana: crate::mapa::lectura::Ventana) -> Result<(), Error> {
    con_cliente(t, |c, repo| {
        if repo != ventana.repo {
            return Err(conflicto());
        }
        c.lectura = Some(Arc::new(ventana));
        Ok(())
    })
}

pub(super) fn leer_mapa(
    t: &Taller,
    id: &str,
    leer: impl FnOnce(&crate::mapa::lectura::Ventana) -> Result<Value, Error>,
) -> Result<Value, Error> {
    let actual = || {
        con_cliente(t, |c, repo| {
            c.lectura
                .as_ref()
                .filter(|v| v.id == id && v.repo == repo)
                .cloned()
                .ok_or_else(|| entrada("Pide de nuevo el lote con mapear_repo en este chat."))
        })
    };
    let v = actual()?;
    let fragmento = leer(&v)?;
    actual()?;
    Ok(fragmento)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn invitacion_exige_clave_y_caduca_en_el_limite() {
        let creada = Instant::now();
        let invitacion = Invitacion {
            huella: sha(b"unica"),
            creada,
        };
        assert!(!invitacion.coincide("otra", creada));
        assert!(invitacion.coincide("unica", creada));
        assert!(!invitacion.coincide("unica", creada + PENDIENTE));
    }

    #[test]
    fn caduca_tanto_el_codigo_como_el_permiso_de_la_persona() {
        let ahora = Instant::now();
        let mut c = Cliente {
            origen: None,
            movil: false,
            canal: Default::default(),
            lectura: None,
            id: Uuid::new_v4().to_string(),
            nombre: "Colaborador".into(),
            sesion: "s".into(),
            documento: "d".into(),
            permiso: None,
            duracion: Duracion::Minutos,
            fecha: ahora,
            consulta: None,
            dialogos: false,
        };
        let canal = Arc::new(());
        c.consulta = Some((ahora, Arc::downgrade(&canal)));
        assert_eq!(c.actividad(ahora), "reciente");
        assert_eq!(c.actividad(ahora + Duration::from_secs(60)), "inactiva");
        drop(canal);
        assert_eq!(c.actividad(ahora), "cerrada");
        assert!(c.vigente(ahora));
        assert!(!c.vigente(ahora + PENDIENTE));
        c.permiso = Some(Permiso::Explorar);
        assert!(c.vigente(ahora + PENDIENTE));
        assert!(!c.vigente(ahora + VIGENCIA));
        c.duracion = Duracion::Sesion;
        assert!(c.vigente(ahora + VIGENCIA * 3));
        assert!(permiso("iniciar_ejecucion") > c.permiso);
        assert!(permiso("proponer") > c.permiso);
        assert!(permiso("aprobar").is_none());
    }
}
