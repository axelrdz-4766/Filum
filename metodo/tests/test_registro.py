import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

METODO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(METODO / "evaluacion"))
from preparar_ensayo import confirmar, git, guardar_json, preparar


class Registro(unittest.TestCase):
    def setUp(self):
        self.temporal = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporal.cleanup)
        self.repo = Path(self.temporal.name) / "tienda"
        preparar(self.repo, "lectura")
        self.registro = self.repo / ".filum"
        self.indice = self.registro / "indice.json"
        self.recibo = self.registro / "evidencias/catalogo.json"

    def comprobar(self, *opciones, valido=True, repo=None):
        repo = repo or self.repo
        proc = subprocess.run([sys.executable, "-B", str(repo / "metodo/comprobar.py"),
                               "--repo", str(repo), *opciones], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0 if valido else 1, proc.stderr + proc.stdout)
        return proc.stdout if valido else proc.stderr

    def test_reabrir_desde_clon_y_comparar_commit_probado(self):
        clon = self.repo.parent / "otro"
        subprocess.run(["git", "clone", "-q", str(self.repo), str(clon)], check=True)
        informe = self.comprobar(repo=clon)
        self.assertIn("C-007/r1 · vigente", informe)
        self.assertIn("C-007/r2 · borrador", informe)
        self.assertIn("otro commit", informe)
        candidato = json.loads(self.recibo.read_text())["codigo"]["sha"]
        exacto = self.comprobar("--commit", candidato, repo=clon)
        self.assertIn("revisión y commit coincidentes", exacto)
        self.assertIn("K2 pasó", exacto)
        self.assertIn("aceptación humana pendiente", exacto)
        self.assertEqual(git(clon, "status", "--porcelain"), "")

    def test_aprobar_otra_revision_conserva_prueba_historica(self):
        indice = json.loads(self.indice.read_text())
        entrada = indice["contratos"]["C-007"]
        r2 = self.registro / "contratos/C-007/r2.md"
        entrada["vigente"] = 2
        entrada["revisiones"]["2"] = hashlib.sha256(r2.read_bytes()).hexdigest()
        guardar_json(self.indice, indice)
        informe = self.comprobar()
        self.assertIn("revisión histórica", informe)
        self.assertIn("C-007/r2 · vigente", informe)
        r1 = r2.with_name("r1.md")
        r1.write_text(r1.read_text() + "Cambio accidental")
        self.assertIn("huella aprobada alterada", self.comprobar(valido=False))

    def test_vigente_alterada_y_cambios_editoriales(self):
        ficha = self.registro / "acciones/A-007.md"
        ficha.write_text(ficha.read_text() + "\nHipótesis posterior.\n")
        r1 = self.registro / "contratos/C-007/r1.md"
        r1.write_bytes(r1.read_bytes().replace(b"\n", b"\r\n"))
        self.assertIn("r1 · vigente", self.comprobar())
        r1.write_text(r1.read_text().replace("cinco filas", "dos filas"))
        self.assertIn("huella aprobada alterada", self.comprobar(valido=False))

    def test_destino_cambia_de_rama(self):
        git(self.repo, "switch", "-qc", "edicion")
        borrador = self.registro / "contratos/C-007/r2.md"
        borrador.write_text(borrador.read_text() + "\n## Contexto\n\nUn borrador distinto.\n")
        confirmar(self.repo, "Editar propuesta")
        edicion = self.comprobar()
        git(self.repo, "switch", "-q", "catalogo")
        original = self.comprobar()
        self.assertIn("rama edicion", edicion)
        self.assertIn("rama catalogo", original)
        self.assertNotEqual(edicion.split("r2 · borrador")[1].splitlines()[0],
                            original.split("r2 · borrador")[1].splitlines()[0])

    def test_salida_modificada_o_ausente(self):
        salida = self.registro / "evidencias/salidas/catalogo.txt"
        salida.write_bytes(b"distinta\n")
        self.assertIn("huella de salida", self.comprobar(valido=False))
        salida.unlink()
        self.assertIn("falta archivo", self.comprobar(valido=False))

    def test_rechaza_recibos_inconsistentes(self):
        datos = json.loads(self.recibo.read_text())
        casos = [
            ({"revision": 2}, "contenido aprobado"),
            ({"sha256": "f" * 64}, "contenido aprobado"),
            ({"criterios": {"K1": datos["criterios"]["K1"]}}, "cubrir los criterios"),
            ({"codigo": None}, "código probado"),
            ({"base": "0" * 40}, "no disponible"),
            ({"codigo": {"tipo": "commit", "sha": "HEAD"}}, "SHA Git completo"),
            ({"salida": {"ruta": "../README.md", "sha256": "e" * 64}}, "relativa"),
        ]
        for cambio, diagnostico in casos:
            with self.subTest(cambio=cambio):
                guardar_json(self.recibo, dict(datos, **cambio))
                self.assertIn(diagnostico, self.comprobar(valido=False))

    def test_recibo_local_y_recibo_abierto(self):
        datos = json.loads(self.recibo.read_text())
        datos["codigo"] = {"tipo": "trabajo", "sha": datos["base"], "cambios": "parche local"}
        guardar_json(self.recibo, datos)
        informe = self.comprobar("--commit", datos["base"])
        self.assertIn("árbol de trabajo", informe)
        self.assertNotIn("revisión y commit coincidentes", informe)
        datos.update(codigo=None, salida=None)
        for resultado in datos["criterios"].values():
            resultado.update(estado="pendiente", detalle="Pendiente de ejecutar")
        guardar_json(self.recibo, datos)
        self.assertIn("pendiente de prueba", self.comprobar())

    def test_un_fallo_sigue_siendo_un_registro_valido(self):
        datos = json.loads(self.recibo.read_text())
        datos["criterios"]["K1"] = {"estado": "falló", "detalle": "Observación simulada"}
        guardar_json(self.recibo, datos)
        self.assertIn("K1 falló", self.comprobar())

    def test_rechaza_referencias_rotas(self):
        indice = json.loads(self.indice.read_text())
        indice["contratos"]["C-007"]["vigente"] = 2
        guardar_json(self.indice, indice)
        self.assertIn("debe estar aprobada", self.comprobar(valido=False))
        git(self.repo, "restore", ".filum/indice.json")
        r2 = self.registro / "contratos/C-007/r2.md"
        shutil.copyfile(r2, r2.with_name("r3.md"))
        self.assertIn("sin indexar", self.comprobar(valido=False))
        r2.with_name("r3.md").unlink()
        (self.registro / "acciones/A-007.md").unlink()
        self.assertIn("falta archivo", self.comprobar(valido=False))

    def test_json_con_dos_vigentes(self):
        contenido = self.indice.read_text().replace('"vigente": 1', '"vigente": 2, "vigente": 1')
        self.indice.write_text(contenido)
        self.assertIn("clave JSON repetida", self.comprobar(valido=False))

    def test_registro_inicial_sin_commits(self):
        repo = self.repo.parent / "nuevo"
        repo.mkdir()
        git(repo, "init", "-q", "-b", "main")
        (repo / "metodo").mkdir()
        shutil.copyfile(METODO / "comprobar.py", repo / "metodo/comprobar.py")
        guardar_json(repo / ".filum/indice.json", {"formato": 1, "contratos": {}})
        self.assertIn("sin commit", self.comprobar(repo=repo))


if __name__ == "__main__":
    unittest.main()
