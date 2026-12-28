// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! El cliente Gemini en modo de impresión comparte únicamente el acceso a la
//! sesión. Su carpeta de configuración, extensiones y memoria son efímeras.
use super::{EnCurso, comando, ejecutar, entrada, formato};
use crate::registro::Error;
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};

enum Acceso {
    Api,
    Cuenta(PathBuf),
}
fn acceso() -> Result<Acceso, Error> {
    if std::env::var_os("GEMINI_API_KEY").is_some_and(|s| !s.is_empty()) {
        return Ok(Acceso::Api);
    }
    let casa = std::env::var_os("GEMINI_CLI_HOME")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_default();
    if casa.is_absolute() {
        let datos = casa.join(".gemini");
        let metodo = fs::read(datos.join("settings.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        // Gemini CLI guarda su clave en el llavero en algunas instalaciones.
        if metodo.is_some_and(|s| s["security"]["auth"]["selectedType"] == "gemini-api-key") {
            return Ok(Acceso::Api);
        }
        let credencial = datos.join("oauth_creds.json");
        if fs::symlink_metadata(&credencial).is_ok_and(|m| m.is_file()) {
            return Ok(Acceso::Cuenta(credencial));
        }
    }
    Err(entrada(
        "Gemini CLI no tiene una sesión configurada. Inicia gemini con una cuenta admitida o configura GEMINI_API_KEY en el proceso de Filum.",
    ))
}

pub(super) fn comprobar_acceso() -> Result<(), Error> {
    acceso().map(drop)
}
pub(in crate::agentes) fn comprobar() -> Result<String, Error> {
    let _ = acceso()?;
    let dir = tempfile::tempdir()?;
    let mut cmd = comando("gemini", dir.path(), &[]);
    cmd.arg("--version")
        .env("HOME", dir.path())
        .env("GEMINI_CLI_HOME", dir.path())
        .env("GEMINI_CLI_NO_RELAUNCH", "1");
    let c = super::Control {
        vence: super::Instant::now() + super::Duration::from_secs(15),
        ..Default::default()
    };
    ejecutar(cmd, "", &c, "Gemini CLI")?;
    Ok("Gemini CLI está instalado y hay una configuración de acceso. La cuota y la sesión se comprueban al usarlo.".into())
}

pub(super) fn respuesta(s: &EnCurso, dir: &Path, prompt: &str) -> Result<Value, Error> {
    let mut cmd = comando(
        "gemini",
        dir,
        &[
            "GEMINI_API_KEY",
            "GOOGLE_CLOUD_PROJECT",
            "GOOGLE_CLOUD_PROJECT_ID",
        ],
    );
    let metodo = match acceso()? {
        Acceso::Api => "gemini-api-key",
        Acceso::Cuenta(path) => {
            cmd.env("GOOGLE_APPLICATION_CREDENTIALS", path);
            "oauth-personal"
        }
    };
    let settings = dir.join(".gemini");
    fs::create_dir_all(&settings)?;
    let config = json!({
        "security":{"auth":{"selectedType":metodo},"disableYoloMode":true},
        "admin":{"extensions":{"enabled":false},"mcp":{"enabled":false}},
        "tools":{"core":["filum_sin_herramientas"]},
        "mcpServers":{},"hooksConfig":{"enabled":false},
        "telemetry":{"enabled":false},"privacy":{"usageStatisticsEnabled":false},
        "general":{"enableAutoUpdate":false,"enablePromptCompletion":false,"topicUpdateNarration":false}
    });
    fs::write(settings.join("settings.json"), config.to_string())?;
    let politica = dir.join("filum.toml");
    fs::write(
        &politica,
        "[[rule]]\ntoolName = \"*\"\ndecision = \"deny\"\npriority = 999\n",
    )?;
    cmd.env("HOME", dir)
        .env("GEMINI_CLI_HOME", dir)
        .env("XDG_CONFIG_HOME", dir)
        .env("XDG_DATA_HOME", dir)
        .env("GEMINI_CLI_NO_RELAUNCH", "1")
        .env("NO_BROWSER", "1")
        // Esta carpeta privada la acaba de crear Filum fuera del proyecto.
        // El indicador dura un proceso. Nunca se aplica a la ruta del usuario.
        .args([
            "--skip-trust",
            "--output-format",
            "stream-json",
            "--approval-mode",
            "plan",
            "--policy",
        ])
        .arg(&politica)
        .args([
            "--prompt",
            "Responde exclusivamente con el objeto JSON solicitado en la entrada.",
        ]);
    if !s.perfil.modelo.is_empty() {
        cmd.arg("--model").arg(&s.perfil.modelo);
    }
    // La CLI interpreta @ruta en stdin antes de que el modelo lea la petición.
    let plano = prompt.replace('@', r"\u0040");
    let eventos = ejecutar(cmd, &plano, &s.control, "Gemini CLI")?;
    eventos_finales(&eventos, s)
}

fn eventos_finales(eventos: &str, s: &EnCurso) -> Result<Value, Error> {
    let mut texto = String::new();
    let mut inicio = false;
    let mut finalizado = false;
    for linea in eventos.lines().filter(|v| !v.trim().is_empty()) {
        s.control.comprobar()?;
        if finalizado {
            return Err(formato());
        }
        let e: Value = serde_json::from_str(linea).map_err(|_| formato())?;
        match e["type"].as_str() {
            Some("init") if !inicio => {
                inicio = true;
            }
            Some("message") if inicio && e["role"] == "user" && texto.is_empty() => {}
            Some("message") if inicio && e["role"] == "assistant" => {
                if !texto.is_empty() && e["delta"] != true {
                    return Err(formato());
                }
                texto.push_str(e["content"].as_str().ok_or_else(formato)?);
            }
            Some("error") if inicio && e["severity"] == "warning" => {}
            Some("result") if inicio && e["status"] == "success" && e["error"].is_null() => {
                let stats = &e["stats"];
                if stats["tool_calls"].as_u64().is_some_and(|n| n != 0) {
                    return Err(entrada(
                        "Gemini CLI notificó herramientas ajenas a la operación.",
                    ));
                }
                s.control.uso(&json!({"prompt_tokens":stats["input_tokens"],"completion_tokens":stats["output_tokens"]}));
                if stats["output_tokens"]
                    .as_u64()
                    .is_some_and(|n| n > u64::from(s.perfil.max_salida))
                {
                    return Err(entrada(
                        "Gemini CLI superó la salida permitida. La propuesta no se aplicó.",
                    ));
                }
                finalizado = true;
            }
            Some("tool_use" | "tool_result") => {
                return Err(entrada(
                    "Gemini CLI solicitó una herramienta fuera del encargo. Se detuvo la entrega.",
                ));
            }
            _ => return Err(formato()),
        }
    }
    if !finalizado || texto.trim().is_empty() {
        return Err(formato());
    }
    Ok(json!({"content":texto}))
}
