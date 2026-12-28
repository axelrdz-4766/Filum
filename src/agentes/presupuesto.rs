// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Se comparte entre las invocaciones de una sola serie. Si el registro no
//! puede persistir el gasto máximo, la petición todavía no salió del equipo.
use super::*;
use crate::ejecuciones::{entrada, json};
use std::{
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(serde::Serialize)]
pub(super) struct Presupuesto {
    #[serde(skip)]
    ruta: PathBuf,
    inicio: String,
    intento: String,
    sello: String,
    base: String,
    vence_ms: u64,
    limite: u32,
    llamadas: u32,
}

impl Control {
    pub(crate) fn presupuesto(&self, dir: &Path, id: &str, limite: u32) -> Result<(), Error> {
        let fin = SystemTime::now() + self.vence.saturating_duration_since(Instant::now());
        self.serie
            .set(Mutex::new(Presupuesto {
                ruta: dir.join("presupuesto.json"),
                inicio: id.into(),
                intento: id.into(),
                sello: String::new(),
                base: String::new(),
                vence_ms: fin
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64,
                limite,
                llamadas: 0,
            }))
            .map_err(|_| entrada("Ya se reservó el presupuesto para otro intento."))
    }
    pub(crate) fn intento(&self, id: &str, sello: &str, base: &str) -> Result<(), Error> {
        let m = self
            .serie
            .get()
            .ok_or_else(|| entrada("Falta el presupuesto de la serie."))?;
        let mut p = m
            .lock()
            .map_err(|_| entrada("No se pudo reservar el intento."))?;
        if !p.sello.is_empty() && p.sello != sello {
            return Err(entrada("Cambió el acuerdo."));
        }
        p.intento = id.into();
        p.sello = sello.into();
        p.base = base.into();
        json(&p.ruta, &*p)
    }
    pub(crate) fn disponible(&self, maximo: u32) -> Result<(), Error> {
        self.comprobar()?;
        if self.llamadas.load(Ordering::Acquire) >= maximo {
            return Err(entrada(
                "Se alcanzó el límite de llamadas de esta operación. No se envió otra petición.",
            ));
        }
        Ok(())
    }
    pub(super) fn reservar(&self, maximo: u32) -> Result<(), Error> {
        self.disponible(maximo)?;
        let guard = self
            .serie
            .get()
            .map(|m| m.lock())
            .transpose()
            .map_err(|_| entrada("No se pudo registrar la reserva de llamadas."))?;
        let antes = self.llamadas
            .try_update(Ordering::AcqRel,Ordering::Acquire,|n| (n < maximo).then_some(n + 1))
            .map_err(|_|entrada("Se alcanzó el límite de llamadas de esta operación. No se envió otra petición."))?;
        if let Some(mut p) = guard {
            if p.limite != maximo || p.llamadas != antes || p.sello.is_empty() {
                return Err(entrada("Presupuesto incoherente."));
            }
            p.llamadas = antes + 1;
            let reserva = p.ruta.with_extension(format!("{}.json", p.llamadas));
            if reserva.exists() {
                return Err(entrada("La llamada ya se había reservado."));
            }
            json(&reserva, &*p)?;
            json(&p.ruta, &*p)?;
        }
        self.comprobar()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn una_reserva_sin_registro_impide_el_envio() {
        let dir = tempfile::tempdir().unwrap();
        let c = Control::default();
        c.presupuesto(dir.path(), "i", 2).unwrap();
        c.intento("i", "acuerdo", "version").unwrap();
        c.reservar(2).unwrap();
        let ruta = dir.path().join("presupuesto.json");
        fs::remove_file(&ruta).unwrap();
        fs::create_dir(&ruta).unwrap();
        assert!(c.reservar(2).is_err());
        assert!(c.disponible(2).is_err());
    }
}
