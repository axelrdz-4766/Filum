# Extractores de Floorplan

Filum incluye estos módulos de Floorplan 0.11.0, revisión `94f81b463b7617e06d873ac71323ce71644c8399`, bajo su licencia MIT. El único ajuste en `vendor/` permite que el resolvedor reciba la configuración que Filum ya leyó. [Código de origen](https://github.com/haydenschmitty/floorplan/tree/94f81b463b7617e06d873ac71323ce71644c8399/skills/floorplan/scripts/lib) · [Licencia MIT](vendor/LICENSE)

Rust obtiene la rama, el commit y los archivos visibles en Git. El adaptador embebido se ejecuta con Node y recibe solo las rutas candidatas. Calcula huellas SHA-256 sobre la copia de trabajo y agrega los registros de Axum y las llamadas de los clientes TypeScript de Filum. Un enlace HTTP requiere una ruta relativa que coincide por método y dirección con un registro del servidor. Las relaciones son observaciones estáticas.

El inventario señala los archivos de más de 2 MiB y conserva su huella. Lee `floorplan/graph.json` como pista opcional hasta 4 MiB y coteja sus referencias con el inventario actual. Los módulos vendorizados no requieren una instalación separada de Floorplan.
