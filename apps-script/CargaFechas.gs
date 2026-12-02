/**
 * Carga de las fechas de compra en la hoja "Fechas de compra" (una sola vez por versión).
 * Origen: hoja Movimientos del Excel "Gestión de Carteras_vf.xlsx" (operaciones de Nasini desde 11/2024 hasta el 28/10/2026),
 * cruzada con las tenencias del Resumen de Posiciones Nasini al 30/11/2026. Por cada tenencia: fecha de la primera compra
 * desde la última vez que la cantidad quedó en cero. No se usan las "Carga inicial" (no son compras reales).
 * Completa fechas vacías y reemplaza las de la carga anterior (promedio ponderado); no pisa lo cargado a mano.
 * La corre sola el disparador de precios (actualizarPrecios).
 */
const CARGA_FECHAS = { version: 'fechas-excel-primera-2026-12-02', filas: [
  ["11054", "MU", "2026-09-17", "Primera compra (luego una compra más, el 27/10/2026)"],
  ["11054", "NVDA", "2026-10-27", "Primera compra"],
  ["11054", "TMF28", "2026-10-14", "Primera compra"],
  ["11054", "TMG27", "2026-09-17", "Primera compra"],
  ["11054", "TSM", "2026-09-17", "Primera compra"],
  ["11200", "AAL", "2026-07-30", "Primera compra (luego una compra más, el 25/08/2026) (verificar: los movimientos suman 10.987 y Nasini informa 4.700)"],
  ["11200", "AL35", "2026-04-23", "Primera compra"],
  ["11200", "BMA", "2025-04-03", "Primera compra (luego 2 compras más, la última el 27/05/2026)"],
  ["11200", "BYMA", "2024-12-16", "Primera compra (luego 2 compras más, la última el 13/02/2025) (verificar: los movimientos suman 33.887 y Nasini informa 67.774)"],
  ["11200", "COME", "2025-11-18", "Primera compra"],
  ["11200", "ECOG", "2025-11-18", "Primera compra (luego una compra más, el 07/05/2026)"],
  ["11200", "ETHA", "2025-01-15", "Primera compra (verificar: los movimientos suman 238 y Nasini informa 79)"],
  ["11200", "EWZ", "2025-01-17", "Primera compra"],
  ["11200", "GGAL", "2024-11-07", "Primera compra (luego 2 compras más, la última el 13/02/2025)"],
  ["11200", "JD", "2026-05-15", "Primera compra"],
  ["11200", "MCD", "2026-09-08", "Primera compra (verificar: los movimientos suman 5.810 y Nasini informa 2.153)"],
  ["11200", "MELI", "2026-05-08", "Primera compra (luego 3 compras más, la última el 27/10/2026)"],
  ["11200", "META", "2025-10-30", "Primera compra (luego 2 compras más, la última el 03/06/2026)"],
  ["11200", "METR", "2025-12-05", "Primera compra (verificar: los movimientos suman 27.700 y Nasini informa 14.088)"],
  ["11200", "MR35O", "2025-10-16", "Primera compra"],
  ["11200", "MU", "2026-07-08", "Primera compra (luego 2 compras más, la última el 20/10/2026)"],
  ["11200", "NFLX", "2026-04-16", "Primera compra (luego una compra más, el 20/08/2026)"],
  ["11200", "NKE", "2026-07-02", "Primera compra"],
  ["11200", "NU", "2026-04-06", "Primera compra (luego 2 compras más, la última el 20/08/2026)"],
  ["11200", "NVDA", "2026-05-29", "Primera compra (luego 3 compras más, la última el 20/10/2026)"],
  ["11200", "PAMP", "2025-02-13", "Primera compra (luego una compra más, el 28/05/2025)"],
  ["11200", "SUPV", "2025-01-06", "Primera compra (luego 2 compras más, la última el 28/08/2025)"],
  ["11200", "T30A7", "2025-12-23", "Primera compra (luego 2 compras más, la última el 20/02/2026)"],
  ["11200", "TGNO4", "2024-11-07", "Primera compra (luego 2 compras más, la última el 29/10/2025)"],
  ["11200", "TGSU2", "2026-05-07", "Primera compra"],
  ["11200", "TSM", "2026-10-27", "Primera compra (verificar: los movimientos suman 615 y Nasini informa 1.005)"],
  ["11200", "TY30P", "2025-06-19", "Primera compra"],
  ["11200", "TZX28", "2026-04-23", "Primera compra"],
  ["11200", "UBER", "2026-09-22", "Primera compra"],
  ["11200", "YPFD", "2024-11-07", "Primera compra (luego 3 compras más, la última el 17/06/2025) (verificar: los movimientos suman 339 y Nasini informa 3.390)"],
  ["11287", "T30J7", "2026-01-19", "Primera compra"],
  ["11287", "T31Y7", "2026-05-22", "Primera compra (luego 3 compras más, la última el 28/10/2026)"],
  ["11287", "TMF28", "2026-10-14", "Primera compra"],
  ["11287", "TMG28", "2026-07-30", "Primera compra (luego una compra más, el 23/10/2026)"],
  ["11287", "TML27", "2026-08-27", "Primera compra (luego 2 compras más, la última el 23/09/2026)"],
  ["11287", "TMVE8", "2026-10-14", "Primera compra (luego 2 compras más, la última el 20/10/2026)"],
  ["11287", "TY30P", "2025-12-05", "Primera compra (verificar: los movimientos suman 16.582.532 y Nasini informa 144.728.599)"],
  ["11287", "TZX28", "2026-05-14", "Primera compra"],
  ["11287", "TZXM8", "2026-07-02", "Primera compra"],
  ["11587", "T31Y7", "2026-05-22", "Primera compra (luego 3 compras más, la última el 05/08/2026)"],
  ["11587", "TMF28", "2026-10-14", "Primera compra"],
  ["11587", "TMG27", "2026-08-21", "Primera compra (luego una compra más, el 02/09/2026)"],
  ["11587", "TMG28", "2026-07-08", "Primera compra (luego 3 compras más, la última el 13/08/2026)"],
  ["11710", "TZV27", "2026-09-21", "Primera compra"],
  ["11710", "TZV28", "2026-09-21", "Primera compra (verificar: los movimientos suman 116.400 y Nasini informa 179.453)"],
  ["11750", "AO28", "2026-09-10", "Primera compra"],
  ["11750", "IBM", "2026-09-02", "Primera compra (luego una compra más, el 09/09/2026)"],
  ["11750", "MCD", "2026-09-09", "Primera compra"],
  ["11750", "MU", "2026-09-02", "Primera compra (verificar: los movimientos suman 9 y Nasini informa 18)"],
  ["11750", "NVDA", "2026-09-02", "Primera compra (luego una compra más, el 27/10/2026)"],
  ["11750", "TMG27", "2026-09-02", "Primera compra"],
  ["11750", "TMG28", "2026-09-02", "Primera compra"],
  ["11750", "TSM", "2026-09-02", "Primera compra (luego una compra más, el 09/09/2026) (verificar: los movimientos suman 69 y Nasini informa 88)"],
  ["11750", "TXMJ8", "2026-09-02", "Primera compra"],
  ["11750", "TZV28", "2026-09-02", "Primera compra (luego una compra más, el 15/09/2026)"],
  ["11750", "TZX28", "2026-09-02", "Primera compra"]
] };

function cargarFechasPendiente_() {
  const P = PropertiesService.getScriptProperties();
  if (P.getProperty('CARGA_FECHAS') === CARGA_FECHAS.version) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    if (P.getProperty('CARGA_FECHAS') === CARGA_FECHAS.version) return;
    const ss = SpreadsheetApp.getActive(), sh = hojaCompras_(ss), ya = leerCompras_(ss), nuevas = [];
    let n = 0;
    CARGA_FECHAS.filas.forEach(([cta, tk, f, nota]) => {
      const x = ya[cta + '|' + tk], d = new Date(f + 'T12:00:00-03:00');
      if (x && x.fecha && !/^(Promedio ponderado|Compra del)/.test(x.nota || '')) return;   // respeta lo cargado a mano
      if (x) { sh.getRange(x.fila, 3).setValue(d); sh.getRange(x.fila, 7).setValue(nota); }
      else nuevas.push([cta, tk, d, '', '', '', nota]);
      n++;
    });
    if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 7).setValues(nuevas);
    SpreadsheetApp.flush();
    P.setProperty('CARGA_FECHAS', CARGA_FECHAS.version);
    estado_(ss, 'Fechas de compra cargadas desde el Excel: ' + n + ' tenencias.');
  } finally { lock.releaseLock(); }
}
