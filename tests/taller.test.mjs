// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { git, proyecto, abrir } from './ayudas.mjs';

const registro = '.filum/taller.json';
const regla = 'El exportador recibe todas las filas';
const motivo = 'La exportación conserva el catálogo completo';
const borrador = 'Paginar por defecto';

async function primero(pagina) {
  await pagina.getByLabel('Nombre de la acción').fill('Exportar el catálogo');
  await pagina.getByLabel('Regla para aprobar').fill(regla);
  await pagina.getByLabel('Motivo').fill(motivo);
  await pagina.getByLabel('Borrador de cambio').fill(borrador);
  await pagina.getByRole('button', { name: 'Aprobar regla y guardar' }).click();
  await pagina.getByText('Diseño guardado.', { exact: true }).waitFor();
}

async function observar(pagina, esperado = borrador) {
  assert.equal(await pagina.getByLabel('Regla aprobada').inputValue(), regla);
  assert.equal(await pagina.getByLabel('Motivo').inputValue(), motivo);
  assert.equal(
    await pagina.getByLabel('Borrador de cambio').inputValue(),
    esperado,
  );
}

test('K1 · Guardar, cerrar el proceso y recuperar regla, motivo y borrador con el mismo HEAD', async (t) => {
  const repo = await proyecto(t);
  const base = git(repo, 'rev-parse', 'HEAD');
  const uno = await abrir(t, repo);
  await primero(uno.pagina);
  assert.equal(
    git(repo, 'status', '--porcelain', '--untracked-files=all'),
    '?? ' + registro,
  );
  const diff = spawnSync(
    'git',
    ['diff', '--no-index', '--', '/dev/null', registro],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(diff.status, 1);
  t.diagnostic(diff.stdout);
  await uno.cerrar();
  const dos = await abrir(t, repo);
  await observar(dos.pagina);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), base);
  if (process.env.FILUM_CAPTURAS)
    await dos.pagina.screenshot({
      path: join(process.env.FILUM_CAPTURAS, 'reapertura.png'),
    });
});

test('K2 · Abrir el registro desde un clon en otra ruta y un navegador limpio', async (t) => {
  const repo = await proyecto(t);
  const uno = await abrir(t, repo);
  await primero(uno.pagina);
  await uno.cerrar();
  git(repo, 'add', registro);
  git(repo, '-c', 'commit.gpgSign=false', 'commit', '-qm', 'Guardar diseño');
  const clon = repo + '-clon';
  git(repo, 'clone', '-q', '--no-local', repo, clon);
  const inicial = await proyecto(t);
  const dos = await abrir(t, inicial);
  assert.equal(await dos.pagina.getByLabel('Nombre de la acción').inputValue(), '');
  await dos.pagina.getByLabel('Repositorio Git').fill(clon);
  await dos.pagina.getByRole('button', { name: 'Abrir proyecto' }).click();
  const visible = await realpath(clon);
  await dos.pagina.waitForFunction(
    (r) => document.querySelector('#repo').textContent === r,
    visible,
  );
  assert.equal(await dos.pagina.getByLabel('Repositorio Git').inputValue(), visible);
  await observar(dos.pagina);
  assert.equal(git(clon, 'status', '--porcelain'), '');

  const cambio = 'Paginar sólo en la copia';
  await dos.pagina.getByLabel('Borrador de cambio').fill(cambio);
  await dos.pagina.getByRole('button', { name: 'Guardar', exact: true }).click();
  await dos.pagina.getByText('Diseño guardado.', { exact: true }).waitFor();
  assert.equal(JSON.parse(await readFile(join(clon, registro), 'utf8')).borrador, cambio);
  assert.equal(git(inicial, 'status', '--porcelain'), '');
  assert.equal(git(repo, 'status', '--porcelain'), '');
});

test('K3 · Reabrir después de cambiar a una rama con un diseño distinto', async (t) => {
  const repo = await proyecto(t);
  const uno = await abrir(t, repo);
  await primero(uno.pagina);
  await uno.cerrar();
  git(repo, 'add', registro);
  git(repo, '-c', 'commit.gpgSign=false', 'commit', '-qm', 'Diseño principal');
  git(repo, 'switch', '-qc', 'alternativa');
  const archivo = join(repo, registro);
  const modelo = JSON.parse(await readFile(archivo, 'utf8'));
  modelo.borrador = 'Mostrar totales';
  await writeFile(archivo, JSON.stringify(modelo));
  git(repo, '-c', 'commit.gpgSign=false', 'commit', '-qam', 'Otro diseño');
  const dos = await abrir(t, repo);
  assert.equal(await dos.pagina.locator('#rama').innerText(), 'alternativa');
  await observar(dos.pagina, 'Mostrar totales');
});

test('K4 · Proteger la otra rama y conservar el texto hasta volver y guardar', async (t) => {
  const repo = await proyecto(t);
  const uno = await abrir(t, repo);
  await primero(uno.pagina);
  git(repo, 'add', registro);
  git(repo, '-c', 'commit.gpgSign=false', 'commit', '-qm', 'Diseño principal');
  const editado = 'Paginar solo a petición';
  await uno.pagina.getByLabel('Borrador de cambio').fill(editado);
  git(repo, 'switch', '-qc', 'experimento');
  const anterior = await readFile(join(repo, registro));
  await uno.pagina
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await uno.pagina
    .getByRole('status')
    .filter({ hasText: 'Ahora estás en experimento' })
    .waitFor();
  await observar(uno.pagina, editado);
  assert.deepEqual(await readFile(join(repo, registro)), anterior);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  if (process.env.FILUM_CAPTURAS)
    await uno.pagina.screenshot({
      path: join(process.env.FILUM_CAPTURAS, 'cambio-de-rama.png'),
    });
  git(repo, 'switch', '-q', 'main');
  await uno.pagina
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await uno.pagina.getByText('Diseño guardado.', { exact: true }).waitFor();
  await uno.cerrar();
  const dos = await abrir(t, repo);
  await observar(dos.pagina, editado);
});

test('Un segundo taller conserva su edición si el archivo cambió desde que lo abrió', async (t) => {
  const repo = await proyecto(t);
  const uno = await abrir(t, repo);
  await primero(uno.pagina);
  const dos = await abrir(t, repo);
  await dos.pagina
    .getByLabel('Borrador de cambio')
    .fill('Edición en otro taller');
  await uno.pagina
    .getByLabel('Borrador de cambio')
    .fill('Primera edición guardada');
  await uno.pagina
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await uno.pagina.waitForFunction(
    () =>
      document.querySelector('#estado').textContent ===
      'Guardado en el proyecto',
  );
  await dos.pagina
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await dos.pagina
    .getByRole('status')
    .filter({ hasText: 'El diseño guardado cambió' })
    .waitFor();
  await observar(dos.pagina, 'Edición en otro taller');
  assert.equal(
    JSON.parse(await readFile(join(repo, registro), 'utf8')).borrador,
    'Primera edición guardada',
  );
});
