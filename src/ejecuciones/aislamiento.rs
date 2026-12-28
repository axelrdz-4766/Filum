// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Los procesos de verificación nunca comparten el entorno del proveedor.
//! La prueba de disponibilidad y el trabajo usan exactamente los mismos montajes.
use super::*;
use std::process::Stdio;

const NO_DISPONIBLE: &str =
    "Este sistema no pudo aislar la ejecución con Bubblewrap y prlimit. El modo queda desactivado.";

pub(super) fn comando(copia: &Path, argv: &[String]) -> Result<Command, Error> {
    let Some(bin) = argv.first() else {
        return Err(entrada("Falta la orden de comprobación."));
    };
    if !cfg!(target_os = "linux")
        || !Path::new("/usr/bin/bwrap").is_file()
        || !Path::new("/usr/bin/prlimit").is_file()
    {
        return Err(entrada(NO_DISPONIBLE));
    }
    let mut cmd = Command::new("/usr/bin/prlimit");
    cmd.current_dir(copia).env_clear().args([
        "--cpu=60",
        "--nofile=256",
        "--fsize=4194304",
        "--core=0",
        "--as=17179869184",
        "--",
        "/usr/bin/bwrap",
        "--unshare-all",
        "--unshare-user",
        "--disable-userns",
        "--new-session",
        "--die-with-parent",
        "--clearenv",
        "--cap-drop",
        "ALL",
        "--ro-bind",
        "/usr/bin",
        "/usr/bin",
        "--ro-bind",
        "/usr/lib",
        "/usr/lib",
        "--ro-bind",
        "/usr/share",
        "/usr/share",
        "--symlink",
        "usr/bin",
        "/bin",
        "--symlink",
        "usr/lib",
        "/lib",
        "--symlink",
        "usr/lib",
        "/lib64",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--size",
        "67108864",
        "--tmpfs",
        "/tmp",
        "--dir",
        "/tmp/casa",
        "--setenv",
        "HOME",
        "/tmp/casa",
        "--setenv",
        "PATH",
        "/herramientas:/usr/bin",
        "--setenv",
        "LANG",
        "C.UTF-8",
        "--setenv",
        "PYTHONDONTWRITEBYTECODE",
        "1",
    ]);
    // En una instalación de Node por usuario se necesita sólo el ejecutable.
    // No exponemos su HOME ni directorios procedentes de la pizarra.
    if let Some(node) = std::env::var_os("PATH").as_ref().and_then(|path| {
        std::env::split_paths(path)
            .filter(|d| d.is_absolute())
            .map(|d| d.join("node"))
            .find(|p| p.is_file())
            .and_then(|p| p.canonicalize().ok())
    }) {
        cmd.arg("--ro-bind").arg(node).arg("/herramientas/node");
    }
    // RLIMIT_NPROC cuenta los hilos del usuario. Fijarlo antes de crear
    // el espacio de usuario incluiría los del escritorio en el límite.
    cmd.arg("--ro-bind")
        .arg(copia)
        .args([
            "/proyecto",
            "--chdir",
            "/proyecto",
            "--remount-ro",
            "/",
            "--",
            "/usr/bin/prlimit",
            "--nproc=2048",
            "--",
        ])
        .arg(bin)
        .args(&argv[1..]);
    Ok(cmd)
}

pub(crate) fn comprobar() -> Result<(), Error> {
    let dir = tempfile::tempdir()?;
    let cmd=vec!["/bin/sh".into(),"-ec".into(),
        "test \"$PWD\" = /proyecto; test ! -e /home; test ! -e /run; test ! -e .git; test ! -w .; test ! -e /proc/1/root/home; test -z \"$(tail -n +2 /proc/net/route)\"; test -w /tmp/casa; printf aislado".into()];
    let out = comando(dir.path(), &cmd)?
        .stdin(Stdio::null())
        .output()
        .map_err(|_| entrada(NO_DISPONIBLE))?;
    if !out.status.success() || out.stdout != b"aislado" {
        return Err(entrada(NO_DISPONIBLE));
    }
    Ok(())
}
