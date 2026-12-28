// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Banco para las pruebas de escritorio. Abre sólo las pizarras que recibe
//! como argumentos y reproduce los eventos de foco y cierre de Tauri.
use filum::TallerActivo;
use std::io::BufRead;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    if matches!(std::env::args().nth(1).as_deref(), Some("--hook" | "--mcp")) {
        return filum::cli().await;
    }
    let socket = TcpListener::bind(("127.0.0.1", 0)).await?;
    let dir = socket.local_addr()?;
    let activo = TallerActivo::default();
    tokio::spawn(filum::enlace(socket, activo.clone()));
    let mut ventanas = Vec::new();
    let mut urls = Vec::new();
    for archivo in std::env::args_os().skip(1) {
        let s = filum::construir_con_chat(archivo.into(), 0, Some(dir.port())).await?;
        urls.push(format!("http://{}", s.socket.local_addr()?));
        activo.seleccionar(Some(&s.mcp));
        let servidor = tokio::spawn(async move { axum::serve(s.socket, s.web).await });
        ventanas.push((s.mcp, servidor));
    }
    println!(
        "{}",
        serde_json::json!({"mcp": format!("http://{dir}"), "urls":urls})
    );
    for linea in std::io::stdin().lock().lines() {
        let linea = linea?;
        let (op, n) = linea.split_once(' ').ok_or("Falta la ventana")?;
        let (v, servidor) = ventanas
            .get(n.parse::<usize>()?)
            .ok_or("Ventana inválida")?;
        match op {
            "cerrar" => {
                activo.retirar(v);
                servidor.abort();
            }
            "enfocar" if !servidor.is_finished() => activo.seleccionar(Some(v)),
            _ => return Err("Operación inválida".into()),
        }
        println!("ok");
    }
    Ok(())
}
