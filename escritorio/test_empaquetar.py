# SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
"""Ensayos estructurales con cabeceras simuladas. No ejecutan los binarios."""

import plistlib
import unittest
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from empaquetar import SKILLS, crear_zip, ensamblar_mac, plataforma

PE = b"MZ" + bytes(58) + (64).to_bytes(4, "little") + b"PE\0\0\x64\x86"
ELF = b"\x7fELF\x02\x01" + bytes(12) + b"\x3e\0"
ARM = b"\xcf\xfa\xed\xfe\x0c\0\0\x01"
INTEL = b"\xcf\xfa\xed\xfe\x07\0\0\x01"


class Empaquetado(unittest.TestCase):
    def poner(self, ruta, datos=b"contenido"):
        archivo = self.repo / ruta
        archivo.parent.mkdir(parents=True, exist_ok=True)
        archivo.write_bytes(datos)
        return archivo

    def setUp(self):
        espacio = TemporaryDirectory()
        self.addCleanup(espacio.cleanup)
        self.repo = Path(espacio.name)
        self.bin = self.repo / "bin"
        self.salida = self.repo / "salida.zip"
        self.poner(
            "escritorio/tauri.conf.json",
            b'{"identifier":"dev.filum.taller","version":"0.1.0"}',
        )
        self.poner("escritorio/icons/icon.png")
        self.poner("escritorio/paquete/Alternativa-navegador.cmd", b"@echo off\n")
        self.poner("escritorio/paquete/LEEME.txt", b"Leer\n{apertura}\n")
        self.poner("escritorio/paquete/README.txt", b"Read\n{launch}\n")
        self.poner("escritorio/paquete/Excalidraw.txt")
        self.poner("escritorio/paquete/sys-locale.txt")
        self.poner("metodo/evaluacion/cine/Reservar.filum")
        self.poner("metodo/evaluacion/cine/Book.filum")
        self.poner("metodo/evaluacion/cine/privado.filum")
        self.poner(".git/config")
        self.poner("bin/cuenta.local.md")
        self.poner("LICENSE")
        self.poner("src/inventario/node/vendor/LICENSE")
        self.poner("web/dist/bundle/elkjs-LICENSE.md")
        for paquete in ("react", "react-dom", "roughjs"):
            self.poner("node_modules/" + paquete + "/LICENSE")
        for nombre in SKILLS:
            self.poner(".agents/skills/" + nombre, nombre.encode())
        self.poner(".agents/skills/filum-usar/credenciales.json")
        self.poner("web/dist/bundle/beta.css", b"estilos")
        self.poner("web/dist/bundle/beta.js", b"interfaz")
        self.poner("web/dist/app.js", b"clasico")
        self.datos = b"estilos interfaz clasico " + " ".join(SKILLS).encode()
        for nombre in ("AGENTS.md", "config.toml", "hooks.json"):
            plantilla = ("conexion-" + nombre).encode()
            self.poner("src/codex/plantillas/" + nombre, plantilla)
            self.datos += b" " + plantilla

    def windows(self):
        self.poner("bin/filum-desktop.exe", PE + self.datos + b"WebView2Loader.dll")
        self.poner("bin/filum-web.exe", PE + self.datos)

    def zip(self, so):
        return crear_zip(self.repo, self.bin, so, self.salida)

    def test_windows(self):
        self.windows()
        self.poner("bin/WebView2Loader.dll", PE)
        self.assertEqual(self.zip("windows"), "x64")
        primero = self.salida.read_bytes()
        self.zip("windows")
        self.assertEqual(self.salida.read_bytes(), primero)
        with ZipFile(self.salida) as z:
            lista = z.namelist()
            self.assertIn("Filum/WebView2Loader.dll", lista)
            self.assertIn("Filum/Licencias/Excalidraw.txt", lista)
            self.assertIn("Filum/Licencias/sys-locale.txt", lista)
            self.assertIn("Filum/Soporte/filum-web.exe", lista)
            self.assertIn(b"WebView2 Runtime", z.read("Filum/LEEME.txt"))
            self.assertIn(b"Open Filum.exe", z.read("Filum/README.txt"))
            self.assertNotIn(b"{launch}", z.read("Filum/README.txt"))
            self.assertIn(b"\r\n", z.read("Filum/README.txt"))
            self.assertEqual(
                z.read("Filum/Alternativa-navegador.cmd"), b"@echo off\r\n"
            )
            self.assertEqual(
                [p for p in lista if p.endswith(".filum")],
                ["Filum/Ejemplos/Book.filum", "Filum/Ejemplos/Reservar.filum"],
            )
            self.assertFalse(
                any(p.endswith((".local.md", "/config", ".json")) for p in lista)
            )
            for nombre in SKILLS:
                self.assertEqual(z.read("Filum/Skills/" + nombre), nombre.encode())
            lineas = z.read("Filum/SHA256SUMS").decode().splitlines()
            self.assertEqual(len(lineas), len(lista) - 1)
            for linea in lineas:
                huella, ruta = linea.split("  ")
                self.assertEqual(sha256(z.read("Filum/" + ruta)).hexdigest(), huella)

    def test_requiere_cargador_dinamico_si_se_usa(self):
        self.windows()
        with self.assertRaises(FileNotFoundError):
            self.zip("windows")
        self.assertFalse(self.salida.exists())

    def test_linux(self):
        for nombre in ("filum-desktop", "filum-web"):
            self.poner("bin/" + nombre, ELF + self.datos)
        self.assertEqual(self.zip("linux"), "x64")
        with ZipFile(self.salida) as z:
            self.assertNotIn("Filum/Alternativa-navegador.cmd", z.namelist())
            for programa in ("Filum/Filum", "Filum/Soporte/filum-web"):
                self.assertEqual(
                    (z.getinfo(programa).external_attr >> 16) & 0o777, 0o755
                )

    def test_no_mezcla_la_guia_de_conexion_con_controles_de_otra_version(self):
        for nombre in ("filum-desktop", "filum-web"):
            self.poner("bin/" + nombre, ELF + self.datos)
        self.poner("src/codex/plantillas/hooks.json", b"otra version")
        with self.assertRaisesRegex(ValueError, "hooks.json"):
            self.zip("linux")
        self.assertFalse(self.salida.exists())

    def test_no_sustituye_un_zip_con_recursos_desactualizados(self):
        self.poner("bin/filum-desktop", ELF + self.datos)
        self.poner("bin/filum-web", ELF + self.datos)
        self.poner("salida.zip", b"anterior")
        for ruta in ("web/dist/bundle/beta.css", ".agents/skills/filum-usar/SKILL.md"):
            with self.subTest(ruta=ruta):
                anterior = (self.repo / ruta).read_bytes()
                self.poner(ruta, b"version nueva")
                with self.assertRaisesRegex(ValueError, "Recompila"):
                    self.zip("linux")
                self.assertEqual(self.salida.read_bytes(), b"anterior")
                self.poner(ruta, anterior)

    def test_mezcla_de_plataformas(self):
        self.poner("bin/filum-desktop", ELF + self.datos)
        self.poner("bin/filum-web", ARM + self.datos)
        with self.assertRaisesRegex(ValueError, "destino"):
            self.zip("linux")

    def test_estructura_de_mac_sin_firmar(self):
        self.assertEqual(plataforma(INTEL), ("macos", "x64"))
        self.assertEqual(plataforma(ARM), ("macos", "arm64"))
        programa = self.poner("bin/filum-desktop", ARM + self.datos)
        app = self.repo / "Filum.app"
        ensamblar_mac(self.repo, programa, app)
        d = app / "Contents"
        info = plistlib.loads((d / "Info.plist").read_bytes())
        self.assertEqual(
            (d / "MacOS" / info["CFBundleExecutable"]).read_bytes(),
            programa.read_bytes(),
        )
        self.assertTrue((d / "Resources/Filum.icns").read_bytes().startswith(b"icns"))
        tipo = info["UTExportedTypeDeclarations"][0]
        self.assertEqual(
            tipo["UTTypeTagSpecification"]["public.filename-extension"], ["filum"]
        )
        self.assertEqual(
            info["CFBundleDocumentTypes"][0]["LSItemContentTypes"],
            [tipo["UTTypeIdentifier"]],
        )


if __name__ == "__main__":
    unittest.main()
