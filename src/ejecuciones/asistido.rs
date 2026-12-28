// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El único contenido que puede pasar de la copia de ensayo al repositorio
//! es la lista exacta de ediciones que se comprobó, nunca escrituras del test.
use super::*;
use crate::agentes::{Control, contexto::Permisos};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

fn conflicto() -> Error {
    Error::Conflicto(
        "La rama, el acuerdo o la copia cambiaron durante la verificación. Revisa el intento."
            .into(),
    )
}

pub(super) fn proteger(repo: &Path, dir: &Path, i: &Intento) -> Result<BTreeSet<String>, Error> {
    let mut archivos = BTreeSet::new();
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    if rev.sello.as_deref() != Some(i.sello.as_str()) || procedencia::base(repo)? != i.destino {
        return Err(conflicto());
    }
    let ordenes: verificacion::Pruebas = leer(&dir.join("procedimientos.json"))?;
    let referencias: custodia::Referencias = leer(&dir.join("referencias.json"))?;
    let actual = verificacion::procedimientos(repo, &i.sello)?.separar();
    if actual.0 != ordenes || actual.1 != referencias {
        return Err(conflicto());
    }
    for (k, cmd) in ordenes {
        if let Some(motivo) = custodia::impedimento(repo, &cmd, referencias.get(&k)) {
            return Err(entrada(motivo));
        }
        archivos.extend(custodia::protegidos(repo, &cmd)?);
    }
    Ok(archivos)
}

fn escribir_copia(
    repo: &Path,
    dir: &Path,
    copia: &Path,
    protegidos: &BTreeSet<String>,
    cambios: &[parches::Edicion],
    foto: &manifiesto::Archivos,
) -> Result<BTreeMap<String, String>, Error> {
    let permisos: Permisos = leer(&dir.join("permisos.json"))?;
    let inventario: Vec<Value> = leer(&dir.join("inventario.json"))?;
    let mut huellas = BTreeMap::new();
    let mut faltan = protegidos.clone();
    fs::create_dir(copia)?;
    for archivo in inventario {
        let r = archivo["ruta"].as_str().ok_or_else(conflicto)?;
        if r.starts_with(".filum/") || !(permisos.puede_leer(r) || protegidos.contains(r)) {
            continue;
        }
        let Some(f) = foto.get(r) else {
            continue;
        };
        let Ok(texto) = crate::fuente::texto_acreditado(repo, r, &f.sha256) else {
            continue;
        };
        let destino = parches::camino(copia, r)?;
        escribir(&destino, texto.as_bytes())?;
        #[cfg(unix)]
        if f.modo == "100755" {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&destino, fs::Permissions::from_mode(0o700))?;
        }
        huellas.insert(r.to_owned(), f.sha256.clone());
        faltan.remove(r);
    }
    if !faltan.is_empty() {
        return Err(entrada(
            "La copia aislada no contiene todas las pruebas del acuerdo. Revisa el alcance.",
        ));
    }
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    for nombres in rev.contenido.entradas.values() {
        for (ruta, h) in entradas::capturar(repo, nombres) {
            let Some(h) = h else { continue };
            let bytes = fs::read(parches::camino(repo, &ruta)?)?;
            if sha(&bytes) != h {
                return Err(conflicto());
            }
            escribir(&parches::camino(copia, &ruta)?, &bytes)?;
            huellas.insert(ruta, h);
        }
    }
    for c in cambios {
        let destino = parches::camino(copia, &c.ruta)?;
        if protegidos.contains(&c.ruta)
            || rev
                .contenido
                .entradas
                .values()
                .flatten()
                .any(|p| p == &c.ruta)
        {
            return Err(entrada(
                "La propuesta intenta modificar una prueba o entrada protegida del acuerdo.",
            ));
        }
        if c.antes.as_ref().map(|s| sha(s.as_bytes())).as_ref() != huellas.get(&c.ruta) {
            return Err(conflicto());
        }
        if let Some(texto) = &c.despues {
            escribir(&destino, texto.as_bytes())?;
            huellas.insert(c.ruta.clone(), sha(texto.as_bytes()));
        } else {
            fs::remove_file(destino)?;
            huellas.remove(&c.ruta);
        }
    }
    Ok(huellas)
}

pub(super) fn comprobar(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    p: &PrimerParche,
    vigente: &impl Fn() -> Result<(), Error>,
    control: &Control,
) -> Result<(), Error> {
    let copia = dir.join("aislada");
    // Una segunda pasada admite una edición concurrente. Si vuelve a cambiar
    // la base, la persona recupera el mando en vez de iniciar un bucle.
    for pasada in 1..=2 {
        let bloqueo = registro::bloquear(repo)?;
        parches::recuperar(repo)?;
        control.comprobar()?;
        vigente()?;
        let protegidos = proteger(repo, dir, i)?;
        let foto = manifiesto::carpeta(repo)?;
        let cambios = parches::preparar(repo, dir, &i.id, p)?;
        if pasada > 1 {
            fs::rename(&copia, dir.join("aislada-anterior"))?;
        }
        let huellas = escribir_copia(repo, dir, &copia, &protegidos, &cambios, &foto)?;
        if manifiesto::carpeta(repo)? != foto {
            if pasada == 1 {
                continue;
            }
            return Err(conflicto());
        }
        drop(bloqueo);
        let lectura = verificacion::evaluar(&copia, dir, i, true, true, Some(control))?;
        json(
            &dir.join("aislamiento.json"),
            &json!({"modo":i.modo,"pasadas":pasada,"archivos":huellas,"red_externa":false,"herramienta":"bwrap"}),
        )?;
        let _bloqueo = registro::bloquear(repo)?;
        control.comprobar()?;
        vigente()?;
        if proteger(repo, dir, i)? != protegidos {
            return Err(conflicto());
        }
        let entradas_estables = || {
            lectura.resultados.iter().all(|r| {
                r.entradas.is_empty()
                    || entradas::capturar(repo, &r.entradas.keys().cloned().collect::<Vec<_>>())
                        == r.entradas
            })
        };
        if manifiesto::carpeta(repo)? != foto || !entradas_estables() {
            if pasada == 1 {
                continue;
            }
            return Err(conflicto());
        }
        for (r, h) in &huellas {
            if verificacion::digest_archivo(&parches::camino(&copia, r)?)? != *h {
                return Err(conflicto());
            }
        }
        if lectura.resultados.is_empty() || lectura.resultados.iter().any(|r| r.estado != "pasó") {
            i.estado = if lectura.resultados.iter().any(|r| r.estado == "falló") {
                "aislado_fallido"
            } else {
                "aislado_pendiente"
            }
            .into();
            i.detalle = "La propuesta sigue en la copia aislada. Tu carpeta no cambió.".into();
            return verificacion::guardar(dir, i, false, procedencia::base(repo)?, None, lectura);
        }
        control.comprobar()?;
        vigente()?;
        let intervenidos = cambios
            .iter()
            .map(|c| c.ruta.clone())
            .collect::<BTreeSet<_>>();
        parches::aplicar_ediciones(repo, dir, i, cambios)?;
        let despues = manifiesto::carpeta(repo)?;
        // Una edición ajena entre la última lectura y el último rename tampoco
        // puede heredar el resultado de la copia que acabamos de comprobar.
        let externo = foto
            .keys()
            .chain(despues.keys())
            .any(|r| !intervenidos.contains(r) && despues.get(r) != foto.get(r));
        let distinto = intervenidos
            .iter()
            .any(|r| despues.get(r).map(|a| &a.sha256) != huellas.get(r));
        if externo || distinto || procedencia::base(repo)? != i.destino || !entradas_estables() {
            return Err(Error::Conflicto("Se detectó otra edición al aplicar el parche. Revisa la carpeta y vuelve a comprobar el resultado.".into()));
        }
        i.detalle = "Propuesta comprobada en aislamiento e incorporada a tu carpeta.".into();
        return verificacion::guardar(
            dir,
            i,
            true,
            procedencia::base(repo)?,
            Some(despues),
            lectura,
        );
    }
    Err(conflicto())
}
