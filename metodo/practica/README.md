# ¿Enviarías un pedido a una dirección de tres espacios?

Esta práctica tiene un fallo real. La persona llenó la dirección con tres espacios y el programa manda preparar el paquete. Tu tarea es hacer que vuelva a pedir los datos y conservar el resto del proceso.

## Preparar una copia

En Filum Desktop, despliega **Practicar un cambio con código** y pulsa **Elegir carpeta y crear la práctica**. Elige una carpeta fuera de tus proyectos, por ejemplo Documentos. Filum crea dentro un directorio nuevo `filum-pedido-…`, con su propio repositorio local en `main` y sin remoto. Puedes cancelar antes de elegir. Guarda la práctica si quieres continuar otro día.

También puedes usar el [servidor compilado](../../docs/development.md#abrir-pizarras) desde una terminal.

```sh
./target/release/filum --practica "$HOME"
```

Abre el enlace que imprime Filum. Por defecto escoge un puerto libre. La segunda línea indica la carpeta de esta práctica. Cada invocación crea una nueva. Para continuar abre la carpeta existente como proyecto normal.

**Probar un ejemplo** abre un dibujo sin crear este proyecto. La práctica usa Git y Node. Preparar y ejecutar con el agente requiere el ejecutable local de Codex configurado con tu cuenta y consume uso de esa cuenta.

## Decidir antes de mirar el programa

1. En **¿Está completo?** elige la salida que tomarías con tres espacios en la dirección. Si pides los datos puedes corregir el pedido, volver a la misma pregunta y elegir otra salida.
2. Desde el final pulsa **Probar otra salida**. Si visitaste el rombo dos veces, elige en cuál de las dos quieres volver a decidir. Observa qué paso se añadió y dónde vuelven a encontrarse ambos caminos.
3. Vuelve al rombo y pulsa **Proponer cambio aquí**. Pulsa **Usar el borrador del paso** o escribe tu propia intención. Por ejemplo, «Pide los datos si la dirección solo tiene espacios. Sigue preparando el paquete si hay una dirección. Conserva lo que pasa cuando falta».
4. Pulsa **Preparar cambio** y revisa qué se quiere cambiar, qué debe seguir funcionando y qué comando comprobará el resultado. Puedes cancelar sin modificar el programa. Para esta práctica basta con `node --test pedidos.test.mjs`, con o sin el formato de informe TAP.
5. Si la revisión coincide con tu decisión, apruébala y ejecútala. Revisa en el recibo la versión, el cambio y el resultado de las pruebas. **Guardar** conserva el dibujo y su historial en `pedido.filum`.

Filum ensaya el recorrido que tú eliges mientras dibujas. La ejecución y las pruebas muestran lo que hace el programa. Al aprobar un comando se ejecutará en la carpeta del proyecto. Revisa siempre esa carpeta y el procedimiento.

## Comprobarlo por fuera

Desde la carpeta nueva puedes ejecutar este comando antes y después de la modificación.

```sh
node --test --test-reporter=tap pedidos.test.mjs
git diff
```

| Situación | Programa inicial | Comportamiento que buscamos |
|---|---|---|
| Dirección de espacios | Prepara el paquete | Pide los datos |
| Avenida 7 | Prepara el paquete | Prepara el paquete |
| Dirección ausente | Pide los datos | Pide los datos |

La base debe mostrar dos pruebas aprobadas y una fallida. Al terminar, espera tres aprobadas, cero omitidas y el mismo archivo de pruebas. Si el agente propone otra solución, comprueba el comportamiento antes de juzgarla. Con la pizarra abierta en otro momento puedes contrastar el recibo desde **Historial**.

El [programa](programa.mjs.txt) y las [pruebas](pruebas.mjs.txt) de la práctica se copian en el repositorio nuevo como `pedidos.mjs` y `pedidos.test.mjs`. El primero contiene deliberadamente el fallo. El segundo forma parte de la comprobación y debe permanecer intacto. No se crea ningún remoto ni se envían los cambios a GitHub.
