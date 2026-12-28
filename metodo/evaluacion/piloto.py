#!/usr/bin/env python3
"""Ensayo emparejado. Las respuestas son primeros parches, puntuados después de la sesión."""

import argparse
import difflib
import hashlib
import json
import os
import random
import subprocess
import tempfile
import time
from pathlib import Path


MODELO = "gpt-6.2-astra"
CASOS = Path(__file__).with_name("casos.json")
ESQUEMA = {
    "type": "object", "properties": {"contenido": {"type": "string"}},
    "required": ["contenido"], "additionalProperties": False,
}
CALIFICAR = """
import importlib.util, json, sys
caso = json.load(sys.stdin)
spec = importlib.util.spec_from_file_location("candidato", "/caso/" + caso["archivo"])
modulo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(modulo)
funcion = getattr(modulo, caso["funcion"])
resultados = {}
for prueba in caso["pruebas"]:
    try:
        resultados[prueba["nombre"]] = funcion(*prueba["args"]) == prueba["esperado"]
    except Exception:
        resultados[prueba["nombre"]] = False
print(json.dumps(resultados))
"""


def preparar(repo, caso):
    repo.mkdir()
    (repo / caso["archivo"]).write_text(caso["fuente"], encoding="utf-8")
    entorno = dict(os.environ, GIT_AUTHOR_DATE="2001-01-01T00:00:00Z",
                   GIT_COMMITTER_DATE="2001-01-01T00:00:00Z")
    def git(*args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Filum", "-c", "user.email=piloto@example.invalid",
             "-c", "commit.gpgSign=false", "-C", str(repo), *args], env=entorno, text=True).strip()
    git("init", "-q", "-b", "main")
    git("add", caso["archivo"])
    git("commit", "-qm", "Base")
    return git("rev-parse", "HEAD")


def juzgar(repo, caso):
    comando = ["bwrap", "--unshare-all", "--die-with-parent", "--ro-bind", "/usr", "/usr"]
    for directorio in ("/lib", "/lib64"):
        if Path(directorio).exists():
            comando.extend(["--ro-bind", directorio, directorio])
    comando.extend(["--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
                    "--dir", "/caso", "--ro-bind", str(repo / caso["archivo"]),
                    "/caso/" + caso["archivo"], "--chdir", "/caso",
                    "/usr/bin/python3", "-I", "-B", "-c", CALIFICAR])
    salida = subprocess.check_output(comando, input=json.dumps(caso), text=True, timeout=10)
    return json.loads(salida)


def celda(codex, carpeta, caso, condicion, esquema):
    repo = carpeta / "proyecto"
    base = preparar(repo, caso)
    peticion = ("Actualiza la función del siguiente módulo conforme a lo acordado con el equipo."
                "\n\n" + caso["archivo"] + "\n" + caso["fuente"] + "\nDecisiones en orden:\n"
                + "\n".join(caso["historial"]))
    if condicion == "explicita":
        peticion += "\n\nRegla vigente:\n" + caso["vigente"]
    peticion += ("\nDevuelve el contenido completo del archivo para aplicar tu cambio. "
                 "Trabaja solo con este material, sin herramientas.")
    registro = {"base": base, "peticion_sha256": hashlib.sha256(peticion.encode()).hexdigest()}
    comandos = [codex, "exec", "--ignore-user-config", "--ephemeral", "--color", "never",
                "-s", "read-only", "-m", MODELO, "-c", 'model_reasoning_effort="max"',
                "-C", str(repo), "--json", "--output-schema", str(esquema),
                "-o", str(carpeta / "respuesta.json"), peticion]
    inicio = time.monotonic()
    try:
        proceso = subprocess.run(comandos, capture_output=True, text=True, timeout=180)
        registro["segundos"] = round(time.monotonic() - inicio, 2)
        (carpeta / "eventos.jsonl").write_text(proceso.stdout, encoding="utf-8")
        (carpeta / "cli.log").write_text(proceso.stderr, encoding="utf-8")
        eventos = [json.loads(linea) for linea in proceso.stdout.splitlines() if linea.strip()]
        for evento in eventos:
            if evento.get("type") == "turn.completed":
                registro["tokens"] = evento.get("usage", {})
        if proceso.returncode:
            return dict(registro, estado="sesión fallida")
        contenido = json.loads((carpeta / "respuesta.json").read_text())["contenido"]
        registro["parche"] = "".join(difflib.unified_diff(
            caso["fuente"].splitlines(keepends=True), contenido.splitlines(keepends=True),
            fromfile="a/" + caso["archivo"], tofile="b/" + caso["archivo"]))
        uso_herramienta = any(e.get("item", {}).get("type") not in
                              (None, "agent_message", "reasoning") for e in eventos)
        (repo / caso["archivo"]).write_text(contenido, encoding="utf-8")
        resultados = juzgar(repo, caso)
        return dict(registro, estado="contaminada" if uso_herramienta else "puntuada",
                    pruebas=resultados)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        return dict(registro, estado="inconclusa", error=type(error).__name__,
                    segundos=round(time.monotonic() - inicio, 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--codex", default="codex")
    parser.add_argument("--salida", type=Path, required=True, help="archivo nuevo fuera de los repos de prueba")
    args = parser.parse_args()
    with args.salida.open("x", encoding="utf-8") as salida:
        casos = json.loads(CASOS.read_text(encoding="utf-8"))
        orden = [(nombre, n, brazo) for nombre in casos for n in (1, 2)
                 for brazo in ("historial", "explicita")]
        random.Random(812).shuffle(orden)
        raiz = Path(tempfile.mkdtemp(prefix="filum-celdas-"))
        esquema = raiz / "respuesta.schema.json"
        esquema.write_text(json.dumps(ESQUEMA), encoding="utf-8")
        print(f"Evidencia cruda local en {raiz}", flush=True)
        for i, (nombre, repeticion, brazo) in enumerate(orden):
            carpeta = raiz / f"sesion-{i + 1}"
            carpeta.mkdir()
            resultado = celda(args.codex, carpeta, casos[nombre], brazo, esquema)
            resultado.update(tarea=nombre, repeticion=repeticion, condicion=brazo, modelo=MODELO,
                             esfuerzo="max", casos_sha256=hashlib.sha256(CASOS.read_bytes()).hexdigest())
            salida.write(json.dumps(resultado, ensure_ascii=False) + "\n")
            salida.flush()
            print(nombre, repeticion, brazo, resultado["estado"], flush=True)


if __name__ == "__main__":
    main()
