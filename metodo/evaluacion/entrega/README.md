# ¿Qué recibe la persona que va al cine?

La sala está llena. La taquilla confirma una reserva por error. Se corrige el mensaje y pasan dos pruebas. ¿Se puede compartir el último commit con la persona que administra el cine?

## Probarlo en el pizarrón

Si ya tienes la carpeta del ejercicio, abre **taquilla.filum** y conserva los archivos que lo acompañan. Para generarla, compila el [taller](../../../docs/development.md#abrir-pizarras) e instala Chromium con `npx playwright install chromium`. También puedes señalar tu instalación de Chrome con `FILUM_CHROMIUM`.

```sh
FILUM_BIN=./target/release/filum npm run ejemplo:entrega
```

El comando imprime la ruta de un proyecto nuevo en la carpeta temporal. Puedes elegir una carpeta de destino existente con `npm run ejemplo:entrega -- /ruta/de/destino`. Usa una carpeta fuera de tus proyectos. Cada ejecución deja una copia nueva sin remoto. Puedes borrarla al terminar.

1. Sigue la flecha **No** desde **¿Quedan lugares?**.
2. Selecciona **Avisar si se llena** y pulsa **Revisar entrega**.
3. Compara **Mi carpeta** y **Último commit**. Antes de abrir el detalle intenta explicar qué mensaje se enviaría.
4. Pulsa **Ver diferencia**. Abre los dos criterios y comprueba cuál protege el último asiento disponible.
5. Cierra la revisión. El dibujo conserva sus dos salidas.

<details>
<summary>Respuesta y límite de la prueba</summary>

En la carpeta se lee «Sala llena». En el índice y en el commit original sigue diciendo «Entrada reservada». La comprobación del último lugar libre pasa en las tres versiones. Compartir el commit original conservaría el error.

La ficha compara contenido local. No repite las pruebas ni consulta una publicación. El test independiente sí materializa cada versión y ejecuta los dos casos. Tampoco mide si alguien entiende la explicación.

</details>

## Qué se ejercita

[El generador](cine.mjs) crea un repositorio temporal y usa la aplicación con un navegador de prueba. Un cliente MCP presenta una petición fija. La automatización aprueba el acuerdo de ejemplo, declara los procedimientos locales y entrega un parche conocido. Filum aplica el parche y ejecuta ambos procedimientos. El cliente guarda la pizarra y exporta la evidencia. Abre una copia nueva sin la carpeta privada del primer intento. No se llama a un modelo, no se concede aceptación humana y no hace falta una cuenta.

[El control de taquilla](../../../tests/taquilla.test.mjs) contrasta los bytes de las tres versiones fuera de Filum, exige un caso por procedimiento y comprueba la recuperación en el navegador y en MCP. Después guarda el programa corregido en un commit del repositorio desechable. Repite las dos pruebas y añade una nota. El cambio de la nota debe distinguirse de un fallo de la reserva.

## Siete controles de regresión

La matriz se puede repetir con el mismo servidor compilado y Chrome o Chromium.

```sh
FILUM_BIN=./target/release/filum npm run test:entrega
```

| Situación | Qué exige la prueba | Comprobación |
|---|---|---|
| Todo coincide | Identificar el commit probado por comparación de contenido y conservar la aceptación pendiente | [Taquilla](../../../tests/taquilla.test.mjs) |
| Cambio sin preparar | Señalar qué se quedó en la carpeta y mostrar la línea de la versión elegida | [Taquilla](../../../tests/taquilla.test.mjs) y [fragmento](../../../tests/fragmento-entrega.test.mjs) |
| Omisión o cero casos | Un proceso exitoso con un informe vacío o incompleto deja el criterio pendiente | [Ejecución](../../../tests/ejecucion.test.mjs) y [panel](../../../tests/revisar-entrega.test.mjs) |
| Cambio ajeno | Distinguir diferencia global y comportamiento de la reserva | [Taquilla](../../../tests/taquilla.test.mjs) y [saludo](../../../tests/entrega.test.mjs) |
| Registro alterado o ausente | Conservar el resultado original y señalar qué evidencia ya no lo respalda | [Saludo](../../../tests/entrega.test.mjs) y [panel](../../../tests/revisar-entrega.test.mjs) |
| Nueva revisión o entrada distinta | Mantener la historia y separar las comprobaciones afectadas | [Acuerdo](../../../tests/rastro-entrega.test.mjs) y [entradas](../../../tests/entradas-entrega.test.mjs) |
| Intentos opuestos | Recuperar el otro resultado, distinguir fechas conocidas y evitar transferir la aceptación | [Historial](../../../tests/rastro-entrega.test.mjs) y [panel](../../../tests/revisar-entrega.test.mjs) |

Se exige que todos los controles pasen. Un aviso injustificado en el caso íntegro también es un fallo. Son escenarios de desarrollo conocidos. Estudiar si la ficha mejora las decisiones de personas o agentes requiere lectores y casos nuevos. [Qué afirma cada comprobación](../../verificacion-local.md).
