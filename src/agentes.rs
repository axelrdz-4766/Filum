// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Frontera entre el motor y las conexiones. La entrega siempre vuelve a los
//! validadores del dominio. El proceso no decide si un contrato está cumplido.
mod chat;
pub(crate) mod contexto;
mod ollama;
pub(crate) mod perfiles;
mod presupuesto;
mod red;
mod terminal;
use crate::registro::Error;
pub(crate) use perfiles::{Conexiones, Sesion};
use std::{
    fs::{self, File},
    io::{Read, Seek, Write},
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering},
    time::{Duration, Instant},
};
use tempfile::NamedTempFile;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Operacion {
    Mapear,
    Explicar,
    Preparar,
    Ejecutar,
}

pub(crate) struct Peticion<'a> {
    pub operacion: Operacion,
    pub carpeta: &'a Path,
    pub texto: &'a str,
    pub esquema: Option<&'a Path>,
    pub lote: Option<&'a serde_json::Value>,
}

pub(crate) trait Adaptador {
    fn admite(&self, operacion: Operacion) -> bool;
    fn responder(&self, peticion: &Peticion<'_>, control: &Control) -> Result<String, Error>;
}

const MAX_SALIDA: u64 = 16 * 1024 * 1024;
pub(crate) struct Control {
    pub detenido: AtomicBool,
    vence: Instant,
    llamadas: AtomicU32,
    serie: std::sync::OnceLock<std::sync::Mutex<presupuesto::Presupuesto>>,
    bytes: AtomicUsize,
    entrada: AtomicU64,
    salida: AtomicU64,
    usos: AtomicU32,
}

impl Default for Control {
    fn default() -> Self {
        Self {
            detenido: AtomicBool::new(false),
            llamadas: 0.into(),
            serie: Default::default(),
            bytes: 0.into(),
            entrada: 0.into(),
            salida: 0.into(),
            usos: 0.into(),
            vence: Instant::now() + Duration::from_secs(900),
        }
    }
}

impl Control {
    fn uso(&self, v: &serde_json::Value) {
        if let (Some(e), Some(s)) = (v["prompt_tokens"].as_u64(), v["completion_tokens"].as_u64()) {
            self.entrada.fetch_add(e, Ordering::Relaxed);
            self.salida.fetch_add(s, Ordering::Relaxed);
            self.usos.fetch_add(1, Ordering::Relaxed);
        }
    }
    fn metricas(&self) -> serde_json::Value {
        let usos = self.usos.load(Ordering::Relaxed);
        serde_json::json!({"llamadas":self.llamadas.load(Ordering::Acquire),"bytes_recibidos":self.bytes.load(Ordering::Relaxed),"usos_informados":usos,"tokens_entrada":(usos>0).then(||self.entrada.load(Ordering::Relaxed)),"tokens_salida":(usos>0).then(||self.salida.load(Ordering::Relaxed))})
    }

    pub fn comprobar(&self) -> Result<(), Error> {
        if self.detenido.load(Ordering::Acquire) {
            Err(Error::Entrada("La operación se canceló.".into()))
        } else if Instant::now() >= self.vence {
            Err(Error::Entrada("Se agotó el tiempo de la operación.".into()))
        } else {
            Ok(())
        }
    }
}

fn demasiado() -> Error {
    Error::Entrada("La respuesta excede el límite. Divide el encargo.".into())
}

/// Una entrada de archivo anónima evita bloquear la cancelación si el agente
/// no consume stdin. No se pasan las fuentes como argumentos del proceso.
fn lanzar(
    comando: &mut Command,
    texto: &str,
    salida: &Path,
    control: &Control,
    nombre: &str,
) -> Result<String, Error> {
    control.comprobar()?;
    let mut entrada = tempfile::tempfile()?;
    entrada.write_all(texto.as_bytes())?;
    entrada.rewind()?;
    comando.stdin(entrada).stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        comando.process_group(0);
    }
    let mut hijo = comando.spawn().map_err(|_| {
        Error::Entrada(format!(
            "No se pudo iniciar {nombre}. Revisa su instalación y los permisos."
        ))
    })?;
    let estado = loop {
        let observado = control.comprobar().and_then(|()| {
            if fs::metadata(salida)?.len() > MAX_SALIDA {
                return Err(demasiado());
            }
            Ok(hijo.try_wait()?)
        });
        match observado {
            Ok(Some(estado)) => break estado,
            Ok(None) => std::thread::sleep(Duration::from_millis(45)),
            Err(e) => {
                #[cfg(unix)]
                let _ = Command::new("/bin/kill")
                    .args(["-KILL", "--", &format!("-{}", hijo.id())])
                    .stderr(Stdio::null())
                    .status();
                let _ = hijo.kill();
                let _ = hijo.wait();
                return Err(e);
            }
        }
    };
    control.comprobar()?;
    if !estado.success() {
        return Err(Error::Entrada(format!(
            "{nombre} no completó el encargo. Comprueba su sesión y disponibilidad."
        )));
    }
    let mut respuesta = String::new();
    File::open(salida)?
        .take(MAX_SALIDA + 1)
        .read_to_string(&mut respuesta)?;
    if respuesta.len() as u64 > MAX_SALIDA {
        return Err(demasiado());
    }
    if respuesta.trim().is_empty() {
        return Err(Error::Entrada(format!(
            "{nombre} devolvió una respuesta vacía."
        )));
    }
    Ok(respuesta)
}

struct Codex<'a>(&'a str);
impl Adaptador for Codex<'_> {
    fn admite(&self, _: Operacion) -> bool {
        true
    }

    fn responder(&self, p: &Peticion<'_>, control: &Control) -> Result<String, Error> {
        let salida = NamedTempFile::new()?;
        let mut cmd = crate::plataforma::programa("codex");
        cmd.args([
            "exec",
            "--ignore-user-config",
            "--ephemeral",
            "--skip-git-repo-check",
            "-s",
            "read-only",
            "-C",
        ])
        .arg(p.carpeta);
        if !self.0.is_empty() {
            cmd.arg("--model").arg(self.0);
        }
        if let Some(ruta) = p.esquema {
            cmd.arg("--output-schema").arg(ruta);
        }
        cmd.arg("-o")
            .arg(salida.path())
            .arg("-")
            .stdout(Stdio::null());
        if p.operacion == Operacion::Ejecutar {
            cmd.current_dir(p.carpeta);
        }
        sin_claves(&mut cmd);
        lanzar(&mut cmd, p.texto, salida.path(), control, "Codex")
    }
}

fn resolver(
    adaptador: &dyn Adaptador,
    p: &Peticion<'_>,
    control: &Control,
) -> Result<String, Error> {
    if !adaptador.admite(p.operacion) {
        return Err(Error::Entrada(
            "La conexión no ofrece esta operación.".into(),
        ));
    }
    control.comprobar()?;
    let respuesta = adaptador.responder(p, control)?;
    control.comprobar()?;
    Ok(respuesta)
}

pub(crate) fn sin_claves(comando: &mut Command) -> &mut Command {
    for k in [
        "ANTHROPIC_API_KEY",
        "CLAUDE_CODE_OAUTH_TOKEN",
        "GEMINI_API_KEY",
        "GOOGLE_API_KEY",
        "GOOGLE_APPLICATION_CREDENTIALS",
    ] {
        comando.env_remove(k);
    }
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().starts_with("FILUM_API_") {
            comando.env_remove(k);
        }
    }
    comando
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn un_plazo_vencido_detiene_un_proceso_que_no_lee() -> Result<(), Error> {
        let salida = NamedTempFile::new()?;
        let control = Control {
            vence: Instant::now() + Duration::from_millis(120),
            ..Control::default()
        };
        // El inventario ya requiere Node. Windows no trae los ejecutables
        // sleep y true, y una orden que no arranca no prueba la cancelación.
        let mut cmd = Command::new("node");
        cmd.args(["-e", "setTimeout(() => {}, 30000)"]);
        let inicio = Instant::now();
        let error = lanzar(
            &mut cmd,
            &"a".repeat(300_000),
            salida.path(),
            &control,
            "prueba",
        )
        .unwrap_err();
        assert!(error.mensaje().contains("tiempo"));
        assert!(inicio.elapsed() < Duration::from_secs(4));
        Ok(())
    }

    #[test]
    fn cancela_antes_de_iniciar_y_limita_la_respuesta() -> Result<(), Error> {
        let control = Control::default();
        control.detenido.store(true, Ordering::Release);
        let salida = NamedTempFile::new()?;
        let mut cmd = Command::new("node");
        cmd.args(["-e", "process.exit(0)"]);
        assert!(
            lanzar(&mut cmd, "", salida.path(), &control, "prueba")
                .unwrap_err()
                .mensaje()
                .contains("canceló")
        );
        salida.as_file().set_len(MAX_SALIDA + 1)?;
        assert!(
            lanzar(&mut cmd, "", salida.path(), &Control::default(), "prueba")
                .unwrap_err()
                .mensaje()
                .contains("límite")
        );
        Ok(())
    }
}
