# Mapas para probar compatibilidad

Los casos de prueba funcionan incluso en un clon sin historial anterior. `completo.json` y `actualizar.json` conservan los grafos necesarios para recorrer acciones, buscar rutas HTTP y abrir citas de versiones anteriores de Filum. `legado-v3.json` cubre la lectura de una ficha antigua en Rust.

[El preparador](../mapas-historicos.mjs) crea un documento de prueba y, cuando se necesita contrastar una cita, registra fuentes de ejemplo en un repositorio temporal. `citas.json` contiene fragmentos históricos con líneas vacías para preservar la numeración. Las huellas corresponden a esos fragmentos. Algunas palabras de la interfaz, como «taller», pertenecen a aquella versión.

Estos datos sirven para comprobar navegación y compatibilidad. Los fragmentos carecen del resto del programa. Para comprobar el comportamiento de una versión real, usa sus fuentes completas.

Con el servidor compilado y Chromium instalado, ejecuta desde la raíz del proyecto

```sh
FILUM_BIN=./target/release/filum node --test tests/mapa-lenguaje.test.mjs tests/recorrido-filum.mjs
```
