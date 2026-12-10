# Tarea programada: carga automática de resúmenes Nasini

Instrucciones que sigue la tarea programada "Cargar resúmenes Nasini" en cada corrida. Se ejecuta en una sesión nueva.

## Datos fijos
- Carpeta de Drive donde el dueño deja los PDF de Nasini: **Resúmenes Nasini** (ID `1JdfmEDou10iNe8f7VLPlbMy9eRGSqY7q`).
- Planilla: **Carteras en vivo** (ID `1D9NWBpZI1onNI5Sc-eankSR6hKmWO_rFBInNULqENjA`).
- PDF ya procesados: `tools/nasini_procesados.txt` (un ID de Drive por línea).

## Pasos
1. `git fetch origin main && git checkout -B main origin/main` (trabajar siempre sobre `main`).
2. Con el conector de Google Drive, listar los PDF de la carpeta (`parentId = '1JdfmEDou10iNe8f7VLPlbMy9eRGSqY7q' and mimeType = 'application/pdf'`).
   Quedarse con los que no están en `tools/nasini_procesados.txt`. **Si no hay ninguno, terminar sin hacer nada y sin avisar.**
3. Descargar cada PDF nuevo (`download_file_content`) y exportar la planilla a .xlsx
   (`download_file_content` con `exportMimeType` = `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`).
   Guardar todo en una carpeta temporal (no en el repositorio).
4. Si hay dos PDF de la misma cuenta, usar solo el más reciente (fecha "Resumen de Posiciones al"); marcar igual los dos como procesados.
5. Correr `python3 tools/nasini_carga.py --planilla <xlsx> --fuente <id1> --fuente <id2> ... <pdf1> <pdf2> ...`.
   Leer el control que imprime:
   - Cambios esperables: cantidades que cambian por operaciones, especies nuevas, cheques nuevos o cobrados, diferencias de efectivo
     por intereses de caución, futuros y operaciones.
   - Si un PDF no se puede leer o el script falla, no publicar: avisar al dueño con el error y no marcar ese PDF como procesado.
6. Agregar los IDs procesados a `tools/nasini_procesados.txt`, hacer commit en `main` con un mensaje como
   "Carga Nasini al DD/MM/AAAA: cuentas …" y `git push origin main`. También subir el mismo commit a la rama de trabajo de la sesión.
7. Revisar que la ejecución de "Publicar en Apps Script" de ese commit termine bien
   (`gh api repos/longo-finance/longo-finance/actions/runs?branch=main&per_page=1`). Si falla, avisar.
8. Avisar al dueño (notificación) con un resumen corto en español: fecha del resumen, cuentas cargadas y los cambios relevantes del control.
   La planilla aplica la carga sola en menos de 15 minutos (la revisa el disparador de precios, a cualquier hora) o desde el menú
   Carteras → Cargar resumen Nasini.

## Qué hace la carga en la planilla (CargaNasini.gs)
Solo en las cuentas que trae el resumen: reemplaza cantidades, precios Nasini, efectivo y cauciones por los de Nasini, agrega las
especies y cheques nuevos, borra los cheques que ya no están en custodia, saca de Movimientos lo que tenga fecha hasta la del
resumen (ya está incluido) y conserva el PPC que venía de Movimientos. Antes guarda respaldos ocultos "Respaldo …".
