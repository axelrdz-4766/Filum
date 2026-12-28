use std::process::ExitCode;

#[tokio::main]
async fn main() -> ExitCode {
    match filum::cli().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            let mensaje = filum::idioma::Idioma::local().diagnostico(&error.to_string());
            eprintln!("Filum · {mensaje}");
            ExitCode::FAILURE
        }
    }
}
