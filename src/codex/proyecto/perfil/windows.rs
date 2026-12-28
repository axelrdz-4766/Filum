// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
use std::{io, path::Path};
use winapi_util::{Handle, file};

// Hay sistemas que devuelven como fecha de creación la última escritura
// del directorio. Sustituir un archivo fuente o el índice de Git mantiene ambos
// objetos. En un worktree el marcador .git es un archivo.
pub(super) fn identidad(raiz: &Path) -> io::Result<[u8; 32]> {
    let mut id = [0; 32];
    for (partes, ruta) in id.chunks_exact_mut(16).zip([raiz, &raiz.join(".git")]) {
        let objeto = Handle::from_path_any(ruta)?;
        let datos = file::information(&objeto)?;
        if datos.file_index() == 0 {
            return Err(io::Error::other(
                "El volumen no identifica la copia de Git.",
            ));
        }
        partes[..8].copy_from_slice(&datos.volume_serial_number().to_be_bytes());
        partes[8..].copy_from_slice(&datos.file_index().to_be_bytes());
    }
    Ok(id)
}
