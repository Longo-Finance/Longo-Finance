# Nasini automático (Mac)

Entra solo a Nasini de lunes a viernes a las 19:00 (después del cierre), en **modo solo lectura**, baja la posición y los
movimientos de cada cuenta y deja **un archivo por día** en Google Drive para que la planilla "Carteras en vivo" se actualice
sola. Ya no hace falta cargar movimientos a mano. La contraseña queda en el **Llavero** de la Mac (nunca en un archivo).

## Instalar (una sola vez)
1. Tener **Google Drive para escritorio** abierto en la Mac, con la misma cuenta de Google que es dueña de la planilla.
2. Bajar esta carpeta `nasini-auto` a la Mac (por ejemplo a `Descargas`).
3. Abrir la Terminal y correr (arrastrá la carpeta a la Terminal para no tipear la ruta):
   ```bash
   bash ~/Downloads/nasini-auto/instalar.sh
   ```
   Te pide el usuario de Nasini y después la contraseña dos veces (no se ve mientras escribís).
4. Probar una corrida completa, mirando la ventana:
   ```bash
   "$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" diario --ver
   ```
   Al terminar aparece una notificación ("Nasini: 6/6 cuentas para la planilla…") y el archivo del día en
   **Mi unidad → Nasini automático**.

Si se actualiza el programa (versión nueva de esta carpeta), volver a correr `instalar.sh`: no pide la clave de nuevo.

## Qué hace solo (lunes a viernes 19:00, `diario`)
1. Para cada cuenta baja el "Resumen de cuentas → Movimientos detallado" desde la última corrida (con un día de solapamiento,
   así no se pierde nada) y el "Resumen de Posiciones" del día, con los precios de cierre.
2. Arma `nasini_AAAAMMDD.json` con la posición (especies, cantidades, precios, efectivo, cauciones y cheques) y los
   movimientos de cada cuenta, y lo deja en Drive, en **Nasini automático**.
3. Control: para cada cuenta suma lo leído y lo compara con el "Total general" que informa Nasini. Si no coincide (más de 1 %),
   la cuenta va marcada y la planilla no la toca (queda un aviso en la solapa Alertas de la página).
4. La planilla lo toma sola en menos de 15 minutos (ver `apps-script/CargaNasini.gs`).
5. Los primeros días de cada mes, además, baja los datos del informe mensual del mes anterior (`mensual`): rentabilidad Dietz,
   movimientos y posiciones inicial y final, en `Documentos/Nasini/mensual/AAAA-MM/`.

## Archivos y limpieza
- **Drive** (`Mi unidad/Nasini automático`): solo los archivos diarios. La Mac borra sola los de más de **7 días**.
  No hace falta tocar nada ahí.
- **Mac** (`Documentos/Nasini`, no se sube a Drive): PDF y textos de cada día en `diario/AAAA-MM-DD/` (se borran a los
  **30 días**), capturas de errores en `errores/` (30 días), datos del informe mensual en `mensual/` (**13 meses**),
  `estado.json` y `registro.log`.
- Si de una versión anterior quedó en Drive una carpeta **Nasini** (con `movimientos/`, `posiciones/` y las planillas
  "Movimientos Nasini.xlsx" y "Posiciones Nasini.xlsx"), se puede borrar: los movimientos ahora quedan en la planilla, en la
  pestaña **Movimientos Nasini**, y el patrimonio diario en **Patrimonio Nasini**.

## Correr a mano
```bash
"$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" diario
"$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" diario --desde 2026-12-01
"$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" mensual --mes 2026-11 --ver
```
(`--ver` muestra la ventana mientras trabaja; `--desde` vuelve a bajar los movimientos desde esa fecha.)

Para revisar qué lee de un resumen ya bajado, sin entrar a Nasini:
```bash
python3 carga.py ~/Documents/Nasini/diario/2026-12-11/posiciones_11200_20261211.txt --fecha 2026-12-11
```

## Avisos
- Cuentas: lista `CUENTAS` al principio de `nasini.py` (tiene que coincidir con las de la pestaña Cuentas de la planilla).
- Si Nasini rechaza la clave o pide un código, **no reintenta** (para no bloquear la cuenta) y te avisa con una notificación.
- La Mac se despierta sola a las 18:50; si estaba apagada a las 19:00, corre apenas se enciende. Si a las 20:30 de un día
  hábil la planilla no recibió el archivo, deja un aviso en Alertas.
- Grabación para diagnóstico: `… nasini.py explorar` abre Nasini logueado y graba lo que la página pide al servidor.
- Cambiar la clave: `… nasini.py clave`. Desinstalar: `launchctl unload ~/Library/LaunchAgents/com.longo.nasini.plist`.
