// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una sola operación y un plazo compartido. Cada entrega tiene su captura,
//! su directorio y su recibo. Una consulta de estado jamás arranca un envío.
use super::*;
use crate::agentes::{Conexiones, Sesion};
use serde_json::{Value, json};
use std::io::Read;

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Serie {
    inicio: String,
    numero: u8,
    limite: u8,
}

pub(super) fn abrir(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    correcciones: u8,
    s: &Sesion,
) -> Result<(), Error> {
    if correcciones == 0 {
        return Ok(());
    }
    if correcciones > 2 || i.modo == Modo::Controlado {
        return Err(entrada("Revisa el límite de correcciones."));
    }
    i.serie = Some(Serie {
        inicio: i.id.clone(),
        numero: 1,
        limite: correcciones + 1,
    });
    i.corrigiendo = true;
    s.control.presupuesto(dir, &i.id, s.perfil.max_llamadas)?;
    preparar(repo, dir, i, s)
}

fn preparar(repo: &Path, dir: &Path, i: &Intento, s: &Sesion) -> Result<(), Error> {
    let foto = manifiesto::carpeta(repo)?;
    let base = manifiesto::huella(&foto);
    json(&dir.join("origen-serie.json"), &base)?;
    s.control.intento(&i.id, &i.sello, &base)
}

fn fallo_de_codigo(dir: &Path, r: &crate::documentos::Resultado) -> Result<bool, Error> {
    if r.estado != "falló" {
        return Ok(false);
    }
    let path = dir.join(format!("{}.log", r.id));
    let mut log = Vec::new();
    fs::File::open(path)?
        .take(1024 * 1024 + 1)
        .read_to_end(&mut log)?;
    if log.len() > 1024 * 1024 || crate::escenarios::exacto(&r.procedimiento) {
        return Ok(false);
    }
    let texto = String::from_utf8_lossy(&log);
    // Un exit 1 también puede significar que faltan dependencias o credenciales.
    // Un mensaje desconocido requiere revisión, aunque la orden haya fallado.
    if [
        "MODULE_NOT_FOUND",
        "Cannot find module",
        "ModuleNotFoundError",
        "Permission denied",
        "No such file or directory",
        "EACCES",
        "No space left",
        "ECONN",
        "ETIMEDOUT",
        "Out of memory",
        "timed out",
        "cancelled by",
    ]
    .iter()
    .any(|s| texto.contains(s))
    {
        return Ok(false);
    }
    Ok([
        "ERR_ASSERTION",
        "AssertionError",
        "assertion \x60",
        "assertion failed:",
        "--- FAIL: ",
    ]
    .iter()
    .any(|s| texto.contains(s)))
}

fn causas(dir: &Path, i: &Intento) -> Result<Vec<String>, Error> {
    if !matches!(i.estado.as_str(), "aislado_fallido" | "pruebas_fallidas") {
        return Ok(vec![]);
    }
    let r: crate::documentos::Recibo = leer(&dir.join("recibo.json"))?;
    if r.intento != i.id || r.sello != i.sello {
        return Err(entrada("El recibo cambió."));
    }
    let mut ids = vec![];
    for c in &r.criterios {
        if c.estado == "pasó" {
            continue;
        }
        let log = format!("{}.log", c.id);
        if c.estado != "falló"
            || r.artefactos.get(&log) != Some(&verificacion::digest_archivo(&dir.join(log))?)
            || !fallo_de_codigo(dir, c)?
        {
            return Err(entrada(
                "Falta un fallo de código inequívoco. Revisa el procedimiento antes de corregir.",
            ));
        }
        ids.push(c.id.clone());
    }
    Ok(ids)
}

fn nuevo(
    repo: &Path,
    dir: &Path,
    i: &Intento,
    s: &Sesion,
    vigente: &impl Fn() -> Result<(), Error>,
) -> Result<Option<(PathBuf, fs::File)>, Error> {
    let Some(serie) = &i.serie else {
        return Ok(None);
    };
    let fallaron = causas(dir, i)?;
    if fallaron.is_empty() {
        return Ok(None);
    }
    if serie.numero >= serie.limite {
        return Err(entrada(
            "Se alcanzó el límite de intentos. Revisa las pruebas.",
        ));
    }
    s.control.disponible(s.perfil.max_llamadas)?;
    vigente()?;
    asistido::proteger(repo, dir, i)?;
    let antes: String = if i.modo == Modo::Directo {
        let r: crate::documentos::Recibo = leer(&dir.join("recibo.json"))?;
        r.arbol
            .ok_or_else(|| entrada("Falta la huella de la carpeta."))?
    } else {
        leer(&dir.join("origen-serie.json"))?
    };
    if manifiesto::huella(&manifiesto::carpeta(repo)?) != antes {
        return Err(entrada("Tu copia cambió. Revisa la diferencia."));
    }
    let anterior = fs::read(dir.join("primer-envio.json"))?;
    if Some(sha(&anterior)) != i.primer_envio {
        return Err(entrada("La primera entrega cambió."));
    }
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    let permisos = leer(&dir.join("permisos.json"))?;
    let inv = inventario::reconocer(repo)?;
    let archivos = inv["archivos"]
        .as_array()
        .ok_or_else(|| entrada("No se pudo actualizar el inventario."))?;
    let mut siguiente = i.clone();
    siguiente.serie = Some(Serie {
        numero: serie.numero + 1,
        ..serie.clone()
    });
    siguiente.id = uuid::Uuid::new_v4().to_string();
    siguiente.corrigiendo = true;
    siguiente.estado = "codex".into();
    siguiente.detalle = "El agente revisa el fallo con el mismo acuerdo.".into();
    siguiente.primer_envio = None;
    siguiente.archivos_aplicados = None;
    siguiente.recuperacion = None;
    siguiente.aviso_mapa = None;
    let destino = directorio(repo, &siguiente.id)?;
    let accesibles = captura(repo, &destino, &rev, &permisos, archivos)?;
    if siguiente.modo == Modo::Directo {
        directo::abrir(repo, &destino)?;
    }
    for nombre in ["procedimientos.json", "referencias.json", "mapa.json"] {
        if dir.join(nombre).is_file() {
            escribir(&destino.join(nombre), &fs::read(dir.join(nombre))?)?
        }
    }
    json(&destino.join("anterior.json"), &i.id)?;
    encargo::fijar(&destino, &siguiente, &rev, &permisos, &accesibles, s.idioma)?;
    let e = destino.join("encargo.json");
    let mut texto: Value = leer(&e)?;
    let parche = if anterior.len() <= 8192 {
        Some(leer::<Value>(&dir.join("primer-envio.json"))?)
    } else {
        None
    };
    texto["correccion"] = json!({
       "anterior":i.id,"fallaron":fallaron,"intento":siguiente.serie,"propuesta_previa":parche,
       "base":if i.modo==Modo::Directo {s.idioma.texto("Tu edición anterior ya está en esta captura. Corrige a partir de ella.", "Your previous edit is in this snapshot. Correct it in place.")}else{s.idioma.texto("La versión fallida se conserva aparte. Entrega el parche completo contra esta captura de partida.", "The failed version is stored separately. Return the full patch against this starting snapshot.")},
       "instruccion":s.idioma.texto("Conserva la regla y todas sus pruebas. Si necesitas cambiar el acuerdo, detente y devuelve una pregunta.", "Preserve the rule and all its tests. If the agreement needs to change, stop and return a question.")
    });
    json(&e, &texto)?;
    let worker = fs::File::create(destino.join("worker.lock"))?;
    worker.lock()?;
    s.control.disponible(s.perfil.max_llamadas)?;
    vigente()?;
    asistido::proteger(repo, dir, i)?;
    if manifiesto::huella(&manifiesto::carpeta(repo)?) != antes {
        return Err(entrada("La carpeta cambió al preparar la corrección."));
    }
    preparar(repo, &destino, &siguiente, s)?;
    json(&destino.join("intento.json"), &siguiente)?;
    let llave = clave(&i.documento, &i.contrato, &i.sello, &i.destino.rama);
    escribir(
        &almacen(repo)?.join("vigentes").join(llave),
        siguiente.id.as_bytes(),
    )?;
    Ok(Some((destino, worker)))
}

pub(super) fn trabajar(
    repo: &Path,
    mut dir: PathBuf,
    mut worker: fs::File,
    s: &Sesion,
    conexiones: &Conexiones,
    vigente: &impl Fn() -> Result<(), Error>,
) -> Result<(), Error> {
    loop {
        let resultado = vigente()
            .and_then(|_| invocar(&dir, s))
            .and_then(|p| recibir(repo, &dir, p, None, vigente, Some(&s.control), conexiones));
        let mut i = match resultado {
            Ok(i) => i,
            Err(e) => {
                let guardia = registro::bloquear(repo)?;
                let mut t: Intento = leer(&dir.join("intento.json"))?;
                if t.estado != "codex" {
                    return Err(e);
                }
                directo::interrumpido(repo, &dir, &t)?;
                t.estado = "fallo".into();
                t.detalle = mensaje(e);
                json(&dir.join("intento.json"), &t)?;
                drop(guardia);
                verificacion::terminar(repo, &dir, &mut t, false)?;
                t
            }
        };
        if i.serie.is_none() {
            return Ok(());
        }
        let bloqueo = registro::bloquear(repo)?;

        i.corrigiendo = false;
        let paso = match nuevo(repo, &dir, &i, s, vigente) {
            Ok(paso) => paso,
            Err(e) => {
                i.detalle.push(' ');
                i.detalle.push_str(&mensaje(e));
                None
            }
        };
        json(&dir.join("intento.json"), &i)?;
        drop(bloqueo);
        if let Some((path, f)) = paso {
            dir = path;
            worker = f;
            continue;
        }
        if (i.estado == "comprobado"
            || (i.modo == Modo::Directo
                && (dir.join("aplicado.patch").is_file()
                    || i.serie.as_ref().is_some_and(|x| x.numero > 1))))
            && s.control.comprobar().is_ok()
            && vigente().is_ok()
        {
            actualizar_mapa(repo, &dir, &mut i, conexiones)?;
        }
        drop(worker);
        return Ok(());
    }
}

/// Hasta dos recibos anteriores aunque la ventana se hubiera desconectado.
pub(crate) fn anteriores(
    repo: &Path,
    i: &Intento,
) -> Result<Vec<crate::documentos::Recibo>, Error> {
    let mut lista = Vec::new();
    let Some(s) = &i.serie else { return Ok(lista) };
    let mut id = i.id.clone();
    for _ in 1..s.numero.min(3) {
        let anterior: String = leer(&directorio(repo, &id)?.join("anterior.json"))?;
        let dir = directorio(repo, &anterior)?;
        let viejo: Intento = leer(&dir.join("intento.json"))?;
        if viejo.documento != i.documento
            || viejo.sello != i.sello
            || viejo.serie.as_ref().is_none_or(|v| v.inicio != s.inicio)
        {
            return Err(entrada("La cadena de correcciones requiere revisión."));
        }
        let recibo: crate::documentos::Recibo = leer(&dir.join("recibo.json"))?;
        if recibo.intento != anterior || recibo.sello != i.sello {
            return Err(entrada("El recibo anterior cambió."));
        }
        lista.push(recibo);
        id = anterior;
    }
    Ok(lista)
}
