//! La preferencia pertenece al taller en memoria. Las entregas siguen siendo idempotentes por lote.
use serde_json::{Value, json};
#[derive(Default)]
pub(super) struct Cola {
    reserva: Option<(String, String)>,
    espera: Option<(String, String)>,
    turno_regular: bool,
}
impl Cola {
    pub fn solicitar(&mut self, sesion: &str, id: &str) {
        self.espera = if self
            .reserva
            .as_ref()
            .is_some_and(|(_, actual)| actual == id)
        {
            None
        } else {
            Some((sesion.to_owned(), id.to_owned()))
        };
    }
    pub fn salir(&mut self, sesion: &str) {
        if self.espera.as_ref().is_some_and(|(s, _)| s == sesion) {
            self.espera = None;
        }
    }
    pub fn reservar<'a>(&mut self, lote: &str, pendientes: &[&'a str]) -> Option<&'a str> {
        if let Some(id) = self.reservada(lote) {
            return pendientes.iter().copied().find(|&p| p == id);
        }
        let normal = *pendientes.first()?;
        let pedida = self
            .espera
            .as_ref()
            .and_then(|(_, id)| pendientes.iter().copied().find(|&p| p == id));
        let id = if self.turno_regular {
            normal
        } else {
            pedida.unwrap_or(normal)
        };
        self.turno_regular = id != normal;
        if pedida.is_none() || pedida == Some(id) {
            self.espera = None;
        }
        self.reserva = Some((lote.to_owned(), id.to_owned()));
        Some(id)
    }
    pub fn reservada(&self, lote: &str) -> Option<&str> {
        self.reserva
            .as_ref()
            .filter(|(r, _)| r == lote)
            .map(|(_, s)| s.as_str())
    }
    pub fn estado(&self, lote: &str) -> Value {
        json!({"en_revision":self.reservada(lote),"solicitada":self.espera.as_ref().map(|(_,id)|id),"turno_regular":self.turno_regular})
    }
}
#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn la_reserva_congela_el_turno_y_alterna_en_presencia_de_demanda() {
        let mut c = Cola::default();
        let pendientes = ["a", "b", "c", "d", "e"];
        assert_eq!(c.reservar("1", &pendientes), Some("a"));
        c.solicitar("s", "c");
        c.solicitar("s", "d");
        assert_eq!(c.reservar("1", &pendientes), Some("a"));
        assert_eq!(c.reservar("2", &pendientes[1..]), Some("d"));
        assert_eq!(c.reservada("1"), None);
        c.solicitar("s", "e");
        assert_eq!(c.reservar("3", &["b", "c", "e"]), Some("b"));
        assert_eq!(c.reservar("4", &["c", "e"]), Some("e"));
        assert_eq!(c.reservar("5", &["c"]), Some("c"));
    }
    #[test]
    fn cambiar_de_sesion_retira_solo_la_preferencia() {
        let mut c = Cola::default();
        c.reservar("a", &["1", "2", "3"]);
        c.solicitar("vieja", "3");
        c.salir("vieja");
        assert_eq!(c.reservada("a"), Some("1"));
        assert_eq!(c.reservar("b", &["2", "3"]), Some("2"));
    }
}
