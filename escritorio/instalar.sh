#!/bin/sh
# Instala Filum para quien ejecuta este script. El escritorio resuelve el icono por nombre.
set -eu
cd "$(dirname "$0")/.."
if [ -z "${FILUM_DESKTOP_BIN:-}" ]; then
  npm ci
  npm run build
  cargo build --release --locked --manifest-path escritorio/Cargo.toml
  FILUM_DESKTOP_BIN="${CARGO_TARGET_DIR:-escritorio/target}/release/filum-desktop"
fi
bin="${XDG_BIN_HOME:-$HOME/.local/bin}"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
install -d "$bin" "$data/applications" "$data/icons/hicolor/128x128/apps" "$data/mime/packages"
install -m 755 "$FILUM_DESKTOP_BIN" "$bin/filum"
install -m 644 escritorio/icons/icon.png "$data/icons/hicolor/128x128/apps/dev.filum.taller.png"
install -m 644 escritorio/filum.xml "$data/mime/packages/dev.filum.taller.xml"
# Las rutas se escapan en dos capas según la especificación Desktop Entry.
python3 - "$bin/filum" "$data/applications/dev.filum.taller.desktop" <<'PY'
import pathlib, sys
ruta=sys.argv[1].replace('%','%%')
for c in ('\\','"','`','$'):
    ruta=ruta.replace(c,'\\'+c)
ruta=ruta.replace('\\','\\\\')
pathlib.Path(sys.argv[2]).write_text('[Desktop Entry]\nType=Application\nName=Filum\nComment=Pizarras para diseñar software\nExec="'+ruta+'" %f\nIcon=dev.filum.taller\nTerminal=false\nCategories=Development;\nMimeType=application/x-filum;\n')
PY
if command -v update-mime-database >/dev/null; then update-mime-database "$data/mime"; fi
if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications"; fi
echo "Filum instalado en $bin/filum"
