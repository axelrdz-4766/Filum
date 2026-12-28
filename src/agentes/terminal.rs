// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Los procesos externos reciben el encargo por stdin. Solo el motor entrega
//! fragmentos. Un proceso que termina bien puede devolver un resultado inválido.
pub(super) mod gemini;
use super::{
    Control, Peticion,
    chat::Conversacion,
    perfiles::{EnCurso, Tipo},
};
use crate::{ejecuciones::entrada, registro::Error};
use serde_json::{Value, json};
use std::{
    path::Path,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

fn formato() -> Error {
    entrada("El programa terminó sin una respuesta estructurada completa. Revisa el intento.")
}

fn comando(bin: &str, dir: &Path, variables: &[&str]) -> Command {
    let mut cmd = crate::plataforma::programa(bin);
    cmd.current_dir(dir).env_clear();
    let necesarias = [
        "HOME",
        "USERPROFILE",
        "SYSTEMROOT",
        "APPDATA",
        "LOCALAPPDATA",
        "TEMP",
        "TMP",
        "PATHEXT",
        "LANG",
        "LC_ALL",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_RUNTIME_DIR",
        "DBUS_SESSION_BUS_ADDRESS",
        "USER",
        "SHELL",
        "TMPDIR",
    ];
    for nombre in necesarias.iter().chain(variables.iter()) {
        if let Some(v) = std::env::var_os(nombre) {
            cmd.env(nombre, v);
        }
    }
    if let Some(path) = crate::plataforma::ruta_programas() {
        cmd.env("PATH", path);
    }
    cmd.env("NO_COLOR", "1").env("CI", "true");
    cmd
}
fn ejecutar(mut cmd: Command, prompt: &str, c: &Control, nombre: &str) -> Result<String, Error> {
    let salida = tempfile::NamedTempFile::new()?;
    cmd.stdout(Stdio::from(salida.reopen()?));
    super::lanzar(&mut cmd, prompt, salida.path(), c, nombre)
}
fn claude(dir: &Path) -> Command {
    let mut cmd = comando(
        "claude",
        dir,
        &[
            "CLAUDE_CONFIG_DIR",
            "ANTHROPIC_API_KEY",
            "CLAUDE_CODE_OAUTH_TOKEN",
        ],
    );
    cmd.env("CLAUDE_CODE_SAFE_MODE", "1")
        .env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1");
    cmd
}
pub(super) fn comprobar_claude() -> Result<String, Error> {
    let dir = tempfile::tempdir()?;
    sesion_claude(dir.path())?;
    Ok("Claude Code informó de una sesión activa. No se envió el proyecto.".into())
}
fn sesion_claude(dir: &Path) -> Result<(), Error> {
    let mut cmd = claude(dir);
    cmd.args(["auth", "status", "--json"]);
    let c = Control {
        vence: Instant::now() + Duration::from_secs(12),
        ..Default::default()
    };
    let status = ejecutar(cmd, "", &c, "Claude Code")
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    if status.is_some_and(|s| s["loggedIn"] == true) {
        Ok(())
    } else {
        Err(entrada(
            "Claude Code no tiene una sesión disponible. Comprueba claude auth status y usa claude auth login en tu terminal.",
        ))
    }
}

fn claude_respuesta(s: &EnCurso, dir: &Path, prompt: &str) -> Result<Value, Error> {
    let mut cmd = claude(dir);
    cmd.args([
        "--safe-mode",
        "--print",
        "--output-format",
        "json",
        "--no-session-persistence",
        "--tools",
        "",
        "--permission-mode",
        "dontAsk",
        "--strict-mcp-config",
        "--mcp-config",
        r#"{"mcpServers":{}}"#,
        "--disable-slash-commands",
    ]);
    if !s.perfil.modelo.is_empty() {
        cmd.arg("--model").arg(&s.perfil.modelo);
    }
    let respuesta = ejecutar(cmd, prompt, &s.control, "Claude Code")?;
    let v: Value = serde_json::from_str(&respuesta).map_err(|_| formato())?;
    if v.get("permission_denials")
        .is_some_and(|v| v.as_array().is_none_or(|a| !a.is_empty()))
    {
        return Err(entrada(
            "Claude Code indica una denegación de permisos. Se conservó la versión anterior.",
        ));
    }
    if v["type"] != "result"
        || v["subtype"] != "success"
        || v["is_error"] != false
        || v.get("stop_reason")
            .and_then(Value::as_str)
            .is_some_and(|r| r != "end_turn" && r != "stop_sequence")
    {
        return Err(formato());
    }
    if v["usage"].is_object() {
        s.control.uso(&json!({"prompt_tokens":v["usage"]["input_tokens"],"completion_tokens":v["usage"]["output_tokens"]}));
    }
    let contenido = if v["structured_output"].is_object() {
        v["structured_output"].to_string()
    } else {
        v["result"].as_str().ok_or_else(formato)?.to_string()
    };
    if v["usage"]["output_tokens"]
        .as_u64()
        .is_some_and(|n| n > u64::from(s.perfil.max_salida))
    {
        return Err(entrada(
            "Claude Code superó la salida permitida para este perfil. La entrega no se aplicó.",
        ));
    }
    Ok(json!({"content":contenido}))
}

pub(super) fn invocar(s: &EnCurso, p: &Peticion<'_>) -> Result<String, Error> {
    let dir = tempfile::tempdir()?;
    let mut dialogo = Conversacion::nueva(s, p, s.perfil.contexto, s.perfil.max_salida)?;
    match s.perfil.tipo {
        Tipo::Claude => sesion_claude(dir.path())?,
        Tipo::Gemini => gemini::comprobar_acceso()?,
        _ => return Err(entrada("Selecciona una terminal compatible.")),
    }
    loop {
        dialogo.validar()?;
        let prompt = dialogo
            .mensajes
            .iter()
            .map(|v| v["content"].as_str().unwrap_or_default())
            .collect::<Vec<_>>()
            .join("\n");
        s.control.reservar(s.perfil.max_llamadas)?;
        let mensaje = match s.perfil.tipo {
            Tipo::Claude => claude_respuesta(s, dir.path(), &prompt)?,
            Tipo::Gemini => gemini::respuesta(s, dir.path(), &prompt)?,
            _ => return Err(entrada("Selecciona un programa compatible.")),
        };
        let salida = mensaje.to_string();
        if [
            "GEMINI_API_KEY",
            "ANTHROPIC_API_KEY",
            "CLAUDE_CODE_OAUTH_TOKEN",
        ]
        .iter()
        .filter_map(|k| std::env::var(k).ok())
        .any(|k| !k.is_empty() && salida.contains(&k))
        {
            return Err(entrada(
                "El programa devolvió material de autorización. Se descartó la respuesta.",
            ));
        }
        if let Some(r) = dialogo.resolver(mensaje)? {
            s.control.comprobar()?;
            return Ok(r);
        }
    }
}
