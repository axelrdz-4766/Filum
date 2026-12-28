// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Una reserva por copia de trabajo. Las fotos describen lo observado y no
//! atribuyen al agente cambios que podrían proceder de otro programa.
use super::*;
use crate::agentes::Control;
use serde_json::{Value, json};
use std::collections::BTreeSet;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Orden {
    accion: String,
    ruta: String,
}

pub(super) struct Reserva(fs::File);

impl Drop for Reserva {
    fn drop(&mut self) {
        // Un proceso que arranca en otro hilo puede conservar brevemente
        // un duplicado. La reserva termina al salir de este ámbito.
        let _ = self.0.unlock();
    }
}

pub(super) fn reservar(repo: &Path, modo: Modo) -> Result<Reserva, Error> {
    let ruta = almacen(repo)?;
    fs::create_dir_all(&ruta)?;
    let f = fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(ruta.join("escritor.lock"))?;
    let resultado = if modo == Modo::Directo {
        f.try_lock()
    } else {
        f.try_lock_shared()
    };
    resultado.map_err(|_| {
        Error::Conflicto(
            "Hay otra ejecución en esta carpeta. Espera a que termine y compara los cambios."
                .into(),
        )
    })?;
    Ok(Reserva(f))
}

pub(super) fn abrir(repo: &Path, dir: &Path) -> Result<(), Error> {
    json(
        &dir.join("inicio-directo.json"),
        &manifiesto::carpeta(repo)?,
    )?;
    escribir(&dir.join("indice-directo"), &manifiesto::indice(repo)?)
}

fn observar(repo: &Path, dir: &Path, i: &Intento, pruebas: &[Value]) -> Result<(), Error> {
    let antes: manifiesto::Archivos = leer(&dir.join("inicio-directo.json"))?;
    let despues = manifiesto::carpeta(repo).ok();
    let diferencias = despues.as_ref().map(|d| {
        antes
            .keys()
            .chain(d.keys())
            .filter(|r| antes.get(*r) != d.get(*r))
            .collect::<BTreeSet<_>>()
    });
    let indice = manifiesto::indice(repo).ok();
    let base = procedencia::base(repo).ok();
    json(
        &dir.join("directo.json"),
        &json!({
          "antes":manifiesto::huella(&antes),"despues":despues.as_ref().map(manifiesto::huella),
          "diferencias":diferencias,"rama_original":i.destino.rama,"rama_final":base.as_ref().map(|b|&b.rama),
          "commit_original":i.destino.commit,"commit_final":base.and_then(|b|b.commit),
          "indice_original":sha(&fs::read(dir.join("indice-directo"))?),"indice_final":indice.as_deref().map(sha),
          "exteriores":"desconocidos","autoria":"sin atribuir","comandos":pruebas,
          "primer_parche":i.primer_envio,
        }),
    )
}

pub(super) fn interrumpido(repo: &Path, dir: &Path, i: &Intento) -> Result<(), Error> {
    if i.modo == Modo::Directo {
        let anterior = leer::<Value>(&dir.join("directo.json")).ok();
        let diagnosticos = anterior
            .as_ref()
            .and_then(|x| x["comandos"].as_array())
            .map_or(&[][..], Vec::as_slice);
        observar(repo, dir, i, diagnosticos)?;
    }
    Ok(())
}

fn vigilar(
    repo: &Path,
    dir: &Path,
    i: &Intento,
    esperado: &manifiesto::Archivos,
) -> Result<(), Error> {
    if procedencia::base(repo)? != i.destino
        || fs::read(dir.join("indice-directo"))? != manifiesto::indice(repo)?
        || manifiesto::carpeta(repo)? != *esperado
    {
        return Err(Error::Conflicto("La copia, el índice o la rama cambiaron. Se detuvo el trabajo. Compara los archivos de tu carpeta antes de continuar.".into()));
    }
    Ok(())
}

fn ordenes(p: &PrimerParche) -> Result<Vec<Vec<String>>, Error> {
    if p.comandos.len() > 6 {
        return Err(entrada("Acota los diagnósticos a seis por entrega."));
    }
    p.comandos
        .iter()
        .map(|orden| {
            let r = &orden.ruta;
            if !p
                .cambios
                .iter()
                .any(|c| c.ruta == *r && c.despues.is_some())
                || !crate::agentes::contexto::relativa(r)
            {
                return Err(entrada(
                    "Revisa la ruta de la orden. Debe ser un archivo modificado por el contrato.",
                ));
            }
            let nombre = format!("./{r}");
            let cmd = match orden.accion.as_str() {
                "sintaxis_js"
                    if r.ends_with(".js") || r.ends_with(".mjs") || r.ends_with(".cjs") =>
                {
                    vec!["node", "--check", &nombre]
                }
                "sintaxis_python" if r.ends_with(".py") => vec![
                    "python3",
                    "-I",
                    "-B",
                    "-c",
                    "import sys; p=sys.argv[1]; compile(open(p,'rb').read(),p,'exec')",
                    &nombre,
                ],
                "revisar_diff" => vec![
                    "git",
                    "--literal-pathspecs",
                    "--no-optional-locks",
                    "diff",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--check",
                    "--",
                    &nombre,
                ],
                _ => return Err(entrada("El diagnóstico solicitado no está autorizado.")),
            };
            Ok(cmd.into_iter().map(str::to_owned).collect())
        })
        .collect()
}

pub(super) fn ejecutar(
    repo: &Path,
    dir: &Path,
    i: &mut Intento,
    p: &PrimerParche,
    vigente: &impl Fn() -> Result<(), Error>,
    control: &Control,
) -> Result<(), Error> {
    let bloqueo = registro::bloquear(repo)?;
    control.comprobar()?;
    vigente()?;
    let ordenes = ordenes(p)?;
    let archivos = asistido::proteger(repo, dir, i)?;
    let rev: Revision = leer(&dir.join("acuerdo.json"))?;
    if p.cambios.iter().any(|c| {
        archivos.contains(&c.ruta)
            || rev
                .contenido
                .entradas
                .values()
                .flatten()
                .any(|r| r == &c.ruta)
    }) {
        return Err(entrada(
            "El agente intentó editar una comprobación protegida.",
        ));
    }
    let cambios = parches::preparar(repo, dir, &i.id, p)?;
    let mut esperado: manifiesto::Archivos = leer(&dir.join("inicio-directo.json"))?;
    vigilar(repo, dir, i, &esperado)?;
    for c in &cambios {
        if let Some(s) = &c.despues {
            let modo = esperado
                .get(&c.ruta)
                .map_or("100644", |f| f.modo.as_str())
                .to_owned();
            esperado.insert(
                c.ruta.clone(),
                manifiesto::Archivo {
                    modo,
                    sha256: sha(s.as_bytes()),
                },
            );
        } else {
            esperado.remove(&c.ruta);
        }
    }
    control.comprobar()?;
    vigente()?;
    parches::aplicar_ediciones(repo, dir, i, cambios)?;
    i.estado = "verificando".into();
    i.detalle = "El cambio está en tu carpeta. Comprobando el resultado…".into();
    json(&dir.join("intento.json"), i)?;
    drop(bloqueo);
    let mut comandos = vec![];
    let mut diagnosticos = vec![];
    let mut incompleto = false;
    for (n, cmd) in ordenes.iter().enumerate() {
        if control.comprobar().is_err() {
            break;
        }
        vigente()?;
        vigilar(repo, dir, i, &esperado)?;
        let log = dir.join(format!("diagnostico-{}.log", n + 1));
        let (estado, detalle) = verificacion::diagnostico(repo, cmd, &log, control)?.resultado();
        incompleto |= estado != "pasó";
        diagnosticos.push(crate::documentos::Diagnostico {
            accion: p.comandos[n].accion.clone(),
            ruta: p.comandos[n].ruta.clone(),
            estado: estado.clone(),
        });
        comandos.push(json!({"orden":p.comandos[n],"estado":estado,"detalle":detalle,"salida_sha256":verificacion::digest_archivo(&log)?}));
        observar(repo, dir, i, &comandos)?;
    }
    vigilar(repo, dir, i, &esperado)?;
    vigente()?;
    let mut lectura =
        verificacion::evaluar_mientras(repo, dir, i, true, true, Some(control), || {
            vigente()?;
            vigilar(repo, dir, i, &esperado)
        })?;
    let _guard = registro::bloquear(repo)?;
    observar(repo, dir, i, &comandos)?;
    let cambio = vigilar(repo, dir, i, &esperado).is_err()
        || vigente().is_err()
        || asistido::proteger(repo, dir, i).is_err();
    let cancelado = control.comprobar().is_err();
    let aviso = if cancelado {
        "Se detuvo la ejecución."
    } else if cambio {
        "La copia o la autorización cambió durante la prueba."
    } else if incompleto {
        "Un diagnóstico adicional no terminó correctamente."
    } else {
        ""
    };
    i.detalle=format!("{aviso} Los cambios realizados permanecen en tu carpeta. Revisa la comparación antes de continuar.").trim().into();
    lectura.diagnosticos = diagnosticos;
    if cambio || cancelado {
        for r in &mut lectura.resultados {
            r.estado = "pendiente".into();
            r.detalle = aviso.into();
        }
    }
    verificacion::guardar(
        dir,
        i,
        true,
        procedencia::base(repo)?,
        (!cambio).then_some(esperado),
        lectura,
    )
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn la_reserva_compartida_y_la_exclusiva_se_excluyen_en_ambos_sentidos() {
        let t = tempfile::tempdir().unwrap();
        let repo = t.path();
        assert!(
            Command::new("git")
                .args(["init", "-q", "-b", "main"])
                .current_dir(repo)
                .status()
                .unwrap()
                .success()
        );
        let a = reservar(repo, Modo::Asistido).unwrap();
        let b = reservar(repo, Modo::Controlado).unwrap();
        // Reproduce un descriptor que un proceso hijo conserva al arrancar.
        #[cfg(unix)]
        let _duplicado = b.0.try_clone().unwrap();
        assert!(reservar(repo, Modo::Directo).is_err());
        drop(a);
        assert!(reservar(repo, Modo::Directo).is_err());
        drop(b);
        let d = reservar(repo, Modo::Directo).unwrap();
        #[cfg(unix)]
        let _otro_duplicado = d.0.try_clone().unwrap();
        for modo in [Modo::Asistido, Modo::Controlado, Modo::Directo] {
            assert!(reservar(repo, modo).is_err());
        }
        drop(d);
        reservar(repo, Modo::Directo).unwrap();
    }
}
