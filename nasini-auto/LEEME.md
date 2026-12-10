# Nasini automático (Mac)

Entra solo a Nasini todos los días hábiles a las 8:40, en **modo solo lectura**, y deja los datos en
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

## Paso de grabación (una sola vez, ~5 minutos)
```bash
"$HOME/Library/Application Support/nasini-auto/venv/bin/python" "$HOME/Library/Application Support/nasini-auto/nasini.py" explorar
```
Se abre Nasini ya logueado. Hacé a mano un "Resumen de cuentas → Movimientos detallado → Ver resumen"
de una cuenta (y si podés el Dietz y la posición valuada) y cerrá la ventana. Queda un archivo
`Documentos/Nasini/explorar-….jsonl` (la contraseña aparece tapada con ***). Subilo a Drive y con eso
se completa la descarga diaria de movimientos.

## Avisos
- Si Nasini rechaza la clave o pide un código, **no reintenta** (para no bloquear la cuenta) y te avisa con una notificación.
- La Mac tiene que estar prendida; si estaba dormida a las 8:40, corre apenas se despierta.
- Registro de cada corrida: `Documentos/Nasini/registro.log`.
- Cambiar la clave: `… nasini.py clave`. Desinstalar: `launchctl unload ~/Library/LaunchAgents/com.longo.nasini.plist`.
