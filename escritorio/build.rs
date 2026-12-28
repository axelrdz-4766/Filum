fn main() {
    let commands = tauri_build::AppManifest::new().commands(&[
        "conexion",
        "elegir_idioma",
        "elegir",
        "elegir_proyecto",
        "exportar_libre",
        "volver_inicio",
        "cerrar_pizarra",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("configuración de escritorio");
}
