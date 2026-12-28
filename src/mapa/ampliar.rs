// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una relectura reserva por contenido una acción y una revisión. Hasta la
//! entrega, la ficha publicada sigue disponible completa.
use super::*;
use crate::documentos;

pub(super) fn clave(t: &Trabajo, accion: &str) -> String {
    let digest = crate::procedencia::sha(format!("{}\0{}", revision(t), accion).as_bytes());
    format!("ampliar-{digest}")
}

pub(super) fn objetivo<'a>(t: &'a Trabajo, lote: &Lote) -> Result<Option<&'a str>, Error> {
    if !lote.lote_id.starts_with("ampliar-") {
        return Ok(None);
    }
    let (id, _) = lote.contenido["acciones"]
        .as_object()
        .filter(|a| a.len() == 1)
        .and_then(|a| a.iter().next())
        .ok_or_else(|| entrada("Amplía exclusivamente la acción solicitada."))?;
    let id = t.mapa["acciones"]
        .get(id)
        .and_then(|f| f["id"].as_str())
        .filter(|id| clave(t, id) == lote.lote_id)
        .ok_or_else(|| {
            entrada("Cambió la revisión o la acción. Pide de nuevo la ampliación de esa ficha.")
        })?;
    Ok(Some(id))
}

fn recuperar(
    repo: &Path,
    nombre: &str,
    documento: &str,
    inventario: Value,
) -> Result<Trabajo, Error> {
    let archivo = documentos::ruta(repo, nombre)?;
    let doc: documentos::Documento = serde_json::from_slice(&fs::read(archivo)?)
        .map_err(|_| entrada("No se pudo leer la pizarra guardada."))?;
    documentos::validar(&doc)?;
    if doc.id != documento {
        return Err(entrada("El archivo guardado pertenece a otra pizarra."));
    }
    let mapa = doc
        .mapa
        .ok_or_else(|| entrada("Guarda primero el mapa en esta pizarra."))?;
    if inventario["version"] != mapa.version {
        return Err(entrada(
            "La copia tiene otras fuentes. Actualiza el mapa en esta pizarra.",
        ));
    }
    let mut mapa = json!(mapa);
    mapa["revision_por_accion"] = json!(true);
    for campo in ["cobertura", "entradas", "agrupaciones"] {
        if mapa.get(campo).is_some_and(|v| !v.is_object()) {
            return Err(entrada("El índice guardado no es válido."));
        }
    }
    Ok(Trabajo {
        inventario,
        mapa,
        lotes: HashMap::new(),
        previa_auto: None,
        cambios_de_revision: 0,
        detalle: "Mapa recuperado desde el archivo".into(),
        interrumpido: false,
        semantico: true,
    })
}

pub(crate) fn preparar(
    repo: &Path,
    carpeta: &Path,
    id: &str,
    documento: &str,
    nombre: &str,
    version: &str,
    accion: &str,
) -> Result<Value, Error> {
    let path = ruta(repo, id)?;
    let _guard = SERIAL.lock().map_err(|_| entrada("Trabajo ocupado"))?;
    if ACTIVOS
        .lock()
        .map_err(|_| entrada("Trabajo ocupado"))?
        .contains_key(&path)
    {
        return Err(entrada(
            "Ya hay un reconocimiento en curso. Espera su entrega en esta pizarra.",
        ));
    }
    let inventario = inventario::reconocer(repo)?;
    if inventario["version"] != version {
        return Err(entrada(
            "Cambió la copia de trabajo. Actualiza el mapa de esta pizarra antes de ampliar.",
        ));
    }
    let existe = path.try_exists()?;
    let t = if existe {
        leer(&path)?
    } else {
        recuperar(carpeta, nombre, documento, inventario)?
    };
    if t.inventario["version"] != version || !portada_lista(&t) {
        return Err(entrada("Actualiza la portada antes de ampliar la acción."));
    }
    let ficha = t.mapa["acciones"]
        .get(accion)
        .filter(|f| f["id"] == accion)
        .ok_or_else(|| entrada("Busca el ID de la acción en esta pizarra."))?;
    let archivos = crate::fichas::fuentes_del_recorrido(ficha)
        .filter_map(|c| c["ruta"].as_str())
        .collect::<std::collections::BTreeSet<_>>();
    if !existe {
        escribir(&path, &t)?;
    }
    Ok(json!({
        "fase":"profundidad","ampliacion":true,"accion_pendiente":accion,
        "version":version,"lote_id":clave(&t,accion),"archivos":archivos,"ficha_pendiente":ficha,
        "encargo":"Relee las fuentes y sus consumidores. Contrasta la ruta habitual, errores, salidas sin cambio y reintentos. Entrega sólo acciones con esta ficha y cobertura vacía. Mantén los IDs de pasos y relaciones ya observados. No crees otro dibujo. Si de verdad es lineal explica por qué. Tras la entrega muestra la acción en esta pizarra y termina.",
        "skill":SKILL
    }))
}

pub(super) fn conservar(antes: &Value, despues: &Value) -> Result<(), Error> {
    if !antes["flujo"].is_object() {
        return Ok(());
    }
    if despues["profundidad"]["tipo"] != "recorrido"
        || ["pasos", "relaciones"].iter().any(|k| {
            let ids = lista(&despues["flujo"][*k])
                .iter()
                .filter_map(|x| x["id"].as_str())
                .collect::<HashSet<_>>();
            lista(&antes["flujo"][*k])
                .iter()
                .any(|x| x["id"].as_str().is_none_or(|id| !ids.contains(id)))
        })
    {
        return Err(entrada(
            "Ampliar debe conservar los pasos y relaciones anteriores. Actualiza el mapa si cambió el código.",
        ));
    }
    Ok(())
}
