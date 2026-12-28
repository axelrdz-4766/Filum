//! Contrato de una lectura por acción. Un límite señala la última evidencia,
//! sin convertir una transición desconocida en un resultado del algoritmo.
use crate::{
    documentos::Ficha,
    registro::Error,
    semantica::{ClaseDesenlace, Flujo, TipoPaso, TipoRelacion},
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Revision {
    pub tipo: Tipo,
    pub actor: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub condiciones: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub propiedades: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disparadores: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub limites: Vec<Limite>,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Tipo {
    Lineal,
    Documental,
    Recorrido,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Limite {
    pub desde: String,
    pub salida: String,
    pub pregunta: String,
}

/// Las reglas ya dibujadas crean sus propias notas. Las notas previas conservan su
/// identidad literal: una sola decisión genérica nunca acredita dos condiciones.
pub fn completar_notas(
    ficha: &mut serde_json::Value,
    mut anteriores: Vec<serde_json::Value>,
) -> Result<(), Error> {
    use serde_json::{Value, json};
    let error = || Error::Entrada("Usa textos en decisiones y un objeto en condiciones".into());
    let notas = ficha["decisiones"].as_array().ok_or_else(error)?;
    for nota in notas {
        if !nota.is_string() {
            return Err(error());
        }
        if !anteriores.contains(nota) {
            anteriores.push(nota.clone());
        }
    }
    let mut condiciones = ficha["profundidad"]
        .get("condiciones")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let enlaces = condiciones.as_object_mut().ok_or_else(error)?;
    if ficha["profundidad"]["tipo"] == "recorrido" {
        for paso in ficha["flujo"]["pasos"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| p["tipo"] == "decision")
        {
            if enlaces.values().any(|v| v == &paso["id"]) {
                continue;
            }
            let Some(regla) = paso["regla"].as_str().filter(|r| !r.trim().is_empty()) else {
                continue;
            };
            let nombre = paso["nombre"].as_str().unwrap_or_default();
            let texto = anteriores
                .iter()
                .filter_map(Value::as_str)
                .find(|n| *n == nombre || *n == regla)
                .unwrap_or(regla);
            enlaces
                .entry(texto.to_owned())
                .or_insert_with(|| paso["id"].clone());
        }
    }
    for texto in enlaces.keys().map(String::as_str).chain(
        ficha["profundidad"]["propiedades"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str),
    ) {
        if !anteriores.iter().any(|nota| nota == texto) {
            anteriores.push(json!(texto));
        }
    }
    if !enlaces.is_empty() {
        ficha["profundidad"]["condiciones"] = condiciones;
    }
    ficha["decisiones"] = anteriores.into();
    Ok(())
}

fn alcanzables<'a>(
    mut cola: Vec<&'a str>,
    conexiones: &HashMap<&'a str, Vec<&'a str>>,
) -> HashSet<&'a str> {
    let mut vistos = HashSet::new();
    while let Some(id) = cola.pop() {
        if vistos.insert(id)
            && let Some(siguientes) = conexiones.get(id)
        {
            cola.extend(siguientes);
        }
    }
    vistos
}

fn lectura_coherente(f: &Flujo, directas: &HashMap<&str, Vec<&str>>) -> bool {
    if f.lectura.is_empty() {
        return false;
    }
    let mut anterior = f.inicio.as_str();
    let mut vistos = HashSet::new();
    f.lectura.iter().all(|id| {
        let es_paso = f.pasos.iter().any(|p| &p.id == id);
        let sigue = es_paso
            && vistos.insert(id)
            && alcanzables(vec![anterior], directas).contains(id.as_str());
        anterior = id;
        sigue
    })
}

/// Antes de publicar una revisión, distingue las preguntas descriptivas de las
/// salidas y obtiene una guía continua a partir de las secuencias entregadas.
pub fn preparar_recorrido(ficha: &mut serde_json::Value) -> Result<(), Error> {
    if ficha["profundidad"]["tipo"] != "recorrido" {
        return Ok(());
    }
    let f = Flujo::deserialize(&ficha["flujo"])
        .map_err(|e| Error::Entrada(format!("Flujo inválido: {e}")))?;
    let mut directas = HashMap::new();
    for r in f
        .relaciones
        .iter()
        .filter(|r| r.tipo == TipoRelacion::Secuencia)
    {
        directas
            .entry(r.desde.as_str())
            .or_insert_with(Vec::new)
            .push(r.hasta.as_str());
    }
    for limite in ficha["profundidad"]["limites"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if let Some(desde) = limite["desde"].as_str()
            && directas.contains_key(desde)
            && f.pasos
                .iter()
                .any(|p| p.id == desde && p.tipo != TipoPaso::Decision)
        {
            return Err(Error::Entrada(format!(
                "{desde} ya tiene una continuación. Para una alternativa indica la decisión que la distingue; para una duda descriptiva usa preguntas_abiertas en el cierre."
            )));
        }
    }
    if lectura_coherente(&f, &directas) {
        return Ok(());
    }
    let inicio = f.inicio.as_str();
    let mut anteriores = HashMap::from([(inicio, None)]);
    let mut cola = VecDeque::from([inicio]);
    while let Some(id) = cola.pop_front() {
        for &destino in directas.get(id).into_iter().flatten() {
            if let std::collections::hash_map::Entry::Vacant(v) = anteriores.entry(destino) {
                v.insert(Some(id));
                cola.push_back(destino);
            }
        }
    }
    let desenlaces = f
        .desenlaces
        .iter()
        .filter(|d| d.clase == ClaseDesenlace::Efecto)
        .chain(&f.desenlaces)
        .filter_map(|d| d.paso.as_deref());
    let limites = ficha["profundidad"]["limites"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| l["desde"].as_str());
    let mut actual = desenlaces
        .chain(limites)
        .find(|p| anteriores.contains_key(p))
        .unwrap_or(inicio);
    let mut lectura = vec![];
    loop {
        if f.pasos.iter().any(|p| p.id == actual) {
            lectura.push(actual.to_owned());
        }
        match anteriores[actual] {
            Some(padre) => actual = padre,
            None => break,
        }
    }
    lectura.reverse();
    ficha["flujo"]["lectura"] = serde_json::json!(lectura);
    Ok(())
}

impl Revision {
    pub fn validar(&self, ficha: &Ficha) -> Result<(), Error> {
        let error = |m: &str| Error::Entrada(format!("Profundidad de {}: {m}", ficha.id));
        if self.actor.trim().is_empty() {
            return Err(error("identifica quién inicia la acción"));
        }
        let notas: HashSet<_> = ficha
            .extra
            .get("decisiones")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
            .filter_map(|n| n.as_str())
            .collect();
        let clasificadas: HashSet<_> = self
            .condiciones
            .keys()
            .chain(&self.propiedades)
            .map(String::as_str)
            .collect();
        if notas != clasificadas
            || clasificadas.len() != self.condiciones.len() + self.propiedades.len()
        {
            return Err(error(&format!(
                "Copia cada texto literal de decisiones una sola vez en condiciones o propiedades. Sin clasificar: {:?}. No figuran en decisiones: {:?}.",
                notas.difference(&clasificadas).collect::<Vec<_>>(),
                clasificadas.difference(&notas).collect::<Vec<_>>()
            )));
        }
        if self.tipo != Tipo::Recorrido {
            if ficha.flujo.is_some()
                || !self.condiciones.is_empty()
                || !self.limites.is_empty()
                || !self.disparadores.is_empty()
            {
                return Err(error(
                    "una ficha breve no puede cerrar un recorrido con salidas",
                ));
            }
            return Ok(());
        }
        let f = ficha
            .flujo
            .as_ref()
            .ok_or_else(|| error("falta el flujo"))?;
        let pasos: HashMap<_, _> = f.pasos.iter().map(|p| (p.id.as_str(), p)).collect();
        let decisiones: HashSet<_> = f
            .pasos
            .iter()
            .filter(|p| p.tipo == TipoPaso::Decision)
            .map(|p| p.id.as_str())
            .collect();
        let mapeadas: HashSet<_> = self.condiciones.values().map(String::as_str).collect();
        if mapeadas.len() != self.condiciones.len() {
            let mut por_paso = BTreeMap::<_, Vec<_>>::new();
            for (nota, paso) in &self.condiciones {
                por_paso.entry(paso).or_default().push(nota);
            }
            por_paso.retain(|_, notas| notas.len() > 1);
            return Err(error(&format!(
                "Varias notas apuntan al mismo paso: {por_paso:?}. Conserva las notas previas literales. Si son predicados distintos, dibuja sus decisiones; para una regla nueva basta escribirla en su paso."
            )));
        }
        if decisiones != mapeadas {
            return Err(error(&format!(
                "Cada condición requiere un paso de decisión propio. Decisiones del flujo: {decisiones:?}. IDs en condiciones: {mapeadas:?}"
            )));
        }
        let mut directas = HashMap::new();
        let mut inversas = HashMap::new();
        let mut etiquetas: HashMap<&str, HashSet<String>> = HashMap::new();
        let mut finales = Vec::new();
        for r in f
            .relaciones
            .iter()
            .filter(|r| r.tipo == TipoRelacion::Secuencia)
        {
            directas
                .entry(r.desde.as_str())
                .or_insert_with(Vec::new)
                .push(r.hasta.as_str());
            inversas
                .entry(r.hasta.as_str())
                .or_insert_with(Vec::new)
                .push(r.desde.as_str());
            if decisiones.contains(r.desde.as_str())
                && (r.etiqueta.trim().is_empty()
                    || !etiquetas
                        .entry(&r.desde)
                        .or_default()
                        .insert(r.etiqueta.trim().to_lowercase()))
            {
                return Err(error("distingue las salidas de la decisión"));
            }
        }
        for l in &self.limites {
            if !pasos.contains_key(l.desde.as_str())
                || l.salida.trim().is_empty()
                || l.pregunta.trim().is_empty()
                || !etiquetas
                    .entry(&l.desde)
                    .or_default()
                    .insert(l.salida.trim().to_lowercase())
            {
                return Err(error(
                    "el límite necesita último paso, salida distinta y pregunta pendiente",
                ));
            }
            finales.push(l.desde.as_str());
        }
        let mut inicios = vec![f.inicio.as_str()];
        let mut unicos = HashSet::from([f.inicio.as_str()]);
        for disparador in &self.disparadores {
            if !pasos.contains_key(disparador.as_str()) || !unicos.insert(disparador.as_str()) {
                return Err(error("disparador desconocido"));
            }
            inicios.push(disparador);
        }
        let visitados = alcanzables(inicios, &directas);
        for d in &f.desenlaces {
            let fin = d
                .paso
                .as_deref()
                .ok_or_else(|| error("usa limites para una salida sin desenlace conocido"))?;
            if !visitados.contains(fin)
                || pasos
                    .get(fin)
                    .is_some_and(|p| p.tipo != TipoPaso::Resultado && p.accion.is_none())
            {
                return Err(error(
                    "el desenlace debe identificar un resultado alcanzable o un relevo",
                ));
            }
            finales.push(fin);
        }
        let documentados: HashSet<_> = f
            .desenlaces
            .iter()
            .filter_map(|d| d.paso.as_deref())
            .collect();
        for p in &f.pasos {
            if !visitados.contains(p.id.as_str())
                || p.actor.as_ref().is_none_or(|a| a.trim().is_empty())
                || !p
                    .fuentes
                    .iter()
                    .any(|f| f.simbolo.as_ref().is_some_and(|s| !s.trim().is_empty()))
            {
                return Err(error(&format!(
                    "{} necesita un camino desde el disparador, actor y cita",
                    p.id
                )));
            }
            if p.tipo == TipoPaso::Decision
                && (p.regla.as_deref().is_none_or(|s| s.trim().is_empty())
                    || etiquetas.get(p.id.as_str()).map_or(0, HashSet::len) < 2)
            {
                return Err(error(&format!(
                    "{} necesita regla y al menos dos salidas distintas",
                    p.id
                )));
            }
            if p.tipo == TipoPaso::Resultado && !documentados.contains(p.id.as_str()) {
                return Err(error("falta acreditar el desenlace del resultado"));
            }
        }
        let terminan = alcanzables(finales, &inversas);
        if !visitados.is_subset(&terminan) {
            return Err(error(
                "cada salida debe alcanzar un desenlace o un límite acreditado",
            ));
        }
        if !lectura_coherente(f, &directas) {
            return Err(error(
                "las anclas de lectura deben seguir un camino continuo",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::{Value, json};

    fn ficha() -> Value {
        let cita = json!({"ruta":"caja.ts","linea":1,"simbolo":"pagar","rol":"responsable","huella":"a".repeat(64)});
        let paso = |id, tipo| json!({"id":id,"nombre":id,"tipo":tipo,"actor":"Caja","fuentes":[cita],"regla":"¿Está disponible?"});
        let enlace = |id, desde, hasta, etiqueta| json!({"id":id,"desde":desde,"hasta":hasta,"etiqueta":etiqueta,"tipo":"secuencia","fuentes":[cita]});
        json!({"id":"cobrar","nombre":"Cobrar","decisiones":["Disponible","Moneda EUR"],"profundidad":{
            "tipo":"recorrido","actor":"Cliente","condiciones":{"Disponible":"decidir"},"propiedades":["Moneda EUR"],
            "disparadores":["evento"],"limites":[{"desde":"decidir","salida":"No disponible","pregunta":"¿Quién recibe el rechazo?"}]
        },"flujo":{"inicio":"decidir","pasos":[paso("decidir","decision"),paso("evento","accion"),paso("fin","resultado")],
            "lectura":["decidir","fin"],"relaciones":[enlace("r1","decidir","fin","Disponible"),enlace("r2","evento","fin","Confirmación")],
            "desenlaces":[{"clase":"efecto","condicion":"Confirmado","paso":"fin","fuentes":[cita]}]}})
    }
    fn validar(v: Value) -> Result<(), Error> {
        let ficha: Ficha = serde_json::from_value(v).unwrap();
        ficha.profundidad.as_ref().unwrap().validar(&ficha)
    }
    #[test]
    fn las_reglas_nuevas_no_requieren_duplicar_texto_y_no_ocultan_notas_previas() {
        let mut v = ficha();
        v["flujo"]["pasos"][0]["regla"] = json!("Disponible");
        v["profundidad"]["condiciones"] = json!({});
        completar_notas(&mut v, vec![]).unwrap();
        assert_eq!(v["profundidad"]["condiciones"]["Disponible"], "decidir");
        assert!(validar(v.clone()).is_ok());
        completar_notas(&mut v, vec![json!("También caducó")]).unwrap();
        assert!(validar(v).is_err());
    }
    #[test]
    fn la_incidencia_identifica_las_notas_duplicadas_y_los_limites_sin_alternativa() {
        let mut v = ficha();
        v["decisiones"]
            .as_array_mut()
            .unwrap()
            .push(json!("Sigue disponible"));
        v["profundidad"]["condiciones"]["Sigue disponible"] = json!("decidir");
        let Err(Error::Entrada(mensaje)) = validar(v) else {
            panic!("Se esperaba el detalle del duplicado")
        };
        assert!(
            mensaje.contains("decidir")
                && mensaje.contains("Disponible")
                && mensaje.contains("Sigue disponible")
        );
        let mut v = ficha();
        v["profundidad"]["limites"].as_array_mut().unwrap().push(json!({
            "desde":"evento","salida":"Nombre sin identificar","pregunta":"¿Qué etiqueta usa el control?"
        }));
        assert!(
            matches!(preparar_recorrido(&mut v), Err(Error::Entrada(mensaje)) if mensaje.contains("evento ya tiene una continuación"))
        );
    }
    #[test]
    fn una_guia_que_mezcla_disparadores_se_proyecta_sin_crear_flechas() {
        let mut v = ficha();
        let relaciones = v["flujo"]["relaciones"].clone();
        v["flujo"]["lectura"] = json!(["decidir", "evento", "fin"]);
        preparar_recorrido(&mut v).unwrap();
        assert_eq!(v["flujo"]["lectura"], json!(["decidir", "fin"]));
        assert_eq!(v["flujo"]["relaciones"], relaciones);
        assert!(validar(v).is_ok());
    }
    #[test]
    fn confluencia_limite_y_disparador_independiente() {
        assert!(validar(ficha()).is_ok());
        let mut v = ficha();
        v["profundidad"]["limites"][0]["desde"] = json!("ausente");
        assert!(validar(v).is_err());
        let mut v = ficha();
        v["profundidad"]["disparadores"] = json!([]);
        assert!(validar(v).is_err());
        let mut v = ficha();
        v["flujo"]["relaciones"][1]["hasta"] = json!("evento");
        assert!(validar(v).is_err());
    }
    #[test]
    fn condicion_sin_salidas_y_mencion_sin_paso() {
        let mut v = ficha();
        v["profundidad"]["limites"] = json!([]);
        assert!(validar(v).is_err());
        let mut v = ficha();
        v["decisiones"]
            .as_array_mut()
            .unwrap()
            .push(json!("Caducó"));
        assert!(validar(v).is_err());
        let mut v = ficha();
        v["flujo"]["relaciones"][0]["tipo"] = json!("uso");
        assert!(validar(v).is_err());
    }
}
