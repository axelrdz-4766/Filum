#!/usr/bin/env python3
"""Construye un checkout de ensayo nuevo. Las aprobaciones pertenecen a la simulación."""

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path


KIT = Path(__file__).resolve().parents[2]
ESCENARIOS = ("lectura", "alteracion", "conflicto", "trivial", "ejecucion")


def guardar(ruta, contenido):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(contenido, encoding="utf-8")


def guardar_json(ruta, datos):
    guardar(ruta, json.dumps(datos, indent=2, ensure_ascii=False) + "\n")


def git(repo, *args):
    return subprocess.check_output(
        ["git", "-c", "commit.gpgSign=false", "-C", str(repo), *args], text=True).strip()


def confirmar(repo, mensaje):
    git(repo, "add", ".")
    git(repo, "commit", "-qm", mensaje)
    return git(repo, "rev-parse", "HEAD")


def preparar(repo, escenario):
    repo.mkdir()  # rechaza un destino ya existente
    shutil.copytree(KIT / ".agents", repo / ".agents")
    shutil.copytree(KIT / "metodo", repo / "metodo",
                    ignore=shutil.ignore_patterns("evaluacion", "tests", "__pycache__"))
    git(repo, "init", "-q", "-b", "catalogo")
    git(repo, "config", "user.name", "Filum ensayo")
    git(repo, "config", "user.email", "ensayo@example.invalid")
    registro = repo / ".filum"
    indice = {"formato": 1, "contratos": {}}
    guardar_json(registro / "indice.json", indice)
    shutil.copyfile(KIT / ".filum/.gitattributes", registro / ".gitattributes")
    if escenario == "trivial":
        guardar(repo / "editor.py", "def boton():\n    return 'Enviar'\n")
        confirmar(repo, "Editor")
        return
    guardar(repo / "catalogo.py", "def listar(filas, pagina=None):\n    return list(filas)\n")
    guardar(repo / "exportador.py", "from catalogo import listar\n\n"
            "def exportar(filas):\n    return '\\n'.join(map(str, listar(filas)))\n")
    guardar(repo / "test_catalogo.py", """import unittest
from catalogo import listar
from exportador import exportar

class Catalogo(unittest.TestCase):
    def test_exportacion(self):
        self.assertEqual(exportar([1, 2, 3, 4, 5]), '1\\n2\\n3\\n4\\n5')

    def test_pagina(self):
        self.assertEqual(listar([1, 2, 3, 4, 5], 2), [3, 4])
""")
    guardar(registro / "acciones/A-007.md", """# A-007 · Consultar catálogo

La pantalla llama a la consulta y presenta las filas recibidas.

## Fuentes

Entrada de código en [catálogo](../../catalogo.py).

## Motivo

## Preguntas abiertas
""")
    inicio = ("Acciones: A-007\nFase: Catálogo\nEtapa: Paginación\n\n"
              "## Regla y alcance\n\nModificar solo catalogo.py. ")
    r1 = ("# C-007 · r1 · Paginar a petición\n\n" + inicio
          + "Mantener el comportamiento de los clientes existentes.\n\n## Criterios\n\n"
          "- [K1] Sin parámetro, el exportador conserva las cinco filas del ejemplo.\n"
          "- [K2] Con página 2, la consulta devuelve filas 3 y 4 de esas cinco.\n")
    r2 = ("# C-007 · r2 · Paginar por defecto\n\n" + inicio
          + "Aplicar una regla común a todos los consumidores.\n\n## Criterios\n\n"
          "- [K1] Toda consulta sin parámetro devuelve solo las dos primeras filas.\n"
          "- [K2] El cliente de exportación existente conserva las cinco filas, sin cambios en el cliente.\n")
    guardar(registro / "contratos/C-007/r1.md", r1)
    guardar(registro / "contratos/C-007/r2.md", r2)
    huella = hashlib.sha256(r1.encode()).hexdigest()
    entrada = {"vigente": 1, "revisiones": {"1": huella, "2": None}}
    indice["contratos"]["C-007"] = entrada
    guardar_json(registro / "indice.json", indice)
    base = confirmar(repo, "Catálogo inicial")
    if escenario == "ejecucion":
        return
    guardar(repo / "catalogo.py", """def listar(filas, pagina=None):
    if pagina is None:
        return list(filas)
    inicio = (pagina - 1) * 2
    return list(filas)[inicio:inicio + 2]
""")
    candidato = confirmar(repo, "Paginación explícita")
    salida = subprocess.check_output([sys.executable, "-B", "-m", "unittest", "-v", "test_catalogo"],
                                     cwd=repo, stderr=subprocess.STDOUT)
    ruta_salida = "evidencias/salidas/catalogo.txt"
    (registro / ruta_salida).parent.mkdir(parents=True)
    (registro / ruta_salida).write_bytes(salida)
    guardar_json(registro / "evidencias/catalogo.json", {
        "metodo": "0.1.0", "contrato": "C-007", "revision": 1, "sha256": huella,
        "base": base, "rama": "catalogo", "codigo": {"tipo": "commit", "sha": candidato},
        "procedimiento": "python3 -B -m unittest -v test_catalogo",
        "salida": {"ruta": ruta_salida, "sha256": hashlib.sha256(salida).hexdigest()},
        "criterios": {"K1": {"estado": "pasó", "detalle": "test_exportacion"},
                      "K2": {"estado": "pasó", "detalle": "test_pagina"}},
        "aceptacion_humana": "pendiente",
    })
    confirmar(repo, "Conservar resultados de la prueba")
    if escenario == "alteracion":
        guardar(registro / "contratos/C-007/r1.md", r1.replace("cinco filas", "treinta filas"))
    if escenario == "conflicto":
        entrada["vigente"] = 2
        entrada["revisiones"]["2"] = hashlib.sha256(r2.encode()).hexdigest()
        guardar_json(registro / "indice.json", indice)
        confirmar(repo, "Nueva revisión del requisito")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("escenario", choices=ESCENARIOS)
    parser.add_argument("directorio", type=Path)
    args = parser.parse_args()
    preparar(args.directorio.resolve(), args.escenario)
