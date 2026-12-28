#![cfg_attr(windows, windows_subsystem = "windows")]

use filum::idioma::{Idioma, Preferencia};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
};
use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

// El marco y la barra de título cambian con la escala de Windows. Al centrar,
// reservamos hasta 16 px por lado y 24 px arriba y abajo en el área de trabajo.
#[cfg(windows)]
const MARGEN: tauri::PhysicalSize<u32> = tauri::PhysicalSize::new(32, 48);

struct Espacio {
    destino: PathBuf,
    origen: String,
    mcp: filum::TallerActivo,
    servidor: tauri::async_runtime::JoinHandle<()>,
    temporal: Option<tempfile::TempDir>,
}
struct Aplicacion {
    activo: filum::TallerActivo,
    espacios: Mutex<HashMap<String, Espacio>>,
    secuencia: AtomicU64,
    enlace: String,
    puerto_mcp: u16,
    ocupado: Option<u16>,
    recientes: Mutex<Vec<PathBuf>>,
    ruta_recientes: PathBuf,
}

fn inicio(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("inicio") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn volver_inicio(app: AppHandle) {
    inicio(&app)
}

fn recientes(ruta: &Path) -> Vec<PathBuf> {
    let lista: Vec<PathBuf> = std::fs::read(ruta)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    lista
        .into_iter()
        .filter(|p| p.is_absolute() && p.exists())
        .take(6)
        .collect()
}
fn recordar(lista: &mut Vec<PathBuf>, ruta: &Path, destino: PathBuf) -> std::io::Result<()> {
    let Some(dir) = ruta.parent() else {
        return Ok(());
    };
    std::fs::create_dir_all(dir)?;
    lista.retain(|p| p != &destino);
    lista.insert(0, destino);
    lista.truncate(6);
    let tmp = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(tmp.as_file(), &lista)?;
    tmp.persist(ruta)?;
    Ok(())
}
fn clave(p: &Path) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    p.hash(&mut h);
    format!("reciente:{:x}", h.finish())
}
#[tauri::command]
fn conexion(app: State<Aplicacion>) -> serde_json::Value {
    let lista = app.recientes.lock().unwrap();
    let opciones=lista.iter().filter(|p|p.exists()).map(|p|serde_json::json!({"op":clave(p),"nombre":p.file_name().unwrap_or_default().to_string_lossy(),"ubicacion":p.parent(),"carpeta":p.is_dir()})).collect::<Vec<_>>();
    serde_json::json!({"url":app.enlace,"idioma":filum::idioma::preferencia(),"ocupado":app.ocupado,"hace":app.activo.actividad(),"recientes":opciones})
}

#[tauri::command]
fn elegir_idioma(preferencia: Preferencia) -> Result<(), String> {
    filum::idioma::guardar(preferencia).map_err(|e| e.to_string())
}

struct SesionLibre {
    idioma: Idioma,
    dir: tempfile::TempDir,
    ejemplo: bool,
}

async fn abrir(
    app: &AppHandle,
    destino: PathBuf,
    nuevo: Option<String>,
    temporal: Option<SesionLibre>,
) -> Result<(), String> {
    let estado = app.state::<Aplicacion>();
    let destino = destino.canonicalize().map_err(|e| e.to_string())?;
    if nuevo.is_none() && temporal.is_none() {
        let anterior = estado
            .espacios
            .lock()
            .unwrap()
            .iter()
            .find(|(_, v)| v.destino == destino)
            .map(|(id, _)| id.clone());
        if let Some(w) = anterior.and_then(|id| app.get_webview_window(&id)) {
            w.show().map_err(|e| e.to_string())?;
            return w.set_focus().map_err(|e| e.to_string());
        }
    }
    let s = filum::construir_con_chat(destino.clone(), 0, Some(estado.puerto_mcp))
        .await
        .map_err(|e| e.to_string())?;
    let origen = format!(
        "http://{}",
        s.socket.local_addr().map_err(|e| e.to_string())?
    );
    let mut url = tauri::Url::parse(&origen).map_err(|e| e.to_string())?;
    if let Some(nombre) = &nuevo {
        url.query_pairs_mut().append_pair("nuevo", nombre);
    }
    if temporal.as_ref().is_some_and(|s| s.ejemplo) {
        url.query_pairs_mut().append_pair("ejemplo", "pedido");
    }
    let etiqueta = format!(
        "taller-{}",
        estado.secuencia.fetch_add(1, Ordering::Relaxed)
    );
    let permitido = url.origin();
    let reciente = nuevo
        .as_ref()
        .map_or_else(|| destino.clone(), |n| destino.join(n));
    let titulo = if let Some(sesion) = &temporal {
        sesion
            .idioma
            .texto("Sesión libre", "Free session")
            .to_owned()
    } else {
        nuevo.unwrap_or_else(|| {
            destino
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        })
    };
    let libre = temporal.is_some();
    let mcp = s.mcp.clone();
    let servidor = tauri::async_runtime::spawn(async move {
        let _ = axum::serve(s.socket, s.web).await;
    });
    estado.espacios.lock().unwrap().insert(
        etiqueta.clone(),
        Espacio {
            destino,
            origen,
            mcp: mcp.clone(),
            servidor,
            temporal: temporal.map(|sesion| sesion.dir),
        },
    );
    let ventana = WebviewWindowBuilder::new(app, &etiqueta, WebviewUrl::External(url))
        .title(format!("{titulo} · Filum"))
        .inner_size(1180., 800.);
    #[cfg(windows)]
    let ventana = ventana.center().prevent_overflow_with_margin(MARGEN);
    let resultado = ventana
        .on_navigation(move |u| u.origin() == permitido)
        .initialization_script(format!("window.filumEscritorio={{libre:{libre}}};"))
        .build();
    if let Err(e) = resultado {
        if let Some(v) = estado.espacios.lock().unwrap().remove(&etiqueta) {
            v.servidor.abort();
        }
        return Err(e.to_string());
    }
    if !libre {
        let _ = recordar(
            &mut estado.recientes.lock().unwrap(),
            &estado.ruta_recientes,
            reciente,
        );
    }
    estado.activo.seleccionar(Some(&mcp));
    Ok(())
}

#[tauri::command]
async fn elegir(app: AppHandle, op: String, idioma: Idioma) -> Result<(), String> {
    let archivo = || {
        rfd::AsyncFileDialog::new()
            .add_filter(idioma.texto("Dibujo Filum", "Filum drawing"), &["filum"])
    };
    match op.as_str() {
        id if id.starts_with("reciente:") => {
            let ruta = app
                .state::<Aplicacion>()
                .recientes
                .lock()
                .unwrap()
                .iter()
                .find(|p| clave(p) == id)
                .cloned()
                .ok_or(idioma.texto(
                    "Abre el archivo de nuevo desde su carpeta.",
                    "Reopen the file from its folder.",
                ))?;
            if ruta.canonicalize().ok().as_ref() != Some(&ruta) {
                return Err(idioma
                    .texto(
                        "La ruta cambió. Elige el documento de nuevo.",
                        "The path changed. Choose the document again.",
                    )
                    .into());
            }
            abrir(&app, ruta, None, None).await
        }
        "practica" => {
            let elegida = rfd::AsyncFileDialog::new()
                .set_title(idioma.texto(
                    "Crear la práctica en una carpeta nueva dentro de…",
                    "Create the practice project in a new folder inside…",
                ))
                .pick_folder()
                .await;
            if let Some(carpeta) = elegida {
                let proyecto = tauri::async_runtime::spawn_blocking(move || {
                    filum::crear_practica(carpeta.path()).map_err(|e| idioma.diagnostico(&e))
                })
                .await
                .map_err(|_| {
                    idioma.texto(
                        "No se pudo preparar la práctica.",
                        "Could not set up the practice project.",
                    )
                })??;
                abrir(&app, proyecto.path().to_owned(), None, None).await?;
                let _ = proyecto.keep();
            }
            Ok(())
        }
        "libre" | "ejemplo" => {
            let ejemplo = op == "ejemplo";
            let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
            abrir(
                &app,
                dir.path().into(),
                Some(
                    if ejemplo {
                        idioma.texto("pedido.filum", "order.filum")
                    } else {
                        idioma.texto("Sin título.filum", "Untitled.filum")
                    }
                    .into(),
                ),
                Some(SesionLibre {
                    dir,
                    ejemplo,
                    idioma,
                }),
            )
            .await
        }
        "archivo" => {
            if let Some(f) = archivo().pick_file().await {
                abrir(&app, f.path().into(), None, None).await?;
            }
            Ok(())
        }
        "carpeta" => {
            if let Some(f) = rfd::AsyncFileDialog::new().pick_folder().await {
                abrir(&app, f.path().into(), None, None).await?;
            }
            Ok(())
        }
        "nuevo" => {
            if let Some(f) = archivo()
                .set_file_name(idioma.texto("Dibujo.filum", "Drawing.filum"))
                .save_file()
                .await
            {
                let p = nombre_filum(f.path(), idioma)?;
                abrir(
                    &app,
                    p.parent()
                        .ok_or(idioma.texto("Falta la carpeta", "Missing folder"))?
                        .into(),
                    Some(p.file_name().unwrap().to_string_lossy().into()),
                    None,
                )
                .await?;
            }
            Ok(())
        }
        _ => Err(idioma
            .texto("Opción de inicio desconocida.", "Unknown startup option.")
            .into()),
    }
}
fn nombre_filum(p: &Path, idioma: Idioma) -> Result<PathBuf, String> {
    let mut p = p.to_owned();
    if p.extension().is_none() {
        p.set_extension("filum");
    }
    if p.extension().is_none_or(|e| e != "filum") {
        return Err(idioma
            .texto(
                "Elige un nombre terminado en .filum.",
                "Choose a name ending in .filum.",
            )
            .into());
    }
    if p.exists() {
        return Err(idioma
            .texto(
                "Ese documento ya existe. Ábrelo o elige otro nombre.",
                "This document already exists. Open it or choose another name.",
            )
            .into());
    }
    Ok(p)
}

fn validar_pizarra(
    app: &AppHandle,
    window: &WebviewWindow,
    exigir_libre: bool,
) -> Result<(), String> {
    let url = window
        .url()
        .map_err(|e| e.to_string())?
        .origin()
        .ascii_serialization();
    let autorizada = app
        .state::<Aplicacion>()
        .espacios
        .lock()
        .unwrap()
        .get(window.label())
        .is_some_and(|v| v.origen == url && (!exigir_libre || v.temporal.is_some()));
    if !autorizada {
        return Err(Idioma::local()
            .texto(
                "Esta ventana no corresponde a la pizarra.",
                "This window does not belong to the board.",
            )
            .into());
    }
    Ok(())
}

#[tauri::command]
async fn cerrar_pizarra(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    validar_pizarra(&app, &window, false)?;
    // close volvería a solicitar el mismo cierre. Sólo puede resolverlo la propia vista.
    window.destroy().map_err(|e| e.to_string())
}

#[tauri::command]
async fn elegir_proyecto(
    app: AppHandle,
    window: WebviewWindow,
    idioma: Idioma,
) -> Result<Option<PathBuf>, String> {
    validar_pizarra(&app, &window, false)?;
    let carpeta = rfd::AsyncFileDialog::new()
        .set_title(idioma.texto("Vincular la carpeta del proyecto", "Link project folder"))
        .pick_folder()
        .await;
    validar_pizarra(&app, &window, false)?;
    Ok(carpeta.map(|f| f.path().to_owned()))
}

#[tauri::command]
async fn exportar_libre(
    app: AppHandle,
    window: WebviewWindow,
    documento: serde_json::Value,
    idioma: Idioma,
) -> Result<bool, String> {
    validar_pizarra(&app, &window, true)?;
    let Some(f) = rfd::AsyncFileDialog::new()
        .add_filter(idioma.texto("Dibujo Filum", "Filum drawing"), &["filum"])
        .set_file_name(idioma.texto("Dibujo.filum", "Drawing.filum"))
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let path = nombre_filum(f.path(), idioma)?;
    filum::exportar_nuevo(path.clone(), documento).await?;
    abrir(&app, path, None, None).await?;
    Ok(true)
}

async fn argumento(app: &AppHandle, ruta: Option<PathBuf>) {
    if let Some(path) = ruta {
        if let Err(e) = abrir(app, path, None, None).await {
            inicio(app);
            rfd::AsyncMessageDialog::new()
                .set_title(Idioma::local().texto("Abrir pizarra", "Open board"))
                .set_description(e)
                .show()
                .await;
        }
    } else {
        inicio(app);
    }
}

fn main() {
    if matches!(
        std::env::args().nth(1).as_deref(),
        Some("--inventario" | "--filum-mapear" | "--filum-usar" | "--mcp" | "--hook")
    ) {
        if let Err(e) = tauri::async_runtime::block_on(filum::cli()) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    filum::registrar_escritorio();
    let contexto = tauri::generate_context!();
    #[cfg(windows)]
    let contexto = {
        use tauri::utils::config::{PreventOverflowConfig, PreventOverflowMargin};
        let mut contexto = contexto;
        for ventana in &mut contexto.config_mut().app.windows {
            ventana.center = true;
            ventana.prevent_overflow = Some(PreventOverflowConfig::Margin(PreventOverflowMargin {
                width: MARGEN.width,
                height: MARGEN.height,
            }));
        }
        contexto
    };
    // Windows puede enviar una segunda apertura antes de que setup registre
    // Aplicacion. Una sola cola conserva el orden y evita duplicar la ventana.
    let (enviar, mut aperturas) = tokio::sync::mpsc::unbounded_channel();
    let _ = enviar.send(std::env::args_os().nth(1).map(PathBuf::from));
    #[cfg(target_os = "macos")]
    let finder = enviar.clone();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(move |_app, argv, cwd| {
            let _ = enviar.send(argv.get(1).map(|p| Path::new(&cwd).join(p)));
        }))
        .invoke_handler(tauri::generate_handler![
            conexion,
            elegir_idioma,
            elegir,
            exportar_libre,
            elegir_proyecto,
            cerrar_pizarra,
            volver_inicio
        ])
        .setup(move |app| {
            let config = app.path().app_config_dir()?.join("puerto-mcp");
            let explicito = std::env::var("FILUM_PORT").ok();
            let anterior = std::fs::read_to_string(&config)
                .ok()
                .and_then(|s| s.trim().parse().ok());
            let preferido = explicito
                .as_deref()
                .map(str::parse::<u16>)
                .transpose()?
                .or(anterior)
                .unwrap_or(4371);
            let activo = filum::TallerActivo::default();
            let socket = tauri::async_runtime::block_on(async {
                match tokio::net::TcpListener::bind(("127.0.0.1", preferido)).await {
                    Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
                        tokio::net::TcpListener::bind(("127.0.0.1", 0)).await
                    }
                    r => r,
                }
            })?;
            let direccion = socket.local_addr()?;
            let enlace = format!("http://{direccion}/mcp");
            let ocupado = (preferido != 0 && preferido != direccion.port()).then_some(preferido);
            if explicito.is_none() {
                let carpeta = config.parent().unwrap();
                std::fs::create_dir_all(carpeta)?;
                std::fs::write(config, direccion.port().to_string())?;
            }
            println!("Filum · {enlace}");
            let ruta_recientes = app.path().app_config_dir()?.join("recientes.json");
            app.manage(Aplicacion {
                recientes: Mutex::new(recientes(&ruta_recientes)),
                ruta_recientes,
                activo: activo.clone(),
                espacios: Mutex::default(),
                secuencia: AtomicU64::new(1),
                ocupado,
                enlace,
                puerto_mcp: direccion.port(),
            });
            tauri::async_runtime::spawn(filum::enlace(socket, activo));
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while let Some(ruta) = aperturas.recv().await {
                    argumento(&handle, ruta).await;
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            let Some(app) = w.try_state::<Aplicacion>() else {
                return;
            };
            match e {
                WindowEvent::CloseRequested { api, .. } if w.label() == "inicio" => {
                    if !app.espacios.lock().unwrap().is_empty() {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                }
                WindowEvent::CloseRequested { api, .. } => {
                    if !app.espacios.lock().unwrap().contains_key(w.label()) {
                        return;
                    }
                    // El cierre del sistema puede destruir WebView2 sin beforeunload.
                    api.prevent_close();
                    if let Some(vista) = w.get_webview_window(w.label())
                        && vista.eval(r#"
                            if (window.filumEscritorio?.solicitarCierre) {
                                window.filumEscritorio.solicitarCierre();
                            } else if (!document.body?.classList.contains("con-documento")) {
                                window.__TAURI__?.core.invoke("cerrar_pizarra");
                            }
                        "#).is_err()
                    {
                        tauri::async_runtime::spawn(async {
                            rfd::AsyncMessageDialog::new().set_title("Filum")
                                .set_description(Idioma::local().texto("La pizarra no respondió. Guarda tu trabajo y vuelve a intentar cerrar.", "The board did not respond. Save your work and try closing it again."))
                                .show().await;
                        });
                    }
                }
                WindowEvent::Focused(true) => {
                    if let Some(v) = app.espacios.lock().unwrap().get(w.label()) {
                        app.activo.seleccionar(Some(&v.mcp));
                    }
                }
                WindowEvent::Destroyed => {
                    let mut espacios = app.espacios.lock().unwrap();
                    if let Some(v) = espacios.remove(w.label()) {
                        app.activo.retirar(&v.mcp);
                        v.servidor.abort();
                        if espacios.is_empty() {
                            app.activo.seleccionar(None);
                            drop(espacios);
                            inicio(w.app_handle());
                        }
                    }
                }
                _ => {}
            }
        })
        .build(contexto)
        .expect("iniciar Filum")
        .run(move |_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                tauri::RunEvent::Opened { urls } => {
                    for ruta in urls.iter().filter_map(|u| u.to_file_path().ok()) {
                        if ruta
                            .extension()
                            .is_some_and(|e| e.eq_ignore_ascii_case("filum"))
                        {
                            let _ = finder.send(Some(ruta));
                        }
                    }
                }
                tauri::RunEvent::Reopen {
                    has_visible_windows: false,
                    ..
                } => inicio(_app),
                _ => {}
            }
        });
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn la_lista_local_es_acotada_y_descarta_ausencias() {
        let dir = tempfile::tempdir().unwrap();
        let ruta = dir.path().join("config/recientes.json");
        let mut lista = vec![];
        for i in 0..9 {
            let f = dir.path().join(format!("d{i}.filum"));
            std::fs::write(&f, b"").unwrap();
            recordar(&mut lista, &ruta, f).unwrap();
        }
        let anterior = lista[3].clone();
        recordar(&mut lista, &ruta, anterior.clone()).unwrap();
        assert_eq!(recientes(&ruta).len(), 6);
        assert_eq!(recientes(&ruta)[0], anterior);
        std::fs::remove_file(anterior).unwrap();
        assert_eq!(recientes(&ruta).len(), 5);
    }
}
