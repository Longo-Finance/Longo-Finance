# Nasini automático (Mac)

Entra solo a Nasini todos los días hábiles a las 19:00 (después del cierre), en **modo solo lectura**, y deja los datos en
`Documentos/Nasini`. La contraseña queda en el **Llavero** de la Mac (nunca en un archivo).

## Instalar (una sola vez)
1. Bajá esta carpeta `nasini-auto` a la Mac (por ejemplo a `Descargas`).
2. Abrí la Terminal y corré (arrastrá la carpeta a la Terminal para no tipear la ruta):
   ```bash
   bash ~/Downloads/nasini-auto/instalar.sh
   ```
   Te pide el usuario de Nasini y después la contraseña dos veces (no se ve mientras escribís).
3. Probá que se loguea solo:
   ```bash
   "$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" probar
   ```

## Qué hace solo
- **Lunes a viernes 19:00 (`diario`)**: para cada cuenta baja el "Resumen de cuentas → Movimientos detallado"
  desde la última corrida (PDF + texto) en `Nasini/movimientos/AAAA-MM/`. Así ningún movimiento se pierde.
- **Primeros días de cada mes**: además baja los datos del informe del mes anterior (`mensual`):
  Rentabilidad Dietz (sin "Actualizar cotizaciones") y movimientos del mes (las posiciones salen de IOL/Rava),
  en `Nasini/mensual/AAAA-MM/datos.json`.
- Si la Mac tiene **Google Drive para escritorio**, la carpeta `Nasini` queda en *Mi unidad* (llega sola a Drive);
  si no, en `Documentos/Nasini`.
- Si algo falla guarda una captura en `Nasini/errores/` y te avisa con una notificación.

## Correr a mano
```bash
"$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" mensual --mes 2026-11 --ver
```
(`--ver` muestra la ventana mientras trabaja.)

## Grabación (diagnóstico)
`… nasini.py explorar` abre Nasini logueado y graba lo que la página pide al servidor mientras navegás a mano.
## Avisos
- Cuentas: lista `CUENTAS` al principio de `nasini.py`.
- Si Nasini rechaza la clave o pide un código, **no reintenta** (para no bloquear la cuenta) y te avisa con una notificación.
- La Mac tiene que estar prendida; si estaba dormida a las 19:00, corre apenas se despierta.
- Registro de cada corrida: `Documentos/Nasini/registro.log`.
- Cambiar la clave: `… nasini.py clave`. Desinstalar: `launchctl unload ~/Library/LaunchAgents/com.longo.nasini.plist`.
