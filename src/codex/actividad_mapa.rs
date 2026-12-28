// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Entre dos herramientas de MCP sólo sabemos que se pidió un lote. No hay
//! telemetría del razonamiento del cliente ni un proceso local que supervisar.
use super::*;

pub(super) struct Actividad {
    turno: Uuid,
    cliente: String,
    etapa: &'static str,
    accion: Option<String>,
    lectura: Option<String>,
    consultas: u64,
    desde: Instant,
}

impl Actividad {
    pub fn comenzar(a: &mut Activa, t: &Taller, etapa: &'static str) -> Uuid {
        let turno = Uuid::new_v4();
        a.mapeo = Some(Self {
            turno,
            cliente: t
                .llamada
                .as_ref()
                .map_or_else(|| "Chat".to_owned(), |l| l.nombre.clone()),
            etapa,
            accion: None,
            lectura: None,
            consultas: 0,
            desde: Instant::now(),
        });
        turno
    }
    pub fn resolver(a: &mut Activa, turno: Uuid, resultado: &Result<Value, Error>) {
        let Some(evento) = a.mapeo.as_mut().filter(|p| p.turno == turno) else {
            return;
        };
        evento.desde = Instant::now();
        match resultado {
            Err(_) => evento.etapa = "rechazado",
            Ok(v)
                if v["ampliacion"] == true || v["por_revisar"].as_u64().is_some_and(|n| n > 0) =>
            {
                evento.etapa = "esperando";
                evento.accion = v["accion_pendiente"].as_str().map(str::to_owned);
                evento.lectura = v["lectura"]["id"].as_str().map(str::to_owned);
            }
            Ok(v) if v["recibido"] == true && v["estado"] == "parcial" => {
                evento.etapa = "avance";
            }
            _ => a.mapeo = None,
        }
    }
    pub fn fragmento(&mut self, lectura: &str) {
        // Sólo el lote visible recibe actividad. Otra ventana de lectura o una
        // respuesta tardía no deben prolongar la espera del siguiente lote.
        if self.lectura.as_deref() == Some(lectura) {
            self.desde = Instant::now();
            self.consultas += 1;
        }
    }
    pub fn resumen(&self) -> Option<Value> {
        self.resumen_tras(self.desde.elapsed())
    }
    fn resumen_tras(&self, tiempo: Duration) -> Option<Value> {
        // Un lote puede tardar. Tras 90 s ofrecemos continuar sin inventar un fallo.
        let etapa = match (self.etapa, tiempo.as_secs()) {
            ("rechazado" | "avance", 12..) | (_, 300..) => return None,
            (_, 90..) => "sin_novedades",
            (etapa, _) => etapa,
        };
        Some(json!({
            "cliente": self.cliente,
            "etapa": etapa,
            "accion": self.accion,
            "consultas": self.consultas
        }))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silencio_no_es_fallo_ni_cierre() {
        let mut espera = Actividad {
            turno: Uuid::new_v4(),
            cliente: "chat".into(),
            etapa: "esperando",
            accion: None,
            lectura: Some("actual".into()),
            consultas: 0,
            desde: Instant::now(),
        };
        assert_eq!(
            espera.resumen_tras(Duration::from_secs(89)).unwrap()["etapa"],
            "esperando"
        );
        assert_eq!(
            espera.resumen_tras(Duration::from_secs(90)).unwrap()["etapa"],
            "sin_novedades"
        );
        assert!(espera.resumen_tras(Duration::from_secs(300)).is_none());
        espera.desde = Instant::now() - Duration::from_secs(100);
        espera.fragmento("anterior");
        assert_eq!(espera.resumen().unwrap()["etapa"], "sin_novedades");
        espera.fragmento("actual");
        let resumen = espera.resumen().unwrap();
        assert_eq!(resumen["etapa"], "esperando");
        assert_eq!(resumen["consultas"], 1);
        assert!(resumen.get("lectura").is_none());
        espera.etapa = "avance";
        assert!(espera.resumen_tras(Duration::from_secs(12)).is_none());
    }
}
