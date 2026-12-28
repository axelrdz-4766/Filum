//! El historial ordena por fechas observadas. Las discrepancias se buscan en todo
//! el conjunto, incluso cuando la página visible sólo incluye un intento.
use crate::{
    contratos::{Contrato, Revision},
    documentos::{Documento, Recibo, Resultado},
    experiencia::Uso,
};
use serde_json::{Value, json};
use std::{cmp::Reverse, collections::BTreeSet};

fn fecha(r: &Recibo) -> Option<u64> {
    r.captura.as_ref().map(|c| c.cuando_ms)
}
fn opuesto<'a>(r: &'a Recibo, otro: &Recibo) -> Option<&'a Resultado> {
    if r.contrato != otro.contrato || r.sello != otro.sello {
        return None;
    }
    r.criterios.iter().zip(&otro.criterios).find_map(|(a, b)| {
        let cambia = matches!(
            (a.estado.as_str(), b.estado.as_str()),
            ("pasó", "falló") | ("falló", "pasó")
        );
        (a.id == b.id && cambia).then_some(a)
    })
}
fn ficha(r: &Recibo) -> Value {
    json!({"intento":r.intento,"contrato":r.contrato,"revision":r.revision,"estado":r.estado,
        "cuando_ms":fecha(r),"anterior":r.captura.as_ref().and_then(|c|c.anterior.as_ref())})
}

const PAGINA: usize = 6;
pub(crate) fn ordenar(filas: &mut [&Recibo]) {
    filas.sort_by_key(|r| Reverse(fecha(r)));
}

/// Pagina resúmenes del mismo documento. Un reloj ausente o empatado no demuestra un orden.
pub(crate) fn pagina(filas: &[&Recibo], elegido: Option<&Recibo>, desde: usize) -> Value {
    let intentos = filas
        .iter()
        .skip(desde)
        .take(PAGINA)
        .map(|r| ficha(r))
        .collect::<Vec<_>>();
    let siguiente = desde.saturating_add(PAGINA);
    let mut ejemplo = None;
    let (mut contradicciones, mut posteriores, mut sin_orden, mut mismo_contenido) = (0, 0, 0, 0);
    let mut posterior = None;
    let mut pendiente = None;
    if let Some(r) = elegido {
        for &otro in filas {
            if r.contrato != otro.contrato || r.intento == otro.intento {
                continue;
            }
            if pendiente.is_none()
                && otro.sello == r.sello
                && let Some(k) = otro.criterios.iter().find(|k| k.estado == "pendiente")
            {
                pendiente = Some(json!({"intento":otro.intento,"criterio":k.id}));
            }
            let reintento =
                otro.captura.as_ref().and_then(|c| c.anterior.as_deref()) == Some(&r.intento);
            if reintento || matches!((fecha(otro),fecha(r)),(Some(a),Some(b)) if a>b) {
                posteriores += 1;
                posterior.get_or_insert_with(|| ficha(otro));
            } else if !matches!((fecha(otro),fecha(r)),(Some(a),Some(b)) if a<b) {
                sin_orden += 1;
            }
            if let Some(k) = opuesto(r, otro) {
                contradicciones += 1;
                let igual = r.arbol.is_some()
                    && r.arbol == otro.arbol
                    && otro.criterios.iter().any(|b| {
                        b.id == k.id
                            && b.entradas == k.entradas
                            && b.procedimiento == k.procedimiento
                    });
                if igual {
                    mismo_contenido += 1;
                }
                if ejemplo.is_none() || (igual && mismo_contenido == 1) {
                    ejemplo = Some(
                        json!({"intento":otro.intento,"criterio":k.id,"mismo_contenido":igual,"cuando_ms":fecha(otro)}),
                    );
                }
            }
        }
    }
    let mut pagina = json!({"total":filas.len(),"desde":desde,"siguiente":(siguiente<filas.len()).then_some(siguiente),"intentos":intentos,
        "posteriores":posteriores,"ejemplo_posterior":posterior,"sin_orden":sin_orden,
        "contradicciones":contradicciones,"contradicciones_misma_copia":mismo_contenido,
        "ejemplo_contradiccion":ejemplo});
    if let Some(falta) = pendiente {
        pagina["ejemplo_pendiente"] = falta;
    }
    pagina
}

fn acuerdo(c: &Contrato, r: &Revision) -> Value {
    let a = &r.contenido;
    json!({"vigente":c.vigente(),"cambio":a.cambio,"conservar":a.conservar,"motivo":a.motivo,
        "fase":a.fase,"etapa":a.etapa,"origenes":r.origenes,"salidas":a.salidas,"impacto":a.impacto})
}

fn cobertura(r: &Recibo, k: &Resultado, d: &Value, actual: bool) -> &'static str {
    if k.estado == "falló" {
        return "fallo_registrado";
    }
    if k.estado != "pasó"
        || k.procedimiento.is_empty()
        || !r.artefactos.contains_key(&format!("{}.log", k.id))
    {
        return "sin_prueba";
    }
    if !actual {
        return "historico";
    }
    if d["estado"] != "coincide" {
        return "sin_contraste";
    }
    if !k.entradas.is_empty()
        && !d["entradas"][&k.id].as_array().is_some_and(|lista| {
            lista.len() == k.entradas.len() && lista.iter().all(|v| v["estado"] == "coincide")
        })
    {
        return "revisar_entrada";
    }
    "coincide"
}

/// La vigencia del acuerdo, la cobertura de pruebas y la integridad documental son preguntas distintas.
pub(crate) fn completar(d: &Documento, r: &Recibo, desde: usize, v: &mut Value) {
    let contrato = d.contratos.iter().find(|c| c.id == r.contrato);
    let revision = contrato.and_then(|c| {
        c.revisiones
            .iter()
            .find(|rev| rev.numero == r.revision && rev.sello.as_ref() == Some(&r.sello))
    });
    let actual = revision.is_some() && contrato.and_then(Contrato::vigente) == Some(r.revision);
    let mut filas = d
        .ejecuciones
        .iter()
        .filter(|i| i.contrato == r.contrato && i.intento != r.intento)
        .collect::<Vec<_>>();
    filas.push(r);
    ordenar(&mut filas);
    let historia = pagina(&filas, Some(r), desde);
    let mut avisos = BTreeSet::new();
    if revision.is_none() {
        avisos.insert("sin_acuerdo");
    } else if !actual {
        avisos.insert("otra_revision");
    }
    if historia["contradicciones"] != 0 {
        avisos.insert("resultados_opuestos");
    }
    if historia["posteriores"] != 0 {
        avisos.insert("intento_posterior");
    }
    let exportacion = &v["exportacion"]["estado"];
    if exportacion == "alterada"
        || exportacion == "ilegible"
        || exportacion == "inestable"
        || exportacion == "incompleta"
    {
        avisos.insert("revisar_exportacion");
    }
    if v["evidencia_local"] == false {
        avisos.insert("revisar_local");
    }
    if v["evidencia_local"] != true && exportacion != "integra" {
        avisos.insert("solo_recibo");
    }
    if r.criterios.is_empty()
        || (r.estado == "comprobado") != r.criterios.iter().all(|k| k.estado == "pasó")
    {
        avisos.insert("resumen_incoherente");
    }
    if r.criterios
        .iter()
        .any(|k| k.estado == "pasó" && !r.artefactos.contains_key(&format!("{}.log", k.id)))
    {
        avisos.insert("falta_registro");
    }
    let mut adicionales = vec![];
    let mut sin_cambio = vec![];
    if let (Some(c), Some(rev)) = (contrato, revision) {
        v["acuerdo"] = acuerdo(c, rev);
        let impacto = &rev.contenido.impacto;
        let previstos = impacto
            .iter()
            .filter(|i| matches!(i.uso, Uso::Crear | Uso::Modificar))
            .map(|i| &i.ruta)
            .collect::<BTreeSet<_>>();
        if !impacto.is_empty() {
            adicionales.extend(
                r.fuentes_aplicadas
                    .keys()
                    .filter(|ruta| !previstos.contains(ruta)),
            );
            sin_cambio.extend(
                previstos
                    .into_iter()
                    .filter(|ruta| !r.fuentes_aplicadas.contains_key(*ruta)),
            );
            if !adicionales.is_empty() {
                avisos.insert("cambio_adicional");
            }
            if !sin_cambio.is_empty() {
                avisos.insert("sin_modificar");
            }
        } else if !r.fuentes_aplicadas.is_empty() {
            avisos.insert("sin_prevision");
        }
        if r.criterios.iter().any(|k| {
            rev.contenido
                .procedimientos
                .get(&k.id)
                .is_some_and(|a| *a != k.procedimiento)
        }) {
            avisos.insert("revisar_procedimiento");
        }
    }
    v["parches"] = json!({"primero":r.artefactos.get("primer.patch"),"aplicado":r.artefactos.get("aplicado.patch"),
        "adicionales":adicionales,"sin_cambio":sin_cambio});
    let material_incierto = avisos
        .iter()
        .any(|s| !matches!(*s, "sin_prevision" | "resultados_opuestos"))
        || historia["contradicciones_misma_copia"] != 0;
    for id in ["carpeta", "indice", "commit"] {
        let destino = &mut v["destinos"][id];
        let mut todo = !r.criterios.is_empty();
        let filas = r
            .criterios
            .iter()
            .map(|k| {
                let estado = cobertura(r, k, destino, actual);
                todo &= estado == "coincide";
                json!({"id":k.id,"estado":estado})
            })
            .collect::<Vec<_>>();
        let balance = if !actual {
            "historico"
        } else if todo && !material_incierto {
            "coincide"
        } else {
            "revisar"
        };
        destino["balance"] = json!(balance);
        destino["cobertura"] = Value::Array(filas);
    }
    v["avisos"] = json!(avisos);
    v["historial"] = historia;
}
