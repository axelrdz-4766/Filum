//! Comparación local y de sólo lectura. Una coincidencia no ejecuta procedimientos.
use super::{
    manifiesto::{self as foto, Archivos},
    *,
};
use crate::documentos::Recibo;
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    time::{SystemTime, UNIX_EPOCH},
};

pub(super) fn ahora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn exportacion(repo: &Path, r: &Recibo) -> Value {
    let Ok(p) = verificacion::carpeta_evidencia(repo, &r.intento) else {
        return json!({"estado":"ilegible"});
    };
    let estado = if !p.exists() {
        "ausente"
    } else if r.artefactos.is_empty() {
        "incompleta"
    } else if verificacion::comprobar_exportacion(&p, r).is_ok() {
        "integra"
    } else {
        "alterada"
    };
    json!({"estado":estado,"ruta":p.strip_prefix(repo).ok()})
}

fn material(dir: Option<&Path>, r: &Recibo) -> &'static str {
    match dir {
        None => "ausente",
        Some(_) if r.artefactos.is_empty() => "incompleta",
        Some(d) if verificacion::comprobar_carpeta(d, r).is_ok() => "integra",
        _ => "alterada",
    }
}

// La comparación compacta conserva los nombres previos. Vigente solo acredita
// la coincidencia del código y sus entradas, nunca la integridad de los logs.
fn resumir(v: &mut Value, r: &Recibo, antigua: Option<bool>) {
    let d = &v["destinos"]["carpeta"];
    let copia = antigua.unwrap_or(d["estado"] == "coincide");
    let insumos = d["entradas"].as_object();
    let cambio = insumos
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(Value::as_array)
        .flatten()
        .find(|e| e["estado"] != "coincide");
    let entradas = cambio.is_none()
        && insumos.is_some_and(|m| {
            r.criterios
                .iter()
                .filter(|k| !k.entradas.is_empty())
                .all(|k| {
                    m.get(&k.id)
                        .and_then(Value::as_array)
                        .is_some_and(|a| a.len() == k.entradas.len())
                })
        });
    let primera = if let Some(e) = cambio {
        json!({"tipo":"entrada","ruta":e["ruta"]})
    } else {
        // Solo rutas que ya pasaron el filtro de inventario o están en el recibo.
        let ruta = d["archivos"]
            .as_array()
            .and_then(|a| a.iter().find(|f| f["estado"] != "coincide"))
            .and_then(|f| f["ruta"].as_str())
            .or_else(|| d["diferencias"]["rutas"][0].as_str());
        ruta.map_or(Value::Null, |ruta| json!({"tipo":"archivo","ruta":ruta}))
    };
    v["primera_diferencia"] = primera;
    v["copia_coincide"] = json!(copia);
    v["entradas_coinciden"] = json!(entradas);
    v["vigente"] = json!(copia && entradas);
    v["ruta"] = v["exportacion"]["ruta"].clone();
    v["evidencia"] = json!(match v["exportacion"]["estado"].as_str() {
        Some("integra") => "Disponible · huellas verificadas",
        Some("ausente") if v["evidencia_local"] == true =>
            "Evidencia local verificada. Sin exportar.",
        Some("ausente") => "Los archivos de evidencia no están en esta copia.",
        Some("no_disponible") => "Vincula un repositorio para comparar.",
        _ => "Falta o cambió la evidencia exportada.",
    });
}

fn diferencias(antes: Option<&Archivos>, despues: &Archivos, coincide: bool) -> Value {
    if coincide {
        return json!({"total":0,"rutas":[]});
    }
    let Some(antes) = antes else {
        return Value::Null;
    };
    let cambios = antes
        .keys()
        .chain(despues.keys())
        .filter(|k| antes.get(*k) != despues.get(*k))
        .collect::<BTreeSet<_>>();
    // La lista privada incluye archivos nuevos. No revelar rutas que el inventario no mostraría.
    let primera = cambios
        .iter()
        .take(30)
        .map(|s| (**s).clone())
        .collect::<Vec<_>>();
    let rutas = inventario::rutas_permitidas(&primera).unwrap_or_default();
    json!({"total":cambios.len(),"rutas":rutas})
}

fn destino(
    r: &Recibo,
    base: Option<&Archivos>,
    actual: &Archivos,
    referencia: Option<&str>,
) -> Value {
    let h = foto::huella(actual);
    let estado = match (&r.captura, &r.arbol) {
        (Some(_), Some(v)) if v == &h => "coincide",
        (Some(_), Some(_)) => "difiere",
        _ => "sin_referencia",
    };
    let archivos = r
        .fuentes_aplicadas
        .iter()
        .map(|(ruta, esperada)| {
            let vista = actual.get(ruta).map(|a| &a.sha256);
            let estado = if base.is_some_and(|b| b.get(ruta) != actual.get(ruta))
                && esperada.as_ref() == vista
            {
                "modo_distinto"
            } else if esperada.as_ref() == vista {
                "coincide"
            } else if vista.is_none() {
                "ausente"
            } else {
                "difiere"
            };
            json!({"ruta":ruta,"estado":estado,"probada":esperada,"destino":vista})
        })
        .collect::<Vec<_>>();
    json!({"estado":estado,"referencia":referencia,"huella":h,"archivos":archivos,"entradas":entradas::git(actual,r),
        "diferencias":diferencias(base,actual,estado=="coincide")})
}

fn sin_lectura(razon: &str) -> Value {
    json!({"estado":"no_disponible","motivo":razon,"archivos":[]})
}
fn repetida(primera: Value, estable: bool) -> Value {
    if estable {
        primera
    } else {
        json!({"estado":"inestable","motivo":"El destino cambió durante la lectura. Vuelve a revisar.","archivos":[]})
    }
}
fn leer_git(
    repo: &Path,
    lista: Option<&[u8]>,
    cache: &mut HashMap<String, String>,
) -> Option<Archivos> {
    foto::objetos(repo, lista?, cache).ok()
}

#[derive(Default)]
struct Lecturas {
    carpeta: Option<Archivos>,
    indice: Option<Vec<u8>>,
    commit: Option<Vec<u8>>,
}

// Los tres destinos se leen por separado. Esperamos a todos antes de comparar
// y volvemos a leer los dos mutables después de obtener incluso el fragmento.
fn leer_destinos(repo: &Path, oid: Option<&str>) -> Result<Lecturas, Error> {
    let mut datos = Lecturas::default();
    std::thread::scope(|s| -> std::io::Result<()> {
        std::thread::Builder::new().spawn_scoped(s, || {
            datos.indice = foto::indice(repo).ok();
        })?;
        if let Some(id) = oid {
            let commit = &mut datos.commit;
            std::thread::Builder::new().spawn_scoped(s, move || {
                *commit = foto::commit(repo, id).ok();
            })?;
        }
        datos.carpeta = foto::carpeta(repo).ok();
        Ok(())
    })?;
    Ok(datos)
}

fn contrastar(
    repo: &Path,
    dir: Option<&Path>,
    r: &Recibo,
    commit: Option<&str>,
    archivo: Option<&fragmento::Solicitud>,
) -> Result<Value, Error> {
    let p = procedencia::base(repo)?;
    let oid = commit.or(p.commit.as_deref());
    let exportada = exportacion(repo, r);
    let previa = material(dir, r);
    let antigua = if r.captura.is_none() {
        Some(r.arbol.is_some() && verificacion::version_anterior(repo).ok() == r.arbol)
    } else {
        None
    };
    let original = dir
        .and_then(|d| leer::<Archivos>(&d.join("manifiesto.json")).ok())
        .filter(|m| r.arbol.as_ref() == Some(&foto::huella(m)));
    let origen = original.as_ref();
    let insumos = entradas::carpeta(repo, r);
    let Lecturas {
        carpeta,
        indice,
        commit: commit_local,
    } = leer_destinos(repo, oid)?;
    let mut cache = HashMap::new();
    let archivo_indice = leer_git(repo, indice.as_deref(), &mut cache);
    let archivo_commit = leer_git(repo, commit_local.as_deref(), &mut cache);
    let vista = |a: &Archivos, referencia: Option<&str>| destino(r, origen, a, referencia);
    let trabajo = carpeta
        .as_ref()
        .map(|a| {
            let mut v = vista(a, Some(&p.rama));
            v["entradas"] = insumos.clone();
            v
        })
        .unwrap_or_else(|| sin_lectura("No se pudo leer la carpeta completa."));
    let preparados = archivo_indice
        .as_ref()
        .map(|a| vista(a, None))
        .unwrap_or_else(|| sin_lectura("Revisa los conflictos y los objetos locales de Git."));
    let guardados = archivo_commit
        .as_ref()
        .map(|a| vista(a, oid))
        .unwrap_or_else(|| sin_lectura("Este commit no está completo en el repositorio local."));
    let detalle = archivo
        .map(|q| {
            q.comparar(
                r,
                fragmento::Copias {
                    repo,
                    carpeta: carpeta.as_ref(),
                    indice: archivo_indice.as_ref(),
                    commit: archivo_commit.as_ref(),
                    objetos: &cache,
                },
            )
        })
        .transpose()?;
    let segunda = leer_destinos(repo, None)?;
    let estable = p == procedencia::base(repo)?;
    let misma_copia =
        estable && carpeta == segunda.carpeta && insumos == entradas::carpeta(repo, r);
    let mismo_indice = estable && indice == segunda.indice;
    let destinos = json!({"carpeta":repetida(trabajo,misma_copia),"indice":repetida(preparados,mismo_indice),
        "commit":repetida(guardados,estable || commit.is_some())});
    let exportacion = if exportada == exportacion(repo, r) {
        exportada
    } else {
        json!({"estado":"inestable"})
    };
    let estado = if previa == material(dir, r) {
        previa
    } else {
        "inestable"
    };
    let local = dir.map(|_| estado == "integra");
    let mut v = json!({"destinos":destinos,"exportacion":exportacion,"evidencia_local":local,
        "material_local":{"estado":estado},"base":p});
    resumir(&mut v, r, antigua.map(|a| a && misma_copia));
    if let (Some(q), Some(f)) = (archivo, detalle) {
        q.comprobar(&v["destinos"])?;
        v["fragmento"] = f;
    }
    Ok(v)
}

/// Identidad y resultado originales, incluso al abrir un dibujo sin su repositorio.
pub(crate) fn revisar(
    repo: Option<&Path>,
    dir: Option<&Path>,
    r: &Recibo,
    commit: Option<&str>,
    archivo: Option<&fragmento::Solicitud>,
) -> Result<Value, Error> {
    if commit.is_some_and(|oid| !foto::oid_valido(oid)) {
        return Err(entrada("Indica la huella completa de un commit local."));
    }
    let mut respuesta = if let Some(repo) = repo {
        contrastar(repo, dir, r, commit, archivo)?
    } else {
        if archivo.is_some() {
            return Err(entrada("Vincula un repositorio para ver la diferencia."));
        }
        let falta = sin_lectura("Vincula un repositorio para comparar.");
        let mut v = json!({"destinos":{"carpeta":falta,"indice":falta,"commit":falta},"exportacion":{"estado":"no_disponible"},"material_local":{"estado":"no_disponible"},"evidencia_local":null,"base":null});
        resumir(&mut v, r, None);
        v
    };
    let datos = json!({
        "intento":r.intento,"contrato":r.contrato,"revision":r.revision,"sello":r.sello,
        "resultado_original":r.estado,"probado":r.probado,"captura":r.captura,"arbol":r.arbol,
        "criterios":r.criterios,"aceptacion_humana":r.aceptacion_humana.as_deref().unwrap_or("pendiente"),
        "consultado_ms":ahora(),"commit_solicitado":commit,"pruebas_ejecutadas":false,"remoto_consultado":false
    });
    if let (Value::Object(obj), Value::Object(campos)) = (&mut respuesta, datos) {
        obj.extend(campos);
    }
    Ok(respuesta)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn una_lectura_inestable_descarta_las_coincidencias_incluso_las_parciales() {
        let v = repetida(
            json!({"estado":"coincide","archivos":[{"estado":"coincide"}]}),
            false,
        );
        assert_eq!(v["estado"], "inestable");
        assert_eq!(v["archivos"], json!([]));
    }
}
