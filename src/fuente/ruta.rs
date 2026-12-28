// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
use std::path::Path;

#[cfg(not(windows))]
pub(crate) fn coincide(inventariada: &Path, fisica: &Path) -> bool {
    inventariada == fisica
}

// Git devuelve rutas de unidad o de red. En Windows canonicalize puede
// devolver la misma ruta con el prefijo extendido. Sólo se admite esa
// diferencia. Resolver también la ruta de partida ocultaría una redirección.
#[cfg(windows)]
pub(crate) fn coincide(inventariada: &Path, fisica: &Path) -> bool {
    use std::path::{Component, Prefix};
    if inventariada == fisica {
        return true;
    }
    let mut guardada = inventariada.components();
    let mut abierta = fisica.components();
    let (Some(Component::Prefix(a)), Some(Component::Prefix(b))) =
        (guardada.next(), abierta.next())
    else {
        return false;
    };
    let mismo_origen = match (a.kind(), b.kind()) {
        (Prefix::Disk(i), Prefix::VerbatimDisk(j)) => i == j,
        (Prefix::UNC(s, r), Prefix::VerbatimUNC(t, u)) => s == t && r == u,
        _ => false,
    };
    mismo_origen && guardada.eq(abierta)
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn no_confunde_copias_ni_nombres() {
        let archivo = Path::new("copias/cine/Norte.js");
        assert!(coincide(archivo, archivo));
        for otra in ["copias/sala/Norte.js", "copias/cine/Sur.js", "Norte.js"] {
            assert!(!coincide(archivo, Path::new(otra)));
        }
    }

    #[cfg(windows)]
    #[test]
    fn git_y_el_lector_identifican_la_misma_captura() {
        let git = Path::new("C:/Cine á/.git/filum-ejecuciones/uno/base/Norte.js");
        let fisica = Path::new(r"\\?\C:\Cine á\.git\filum-ejecuciones\uno\base\Norte.js");
        assert!(coincide(git, fisica));
        assert!(coincide(fisica, fisica));
        for otra in [
            r"\\?\D:\Cine á\.git\filum-ejecuciones\uno\base\Norte.js",
            r"\\?\C:\Cine á\.git\filum-ejecuciones\dos\base\Norte.js",
            r"\\?\C:\Cine á\.git\filum-ejecuciones\uno\base\norte.js",
            r"\\.\C:\Cine á\.git\filum-ejecuciones\uno\base\Norte.js",
        ] {
            assert!(!coincide(git, Path::new(otra)));
        }
    }

    #[cfg(windows)]
    #[test]
    fn las_rutas_de_red_conservan_el_servidor_y_el_recurso() {
        let red = Path::new(r"\\equipo\cine\base\Norte.js");
        assert!(coincide(
            red,
            Path::new(r"\\?\UNC\equipo\cine\base\Norte.js")
        ));
        assert!(!coincide(
            red,
            Path::new(r"\\?\UNC\otro\cine\base\Norte.js")
        ));
        assert!(!coincide(
            red,
            Path::new(r"\\?\UNC\equipo\otro\base\Norte.js")
        ));
    }
}
