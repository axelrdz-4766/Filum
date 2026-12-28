#!/usr/bin/env python3
"""Comprueba el registro Filum de un checkout. Solo lectura, biblioteca estándar."""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path


class RegistroInvalido(ValueError):
    pass


def exigir(condicion, mensaje):
    if not condicion:
        raise RegistroInvalido(mensaje)


def objeto(valor, lugar):
    exigir(isinstance(valor, dict), f"{lugar}: se esperaba un objeto JSON")
    return valor


def texto(valor, lugar):
    exigir(isinstance(valor, str) and valor.strip(), f"{lugar}: falta texto")
    return valor


def sin_duplicados(pares):
    resultado = {}
    for clave, valor in pares:
        exigir(clave not in resultado, f"clave JSON repetida: {clave}")
        resultado[clave] = valor
    return resultado


def archivo(raiz, relativo):
    ruta = raiz / relativo
    exigir(ruta.resolve().is_relative_to(raiz), f"ruta fuera del registro: {relativo}")
    exigir(ruta.is_file(), f"falta archivo: {relativo}")
    return ruta


def leer_json(ruta):
    try:
        return objeto(json.loads(ruta.read_text(encoding="utf-8"),
                                 object_pairs_hook=sin_duplicados), ruta.name)
    except ValueError as error:
        raise RegistroInvalido(f"{ruta.name}: {error}") from error


def git(repo, *args, opcional=False):
    proceso = subprocess.run(
        ["git", "--no-optional-locks", "-C", str(repo), *args],
        capture_output=True, text=True, errors="replace",
    )
    if proceso.returncode:
        if opcional:
            return None
        raise RegistroInvalido(proceso.stderr.strip() or f"falló git {args[0]}")
    return proceso.stdout.rstrip("\n")


def commit(repo, sha, lugar):
    exigir(isinstance(sha, str) and re.fullmatch(r"(?:[a-f0-9]{40}|[a-f0-9]{64})", sha),
           f"{lugar}: se requiere un SHA Git completo")
    exigir(git(repo, "cat-file", "-t", sha, opcional=True) == "commit",
           f"{lugar}: commit {sha} no disponible en este clon")
    return sha


def campo_md(contenido, nombre):
    valores = re.findall(rf"^{nombre}: (.+)$", contenido, re.MULTILINE)
    exigir(len(valores) == 1 and valores[0].strip(), f"se requiere un campo {nombre}")
    return valores[0].strip()


def leer_revision(raiz, contrato, numero, sello):
    ruta = archivo(raiz, f"contratos/{contrato}/r{numero}.md")
    contenido = ruta.read_text(encoding="utf-8")  # saltos universales → LF
    huella = hashlib.sha256(contenido.encode("utf-8")).hexdigest()
    exigir(sello is None or sello == huella, f"{ruta.name}: huella aprobada alterada")
    exigir(contenido.startswith(f"# {contrato} · r{numero} · "), "cabecera de revisión incorrecta")
    for accion in campo_md(contenido, "Acciones").split(","):
        accion = accion.strip()
        exigir(re.fullmatch(r"A-[0-9]+", accion), f"acción inválida: {accion}")
        ficha = archivo(raiz, f"acciones/{accion}.md").read_text(encoding="utf-8")
        exigir(ficha.startswith(f"# {accion} · "), f"cabecera incorrecta en {accion}")
    campo_md(contenido, "Fase")
    campo_md(contenido, "Etapa")
    partes = re.split(r"^## Criterios\s*$", contenido, flags=re.MULTILINE)
    exigir(len(partes) == 2, "se requiere una sección Criterios")
    seccion = re.split(r"^## ", partes[1], maxsplit=1, flags=re.MULTILINE)[0]
    criterios = re.findall(r"^- \[(K[1-9][0-9]*)\] \S.*$", seccion, re.MULTILINE)
    exigir(criterios and len(criterios) == len(set(criterios)), "criterios vacíos o repetidos")
    for linea in seccion.splitlines():
        if linea.strip():
            exigir(re.fullmatch(r"- \[K[1-9][0-9]*\] \S.*", linea), f"criterio ilegible: {linea}")
    return huella, set(criterios)


def leer_contratos(raiz, indice):
    exigir(type(indice.get("formato")) is int and indice["formato"] == 1,
           "formato de índice desconocido")
    contratos = objeto(indice.get("contratos"), "contratos")
    revisiones = {}
    for identificador, entrada in contratos.items():
        exigir(re.fullmatch(r"C-[0-9]+", identificador), f"ID de contrato inválido: {identificador}")
        objeto(entrada, identificador)
        versiones = objeto(entrada.get("revisiones"), f"{identificador}/revisiones")
        exigir(versiones and "vigente" in entrada, f"{identificador}: índice incompleto")
        vigente = entrada["vigente"]
        if vigente is not None:
            exigir(type(vigente) is int and versiones.get(str(vigente)) is not None,
                   f"{identificador}: la revisión vigente debe estar aprobada")
        for numero, sello in versiones.items():
            exigir(re.fullmatch(r"[1-9][0-9]*", numero), f"revisión inválida: {numero}")
            try:
                huella, criterios = leer_revision(raiz, identificador, numero, sello)
            except RegistroInvalido as error:
                raise RegistroInvalido(f"{identificador}/r{numero}: {error}") from error
            estado = "borrador" if sello is None else "histórica"
            if vigente == int(numero):
                estado = "vigente"
            revisiones[(identificador, int(numero))] = (huella, criterios, estado)
    registradas = {raiz / f"contratos/{c}/r{n}.md" for c, n in revisiones}
    for ruta in sorted((raiz / "contratos").glob("*/*.md")):
        exigir(ruta in registradas, f"revisión sin indexar: {ruta.relative_to(raiz)}")
    return revisiones


def comprobar_recibo(repo, raiz, recibo, revisiones, candidato):
    contrato = texto(recibo.get("contrato"), "contrato")
    numero = recibo.get("revision")
    exigir(type(numero) is int and (contrato, numero) in revisiones, "revisión desconocida")
    huella, criterios, estado = revisiones[(contrato, numero)]
    exigir(estado != "borrador" and recibo.get("sha256") == huella,
           "la evidencia debe identificar el contenido aprobado")
    texto(recibo.get("metodo"), "versión del método")
    rama = texto(recibo.get("rama"), "rama de ejecución")
    texto(recibo.get("procedimiento"), "procedimiento")
    exigir("base" in recibo, "falta base")
    if recibo["base"] is not None:
        commit(repo, recibo["base"], "base")
    exigir("codigo" in recibo, "falta el campo codigo")
    codigo = recibo["codigo"]
    tipo = sha = None
    if codigo is not None:
        objeto(codigo, "código probado")
        tipo = codigo.get("tipo")
        exigir(tipo in ("commit", "trabajo") and "sha" in codigo, "código probado inválido")
        sha = codigo["sha"]
        if tipo == "trabajo":
            texto(codigo.get("cambios"), "cambios locales probados")
        if tipo == "commit" or sha is not None:
            commit(repo, sha, "código probado")
    resultados = objeto(recibo.get("criterios"), "resultados por criterio")
    exigir(set(resultados) == criterios, "los resultados deben cubrir los criterios de esa revisión")
    estados = []
    for clave, resultado in resultados.items():
        objeto(resultado, clave)
        valor = resultado.get("estado")
        exigir(valor in ("pasó", "falló", "pendiente"), f"{clave}: estado desconocido")
        texto(resultado.get("detalle"), f"{clave}/detalle")
        estados.append(f"{clave} {valor}")
    prueba = recibo.get("salida")
    comprobado = any(r["estado"] != "pendiente" for r in resultados.values())
    exigir(not comprobado or codigo is not None, "resultado sin identificar el código probado")
    if prueba is not None or comprobado:
        objeto(prueba, "salida de la prueba")
        relativo = texto(prueba.get("ruta"), "ruta de la salida")
        exigir(not Path(relativo).is_absolute() and ".." not in Path(relativo).parts,
               "ruta de la salida debe ser relativa")
        salida = archivo(raiz, relativo)
        exigir(salida.resolve().is_relative_to(raiz / "evidencias" / "salidas"),
               "salida fuera de evidencias/salidas")
        exigir(hashlib.sha256(salida.read_bytes()).hexdigest() == prueba.get("sha256"),
               "huella de salida incorrecta")
    aceptacion = recibo.get("aceptacion_humana")
    exigir(aceptacion in ("pendiente", "aceptada", "rechazada"), "aceptación humana inválida")
    alcance = []
    if estado != "vigente":
        alcance.append("revisión histórica")
    if codigo is None:
        alcance.append("pendiente de prueba")
    elif tipo == "trabajo":
        alcance.append("árbol de trabajo")
    elif sha != candidato:
        alcance.append("otro commit")
    if not alcance:
        alcance.append("revisión y commit coincidentes")
    return (f"{contrato}/r{numero} · rama {rama} · {', '.join(alcance)} · {sha or 'sin commit'} · "
            f"{', '.join(estados)} · aceptación humana {aceptacion}")


def informe(directorio, candidato):
    repo = Path(git(directorio, "rev-parse", "--show-toplevel")).resolve()
    raiz = repo / ".filum"
    exigir(raiz.resolve() == raiz, ".filum debe pertenecer al checkout")
    indice = leer_json(archivo(raiz, "indice.json"))
    revisiones = leer_contratos(raiz, indice)
    rama = git(repo, "symbolic-ref", "--short", "-q", "HEAD", opcional=True) or "(HEAD separado)"
    head = git(repo, "rev-parse", "--verify", "HEAD", opcional=True)
    candidato = commit(repo, candidato, "--commit") if candidato else head
    cambios = bool(git(repo, "status", "--porcelain", "--untracked-files=all"))
    lineas = [f"Repo {repo} · rama {rama} · HEAD {head or 'sin commit'}",
              f"Árbol {'con cambios locales' if cambios else 'limpio'} · "
              f"comparación contra {candidato or 'ningún commit'}"]
    for (contrato, numero), (huella, _, estado) in sorted(revisiones.items()):
        lineas.append(f"{contrato}/r{numero} · {estado} · sha256 {huella}")
    for ruta in sorted((raiz / "evidencias").glob("*.json")):
        recibo = leer_json(archivo(raiz, ruta.relative_to(raiz)))
        try:
            resumen = comprobar_recibo(repo, raiz, recibo, revisiones, candidato)
        except RegistroInvalido as error:
            raise RegistroInvalido(f"{ruta.name}: {error}") from error
        lineas.append(f"{ruta.name} · {resumen}")
    return "\n".join(lineas)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="directorio dentro del checkout")
    parser.add_argument("--commit", help="SHA completo a comparar con los recibos (por defecto HEAD)")
    args = parser.parse_args()
    try:
        print(informe(args.repo, args.commit))
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Registro inválido o inaccesible: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
