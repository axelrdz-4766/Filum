// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
//! Un envío, un destino fijado y un límite de bytes. Los errores del proveedor
//! pueden contener fragmentos del mensaje o cabeceras. Solo sale una categoría.
use super::{Control, perfiles::Perfil};
use crate::{ejecuciones::entrada, registro::Error};
use serde_json::Value;
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr},
    time::Duration,
};

fn ipv4_publica(a: Ipv4Addr) -> bool {
    let [x, y, z, _] = a.octets();
    !(x == 0
        || x >= 224
        || a.is_loopback()
        || a.is_link_local()
        || a.is_private()
        || a.is_documentation()
        || x == 100 && (64..128).contains(&y)
        || x == 192 && y == 0 && z == 0
        || x == 198 && (y == 18 || y == 19)
        || x == 192 && y == 88 && z == 99)
}
fn publica(a: IpAddr) -> bool {
    match a {
        IpAddr::V4(a) => ipv4_publica(a),
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            v != Ipv6Addr::LOCALHOST
                && (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        }
    }
}
pub(super) async fn cliente(perfil: &Perfil) -> Result<reqwest::Client, Error> {
    let u = url::Url::parse(&perfil.destino).map_err(|_| entrada("Destino de API inválido."))?;
    let host = u.host_str().ok_or_else(|| entrada("Indica un servidor."))?;
    let port = u
        .port_or_known_default()
        .ok_or_else(|| entrada("Indica un puerto válido."))?;
    let mut cfg = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(
            if matches!(host, "127.0.0.1" | "[::1]") {
                600
            } else {
                150
            },
        ))
        .pool_max_idle_per_host(1);
    if !matches!(host, "127.0.0.1" | "[::1]") {
        let ips = tokio::net::lookup_host((host, port))
            .await
            .map_err(|_| entrada("No se pudo localizar el servidor del perfil."))?
            .collect::<Vec<_>>();
        if u.scheme() != "https" || ips.is_empty() || ips.iter().any(|a| !publica(a.ip())) {
            return Err(entrada(
                "El destino remoto debe resolver a una dirección pública. Para un servidor local usa 127.0.0.1.",
            ));
        }
        cfg = cfg.resolve_to_addrs(host, &ips);
    }
    cfg.build()
        .map_err(|_| entrada("No se pudo inicializar el transporte de la conexión."))
}
fn estado(codigo: u16) -> Error {
    entrada(match codigo {
        300..=399 => "Se rechazó una redirección. Revisa el destino de la conexión.",
        401 | 403 => "El servidor rechazó la credencial o sus permisos.",
        402 | 429 => "El proveedor señaló un límite de uso o de saldo. No se reenvió el encargo.",
        404 => "No se encuentra el servicio o el modelo configurado.",
        400 | 413 | 422 => "El servidor rechazó el formato, el modelo o el tamaño de la solicitud.",
        _ => "Respuesta incierta del proveedor. Revisa el intento antes de volver a solicitarlo.",
    })
}
pub(super) fn incierto() -> Error {
    entrada(
        "Se interrumpió la conexión. El envío puede haberse procesado. No se reintentará automáticamente.",
    )
}
pub(super) async fn enviar(
    req: reqwest::RequestBuilder,
    control: &Control,
) -> Result<Vec<u8>, Error> {
    control.comprobar()?;
    let mut r = req.send().await.map_err(|_| incierto())?;
    if !r.status().is_success() {
        return Err(estado(r.status().as_u16()));
    }
    let mut datos = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| incierto())? {
        control.comprobar()?;
        if datos.len() + chunk.len() > super::MAX_SALIDA as usize {
            return Err(super::demasiado());
        }
        datos.extend_from_slice(&chunk);
        control
            .bytes
            .fetch_add(chunk.len(), std::sync::atomic::Ordering::Relaxed);
    }
    Ok(datos)
}
pub(super) fn ejecutar<T>(
    control: &Control,
    futuro: impl Future<Output = Result<T, Error>>,
) -> Result<T, Error> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| entrada("No hay un transporte de red disponible."))?;
    runtime.block_on(async {
        tokio::select! {
            r=futuro=>r,
            e=async{loop{
                tokio::time::sleep(Duration::from_millis(80)).await;
                if let Err(e)=control.comprobar(){break e}
            }}=>Err(e)
        }
    })
}
pub(super) fn valor(datos: &[u8]) -> Result<Value, Error> {
    serde_json::from_slice(datos)
        .map_err(|_| entrada("La respuesta JSON quedó incompleta o no es válida."))
}
#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn destino_remoto_excluye_redes_privadas_y_locales() {
        for a in [
            "10.0.0.1",
            "127.0.0.1",
            "169.254.169.254",
            "100.65.0.1",
            "192.168.1.1",
            "172.16.2.3",
            "::1",
            "::ffff:127.0.0.1",
            "fc00::1",
            "fe80::1",
        ] {
            assert!(!publica(a.parse().unwrap()));
        }
        for a in ["8.8.8.8", "2606:4700:4700::1111"] {
            assert!(publica(a.parse().unwrap()))
        }
    }
}
