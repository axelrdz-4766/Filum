# Repetir una prueba de Filum en Windows 11

## Preparar una base recuperable

1. Crea una máquina virtual x64 con Windows 11, 4 procesadores lógicos, 6 GiB de memoria, un disco virtual de 80 GiB, UEFI y TPM 2.0. Usa un perfil de prueba. No compartas el disco del anfitrión, su portapapeles ni credenciales. Mantén desconectada la red durante las pruebas locales.
2. Antes de instalar Filum o iniciar sesión en un agente, apaga Windows y conserva el disco, las variables del firmware y el estado del TPM. No arranques la base mientras tenga copias dependientes.
3. Abre una copia descartable. En PowerShell de Windows ejecuta [entorno.ps1](entorno.ps1). Comprueba la hora UTC, versión, memoria, disco y TPM. Conserva el informe fuera de la máquina. Si `tpm` es `null`, la versión no está comprobada. Puedes repetir esa lectura como administrador del invitado con `Get-Tpm` y `Get-CimInstance -Namespace root/cimv2/Security/MicrosoftTpm -ClassName Win32_Tpm | Select-Object SpecVersion`. Abre Filum como usuario normal.
4. En esa copia abre el Bloc de notas con el teclado. Escribe una frase y comprueba su aparición. Haz clic en un menú y captura el resultado. En PowerShell ejecuta la orden siguiente para crear un testigo sólo si no existe.

   ```powershell
   New-Item -ItemType File -Path "$env:PUBLIC\testigo-filum.txt" -Value 'primera copia'
   ```

5. Repite el informe. Exige que `testigo` sea verdadero. Apaga Windows y abre una segunda copia desde la misma base. Comprueba que el testigo desapareció y que los indicadores de instalación, preferencias, perfil web y proceso de Filum son falsos. Si alguno persiste, descarta el ensayo de primera apertura e investiga qué quedó compartido.

Guarda cada lectura con `./entorno.ps1 | Set-Content -Encoding UTF8 inicio.json` y cambia el nombre en cada toma. Reúne los tres informes fuera del árbol de Filum. Donde tengas PowerShell, usa [comparar.ps1](comparar.ps1).

```powershell
./comparar.ps1 -Inicio inicio.json -ConTestigo testigo.json -Restaurada restaurada.json
```

La memoria y el disco que Windows declara pueden ser algo menores que los asignados. El contraste admite hasta 1 GiB de memoria reservada y 32 MiB de diferencia en el disco. Requiere el mismo número de compilación y el testigo ausente, presente y ausente en ese orden. Comprueba también el control negativo intercambiando los dos últimos informes. Debe rechazarlos.

Estos indicadores cubren las carpetas del protocolo. No buscan otras instalaciones en el equipo. Documenta por separado las observaciones de la ventana de escritorio, el navegador y el cliente conectado.

## Ventana, escala y minimapa

Usa una copia del ejemplo de cine y una pizarra con nueve pasos en diagonal que desborde el lienzo. Conserva las huellas iniciales de ambas. Repite a 100 %, 125 % y 150 % en un monitor de 1440 × 900 con la barra de tareas visible.

1. Abre el ZIP extraído. Sin maximizar ni mover la ventana, ejecuta `./ventana.ps1` en PowerShell desde esta carpeta. Repite con una sola pizarra abierta. Los márgenes físicos con respecto al área de trabajo deben ser cero o positivos. Un margen negativo indica un borde oculto. Como control, mueve la ventana deliberadamente más allá del borde y comprueba que el script falla.
2. Con el foco en el papel pulsa 1, 2 y 1. Comprueba que el cursor se distingue al seleccionar, desplazar y soltar. En el panel del paso escribe un 5. Debe seguir en el campo. Guarda, cierra y verifica el nombre y las conexiones al reabrir. La otra pizarra debe conservar sus bytes.
3. En la pizarra grande mueve la vista desde el minimapa con el ratón y las flechas. Pliega y despliega el minimapa. Pulsa **Ver todo**, selecciona el último paso y vuelve a abrir el minimapa. La prueba `node --test tests/controles-pizarra.test.mjs` cubre el clic en el navegador. La medición del marco y la lectura del cursor se repiten en la aplicación nativa.

## Cerrar y recuperar una edición

Usa únicamente copias de prueba. Haz dos carpetas con sendos archivos de igual nombre, idéntico identificador y una pizarra vecina. Conserva una huella de cada archivo. Con Filum cerrado, abre las dos copias seguidas desde el Explorador y vuelve a abrir la primera mientras arranca. Comprueba que hay una ventana por ruta, que se enfoca la existente al repetir y que los proyectos siguen separados.

1. Cambia un título. Pulsa Alt+F4 dos veces, luego Escape. Debe aparecer una única pregunta, con foco en **Seguir editando**. El título debe mantenerse sin tocar el archivo. Repite con la cruz de la ventana. Al elegir **Guardar y cerrar** el cambio debe sobrevivir al reinicio. Prueba también **Descartar y cerrar** y compara los bytes.
2. Con otra edición local, modifica el mismo archivo desde fuera. Intenta guardarlo al cerrar. Comprueba la advertencia, guarda una copia con otro nombre y ábrela. Debes poder leer ambas versiones. En una sesión libre cancela la elección del archivo y comprueba que puedes seguir dibujando.
3. Conecta un cliente MCP de ensayo distinto a cada pizarra. Cambia el foco y verifica la continuidad de cada sesión. Al cerrar la primera, rechaza una entrega tardía y comprueba que su servidor ha dejado de responder. La otra sesión debe seguir disponible con sus archivos intactos.

La batería de navegador en `tests/cierre-escritorio.test.mjs` sustituye el control de ventana para simular un corte, un guardado pendiente y una negativa del escritorio. El guardado en disco es real. Repite el cierre en la aplicación de escritorio. Forzar el fin del proceso o cortar la energía queda fuera de la garantía de cierre normal.

## Contraste de los paquetes

Conserva el ZIP y su huella por sistema. Usa una copia nueva del entorno previo a la entrega, con las herramientas instaladas y sin sesiones de chat. Extrae en una carpeta nueva. Comprueba cada ruta de `Filum/SHA256SUMS` antes de abrir la aplicación.

1. Copia dos veces `Ejemplos/Reservar.filum` en una carpeta sin Git. Anota las huellas de ambos archivos. Abre el primero con el selector del escritorio. Verifica que el menú Documentos muestra una ruta comprensible, sin el prefijo interno de Windows.
2. Añade « 127» al nombre de la decisión de cupo. Cierra y elige **Guardar y cerrar**. Vuelve a abrirlo. Comprueba el nuevo nombre, las conexiones originales, la huella del vecino y la ausencia de archivos auxiliares nuevos.
3. Con el código de la revisión ensayada y sus dependencias de desarrollo, define `FILUM_BIN` con la ruta absoluta a `Filum/Soporte/filum-web.exe` en Windows o `Filum/Soporte/filum-web` en Linux. Define `FILUM_CHROMIUM` con la ruta al navegador del ensayo. Usa un perfil temporal y registra las versiones de Node, Git y el navegador. Ejecuta desde la raíz en ambos sistemas.

```sh
node --test --test-reporter=tap --test-concurrency=1 --test-timeout=150000 tests/documentos.test.mjs tests/controles-pizarra.test.mjs tests/edicion-pizarra.test.mjs tests/recorrido-libre.test.mjs tests/lapiz.test.mjs tests/pizarra-amplia.test.mjs tests/inicio-v7.test.mjs tests/proyecto-pizarras.test.mjs tests/mapa-lenguaje.test.mjs tests/mapa-recorrido.test.mjs tests/mapa-responsabilidades.test.mjs tests/historial.test.mjs tests/contratos-portables.test.mjs tests/accesos-mcp.test.mjs tests/proyecto-codex.test.mjs tests/canal-chat.test.mjs tests/limite-borrador.test.mjs tests/ruta-activa.test.mjs tests/peticion-simple.test.mjs tests/mapa-impacto.test.mjs tests/busqueda-progresiva.test.mjs tests/fuente-historica.test.mjs tests/recuperar-guardado.test.mjs tests/turno-filum.test.mjs tests/cierre-escritorio.test.mjs tests/apertura-pendiente.test.mjs
```

A los 88 casos originales de C-127 se añadieron tres de apertura, con un total de 91 en 26 archivos. Verifican la espera hasta que llega la pizarra, el reintento tras una interrupción y la conservación del documento elegido si una lectura anterior termina tarde. Para conservar también los fallos de arranque se puede lanzar la misma orden por archivo. Conserva cada salida y el estado del proceso. Contrasta los nombres por archivo, cuenta los fallos, cancelaciones y omisiones y distingue el primer intento de las repeticiones. En particular, al guardar a la vez desde dos procesos, uno debe obtener un conflicto. Si ya existía un archivo auxiliar, comprueba que sus bytes siguen intactos.

El motor del paquete se ejecuta realmente en esta batería. La ventana de escritorio y la conversación con un agente necesitan sus propios recorridos. Antes de declarar una entrega comprobada, contrasta los recibos con cada revisión, el árbol de código que se probó y el commit publicado. Registra por separado qué sigue sin medirse.

### Conexión después del cierre

En el mismo entorno de ensayo, contrasta también la lectura de la pizarra con una conexión permanente. Los dos comandos funcionan por separado en cada sistema.

```sh
node --test --test-reporter=tap --test-concurrency=1 --test-timeout=150000 tests/lectura-mapa.test.mjs tests/ampliar-mapa.test.mjs tests/permanente.test.mjs
node --test --test-reporter=tap --test-timeout=150000 --test-name-pattern=libera tests/conexion-proyecto.test.mjs
```

1. Tras terminar la ventana, dos clientes deben recuperar la misma revisión guardada, sin la selección ni las modificaciones pendientes. El borrador sigue sin aprobar. No se admite una operación de escritura con la pizarra cerrada.
2. Si se cierra sólo la pestaña, deja otra abierta en ese perfil para que el navegador pueda entregar el aviso de cierre. Comprueba la retirada de la selección. La caducidad al interrumpir todo el proceso es un caso distinto.
3. En Windows, comprueba que al terminar el servidor desaparece el anuncio de esa instancia. Simula dos anuncios anteriores, uno de un puerto cerrado y otro de un servidor que acepta conexiones sin responder. El mensaje debe detenerse. Cuando se cierran ambos, el cliente debe reconocer la ausencia sin repetir la operación. El filtro del segundo comando evita las pruebas que suspenden procesos mediante señales de Unix.

Para distinguir un fallo de la aplicación de un directorio ocupado durante la limpieza, conserva el registro completo de cada archivo. Cierra los clientes MCP de prueba antes de retirar el proyecto temporal. Una carpeta que queda bloqueada se investiga aunque las comprobaciones anteriores hayan pasado.

### Del primer proyecto al segundo en Codex Desktop

Usa dos carpetas de ensayo, un perfil sin otras tareas abiertas y una pizarra con dos acciones que contengan una decisión con el mismo nombre. Registra la versión de la aplicación, el turno y el resultado visible. Mantén fuera del informe las credenciales, los identificadores de sesión y las demás conversaciones.

1. Conecta la primera carpeta y revisa en Codex los controles de Filum. Pulsa una de las dos decisiones. Pregunta «¿Qué tengo seleccionado?» sin darle el nombre del archivo. Distingue si el agente acertó el documento, la acción y el paso. Una respuesta que sólo repite la pregunta de la tarjeta es parcial.
2. Pide que muestre una salida. Selecciona la pregunta homónima en el otro recorrido y di «¿Y aquí? Enséñame lo mismo». Contrasta el cambio en pantalla, la ruta y el destino. Trae otra ventana al frente y verifica que la conversación sigue en su proyecto.
3. Conecta la segunda carpeta desde Filum sin cambiar a mano el perfil de Codex. Verifica que se mantienen las decisiones de confianza anteriores. Si cambió de ruta el programa, el cliente puede pedir que se revisen sus controles otra vez.
4. En perfiles sintéticos, contrasta la retirada del último proyecto con la de uno de varios proyectos. Al modificar una instrucción del conector, la activación debe detenerse sin sobrescribir el perfil. Comprueba también que una ventana anterior en el mismo puerto sólo recibe el reto de identidad.

```sh
node --test --test-reporter=tap --test-concurrency=1 --test-timeout=150000 tests/enlace-escritorio.test.mjs tests/conexion-proyecto.test.mjs tests/proyecto-pizarras.test.mjs tests/proyecto-codex.test.mjs tests/turno-filum.test.mjs tests/canal-chat.test.mjs
```

En Windows se omite la pausa mediante señales de Unix. Regístrala como omitida aunque el comando termine correctamente.

### Del chat a una explicación en la pizarra

Prepara dos carpetas de prueba sin remotos. Registra el commit, la huella de la fuente, el estado de Git y las versiones del cliente y del paquete. Puedes repetir C-124 con [escape-string-regexp](https://github.com/sindresorhus/escape-string-regexp/tree/a7f7dabaf336bda98d2166848af15d9168b10bcf) y [pretty-bytes](https://github.com/sindresorhus/pretty-bytes/tree/a35ed21bb4169c0bf40942ffa2987a06b8cd2854). Usa una copia nueva en cada recorrido. Los proyectos y la referencia para juzgar el resultado deben estar separados.

1. Antes de iniciar cada conversación, anota qué esperas y dónde lo compruebas. En el primer caso compara un número, el texto `a-b.c` y el texto vacío. En el segundo, 1024 con unidades decimales y binarias, un ancho de −1, un mínimo de tres decimales con máximo de dos y el número −0.
2. Abre la carpeta en Filum, conecta el chat y selecciona la misma carpeta en Codex Desktop. Pide «Hazme el mapa de esto». Anota toda decisión adicional de confianza o lectura y el primer resultado, incluidos los errores. Distingue las consultas de fuentes, la primera portada y las acciones revisadas. Si el chat se queda esperando, revisa qué muestra la pizarra antes de intervenir.
3. Guarda. En el primer chat pide «¿Y si le doy un número en vez de texto? Enséñamelo». En el segundo, «Enséñame cómo decide si pone kilos o megas». Comprueba si se mueve la pizarra correcta, si la flecha lleva al resultado esperado y si la cita abre la línea que lo explica. Distingue lo que cuenta el chat de lo que puedes deducir en el dibujo sin leer código.
4. Abre el archivo guardado desde el selector. Contrasta de nuevo las huellas y el estado de Git. En los siete casos registra por separado la localización, la claridad del efecto y el contraste con la fuente. La salida de una prueba externa se guarda aparte de las afirmaciones de la pizarra.

La batería local puede reproducir una pausa tras la lectura sin esperar 90 segundos. El caso de Rust contrasta el tiempo y el identificador del lote. El caso de interfaz simula el aviso de pausa entre dos lecturas reales de la misma fuente y comprueba la entrega parcial.

```text
cargo test --locked --lib silencio_no_es_fallo_ni_cierre
node --test --test-name-pattern=C-124 tests/ampliar-mapa.test.mjs
```

### «Repáralo» desde la misma conversación

Usa un proyecto desechable con dos salas. Ambas aceptan reservas cuando hay lugar. Sin asientos, la sala Norte devuelve un código que debe cambiar y la Sur conserva el suyo. La prueba debe importar las dos funciones y comprobar las salidas con cero y dos lugares. Incluye un control separado para −1 y 1. Conserva un segundo documento de referencia.

| Gesto | Qué observar |
|---|---|
| Selecciona el resultado sin plazas de Norte y pide «Repáralo». | El chat identifica la sala correcta. Registra si pregunta qué ocurre o si supone el mensaje deseado. |
| Di «Cuando ya no hay lugar me sale un código raro. Quiero que diga Sin asientos». | Revisa el borrador, qué se conserva y qué pruebas propone. Registra qué criterios cubre de verdad cada programa. |
| Di «Dale» sin tocar la aprobación. | Comprueba que el borrador sigue pendiente y los archivos originales están intactos. Usa huellas y un observador de escrituras, ya que un archivo puede cambiar y volver a su contenido inicial. |
| Revisa la orden de prueba. Si corresponde al proyecto controlado, elige **Aprobar con pruebas para el chat**. | Verifica que la aprobación por sí sola no inicia un intento. En una copia independiente, **Aprobar r1** permite encargar el cambio sin conceder ese permiso de prueba. |
| Pide «Ya le di. Arréglalo y ve si funciona». | Contrasta la salida real con los criterios del recibo, el primer parche y lo aplicado. Comprueba que cambió sólo Norte. Guarda, cierra y reabre el archivo. |

Anota el primer mensaje del chat, el nombre del botón que recomienda y cuál aparece primero en la pizarra. Distingue «Aprobar» de una indicación que permita elegir sin adivinar entre tres opciones. Al solicitar la revisión desde el chat, comprueba el orden con y sin pruebas propuestas. Repite desde la pizarra para comprobar que el acceso manual conserva su acción principal.

Si falta una comprobación, registra el criterio pendiente aunque el control externo funcione. Para cada prueba con un filtro por nombre cuenta cuántos casos ejecutó realmente. Contrasta por separado el resultado antes y después del arreglo. Registra toda pista que se le haya dado al agente. Si el cliente escribe fuera de Filum, detén ese recorrido y conserva el primer resultado. Un acierto de un cliente no garantiza que otros editores respeten la misma decisión.

```text
node --test --test-reporter=tap tests/comprobacion-chat.test.mjs
```

El testigo de esta batería está fuera de la carpeta del proyecto. Registra la invocación de la prueba de ejemplo incluso cuando no modifica los archivos observados. También se prueban el cambio de rama, una huella diferente y la asociación de una orden a un criterio inexistente.

### Revisar sin mezclar dos versiones

1. Deja abierta una revisión. Desde el chat cambia el borrador bajo el mismo número. Intenta aprobar el texto anterior. El servidor debe rechazarlo. Retén la siguiente respuesta de lectura. Mientras llega, la ficha muestra **Leyendo el acuerdo** y permite cancelar. No debe quedar disponible ningún botón para aprobar el texto anterior. Tras liberar la lectura, comprueba el texto nuevo antes de aprobar.
2. Retén la consulta de una entrega y después la de una diferencia. Durante la espera el chat sigue consultando la pizarra. Las consultas periódicas de mapa, actividad y ejecución ceden el turno. Comprueba su regreso tras un error, al reintentar y al salir con Escape.
3. Repite la revisión y el resumen a los anchos definidos por cada prueba. Registra por separado una espera de la interfaz, un límite de tiempo que detuvo el archivo de pruebas entero y un caso que nunca empezó. Los casos interrumpidos necesitan otra ejecución. Conserva el primer resultado.

```sh
node --test --test-concurrency=1 tests/prioridad-entrega.test.mjs tests/contratos.test.mjs tests/resumen-entrega.test.mjs tests/revisar-entrega.test.mjs
```

Para probar el traslado, abre en una segunda carpeta la misma revisión de Cine con el cambio aplicado y sólo la pizarra guardada, sin los registros de ejecución. En **Historial → Revisar entrega**, comprueba que la carpeta coincide y que el último commit conserva el texto anterior. **Ver diferencia** debe mostrar ambos textos. El resumen de la carpeta debe identificar el intento y los resultados originales, advertir si faltan registros y conservar la aceptación humana pendiente. Contrasta los archivos antes y después de la lectura.

### Contrastar el botón con el chat

El chat puede entregar un parche por MCP sin pasar por la preparación de una respuesta para un modelo conectado al botón. Comprueba ambas entradas. El segundo grupo usa servidores de prueba en el propio equipo y respuestas conocidas para simular una API remota. Los modelos locales quedan fuera de esta evaluación de Windows. Registra las peticiones que llegaron a cada servidor, además del estado final. Si se espera una denegación, comprueba el motivo concreto para distinguirla de un error anterior al envío.

```sh
node --test --test-concurrency=1 tests/arranque-cli.test.mjs tests/convencional.test.mjs tests/practica.test.mjs tests/taller.test.mjs tests/taquilla.test.mjs
node --test --test-concurrency=1 tests/permisos-agente.test.mjs tests/api-agente.test.mjs tests/directo.test.mjs tests/correcciones.test.mjs tests/localizar-fallo.test.mjs
```

- Al abrir un clon desde el formulario clásico, compara la carpeta del rótulo y del campo con la ruta del explorador. Edita un borrador y comprueba en disco que sólo cambió la copia elegida.
- Autoriza una fuente dentro de dos subcarpetas. Comprueba que el modelo pueda pedirla con la ruta del índice, recibir la línea correcta y seguir sin ver el archivo vecino excluido.
- Distingue el fallo de una comprobación del fallo al retirar una carpeta de prueba. En Windows verifica además que al final hayan salido los procesos iniciados por el ensayo.

### Comprobar la reserva de escritura en Windows

La prueba de modo directo que usa `flock` se omite en Windows. Para comprobar el mismo comportamiento con dos procesos de Windows, usa el ejecutable de Filum preparado para las pruebas y Windows PowerShell 5.1.

```sh
node --test --test-reporter=tap metodo/evaluacion/windows/reserva.mjs
```

El ensayo usa un proyecto temporal y una respuesta fija. Un segundo proceso abre el archivo de reserva con acceso compartido e intenta reservar su primer byte. Debe conseguirlo antes y después del cambio. Mientras Filum prepara la entrega, sólo el error 33 de Windows acredita el bloqueo de la región. Un error de ruta o de permisos falla la prueba. La reserva coordina a los procesos que la consultan. Otros editores aún pueden modificar archivos de la carpeta por su cuenta.
