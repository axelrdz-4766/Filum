// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! La autorización pertenece a una ventana y a un destino ya elegidos.
//! Nunca se toma del archivo ni del texto de una herramienta.
use super::*;
use crate::ejecuciones::{Modo, entrada};
use std::path::Path;

#[derive(Clone, Serialize, Deserialize, PartialEq)]
struct Alcance {
    sesion: String,
    documento_id: String,
    perfil_id: String,
    proyecto: PathBuf,
    rama: String,
}
#[derive(Deserialize)]
pub(super) struct Solicitud {
    modo: Modo,
    confirmado: bool,
    #[serde(default)]
    correcciones: u8,
    #[serde(flatten)]
    alcance: Alcance,
}
#[derive(Clone)]
pub(super) struct Permiso {
    id: Uuid,
    correcciones: u8,
    modo: Modo,
    alcance: Alcance,
}
pub(super) type Temporal = Arc<Mutex<Option<Permiso>>>;

impl Taller {
    pub(super) fn revocar_modo(&self) -> Result<(), Error> {
        *self.autonomia.lock().map_err(|_| conflicto())? = None;
        Ok(())
    }
    fn alcance_modo(&self, datos: &Value) -> Option<Alcance> {
        let e = self.estado().ok()?;
        let v = &e.as_ref()?.vista;
        let proyecto = self.destino(v).ok()?;
        let rama = registro::rama(&proyecto).ok()?;
        if rama != v.rama || rama == registro::ARCHIVO_LOCAL || datos["proyecto"] != json!(proyecto)
        {
            return None;
        }
        Some(Alcance {
            sesion: v.sesion.clone(),
            documento_id: v.documento.id.clone(),
            perfil_id: datos["activo"].as_str()?.into(),
            proyecto,
            rama,
        })
    }
    pub(super) fn perfiles_con_modo(&self, mut datos: Value) -> Result<Value, Error> {
        let alcance = self.alcance_modo(&datos);
        let mut guard = self.autonomia.lock().map_err(|_| conflicto())?;
        if guard
            .as_ref()
            .is_some_and(|p| Some(&p.alcance) != alcance.as_ref())
        {
            *guard = None;
        }
        datos["modo"] = json!(guard.as_ref().map(|p| p.modo).unwrap_or_default());
        datos["alcance_modo"] = json!(alcance);
        Ok(datos)
    }
    pub(super) fn permiso_de_boton(
        &self,
        modo: Modo,
        boton: bool,
        sesion: &str,
        doc: &str,
        repo: &Path,
    ) -> Result<Option<(Uuid, u8)>, Error> {
        if !boton || self.llamada.is_some() {
            return if modo == Modo::Controlado {
                Ok(None)
            } else {
                Err(entrada("El chat usa el modo controlado."))
            };
        }
        let datos = self.conexiones.consultar(repo, None)?;
        let destino = self.alcance_modo(&datos);
        let permiso = self.autonomia.lock().map_err(|_| conflicto())?;
        match permiso.as_ref() {
            None if modo == Modo::Controlado => Ok(None),
            Some(p)
                if p.modo == modo
                    && p.alcance.sesion == sesion
                    && p.alcance.documento_id == doc
                    && destino.as_ref() == Some(&p.alcance) =>
            {
                Ok(Some((p.id, p.correcciones)))
            }
            _ => Err(entrada(
                "Revisa el modo activo en Configuración. Cambió la autorización de la pizarra.",
            )),
        }
    }
    pub(super) fn comprobar_modo(&self, id: Uuid, repo: &Path) -> Result<(), Error> {
        let datos = self.conexiones.consultar(repo, None)?;
        let destino = self.alcance_modo(&datos);
        if self
            .autonomia
            .lock()
            .map_err(|_| conflicto())?
            .as_ref()
            .is_none_or(|p| p.id != id || destino.as_ref() != Some(&p.alcance))
        {
            return Err(Error::Conflicto(
                "La autorización cambió. El intento se ha detenido.".into(),
            ));
        }
        Ok(())
    }
}
pub(super) async fn configurar(
    State(t): State<Taller>,
    Json(q): Json<Solicitud>,
) -> Result<Json<Value>, Error> {
    bloquear(move || {
        if t.llamada.is_some() {
            return Err(conflicto());
        }
        let mut datos = t.conexiones.consultar(&t.proyecto(), None)?;
        if t.alcance_modo(&datos).as_ref() != Some(&q.alcance) {
            return Err(entrada(
                "Revisa la rama, el perfil y la pizarra antes de activar el modo.",
            ));
        }
        if q.correcciones > 2 || (q.modo == Modo::Controlado && q.correcciones > 0) {
            return Err(entrada("Solo YOLO admite hasta dos correcciones."));
        }
        let permiso = match q.modo {
            Modo::Controlado => None,
            Modo::Asistido | Modo::Directo => {
                if !q.confirmado {
                    return Err(entrada("Confirma los riesgos antes de activar el modo."));
                }
                if datos["operaciones"]
                    .as_array()
                    .is_some_and(|a| !a.is_empty())
                {
                    return Err(entrada("Espera a que termine el trabajo o pulsa Detener."));
                }
                if q.modo == Modo::Asistido {
                    crate::ejecuciones::aislamiento::comprobar()?;
                } else {
                    crate::ejecuciones::comprobar_acceso(&q.alcance.proyecto)?;
                }
                if t.alcance_modo(&t.conexiones.consultar(&t.proyecto(), None)?)
                    .as_ref()
                    != Some(&q.alcance)
                {
                    return Err(conflicto());
                }
                Some(Permiso {
                    id: Uuid::new_v4(),
                    modo: q.modo,
                    correcciones: q.correcciones,
                    alcance: q.alcance,
                })
            }
        };
        *t.autonomia.lock().map_err(|_| conflicto())? = permiso;
        datos["mensaje"] = json!(match q.modo {
            Modo::Controlado => "Controlado activado.",
            Modo::Asistido => "YOLO asistido activo solo en esta sesión y rama.",
            Modo::Directo => "YOLO directo activo solo en esta sesión y rama.",
        });
        t.perfiles_con_modo(datos)
    })
    .await
    .map(Json)
}
