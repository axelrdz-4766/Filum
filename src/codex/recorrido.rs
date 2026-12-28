//! La visita es transitoria. Los nombres vuelven a leerse del dibujo de esta sesión.
use super::{NivelMapa, Value, Vista, json};
use crate::documentos::Conexion;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Recorrido {
    total: usize,
    visitas: Vec<Visita>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    referencia: Option<Referencia>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Referencia {
    // Número de paso visible, empieza en 1 y distingue las vueltas a la misma decisión.
    desde: usize,
    visitas: Vec<Visita>,
}
#[derive(Clone, Deserialize, Serialize)]
struct Visita {
    id: String,
    mediante: Option<String>,
}

impl Vista {
    pub(super) fn camino_elegido(&self) -> Option<Value> {
        let r = self.recorrido.as_ref()?;
        let n = r.visitas.len();
        if n == 0 || n != r.total.min(12) || self.seleccion.as_ref() != Some(&r.visitas.last()?.id)
        {
            return None;
        }
        let visitas = self.visitas_validadas(&r.visitas)?;
        let omitidas = r.total - n;
        let mut salida =
            json!({"tipo":"simulacion","total":r.total,"omitidas":omitidas,"visitas":visitas});
        if let Some(anterior) = r.referencia.as_ref()
            && let Some(i) = anterior
                .desde
                .checked_sub(1)
                .and_then(|k| k.checked_sub(omitidas))
            && (2..=12).contains(&anterior.visitas.len())
            && let Some(v) = r.visitas.get(i)
            && v.id == anterior.visitas[0].id
            && self
                .documento
                .conexiones
                .iter()
                .filter(|c| c.desde == v.id)
                .take(2)
                .count()
                == 2
            && let Some(camino) = self.visitas_validadas(&anterior.visitas)
        {
            salida["referencia"] = json!({"desde":anterior.desde,"visitas":camino});
        }
        if let Some(ciclo) = self.ciclo_visible(&r.visitas.last()?.id) {
            salida["ciclo"] = ciclo;
        }
        Some(salida)
    }

    // El agente consulta sólo la decisión de este nivel. Para el mapa, el
    // índice de lectura contiene secuencias, nunca relaciones de uso o grupo.
    fn ciclo_visible(&self, id: &str) -> Option<Value> {
        let secuencias = match &self.nivel {
            None => None,
            Some(NivelMapa::Accion { id }) => {
                let ficha = self.indice.iter().find(|f| &f.id == id)?;
                Some(
                    ficha
                        .relaciones
                        .iter()
                        .map(|r| (r.id.as_str(), (r.desde.as_str(), r.hasta.as_str())))
                        .collect::<HashMap<_, _>>(),
                )
            }
            _ => return None,
        };
        let enlaces = self.documento.conexiones.iter().filter(|c| {
            secuencias.as_ref().is_none_or(|indice| {
                c.id.strip_prefix("mapa:relacion:")
                    .and_then(|k| indice.get(k))
                    .is_some_and(|(a, b)| *a == c.desde && *b == c.hasta)
            })
        });
        ciclo(id, enlaces)
    }

    fn visitas_validadas(&self, ruta: &[Visita]) -> Option<Vec<Value>> {
        let mut visitas = Vec::with_capacity(ruta.len());
        for (i, v) in ruta.iter().enumerate() {
            let paso = self.documento.pasos.iter().find(|p| p.id == v.id)?;
            let por = if i == 0 {
                None
            } else {
                let via = v.mediante.as_ref()?;
                let enlace = self
                    .documento
                    .conexiones
                    .iter()
                    .find(|c| &c.id == via && c.desde == ruta[i - 1].id && c.hasta == v.id)?;
                Some(json!({"id":via,"etiqueta":enlace.etiqueta}))
            };
            visitas.push(json!({"id":paso.id,"nombre":paso.nombre,"por":por}));
        }
        Some(visitas)
    }
}

// Comprobación independiente de la vista. Primero buscamos todos los
// predecesores que pueden volver al paso. Después, una salida alcanzable
// fuera de ese conjunto, aunque pertenezca a otra decisión.
fn ciclo<'a>(id: &'a str, enlaces: impl Iterator<Item = &'a Conexion>) -> Option<Value> {
    let mut salidas = HashMap::<&str, Vec<&Conexion>>::new();
    let mut anteriores = HashMap::<&str, Vec<&str>>::new();
    for c in enlaces {
        salidas.entry(&c.desde).or_default().push(c);
        anteriores.entry(&c.hasta).or_default().push(&c.desde);
    }
    let opciones = salidas.get(id)?;
    let mut regresos = HashMap::from([(id, true)]);
    let mut cola = vec![id];
    while let Some(paso) = cola.pop() {
        for &antes in anteriores.get(paso).into_iter().flatten() {
            if !regresos.contains_key(antes) {
                regresos.insert(antes, regresos[paso] && salidas[antes].len() == 1);
                cola.push(antes);
            }
        }
    }
    if !opciones
        .iter()
        .any(|c| regresos.contains_key(c.hasta.as_str()))
    {
        return None;
    }
    let mut vistos = HashSet::from([id]);
    cola.push(id);
    let mut cerrado = true;
    'busqueda: while let Some(paso) = cola.pop() {
        for siguiente in salidas
            .get(paso)
            .into_iter()
            .flatten()
            .map(|c| c.hasta.as_str())
        {
            if !regresos.contains_key(siguiente) {
                cerrado = false;
                break 'busqueda;
            }
            if vistos.insert(siguiente) {
                cola.push(siguiente);
            }
        }
    }
    let lista: Vec<_> = opciones
        .iter()
        .take(8)
        .map(|c| {
            let regreso = regresos.get(c.hasta.as_str());
            json!({
                "conexion": c.id,
                "destino": c.hasta,
                "puede_volver": regreso.is_some(),
                "vuelve_sin_otra_eleccion": regreso == Some(&true)
            })
        })
        .collect();
    Some(json!({
        "paso": id,
        "sin_salida_en_este_nivel": cerrado,
        "omitidas": opciones.len() - lista.len(),
        "opciones": lista
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn una_relacion_de_uso_no_devuelve_el_flujo_a_la_pregunta() {
        let vista = json!({
            "sesion":"s", "version":"v", "nombre":"ruta.filum", "rama":"main", "seleccion":"a",
            "nivel":{"tipo":"accion","id":"envios"},
            "indice":[{"id":"envios","nombre":"Entregar","controles":[],"entradas_http":[],"pasos":[],
                "relaciones":[{"id":"ida","desde":"a","hasta":"b","etiqueta":"Sí","fuentes":[]}]}],
            "documento":{"formato":7,"id":"d","pasos":[
                {"id":"a","tipo":"decision","nombre":"¿Enviar?","x":0,"y":0},
                {"id":"b","tipo":"resultado","nombre":"Enviar","x":30,"y":10}],
                "conexiones":[{"id":"mapa:relacion:ida","desde":"a","hasta":"b","etiqueta":"Sí"},
                    {"id":"mapa:relacion:uso","desde":"b","hasta":"a","etiqueta":"Usa"}]},
            "recorrido":{"total":1,"visitas":[{"id":"a"}]}
        });
        let v: Vista = serde_json::from_value(vista).unwrap();
        assert!(v.camino_elegido().unwrap().get("ciclo").is_none());
    }

    #[test]
    fn resumir_pocas_salidas_sin_confundir_una_omitida_con_un_ciclo_cerrado() {
        let mut c = (0..17)
            .map(|n| Conexion {
                id: n.to_string(),
                desde: "p".into(),
                hasta: "p".into(),
                etiqueta: String::new(),
            })
            .collect::<Vec<_>>();
        c.last_mut().unwrap().hasta = "fin".into();
        let datos = ciclo("p", c.iter()).unwrap();
        assert_eq!(datos["omitidas"], 9);
        assert_eq!(datos["opciones"].as_array().unwrap().len(), 8);
        assert_eq!(datos["sin_salida_en_este_nivel"], false);
        assert!(ciclo("fin", c.iter()).is_none());
    }
    #[test]
    fn referencia_valida_desde_una_visita_visible_sin_invalidar_el_camino_principal() {
        let mut base = json!({
            "sesion":"s","version":"v","nombre":"ruta.filum","rama":"main","seleccion":"c",
            "documento":{"formato":7,"id":"d","pasos":[
                {"id":"a","tipo":"decision","nombre":"¿Enviar?","x":0,"y":0,"regla":""},
                {"id":"b","tipo":"resultado","nombre":"Avisar","x":30,"y":10,"regla":""},
                {"id":"c","tipo":"resultado","nombre":"Avisar","x":30,"y":80,"regla":""}],
                "conexiones":[{"id":"sí","desde":"a","hasta":"b","etiqueta":"Listo"},
                    {"id":"no","desde":"a","hasta":"c","etiqueta":"Error"}]},
            "recorrido":{"total":2,"visitas":[{"id":"a"},{"id":"c","mediante":"no"}],
              "referencia":{"desde":1,"visitas":[{"id":"a"},{"id":"b","mediante":"sí"}]}}
        });
        let leer = |v: &Value| {
            serde_json::from_value::<Vista>(v.clone())
                .unwrap()
                .camino_elegido()
                .unwrap()
        };
        assert_eq!(
            leer(&base)["referencia"]["visitas"][1]["por"]["etiqueta"],
            "Listo"
        );
        for i in [0, 2, 3, usize::MAX] {
            base["recorrido"]["referencia"]["desde"] = json!(i);
            assert!(leer(&base).get("referencia").is_none());
        }
        base["recorrido"]["referencia"]["desde"] = json!(1);
        base["recorrido"]["referencia"]["visitas"][1]["mediante"] = json!("no");
        assert!(leer(&base).get("referencia").is_none());
        assert_eq!(leer(&base)["visitas"][1]["id"], "c");
    }
    #[test]
    fn excluye_un_salto_ajeno_a_la_vista() {
        let mut base = json!({
            "sesion":"s","version":"v","nombre":"ruta.filum","rama":"main","seleccion":"b",
            "documento":{"formato":7,"id":"d","pasos":[
                {"id":"a","tipo":"accion","nombre":"Revisar","x":0,"y":0,"regla":""},
                {"id":"b","tipo":"resultado","nombre":"Salir","x":30,"y":10,"regla":""}],
                "conexiones":[{"id":"sí","desde":"a","hasta":"b","etiqueta":"Listo"}]},
            "recorrido":{"total":2,"visitas":[{"id":"a"},{"id":"b","mediante":"sí"}]}
        });
        let validar = |q: &Value| {
            serde_json::from_value::<Vista>(q.clone())
                .unwrap()
                .camino_elegido()
        };
        assert_eq!(validar(&base).unwrap()["visitas"][1]["nombre"], "Salir");
        base["seleccion"] = json!("a");
        assert!(validar(&base).is_none());
        base["seleccion"] = json!("b");
        base["recorrido"]["visitas"][1]["mediante"] = json!("no");
        assert!(validar(&base).is_none());
        base["recorrido"]["visitas"][1]["mediante"] = json!("sí");
        base["documento"]["conexiones"][0]["desde"] = json!("b");
        assert!(validar(&base).is_none());
    }
}
