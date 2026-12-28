// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El estado de Git describe archivos. No prueba quién los editó ni que un
//! procedimiento se haya ejecutado. Sólo se comparan las rutas del inventario.
use super::*;
use crate::inventario;
use std::{collections::BTreeMap, path::Path};

fn cambios(repo: &Path, recibos: &[documentos::Recibo]) -> Result<Value, Error> {
    let salida = crate::plataforma::programa("git")
        .arg("-C")
        .arg(repo)
        .args([
            "--no-optional-locks",
            "--no-lazy-fetch",
            "-c",
            "core.fsmonitor=false",
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
        ])
        .output()?;
    if !salida.status.success() {
        return Err(Error::Entrada(
            "No se pudieron contrastar los cambios locales.".into(),
        ));
    }
    let mut parcial = false;
    let mut rutas = Vec::new();
    for fila in salida.stdout.split(|b| *b == 0).filter(|f| !f.is_empty()) {
        if rutas.len() >= 4096 {
            parcial = true;
            break;
        }
        if let Some(r) = fila.get(3..).and_then(|b| std::str::from_utf8(b).ok()) {
            rutas.push(r.to_owned())
        } else {
            parcial = true
        }
    }
    let mut conocidas = BTreeMap::new();
    for recibo in recibos {
        for (ruta, h) in &recibo.fuentes_aplicadas {
            conocidas.insert(ruta.as_str(), h.as_deref());
        }
    }
    let permitidas = if rutas.is_empty() {
        vec![]
    } else {
        inventario::rutas_permitidas(&rutas)?
    };
    let mut sin = Vec::new();
    let mut contrastadas = 0;
    for r in permitidas {
        if sin.len() >= 24 {
            parcial = true;
            break;
        }
        if let Some(esperada) = conocidas.get(r.as_str()) {
            if contrastadas >= 32 {
                parcial = true;
                break;
            }
            contrastadas += 1;
            let actual = inventario::huella_puntual(repo, &r)?;
            if actual.as_deref() == *esperada
                && (actual.is_some() || !repo.join(&r).try_exists()?)
            {
                continue;
            }
        }
        sin.push(r);
    }
    Ok(
        json!({"estado":"consultado","rutas":sin,"parcial":parcial,"origen":"Cambios locales de Git sin recibo coincidente en esta pizarra. Pueden ser anteriores o externos. No se ha comprobado su autoría."}),
    )
}

pub(super) fn resumir(t: &Taller, v: &Vista) -> Value {
    let Ok(repo) = t.destino(v) else {
        return json!({"estado":"sin_proyecto"});
    };
    let Some(actual) = t.rama_destino(v) else {
        return json!({"estado":"sin_proyecto"});
    };
    if registro::rama(&repo).ok().as_ref() != Some(&actual) {
        return json!({"estado":"otra_rama"});
    }
    match cambios(&repo, &v.documento.ejecuciones) {
        Ok(informe) if registro::rama(&repo).ok() == Some(actual) => informe,
        _ => json!({"estado":"pendiente"}),
    }
}

pub(super) async fn revisar(
    State(t): State<Taller>,
    Json(q): Json<Sesion>,
) -> Result<Json<Value>, Error> {
    tokio::task::spawn_blocking(move || {
        let vista = t
            .estado()?
            .as_ref()
            .filter(|a| a.vista.sesion == q.sesion)
            .map(|a| a.vista.clone())
            .ok_or_else(conflicto)?;
        let r = resumir(&t, &vista);
        let e = t.estado()?;
        if !e
            .as_ref()
            .is_some_and(|a| a.vista.sesion == q.sesion && a.vista.version == vista.version)
        {
            return Err(conflicto());
        }
        Ok(Json(r))
    })
    .await
    .map_err(|_| conflicto())?
}
