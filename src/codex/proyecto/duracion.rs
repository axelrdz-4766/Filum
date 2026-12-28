// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
use super::{Alta, Error, conflicto};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, Weak};
use uuid::Uuid;

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(in crate::codex) enum Duracion {
    Sesion,
    // Las versiones anteriores sólo concedían 30 minutos.
    #[default]
    Minutos,
    Indefinida,
}

// Sólo las vistas abiertas mantienen la sesión. El perfil local no puede
// reconstruirla después de cerrar la última vista o reiniciar el proceso.
static ABIERTAS: LazyLock<Mutex<HashMap<String, Weak<String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub(in crate::codex) fn abrir(id: &str) -> Result<Arc<String>, Error> {
    let mut vistas = ABIERTAS.lock().map_err(|_| conflicto())?;
    vistas.retain(|_, v| v.strong_count() > 0);
    let entrada = vistas.entry(id.to_owned()).or_default();
    if let Some(activa) = entrada.upgrade() {
        return Ok(activa);
    }
    let token = Arc::new(Uuid::new_v4().to_string());
    *entrada = Arc::downgrade(&token);
    Ok(token)
}

impl Alta {
    pub(super) fn vigente(&self, copia: &str, ahora: u64) -> bool {
        match self.duracion {
            Duracion::Minutos => self.hasta > ahora,
            Duracion::Indefinida => true,
            Duracion::Sesion => self.sesion.as_ref().is_some_and(|id| {
                ABIERTAS.lock().is_ok_and(|vistas| {
                    vistas.get(copia).and_then(Weak::upgrade).as_deref() == Some(id)
                })
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codex::accesos::Permiso;

    #[test]
    fn la_ultima_vista_termina_la_sesion_de_esa_copia() -> Result<(), Error> {
        let a = abrir("a")?;
        let b = abrir("a")?;
        let mut alta = Alta {
            modo: Default::default(),
            revision: String::new(),
            reserva: None,
            duracion: Duracion::Sesion,
            sesion: Some((*a).clone()),
            hasta: 0,
            permiso: Permiso::Explorar,
        };
        drop(a);
        assert!(alta.vigente("a", 7200));
        assert!(!alta.vigente("b", 7200));
        drop(b);
        let _nueva = abrir("a")?;
        assert!(!alta.vigente("a", 7201));
        alta.duracion = Duracion::Minutos;
        alta.hasta = 1800;
        assert!(alta.vigente("a", 1799));
        assert!(!alta.vigente("a", 1800));
        Ok(())
    }
}
