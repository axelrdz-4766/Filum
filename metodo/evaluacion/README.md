# Piloto · presentación de la regla vigente

**Pregunta.** ¿Añadir una copia explícita de la regla ya presente en el historial cambia el primer parche? El ensayo aísla la presentación del contrato. La comprensión del mapa por una persona y la eficacia conjunta de las cuatro skills requieren estudios distintos.

El [piloto de lectura de sistemas](sistemas/README.md) evalúa otra decisión. A partir del mismo repositorio compara la búsqueda normal con la consulta inicial del mapa. Incluye 24 lecturas, los dos encargos, la regla de decisión y una repetición local que detecta citas inventadas.

## Protocolo previo a las corridas

Dos tareas independientes, dos repeticiones y dos condiciones emparejadas por tarea y repetición. Cada celda parte de un repo Git nuevo con idéntico commit dentro de la tarea, una sesión efímera de Codex, el mismo fuente en el prompt, Astra 6.2 en Max, las mismas herramientas y un límite de 180 segundos. El orden se baraja con semilla 812. El historial contiene toda la información en ambos brazos. Solo uno añade la regla consolidada. El caso pequeño del editor sirve para observar si aparece trabajo accesorio.

La respuesta contiene un único archivo completo. El primer resultado se convierte en diff y se califica sin correcciones. Los casos y sus resultados esperados están fijados en [casos.json](casos.json), fuera de los checkouts entregados al agente. El cliente recibe la instrucción de trabajar con el material del prompt. Se revisa el rastro de herramientas para detectar desviaciones. El calificador ejecuta el archivo recibido en un proceso aislado con Bubblewrap.

Un intento acierta si pasan todas sus pruebas. Se informa el par como ambos, solo historial, solo explícita o ninguno. Errores técnicos y sesiones contaminadas permanecen en el total con estado inconcluso para la comparación. Se conservan diff, SHA de partida, huellas, resultados por prueba, segundos y tokens reportados por el cliente. El precio monetario requiere una tarifa observada aplicable a la corrida. Dos repeticiones permiten ver desacuerdos y efectos de techo; el piloto es descriptivo.

## Reproducción

En Linux, con Git, Python 3, Bubblewrap y un cliente Codex con acceso al modelo indicado, ejecutar desde la raíz del kit. La salida debe ser un archivo nuevo.

```sh
python3 metodo/evaluacion/piloto.py --codex codex --salida /tmp/filum-pares.jsonl
```

Las pruebas no se ejecutan como parte de la comprobación habitual del registro. La inspiración experimental y los controles proceden de [SpecPath](https://arxiv.org/html/2608.09799v1) y del [playbook de pstack](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/playbooks/eval.md).

Los resultados de las ocho corridas incluyen el primer diff de cada una y su coste observado en segundos y tokens. La validación funcional del kit tiene sus propios repositorios y recibos. [Resultados del piloto](PILOTO.md) · [Uso de las cuatro skills en sesiones limpias](USO.md)
