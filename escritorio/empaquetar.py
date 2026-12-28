#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
"""Crea un ZIP privado de los binarios compilados, sin copiar un repositorio."""

import argparse
import json
import os
import plistlib
import shutil
import struct
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import gmtime
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

RAIZ = Path(__file__).resolve().parents[1]
SKILLS = (
    "filum-usar/SKILL.md",
    "filum-usar/en.md",
    "filum-usar/agents/openai.yaml",
    "filum-mapear/SKILL.md",
    "filum-mapear/en.md",
    "filum-mapear/references/batch.en.md",
    "filum-mapear/references/lote.md",
)
APERTURA = {
    "windows": """Abre Filum.exe. La ventana usa Microsoft Edge WebView2 Runtime.
Si te falta, consulta https://developer.microsoft.com/microsoft-edge/webview2/
También puedes abrir Alternativa-navegador.cmd y elegir una carpeta.
El ejecutable de escritorio de esta prueba no tiene firma de editor.""",
    "linux": """Ejecuta ./Filum en una distribución compatible con GTK 3 y WebKitGTK 4.1.
También puedes usar ./Soporte/filum-web seguido de la carpeta del proyecto
y abrir en el navegador la dirección local que imprime.""",
    "macos": """Abre Filum.app en el equipo en el que la compilaste.
Esta compilación local no está firmada para distribución con Developer ID.
Para el navegador, ejecuta ./Soporte/filum-web con la ruta del proyecto.""",
}

LAUNCH = {
    "windows": """Open Filum.exe. You need Microsoft Edge WebView2 Runtime.
If it is missing, visit https://developer.microsoft.com/microsoft-edge/webview2/
For the browser, open Alternativa-navegador.cmd and choose a project.
The desktop executable in this beta is unsigned.""",
    "linux": """Run ./Filum on a system with compatible GTK 3 and WebKitGTK 4.1 libraries.
For the browser, run ./Soporte/filum-web followed by the project folder.
Open the local address shown in your terminal.""",
    "macos": """Open Filum.app on the Mac where you built it. This local build is unsigned.
For the browser, run ./Soporte/filum-web followed by the project folder.""",
}


def plataforma(datos):
    """Sistemas y arquitecturas admitidos por estos paquetes de escritorio."""
    if datos[:2] == b"MZ" and len(datos) >= 64:
        inicio = int.from_bytes(datos[60:64], "little")
        if datos[inicio : inicio + 6] == b"PE\0\0\x64\x86":
            return "windows", "x64"
    if datos[:6] == b"\x7fELF\x02\x01" and datos[18:20] == b"\x3e\x00":
        return "linux", "x64"
    if datos[:4] == b"\xcf\xfa\xed\xfe":
        cpu = {b"\x07\0\0\x01": "x64", b"\x0c\0\0\x01": "arm64"}.get(datos[4:8])
        if cpu:
            return "macos", cpu
    raise ValueError("Formato o arquitectura de binario sin soporte.")


def ensamblar_mac(raiz, ejecutable, destino):
    conf = json.loads((raiz / "escritorio/tauri.conf.json").read_text("utf-8"))
    tipo = conf["identifier"] + ".pizarra"
    contenido = destino / "Contents"
    (contenido / "MacOS").mkdir(parents=True)
    (contenido / "Resources").mkdir()
    shutil.copyfile(ejecutable, contenido / "MacOS/Filum")
    (contenido / "MacOS/Filum").chmod(0o755)
    png = (raiz / "escritorio/icons/icon.png").read_bytes()
    icono = struct.pack(">4sI4sI", b"icns", len(png) + 16, b"ic07", len(png) + 8)
    (contenido / "Resources/Filum.icns").write_bytes(icono + png)
    info = {
        "CFBundleName": "Filum",
        "CFBundleExecutable": "Filum",
        "CFBundleIconFile": "Filum.icns",
        "CFBundleIdentifier": conf["identifier"],
        "CFBundlePackageType": "APPL",
        "CFBundleVersion": conf["version"].split("-")[0],
        "CFBundleShortVersionString": conf["version"].split("-")[0],
        "CFBundleLocalizations": ["en", "es"],
        "CFBundleDevelopmentRegion": "en",
        "NSHighResolutionCapable": True,
        "CFBundleDocumentTypes": [
            {
                "CFBundleTypeName": "Filum Board",
                "CFBundleTypeRole": "Editor",
                "LSItemContentTypes": [tipo],
                "LSHandlerRank": "Owner",
            }
        ],
        "UTExportedTypeDeclarations": [
            {
                "UTTypeIdentifier": tipo,
                "UTTypeConformsTo": ["public.json"],
                "UTTypeDescription": "Filum Board",
                "UTTypeTagSpecification": {"public.filename-extension": ["filum"]},
            }
        ],
    }
    (contenido / "Info.plist").write_bytes(plistlib.dumps(info))


def armar(raiz, binarios, sistema, destino):
    win = sistema == "windows"
    sufijo = ".exe" if win else ""
    bundle = raiz / "web/dist/bundle"
    skills = raiz / ".agents/skills"
    recursos = [
        bundle / "beta.js",
        bundle / "beta.css",
        raiz / "web/dist/app.js",
        *(skills / p for p in SKILLS if p.endswith(".md")),
        *(
            raiz / "src/codex/plantillas" / p
            for p in ("AGENTS.md", "config.toml", "hooks.json")
        ),
    ]
    escritorio = binarios / ("filum-desktop" + sufijo)
    servidor = binarios / ("filum-web" + sufijo)
    cpu = None
    for programa in (escritorio, servidor):
        datos = programa.read_bytes()
        so, arch = plataforma(datos)
        if so != sistema or (cpu and arch != cpu):
            raise ValueError(f"El destino no coincide con {programa.name}.")
        cpu = arch
        for archivo in recursos:
            recurso = archivo.read_bytes()
            if not recurso or recurso not in datos:
                raise ValueError(
                    f"Recompila {programa.name}. No coincide {archivo.name}."
                )
        if win and programa == escritorio and b"webview2loader.dll" in datos.lower():
            dll = binarios / "WebView2Loader.dll"
            if plataforma(dll.read_bytes()) != (so, arch):
                raise ValueError("WebView2Loader.dll no corresponde a este equipo.")
            shutil.copyfile(dll, destino / dll.name)

    if sistema == "macos":
        app = destino / "Filum.app"
        ensamblar_mac(raiz, escritorio, app)
        subprocess.run(["codesign", "--force", "--sign", "-", app], check=True)
        subprocess.run(["codesign", "--verify", "--strict", app], check=True)
    else:
        app = destino / ("Filum" + sufijo)
        shutil.copyfile(escritorio, app)
        app.chmod(0o755)
    (destino / "Soporte").mkdir()
    shutil.copyfile(servidor, destino / "Soporte" / servidor.name)
    (destino / "Soporte" / servidor.name).chmod(0o755)
    ayuda = raiz / "escritorio/paquete"
    if win:
        cmd = "Alternativa-navegador.cmd"
        (destino / cmd).write_bytes(
            (ayuda / cmd).read_text("ascii").replace("\n", "\r\n").encode("ascii")
        )
    version = json.loads((raiz / "escritorio/tauri.conf.json").read_text("utf-8"))["version"]
    for nombre in ("LEEME.txt", "README.txt"):
        texto = (ayuda / nombre).read_text("utf-8").format(
            apertura=APERTURA[sistema], launch=LAUNCH[sistema], version=version
        )
        (destino / nombre).write_bytes(
            texto.replace("\n", "\r\n" if win else "\n").encode("utf-8")
        )
    (destino / "Ejemplos").mkdir()
    for nombre in ("Book.filum", "Reservar.filum"):
        shutil.copyfile(
            raiz / "metodo/evaluacion/cine" / nombre, destino / "Ejemplos" / nombre
        )
    for ruta in SKILLS:
        d = destino / "Skills" / ruta
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(skills / ruta, d)
    shutil.copyfile(raiz / "LICENSE", destino / "LICENSE.txt")
    avisos = destino / "Licencias"
    avisos.mkdir()
    for nombre in ("Excalidraw.txt", "sys-locale.txt"):
        shutil.copyfile(ayuda / nombre, avisos / nombre)
    shutil.copyfile(
        raiz / "src/inventario/node/vendor/LICENSE", avisos / "Floorplan.txt"
    )
    shutil.copyfile(bundle / "elkjs-LICENSE.md", avisos / "elkjs-LICENSE.md")
    for paquete in ("react", "react-dom", "roughjs"):
        shutil.copyfile(
            raiz / "node_modules" / paquete / "LICENSE", avisos / (paquete + ".txt")
        )
    for aviso in bundle.glob("*.js.LEGAL.txt"):
        if (
            not (bundle / aviso.name.removesuffix(".LEGAL.txt")).is_file()
            or aviso.read_bytes() not in datos
        ):
            raise ValueError(f"Aviso de compilación ajeno al servidor: {aviso.name}")
        shutil.copyfile(aviso, avisos / aviso.name)
    return cpu


def entradas(carpeta):
    return [p for p in sorted(carpeta.rglob("*")) if p.is_file()]


def crear_zip(raiz, binarios, sistema, salida):
    if salida.suffix.lower() != ".zip":
        raise ValueError("El nombre de salida debe terminar en .zip.")
    if sistema == "macos" and sys.platform != "darwin":
        raise ValueError("Ensambla y firma el paquete macOS en un Mac.")
    salida.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=salida.parent) as espacio:
        temporal = Path(espacio)
        carpeta = temporal / "Filum"
        carpeta.mkdir()
        cpu = armar(raiz, binarios, sistema, carpeta)
        huellas = "".join(
            f"{sha256(p.read_bytes()).hexdigest()}  {p.relative_to(carpeta).as_posix()}\n"
            for p in entradas(carpeta)
        )
        (carpeta / "SHA256SUMS").write_bytes(huellas.encode("utf-8"))
        zip_tmp = temporal / "paquete.zip"
        servidor = binarios / ("filum-web.exe" if sistema == "windows" else "filum-web")
        marca = int(os.environ.get("SOURCE_DATE_EPOCH", servidor.stat().st_mtime))
        fecha = gmtime(max(marca, 315532800))[:6]
        with ZipFile(zip_tmp, "w", ZIP_DEFLATED) as z:
            for p in entradas(carpeta):
                info = ZipInfo(p.relative_to(temporal).as_posix(), fecha)
                info.create_system = 3
                info.external_attr = (
                    0o100755 if p.name in ("Filum", "filum-web") else 0o100644
                ) << 16
                z.writestr(info, p.read_bytes(), compress_type=ZIP_DEFLATED)
        with ZipFile(zip_tmp) as z:
            dañado = z.testzip()
            if dañado:
                raise ValueError(f"Falló la verificación de {dañado}.")
        os.replace(zip_tmp, salida)
    return cpu


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sistema", required=True, choices=APERTURA)
    parser.add_argument(
        "--binarios", type=Path, default=RAIZ / "escritorio/target/release"
    )
    parser.add_argument("--salida", required=True, type=Path)
    args = parser.parse_args()
    try:
        arch = crear_zip(
            RAIZ, args.binarios.resolve(), args.sistema, args.salida.resolve()
        )
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.error(str(error))
    print(f"Filum {args.sistema} {arch} · {args.salida}")
    print(f"SHA-256  {sha256(args.salida.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
