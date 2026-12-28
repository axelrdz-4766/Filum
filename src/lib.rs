mod actualizacion_mapa;
mod agentes;
mod codex;
mod contratos;
mod documentos;
mod ejecuciones;
mod escenarios;
mod experiencia;
mod fichas;
mod fuente;
pub mod idioma;
mod impacto;
mod inventario;
mod lenguaje;
mod mapa;
mod navegacion_mapa;
mod plataforma;
mod practica;
mod procedencia;
mod profundidad;
mod registro;
mod semantica;

use axum::{
    Json, Router,
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use registro::{Error, Guardado, Proyecto};
use serde::Deserialize;
use std::{net::Ipv4Addr, path::PathBuf};

fn configuracion() -> Result<PathBuf, Error> {
    std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::home_dir().map(|p| p.join(".config")))
        .filter(|p| p.is_absolute())
        .map(|p| p.join("filum"))
        .ok_or_else(|| Error::Entrada("Falta la carpeta de configuración de usuario.".into()))
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let status = match self {
            Self::Entrada(_) => StatusCode::BAD_REQUEST,
            Self::Conflicto(_)
            | Self::ConflictoDocumento
            | Self::ReenviarIndice
            | Self::ReleerContexto(_)
            | Self::RevisarFuentes { .. } => StatusCode::CONFLICT,
            Self::Archivo(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let colision = matches!(self, Self::ConflictoDocumento);
        // Los clientes deciden cómo recuperar el estado con señales estables.
        // Un diagnóstico escrito por un agente no puede activar estas rutas.
        let recuperacion = match &self {
            Self::ReenviarIndice => Some((
                "x-filum-recuperar",
                axum::http::HeaderValue::from_static("indice"),
            )),
            Self::ReleerContexto(_) => Some((
                "x-filum-recuperar",
                axum::http::HeaderValue::from_static("contexto"),
            )),
            Self::RevisarFuentes { contraste, .. } => axum::http::HeaderValue::from_str(contraste)
                .ok()
                .map(|v| ("x-filum-comparacion", v)),
            _ => None,
        };
        let mut respuesta = (status, idioma::actual().diagnostico(&self.mensaje())).into_response();
        if let Some((nombre, valor)) = recuperacion {
            respuesta.headers_mut().insert(nombre, valor);
        }
        if colision {
            respuesta.headers_mut().insert(
                "x-filum-conflicto",
                axum::http::HeaderValue::from_static("archivo"),
            );
        }
        respuesta
    }
}

#[derive(Deserialize)]
struct Apertura {
    ruta: Option<PathBuf>,
}

async fn tarea(
    f: impl FnOnce() -> Result<Proyecto, Error> + Send + 'static,
) -> Result<Json<Proyecto>, Error> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| Error::Archivo("No se pudo completar la operación local.".into()))?
        .map(Json)
}

async fn abrir(
    State(inicial): State<PathBuf>,
    Json(p): Json<Apertura>,
) -> Result<Json<Proyecto>, Error> {
    tarea(move || registro::abrir(&p.ruta.unwrap_or(inicial))).await
}

async fn guardar(Json(p): Json<Guardado>) -> Result<Json<Proyecto>, Error> {
    tarea(move || registro::guardar(p)).await
}

#[derive(rust_embed::RustEmbed)]
#[folder = "web/dist/bundle"]
struct Assets;

async fn asset(axum::extract::Path(archivo): axum::extract::Path<String>) -> Response {
    match Assets::get(&archivo) {
        Some(file) => (
            [(
                header::CONTENT_TYPE,
                mime_guess::from_path(&archivo)
                    .first_or_octet_stream()
                    .to_string(),
            )],
            file.data,
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn origen_local(State(puerto): State<u16>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let valido = host == format!("127.0.0.1:{puerto}") || host == format!("localhost:{puerto}");
    if !valido
        || headers
            .get(header::ORIGIN)
            .is_some_and(|o| o.as_bytes() != format!("http://{host}").as_bytes())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let idioma = idioma::Idioma::de_cabecera(headers);
    let mut response = idioma::SOLICITUD.scope(idioma, next.run(req)).await;
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
            .parse()
            .expect("cabecera constante"),
    );
    response
}

pub async fn cli() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--hook")) {
        return codex::proyecto::hook().await;
    }
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--mcp")) {
        return codex::proyecto::stdio().await;
    }
    if let Some(clave @ ("--filum-usar" | "--filum-mapear")) = std::env::args_os()
        .nth(1)
        .as_deref()
        .and_then(std::ffi::OsStr::to_str)
    {
        let idioma = match std::env::args_os()
            .nth(2)
            .as_deref()
            .and_then(std::ffi::OsStr::to_str)
        {
            Some("es") => idioma::Idioma::Es,
            Some("en") => idioma::Idioma::En,
            None => idioma::Idioma::local(),
            _ => {
                return Err(idioma::Idioma::local()
                    .texto("Elige es o en.", "Choose es or en.")
                    .into());
            }
        };
        let guia = if clave == "--filum-usar" {
            codex::guia_de_uso(idioma)
        } else {
            mapa::Guia::en(idioma).instrucciones
        };
        print!("{guia}");
        return Ok(());
    }
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--inventario")) {
        let directorio = std::env::args_os()
            .nth(2)
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?);
        let inventario = inventario::reconocer(&directorio).map_err(|e| format!("{e:?}"))?;
        serde_json::to_writer(std::io::stdout().lock(), &inventario)?;
        return Ok(());
    }
    let mut argumentos = std::env::args_os().skip(1);
    let primero = argumentos.next();
    let practica = if primero.as_deref() == Some(std::ffi::OsStr::new("--practica")) {
        let directorio = argumentos
            .next()
            .ok_or("Usa --practica con una carpeta de destino.")?;
        if argumentos.next().is_some() {
            return Err("Indica una sola carpeta de destino.".into());
        }
        Some(crear_practica(std::path::Path::new(&directorio))?)
    } else {
        None
    };
    let inicial = match &practica {
        Some(dir) => dir.path().to_owned(),
        None => primero
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?),
    };
    let idioma = idioma::Idioma::local();
    let configurado = std::env::var_os("FILUM_PORT");
    let puerto: u16 = match configurado.as_ref() {
        Some(p) => p.to_str().and_then(|s| s.parse().ok()).ok_or(
            "Usa un número entre 0 y 65535 para FILUM_PORT. Con 0 se elige un puerto libre.",
        )?,
        None if practica.is_some() => 0,
        None => 4371,
    };
    let taller = match construir(inicial.clone(), puerto).await {
        Err(e)
            if e.downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::AddrInUse) =>
        {
            if configurado.is_some() {
                return Err(format!("El puerto {puerto} está ocupado. Usa FILUM_PORT=0 para abrir otra sesión o elige otro puerto.").into());
            }
            let otro = construir(inicial, 0).await?;
            let aviso = format!(
                "El puerto {puerto} está ocupado. La sesión anterior sigue abierta. Usa los enlaces de esta pizarra."
            );
            eprintln!("{}", idioma.diagnostico(&aviso));
            otro
        }
        Err(e) => return Err(e),
        Ok(taller) => taller,
    };
    let direccion = taller.socket.local_addr()?;
    println!("Filum · http://{direccion}");
    if let Some(dir) = practica {
        let ejemplo = idioma.texto("Práctica de pedidos", "Order practice project");
        println!("{ejemplo} · {}", dir.keep().display());
    }
    let enlace = idioma.texto("Enlace MCP para esta pizarra", "MCP link for this board");
    println!("{enlace} · http://{direccion}/mcp");
    axum::serve(taller.socket, taller.web).await?;
    Ok(())
}

pub struct Servidor {
    pub socket: tokio::net::TcpListener,
    pub web: Router,
    pub mcp: TallerActivo,
}

#[derive(Clone, Copy)]
struct PuertoMcp(u16);

pub async fn construir(
    inicial: PathBuf,
    puerto: u16,
) -> Result<Servidor, Box<dyn std::error::Error + Send + Sync>> {
    construir_con_chat(inicial, puerto, None).await
}

/// En escritorio cada ventana tiene una URL propia y comparten la del chat.
pub async fn construir_con_chat(
    inicial: PathBuf,
    puerto: u16,
    puerto_mcp: Option<u16>,
) -> Result<Servidor, Box<dyn std::error::Error + Send + Sync>> {
    let inicial = inicial.canonicalize().map_err(|e| {
        format!(
            "No se pudo abrir la ruta {}. Comprueba que exista y tengas acceso. {e}",
            inicial.display()
        )
    })?;
    let (inicial, documento) = if inicial.is_file() {
        if inicial.extension().and_then(|s| s.to_str()) != Some("filum") {
            return Err("Se esperaba un archivo .filum o una carpeta.".into());
        }
        let nombre = inicial
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or("Nombre ilegible.")?
            .to_owned();
        (
            inicial
                .parent()
                .ok_or("Falta la carpeta del documento.")?
                .to_path_buf(),
            Some(nombre),
        )
    } else {
        (inicial, None)
    };
    let (inicial, documento) = documentos::proyecto::inicio(inicial, documento);
    let socket = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, puerto)).await?;
    let direccion = socket.local_addr()?;
    let (api, mcp) = codex::rutas(inicial.clone(), puerto_mcp.unwrap_or(direccion.port()));
    let app = Router::new()
        .route(
            "/",
            get(|| async { idioma::pagina(include_str!("../web/index.html")) }),
        )
        .route(
            "/app.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/dist/app.js"),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/css")],
                    include_str!("../web/style.css"),
                )
            }),
        )
        .route(
            "/clasico",
            get(|| async { idioma::pagina(include_str!("../web/clasico.html")) }),
        )
        .route("/bundle/{*archivo}", get(asset))
        .route("/api/idioma", post(idioma::elegir))
        .route("/api/mapa/fuente", get(fuente::abrir))
        .route("/api/documentos", get(documentos::listar))
        .route("/api/documentos/abrir", post(documentos::abrir))
        .route(
            "/api/documentos/registrar",
            post(documentos::proyecto::registrar),
        )
        .route("/api/documentos/guardar", post(documentos::guardar))
        .route("/api/documentos/importar", post(documentos::importar))
        .route("/api/abrir", post(abrir))
        .route("/api/guardar", post(guardar))
        .with_state(inicial.clone())
        .merge(api)
        .layer(axum::Extension(PuertoMcp(
            puerto_mcp.unwrap_or(direccion.port()),
        )))
        .layer(axum::Extension(documento))
        .layer(middleware::from_fn_with_state(
            direccion.port(),
            origen_local,
        ));
    Ok(Servidor {
        socket,
        web: app,
        mcp,
    })
}

pub use codex::TallerActivo;

// El nombre cambia en un ZIP, al instalar en Linux o al mover Filum.app.
// Sólo el punto de entrada gráfico elige el conector del paquete.
static APLICACION: std::sync::OnceLock<()> = std::sync::OnceLock::new();
pub fn registrar_escritorio() {
    APLICACION.get_or_init(|| ());
}
pub use practica::crear_practica;

pub async fn enlace(socket: tokio::net::TcpListener, activo: TallerActivo) -> std::io::Result<()> {
    let puerto = socket.local_addr()?.port();
    let ruta = codex::mcp(activo).layer(middleware::from_fn_with_state(puerto, origen_local));
    axum::serve(socket, ruta).await
}

/// El diálogo nativo elige un archivo nuevo. El núcleo conserva la escritura atómica y comprueba la rama.
pub async fn exportar_nuevo(path: PathBuf, valor: serde_json::Value) -> Result<(), String> {
    let carpeta = path.parent().ok_or("Falta la carpeta")?.to_path_buf();
    let rama = registro::rama_documento(&carpeta).map_err(|e| format!("{e:?}"))?;
    let entrada = serde_json::from_value(serde_json::json!({
        "nombre":path.file_name().and_then(|n|n.to_str()), "rama":rama, "base":null, "documento":valor
    })).map_err(|e|e.to_string())?;
    documentos::guardar(State(carpeta), Json(entrada))
        .await
        .map(|_| ())
        .map_err(|e| format!("{e:?}"))
}
