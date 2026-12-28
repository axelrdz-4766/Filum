import "./portada-clasica";
import { t, elegirIdioma, preferencia, idioma as idiomaActual, ramaVisible } from "./idioma";
import { rutaVisible } from './ruta-visible';

interface Diseno {
  formato: 1;
  accion: string;
  regla: string;
  motivo: string;
  borrador: string;
}
interface Proyecto {
  repo: string;
  rama: string;
  diseno: Diseno | null;
}

function elemento<T extends HTMLElement>(id: string): T {
  const nodo = document.getElementById(id);
  if (!nodo) throw new Error('Falta el elemento ' + id);
  return nodo as T;
}

const apertura = elemento<HTMLFormElement>('apertura');
const ruta = elemento<HTMLInputElement>('ruta');
const editor = elemento<HTMLFormElement>('editor');
const campos = elemento<HTMLFieldSetElement>('campos');
const accion = elemento<HTMLInputElement>('accion');
const regla = elemento<HTMLTextAreaElement>('regla');
const motivo = elemento<HTMLTextAreaElement>('motivo');
const borrador = elemento<HTMLTextAreaElement>('borrador');
const guardar = elemento<HTMLButtonElement>('guardar');
const estado = elemento('estado');
const mensaje = elemento('mensaje');
let proyecto: Proyecto | null = null;
let cambios = false;
let ocupado = false;

function rotular() {
  if (proyecto) elemento('rama').textContent = ramaVisible(proyecto.rama);
  const aprobado = proyecto?.diseno != null;
  elemento('etiqueta-regla').textContent = aprobado
    ? t('Regla aprobada', 'Approved rule') : t('Regla para aprobar', 'Rule for approval');
  guardar.textContent = aprobado ? t('Guardar', 'Save') : t('Aprobar regla y guardar', 'Approve rule and save');
  estado.textContent = cambios ? t('Cambios por guardar', 'Unsaved changes') : aprobado
    ? t('Guardado en el proyecto', 'Saved in project') : t('Diseño nuevo', 'New design');
}

const idioma = elemento<HTMLSelectElement>("idioma");
idioma.value = preferencia();
idioma.onchange = async () => {
  idioma.disabled = true;
  try {
    await elegirIdioma(idioma.value);
    rotular();
  } catch {
    idioma.value = preferencia();
    informar(t("No se pudo guardar el idioma.", "Could not save the language."), true);
  } finally {
    idioma.disabled = false;
  }
};

function informar(texto: string, error = false) {
  mensaje.textContent = texto;
  mensaje.dataset.error = String(error);
}

async function operacion(
  endpoint: string,
  datos: object,
  confirmacion: string,
) {
  if (ocupado) return;
  ocupado = true;
  campos.disabled = true;
  apertura.querySelector('button')!.disabled = true;
  informar(t('Un momento…', 'One moment…'));
  try {
    const resp = await fetch('/api/' + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Filum-Idioma': idiomaActual() },
      body: JSON.stringify(datos),
    });
    if (!resp.ok) throw new Error(await resp.text());
    const nuevo: Proyecto = await resp.json();
    proyecto = nuevo;
    ruta.value = rutaVisible(nuevo.repo);
    elemento('repo').textContent = ruta.value;
    const d = nuevo.diseno;
    accion.value = d?.accion ?? '';
    regla.value = d?.regla ?? '';
    motivo.value = d?.motivo ?? '';
    borrador.value = d?.borrador ?? '';
    regla.readOnly = d !== null;
    cambios = false;
    rotular();
    informar(confirmacion);
  } catch (err) {
    informar(
      err instanceof Error ? err.message : t('La operación no se completó.', 'Could not complete this operation.'),
      true,
    );
  } finally {
    ocupado = false;
    campos.disabled = proyecto === null;
    apertura.querySelector('button')!.disabled = false;
  }
}

apertura.addEventListener('submit', (e) => {
  e.preventDefault();
  if (
    cambios &&
    !window.confirm(t('¿Descartar la edición en pantalla al abrir el proyecto?', 'Discard the current edits and open the project?'))
  )
    return;
  void operacion('abrir', { ruta: ruta.value }, '');
});
editor.addEventListener('input', () => {
  cambios = true;
  rotular();
});
window.addEventListener('beforeunload', (e) => {
  if (cambios) e.preventDefault();
});
editor.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!proyecto) return;
  const diseno: Diseno = {
    formato: 1,
    accion: accion.value,
    regla: regla.value,
    motivo: motivo.value,
    borrador: borrador.value,
  };
  void operacion(
    'guardar',
    {
      repo: proyecto.repo,
      rama: proyecto.rama,
      anterior: proyecto.diseno,
      diseno,
    },
    t('Diseño guardado.', 'Design saved.'),
  );
});
void operacion('abrir', {}, '');
