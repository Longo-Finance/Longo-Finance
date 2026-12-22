#!/bin/bash
# Instala Nasini automático en la Mac. Correr una sola vez:  bash instalar.sh
set -e
AQUI="$(cd "$(dirname "$0")" && pwd)"
BASE="$HOME/Library/Application Support/nasini-auto"
mkdir -p "$BASE/trabajo"

echo "1/3 Preparando Python y el navegador del programa…"
python3 -m venv "$BASE/venv"
"$BASE/venv/bin/pip" install --quiet --upgrade pip playwright pypdf openpyxl
"$BASE/venv/bin/python" -m playwright install chromium
cp "$AQUI/nasini.py" "$BASE/nasini.py"
cp "$AQUI/posiciones.py" "$BASE/posiciones.py"
cp "$AQUI/carga.py" "$BASE/carga.py"
# Informe trimestral y anual: lo arma la misma corrida, después de bajar los datos de Nasini.
mkdir -p "$BASE/informes"
for f in periodo.py generar.py conciliar.py estilo.css; do cp "$AQUI/../informes/$f" "$BASE/informes/$f"; done
cp "$AQUI"/../informes/perspectivas_*.json "$BASE/informes/" 2>/dev/null || true
echo "Para que la Mac se despierte sola de lunes a viernes 18:35 (te va a pedir la clave de la Mac):"
sudo pmset repeat wakeorpoweron MTWRF 18:35:00 || echo "  (no se pudo programar el encendido; el resto funciona igual)"

echo "2/3 Programando la corrida diaria (lunes a viernes 18:45, de respaldo: solo si el robot de GitHub no dejó el archivo del día)…"
PLIST="$HOME/Library/LaunchAgents/com.longo.nasini.plist"
mkdir -p "$HOME/Library/LaunchAgents"
sed -e "s#__PY__#$BASE/venv/bin/python#" -e "s#__SCRIPT__#$BASE/nasini.py#" \
    -e "s#__LOG__#$BASE/registro.log#" "$AQUI/com.longo.nasini.plist" > "$PLIST"
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"

if security find-generic-password -s nasini-auto >/dev/null 2>&1; then
  echo "3/3 La clave de Nasini ya está en el Llavero (para cambiarla: nasini.py clave)."
else
  echo "3/3 Guardando tu clave de Nasini en el Llavero…"
  "$BASE/venv/bin/python" "$BASE/nasini.py" clave
fi

DRIVE_OK=""
for d in "$HOME/Library/CloudStorage"/GoogleDrive-*/"Mi unidad" "$HOME/Library/CloudStorage"/GoogleDrive-*/"My Drive"; do
  [ -d "$d" ] && DRIVE_OK="$d"
done
if [ -n "$DRIVE_OK" ]; then
  echo "Google Drive para escritorio: OK (el archivo diario va a la carpeta 'Nasini automático';"
  echo "  si no existe, se crea dentro de 'Longo Finance - Equipo')."
else
  echo "ATENCIÓN: no encontré Google Drive para escritorio. Instalalo e iniciá sesión con la cuenta dueña de la planilla."
fi

if [ -d "$HOME/Documents/Nasini" ]; then
  echo "La carpeta Documentos/Nasini ya no se usa (los archivos de trabajo quedan en $BASE/trabajo)."
  echo "  Después de la primera corrida podés borrarla: así deja de aparecer en Drive, en 'Computadoras'."
fi

echo
echo "Instalado. Probalo con:"
echo "  \"$BASE/venv/bin/python\" \"$BASE/nasini.py\" probar"
