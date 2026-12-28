use crate::{documentos::MapaDocumento, registro::Error};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path},
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Responsabilidad {
    pub id: String,
    pub nombre: String,
    pub proposito: String,
    pub acciones: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Flujo {
    pub inicio: String,
    pub pasos: Vec<PasoFlujo>,
    pub relaciones: Vec<Relacion>,
    /// Pasos del camino principal que explican los relevos entre participantes.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lectura: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub desenlaces: Vec<Desenlace>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Desenlace {
    pub condicion: String,
    pub clase: ClaseDesenlace,
    /// Puede faltar mientras el mapeador investiga la conexión con el resultado.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paso: Option<String>,
    pub fuentes: Vec<Fuente>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ClaseDesenlace {
    Efecto,
    Error,
    SinCambio,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PasoFlujo {
    pub id: String,
    pub nombre: String,
    pub tipo: TipoPaso,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub regla: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accion: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fuentes: Vec<Fuente>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TipoPaso {
    Accion,
    Decision,
    Resultado,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Relacion {
    pub id: String,
    pub desde: String,
    pub hasta: String,
    pub tipo: TipoRelacion,
    pub etiqueta: String,
    pub fuentes: Vec<Fuente>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TipoRelacion {
    Secuencia,
    Uso,
    Pertenencia,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Fuente {
    pub ruta: String,
    pub linea: u64,
    pub rol: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub simbolo: Option<String>,
    pub huella: String,
}

pub fn presente(mapa: &MapaDocumento) -> bool {
    !mapa.responsabilidades.is_empty()
        || !mapa.relaciones.is_empty()
        || mapa
            .acciones
            .values()
            .any(|ficha| ficha.flujo.is_some() || ficha.resumen.is_some())
}

fn fuente_valida(fuente: &Fuente) -> bool {
    !fuente.ruta.trim().is_empty()
        && Path::new(&fuente.ruta)
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
        && fuente.linea > 0
        && !fuente.rol.trim().is_empty()
        && fuente.huella.len() == 64
        && fuente.huella.bytes().all(|b| b.is_ascii_hexdigit())
}

fn validar_relaciones(
    alcance: &str,
    relaciones: &[Relacion],
    extremo_valido: impl Fn(&str) -> bool,
) -> Result<(), Error> {
    let mut ids = HashSet::new();
    for r in relaciones {
        if r.id.trim().is_empty() || !ids.insert(&r.id) {
            return Err(Error::Entrada(format!(
                "{alcance}: hay una relación sin identidad o con identidad repetida: {:?}.",
                r.id
            )));
        }
        if !extremo_valido(&r.desde) || !extremo_valido(&r.hasta) {
            return Err(Error::Entrada(format!(
                "{alcance}: la relación {} tiene un extremo desconocido ({} → {}).",
                r.id, r.desde, r.hasta
            )));
        }
        if r.fuentes.is_empty() || r.fuentes.iter().any(|f| !fuente_valida(f)) {
            return Err(Error::Entrada(format!(
                "{alcance}: la relación {} necesita fuentes relativas con línea, rol y huella.",
                r.id
            )));
        }
    }
    Ok(())
}

pub fn validar(mapa: &MapaDocumento) -> Result<(), Error> {
    let accion = |id: &str| mapa.acciones.contains_key(id);
    let mut grupos = HashSet::new();
    for r in &mapa.responsabilidades {
        let acciones: HashSet<_> = r.acciones.iter().collect();
        if r.id.trim().is_empty()
            || !grupos.insert(&r.id)
            || r.nombre.trim().is_empty()
            || r.proposito.trim().is_empty()
            || acciones.is_empty()
            || acciones.len() != r.acciones.len()
            || acciones.iter().any(|id| !accion(id))
        {
            return Err(Error::Entrada(format!(
                "Responsabilidad {:?}: revisa su identidad, propósito y acciones existentes.",
                r.id
            )));
        }
    }
    validar_relaciones("Mapa", &mapa.relaciones, accion)?;
    for (id, ficha) in &mapa.acciones {
        if ficha
            .resumen
            .as_ref()
            .is_some_and(|r| r.entrada.trim().is_empty() || r.resultado.trim().is_empty())
        {
            return Err(Error::Entrada(format!(
                "Acción {id}: el resumen necesita entrada y resultado"
            )));
        }
        if let Some(revision) = &ficha.profundidad {
            revision.validar(ficha)?;
        }
        let Some(flujo) = &ficha.flujo else { continue };
        let mut pasos = HashSet::new();
        for p in &flujo.pasos {
            if p.id.trim().is_empty()
                || p.nombre.trim().is_empty()
                || !pasos.insert(p.id.as_str())
                || accion(&p.id)
                || p.accion.as_deref().is_some_and(|ref_id| !accion(ref_id))
            {
                return Err(Error::Entrada(format!(
                    "Acción {id}: paso de flujo inválido o repetido: {:?}.",
                    p.id
                )));
            }
        }
        if flujo
            .pasos
            .iter()
            .flat_map(|p| &p.fuentes)
            .chain(flujo.desenlaces.iter().flat_map(|d| &d.fuentes))
            .any(|f| !fuente_valida(f))
            || flujo
                .desenlaces
                .iter()
                .any(|d| d.condicion.trim().is_empty() || d.fuentes.is_empty())
        {
            return Err(Error::Entrada(format!(
                "Acción {id}: revisa las condiciones y fuentes del recorrido"
            )));
        }
        if !pasos.contains(flujo.inicio.as_str()) {
            return Err(Error::Entrada(format!(
                "Acción {id}: el inicio debe identificar un paso de su flujo."
            )));
        }
        validar_relaciones(&format!("Acción {id}"), &flujo.relaciones, |extremo| {
            pasos.contains(extremo) || accion(extremo)
        })?;
    }
    Ok(())
}

fn pendientes_flujo(id: &str, flujo: &Flujo) -> Vec<String> {
    let pasos: HashMap<_, _> = flujo.pasos.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut salidas = HashMap::<_, Vec<_>>::new();
    for r in &flujo.relaciones {
        if r.tipo == TipoRelacion::Secuencia {
            salidas.entry(r.desde.as_str()).or_default().push(r);
        }
    }
    let mut dudas = Vec::new();
    let mut visitados = HashSet::new();
    let mut cola = vec![flujo.inicio.as_str()];
    let mut salida_conocida = false;
    let mut secuencia_conocida = false;
    while let Some(actual) = cola.pop() {
        if !visitados.insert(actual) {
            continue;
        }
        let Some(p) = pasos.get(actual) else {
            // Una secuencia que lleva a otra ficha tiene un destino navegable.
            salida_conocida = true;
            continue;
        };
        let siguientes = salidas.get(actual).map(Vec::as_slice).unwrap_or_default();
        secuencia_conocida |= !siguientes.is_empty();
        if p.tipo == TipoPaso::Resultado {
            salida_conocida = true;
        } else if siguientes.is_empty() {
            dudas.push(format!("{id}/{}: falta explicar la salida", p.id));
        }
        cola.extend(siguientes.iter().map(|r| r.hasta.as_str()));
    }
    for p in flujo.pasos.iter().filter(|p| p.tipo == TipoPaso::Decision) {
        if !visitados.contains(p.id.as_str()) {
            dudas.push(format!(
                "{id}/{}: la decisión no es alcanzable desde el inicio",
                p.id
            ));
        }
        let siguientes = salidas
            .get(p.id.as_str())
            .map(Vec::as_slice)
            .unwrap_or_default();
        let ramas: HashSet<_> = siguientes
            .iter()
            .map(|r| r.etiqueta.trim().to_lowercase())
            .filter(|etiqueta| !etiqueta.is_empty())
            .collect();
        if p.regla
            .as_deref()
            .is_none_or(|regla| regla.trim().is_empty())
            || ramas.len() < 2
            || ramas.len() != siguientes.len()
        {
            dudas.push(format!("{id}/{}: faltan la regla o ramas con nombre", p.id));
        }
    }
    dudas.extend(revisar_lectura(id, flujo, &pasos, &salidas, &visitados));
    if !secuencia_conocida || !salida_conocida {
        dudas.push(format!("{id}: no hay un resultado o destino alcanzable"));
    }
    dudas
}

fn revisar_lectura(
    id: &str,
    flujo: &Flujo,
    pasos: &HashMap<&str, &PasoFlujo>,
    salidas: &HashMap<&str, Vec<&Relacion>>,
    visitados: &HashSet<&str>,
) -> Vec<String> {
    let mut dudas = Vec::new();
    if flujo.lectura.is_empty() {
        dudas.push(format!("{id}: elige los pasos que explican quién hace qué"));
    }
    let mut anterior = flujo.inicio.as_str();
    let mut usados = HashSet::new();
    for ancla in &flujo.lectura {
        let acreditado = pasos.get(ancla.as_str()).is_some_and(|p| {
            p.actor.as_ref().is_some_and(|a| !a.trim().is_empty())
                && p.fuentes
                    .iter()
                    .any(|f| f.simbolo.as_ref().is_some_and(|s| !s.trim().is_empty()))
        });
        let mut cola = vec![anterior];
        let mut vistos = HashSet::new();
        let mut alcanzable = false;
        while let Some(actual) = cola.pop() {
            if actual == ancla {
                alcanzable = true;
                break;
            }
            if vistos.insert(actual)
                && let Some(rs) = salidas.get(actual)
            {
                cola.extend(rs.iter().map(|r| r.hasta.as_str()));
            }
        }
        if !acreditado || !alcanzable || !usados.insert(ancla) {
            dudas.push(format!("{id}/{ancla}: la lectura necesita un paso conectado con participante y símbolo citado"));
        }
        anterior = ancla;
    }
    if flujo.desenlaces.is_empty() {
        dudas.push(format!(
            "{id}: contrasta los resultados del código, incluidos los errores y retornos sin cambio"
        ));
    }
    let mut cubiertos = HashSet::new();
    for d in &flujo.desenlaces {
        if let Some(p) = d.paso.as_deref()
            && visitados.contains(p)
            && pasos.get(p).is_none_or(|p| p.tipo == TipoPaso::Resultado)
        {
            cubiertos.insert(p);
        } else {
            dudas.push(format!(
                "{id}: sigue «{}» hasta un resultado alcanzable",
                d.condicion
            ));
        }
    }
    for p in &flujo.pasos {
        if p.tipo == TipoPaso::Resultado && !cubiertos.contains(p.id.as_str()) {
            dudas.push(format!(
                "{id}/{}: documenta la condición y la fuente de este resultado",
                p.id
            ));
        }
    }
    dudas
}

pub fn revisar_vigencia(
    mapa: &MapaDocumento,
    huellas: &HashMap<&str, &str>,
    dudas: &mut Vec<String>,
) {
    let mut revisar = |alcance: &str, nombre: &str, fuentes: &[Fuente]| {
        if fuentes
            .iter()
            .any(|f| huellas.get(f.ruta.as_str()).copied() != Some(f.huella.as_str()))
        {
            dudas.push(format!(
                "{alcance}/{nombre}: revisa las fuentes que cambiaron"
            ));
        }
    };
    for r in &mapa.relaciones {
        revisar("Mapa", &r.id, &r.fuentes);
    }
    for (id, ficha) in &mapa.acciones {
        if let Some(flujo) = &ficha.flujo {
            for r in &flujo.relaciones {
                revisar(id, &r.id, &r.fuentes);
            }
            for p in &flujo.pasos {
                revisar(id, &p.id, &p.fuentes);
            }
            for d in &flujo.desenlaces {
                revisar(id, &d.condicion, &d.fuentes);
            }
        }
    }
    for (id, ficha) in &mapa.acciones {
        for fuente in ficha
            .extra
            .get("fuentes")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            if let (Some(ruta), Some(huella)) = (fuente["ruta"].as_str(), fuente["huella"].as_str())
                && huellas.get(ruta).copied() != Some(huella)
            {
                dudas.push(format!(
                    "{id}: revisa la fuente modificada o retirada {ruta}"
                ));
            }
        }
    }
}

pub fn pendientes(mapa: &MapaDocumento) -> Vec<String> {
    let agrupadas: HashSet<_> = mapa
        .responsabilidades
        .iter()
        .flat_map(|r| &r.acciones)
        .collect();
    let mut dudas = Vec::new();
    for id in &mapa.raices {
        if !agrupadas.contains(id) {
            dudas.push(format!("{id}: falta una responsabilidad en la portada"));
        }
    }
    let mut hay_presentacion = false;
    for (id, ficha) in &mapa.acciones {
        let resumen = ficha
            .resumen
            .as_ref()
            .is_some_and(|r| !r.entrada.trim().is_empty() && !r.resultado.trim().is_empty());
        hay_presentacion |= resumen;
        if ficha.profundidad.is_some()
            || ficha
                .extra
                .get("error_revision")
                .is_some_and(|v| v.is_string())
        {
            hay_presentacion = true;
            continue;
        }
        if !resumen
            && !ficha.controles.is_empty()
            && ficha.flujo.is_none()
            && ficha.subacciones.is_empty()
        {
            dudas.push(format!(
                "{id}: sigue el control hasta el resultado y acredita la transición"
            ));
        }
        let declara_decisiones = ficha
            .extra
            .get("decisiones")
            .and_then(serde_json::Value::as_array)
            .is_some_and(|notas| {
                notas
                    .iter()
                    .any(|nota| nota.as_str().is_some_and(|s| !s.trim().is_empty()))
            });
        if declara_decisiones
            && !ficha.flujo.as_ref().is_some_and(|flujo| {
                flujo
                    .pasos
                    .iter()
                    .any(|paso| paso.tipo == TipoPaso::Decision)
            })
        {
            dudas.push(format!("{id}: contrasta las decisiones anotadas y dibuja sus salidas; conserva las propiedades descriptivas en la entrada o el resultado"));
        }
        if let Some(flujo) = &ficha.flujo {
            hay_presentacion = true;
            dudas.extend(pendientes_flujo(id, flujo));
        }
    }
    if !hay_presentacion && !mapa.acciones.is_empty() {
        dudas.push("Falta un flujo estructurado con relaciones respaldadas".into());
    }
    dudas
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;

    #[test]
    fn detecta_decisiones_solo_en_prosa_aunque_otra_accion_tenga_flujo() {
        let fuente = json!({"ruta":"servicio.ts","linea":1,"rol":"responsable","simbolo":"leer","huella":"a".repeat(64)});
        let mut mapa: MapaDocumento = serde_json::from_value(json!({
            "version":"1", "raices":[], "acciones":{
                "consultar":{"id":"consultar","nombre":"Consultar","decisiones":["Puede caducar"]},
                "leer":{"id":"leer","nombre":"Leer","flujo":{
                    "inicio":"leer-entrada","pasos":[
                        {"id":"leer-entrada","nombre":"Recibir","tipo":"accion","actor":"Servicio","fuentes":[fuente]},
                        {"id":"listo","nombre":"Responder","tipo":"resultado"}
                    ],"lectura":["leer-entrada"],"desenlaces":[{"clase":"efecto","condicion":"Se recibe la petición","paso":"listo","fuentes":[fuente]}],"relaciones":[{"id":"responder","desde":"leer-entrada","hasta":"listo",
                        "tipo":"secuencia","etiqueta":"Recibido","fuentes":[]}]
                }}
            }
        }))
        .unwrap();
        let dudas = pendientes(&mapa);
        assert_eq!(dudas.len(), 1);
        assert!(dudas[0].starts_with("consultar:"));
        mapa.acciones
            .get_mut("consultar")
            .unwrap()
            .extra
            .insert("decisiones".into(), json!([]));
        assert!(pendientes(&mapa).is_empty());
    }
}
