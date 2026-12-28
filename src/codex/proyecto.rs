// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La raíz física y el perfil del equipo determinan qué proceso atiende al
//! cliente. El documento portable no puede registrar un comando ni un puerto.
mod activacion;
mod duracion;
pub(super) use activacion::huella;
use activacion::{Eleccion, Modo};
pub(super) use duracion::{Duracion, abrir};
mod clientes;
mod cursor;
mod eventos;
pub(super) use cursor::Cursor;
mod instalar;
pub(crate) use eventos::hook;
mod perfil;
mod permanente;
mod puente;

use super::*;
use crate::{ejecuciones::entrada, procedencia::sha};
use aws_lc_rs::hmac;
use perfil::{Alta, Copia, ahora};
pub(crate) use puente::stdio;
use std::{fs, path::Path};

// El cliente tiene que recibir la negativa antes de que descarte el control
// por falta de respuesta. Se reserva margen para arrancar el proceso.
const PLAZO_CLIENTE: Duration = Duration::from_secs(15);
const PLAZO_CONTROL: Duration = Duration::from_secs(8);

pub(super) struct Puerta {
    copia: Option<Copia>,
    puerto: u16,
    marca: String,
    #[cfg(windows)]
    anuncio: Mutex<Option<fs::File>>,
}
impl Puerta {
    pub fn nueva(repo: &Path, puerto: u16) -> Self {
        let s = Self {
            copia: Copia::desde(repo).ok(),
            puerto,
            marca: format!("ventana-{}.json", Uuid::new_v4()),
            #[cfg(windows)]
            anuncio: Mutex::new(None),
        };
        if let Some(c) = &s.copia
            && matches!(c.leer(), Ok(Some(_)))
        {
            let _ = s.anunciar(c);
            // Cambiar un puerto sólo si perfil, controles e integración siguen
            // siendo exactamente los que registró Filum.
            let _ = clientes::renovar_direccion(c, puerto);
        }
        s
    }
    fn anunciar(&self, c: &Copia) -> Result<(), Error> {
        let ruta = c.dir.join(&self.marca);
        #[cfg(windows)]
        {
            let mut anuncio = self.anuncio.lock().map_err(|_| conflicto())?;
            if anuncio.is_none() || !ruta.try_exists()? {
                *anuncio = Some(perfil::anunciar(&ruta, self.puerto)?);
            }
        }
        #[cfg(not(windows))]
        if !ruta.exists() {
            perfil::escribir(&ruta, None, self.puerto.to_string().as_bytes())?;
        }
        Ok(())
    }
    pub fn raiz(&self) -> Option<&Path> {
        self.copia.as_ref().map(|c| c.raiz.as_path())
    }
    pub(super) fn copia_id(&self) -> Option<&str> {
        self.copia.as_ref().map(|c| c.id.as_str())
    }
    pub fn corresponde(&self, id: &str) -> bool {
        self.copia.as_ref().is_some_and(|c| c.id == id)
    }
}
#[cfg(not(windows))]
impl Drop for Puerta {
    fn drop(&mut self) {
        if let Some(c) = &self.copia {
            let _ = fs::remove_file(c.dir.join(&self.marca));
        }
    }
}

fn estado(c: &Copia, p: Option<&perfil::Preferencias>) -> Value {
    let clientes = p
        .into_iter()
        .flat_map(|p| &p.clientes)
        .map(|(k, a)| json!({"cliente":k,"modo":a.modo,"guardada":a.reserva.as_ref().map(|r| &r.archivo),"vigente":a.vigente(&c.id,ahora()),"duracion":a.duracion,"permiso":a.permiso}))
        .collect::<Vec<_>>();
    json!({"nombre":c.raiz.file_name().and_then(|s|s.to_str()),"clientes":clientes})
}
pub(super) fn datos(t: &Taller) -> Option<Value> {
    let c = t.puerta.copia.as_ref()?;
    let p = c.leer().ok()?;
    Some(estado(c, p.as_ref()))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Configurar {
    cliente: String,
    activar: bool,
    #[serde(default)]
    detener: bool,
    permiso: Option<accesos::Permiso>,
    #[serde(default)]
    modo: Modo,
    #[serde(default)]
    duracion: Duracion,
}

pub(super) async fn configurar(
    State(t): State<Taller>,
    headers: axum::http::HeaderMap,
    Json(q): Json<Configurar>,
) -> Result<Json<Value>, Error> {
    let c = t
        .puerta
        .copia
        .as_ref()
        .ok_or_else(|| entrada("Abre la carpeta de tu proyecto."))?;
    let mut e = t.estado()?;
    let a = estado_compartido(&t, &mut e)?;
    if headers.get("X-Filum-Sesion").map(|h| h.as_bytes()) != Some(a.vista.sesion.as_bytes())
        || t.destino(&a.vista)? != c.raiz
        || Copia::desde(&t.repo)?.id != c.id
    {
        return Err(conflicto());
    }
    let _lock = c.bloquear()?;
    let mut p = c.leer()?.unwrap_or_default();
    if q.detener {
        let alta = p.clientes.get_mut(&q.cliente).ok_or_else(conflicto)?;
        alta.reserva = None;
        alta.modo = Modo::Automatica;
        c.guardar(&p)?;
        if q.cliente == "cursor" && !c.otras("cursor", true)? {
            instalar::ajustar("cursor", true, Some(t.puerta.puerto))?;
        }
    } else if q.activar {
        if q.modo == Modo::Permanente && q.duracion == Duracion::Sesion {
            return Err(entrada(
                "Para consultar al cerrar, elige 30 minutos o hasta desconectar.",
            ));
        }
        let reserva = if q.modo == Modo::Permanente {
            Some(permanente::Reserva::fijar(&t, &a.vista)?)
        } else {
            None
        };
        let permiso = q
            .permiso
            .ok_or_else(|| entrada("Elige el acceso para el proyecto."))?;
        let sesion = (q.duracion == Duracion::Sesion)
            .then(|| a.apertura.as_deref().cloned().ok_or_else(conflicto))
            .transpose()?;
        let http =
            (q.cliente == "cursor" && q.modo != Modo::Permanente && !c.otras("cursor", true)?)
                .then_some(t.puerta.puerto);
        instalar::ajustar(&q.cliente, true, http)?;
        p.clientes.insert(
            q.cliente,
            Alta {
                revision: Uuid::new_v4().to_string(),
                reserva,
                modo: q.modo,
                permiso,
                duracion: q.duracion,
                sesion,
                // Una versión antigua debe rechazar los plazos que no entiende.
                hasta: if q.duracion == Duracion::Minutos {
                    ahora() + 1800
                } else {
                    0
                },
            },
        );
        c.guardar(&p)?;
        t.puerta.anunciar(c)?;
    } else {
        p.vinculos
            .retain(|k, _| !k.starts_with(&format!("{}:", q.cliente)));
        if p.clientes.remove(&q.cliente).is_none() {
            return Err(conflicto());
        }
        c.guardar(&p)?;
        eventos::retirar(c, &q.cliente);
        if !c.otras(&q.cliente, false)? {
            instalar::ajustar(&q.cliente, false, None)?;
        }
    }
    drop(_lock);
    drop(e);
    // Si ya había más pizarras al instalar, el proceso debe seguir
    // siendo localizable al cerrar la que abrió el asistente.
    if q.activar
        && let Some(grupo) = t.grupo.get().and_then(|g| g.upgrade())
    {
        let ventanas = grupo.lock().map_err(|_| conflicto())?;
        for v in ventanas.iter() {
            if let Some(otra) = v.read().map_err(|_| conflicto())?.as_ref()
                && otra.puerta.corresponde(&c.id)
            {
                otra.puerta.anunciar(c)?;
            }
        }
    }
    Ok(Json(estado(c, Some(&p))))
}

fn firma(secreto: &str, m: &str) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secreto.as_bytes());
    sha(hmac::sign(&key, m.as_bytes()).as_ref())
}
fn hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}
#[derive(Deserialize)]
pub(super) struct Reto {
    id: String,
    nonce: String,
}

fn buscar(t: &TallerActivo, id: &str) -> Result<Copia, Error> {
    let grupo = t.1.lock().map_err(|_| conflicto())?;
    grupo
        .iter()
        .chain(std::iter::once(&t.0))
        .find_map(|v| {
            let ventana = v.read().ok()?.clone()?;
            let copia = ventana.puerta.copia.as_ref().filter(|c| c.id == id)?;
            let estado = ventana.estado().ok()?;
            estado
                .as_ref()
                .filter(|a| a.ultimo.elapsed() < Duration::from_secs(45))?;
            Some(copia.clone())
        })
        .ok_or_else(conflicto)
}
// Probar la identidad del servidor sin enviarle texto, id de conversación
// ni herramientas. Un puerto reaprovechado no conoce la clave local.
pub(super) async fn sondear(
    State(t): State<TallerActivo>,
    Json(r): Json<Reto>,
) -> Result<Json<Value>, Error> {
    if !hex(&r.id) || Uuid::parse_str(&r.nonce).is_err() {
        return Err(conflicto());
    }
    let instancia = t.2.get_or_init(Uuid::new_v4);
    let c = buscar(&t, &r.id)?;
    let p = c.leer()?.ok_or_else(conflicto)?;
    Ok(Json(
        json!({"instancia":instancia.to_string(),"prueba":firma(&p.secreto,&format!("reto:{instancia}:{}",r.nonce))}),
    ))
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Origen {
    pub id: String,
    pub cliente: String,
    pub hilo: String,
    pub alta: Alta,
    eleccion: Eleccion,
}
impl Origen {
    pub fn clave(&self) -> String {
        format!("local:{}:{}:{}", self.id, self.cliente, self.hilo)
    }
}

pub(super) fn identificar(
    t: &TallerActivo,
    encabezados: &axum::http::HeaderMap,
) -> Result<Option<Origen>, Error> {
    let Some(h) = encabezados.get("x-filum-origen") else {
        return Ok(None);
    };
    let valor = h.to_str().map_err(|_| conflicto())?;
    let (datos, prueba) = valor.rsplit_once('.').ok_or_else(conflicto)?;
    let mut campos = datos.split('.');
    let (Some(id), Some(cliente), Some(hilo), None) =
        (campos.next(), campos.next(), campos.next(), campos.next())
    else {
        return Err(conflicto());
    };
    if !hex(id) || !hex(hilo) {
        return Err(conflicto());
    }
    let copia = buscar(t, id)?;
    let p = copia.leer()?.ok_or_else(conflicto)?;
    if firma(&p.secreto, &format!("chat:{datos}")) != prueba {
        return Err(conflicto());
    }
    para_hilo(&p, id, cliente, hilo).map(Some)
}

fn para_hilo(
    p: &perfil::Preferencias,
    id: &str,
    cliente: &str,
    hilo: &str,
) -> Result<Origen, Error> {
    let alta = p.clientes.get(cliente).ok_or_else(conflicto)?.clone();
    Ok(Origen {
        id: id.into(),
        cliente: cliente.into(),
        hilo: hilo.into(),
        eleccion: p
            .vinculos
            .get(&format!("{cliente}:{hilo}"))
            .cloned()
            .unwrap_or_default(),
        alta,
    })
}
