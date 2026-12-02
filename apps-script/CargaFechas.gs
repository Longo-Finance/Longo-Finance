/**
 * Carga de las fechas de compra en la hoja "Fechas de compra" (una sola vez por versión).
 * Origen: hoja Movimientos del Excel "Gestión de Carteras_vf.xlsx" (operaciones de Nasini desde 11/2024 hasta el 28/10/2026),
 * cruzada con las tenencias del Resumen de Posiciones Nasini al 30/11/2026. Por cada tenencia: fecha promedio ponderada por
 * cantidad de las compras que siguen en cartera (las ventas descuentan primero las compras más antiguas). No se usan las
 * "Carga inicial" (no son compras reales). Solo completa fechas vacías: no pisa lo que ya se haya cargado a mano.
 * La corre sola el disparador de precios (actualizarPrecios).
 */
const CARGA_FECHAS = { version: 'fechas-excel-2026-12-02', filas: [
  ["11054", "MU", "2026-10-16", "Promedio ponderado de 2 compras (17/09/2026 a 27/10/2026)"],
  ["11054", "NVDA", "2026-10-27", "Compra del 27/10/2026"],
  ["11054", "TMF28", "2026-10-14", "Compra del 14/10/2026"],
  ["11054", "TMG27", "2026-09-17", "Compra del 17/09/2026"],
  ["11054", "TSM", "2026-09-17", "Compra del 17/09/2026"],
  ["11200", "AAL", "2026-08-14", "Promedio ponderado de 2 compras (30/07/2026 a 25/08/2026) (verificar: los movimientos suman 10.987 y Nasini informa 4.700)"],
  ["11200", "AL35", "2026-04-23", "Compra del 23/04/2026"],
  ["11200", "BMA", "2026-05-27", "Compra del 27/05/2026"],
  ["11200", "BYMA", "2025-01-10", "Promedio ponderado de 3 compras (16/12/2024 a 13/02/2025) (verificar: los movimientos suman 33.887 y Nasini informa 67.774)"],
  ["11200", "COME", "2025-11-18", "Compra del 18/11/2025"],
  ["11200", "ECOG", "2026-01-25", "Promedio ponderado de 2 compras (18/11/2025 a 07/05/2026)"],
  ["11200", "ETHA", "2025-01-15", "Compra del 15/01/2025 (verificar: los movimientos suman 238 y Nasini informa 79)"],
  ["11200", "EWZ", "2025-01-17", "Compra del 17/01/2025"],
  ["11200", "GGAL", "2024-12-20", "Promedio ponderado de 3 compras (07/11/2024 a 13/02/2025)"],
  ["11200", "JD", "2026-05-15", "Compra del 15/05/2026"],
  ["11200", "MCD", "2026-09-08", "Compra del 08/09/2026 (verificar: los movimientos suman 5.810 y Nasini informa 2.153)"],
  ["11200", "MELI", "2026-08-31", "Promedio ponderado de 2 compras (03/06/2026 a 27/10/2026)"],
  ["11200", "META", "2026-04-03", "Promedio ponderado de 2 compras (05/11/2025 a 03/06/2026)"],
  ["11200", "METR", "2025-12-05", "Compra del 05/12/2025 (verificar: los movimientos suman 27.700 y Nasini informa 14.088)"],
  ["11200", "MR35O", "2025-10-16", "Compra del 16/10/2025"],
  ["11200", "MU", "2026-08-23", "Promedio ponderado de 3 compras (08/07/2026 a 20/10/2026)"],
  ["11200", "NFLX", "2026-06-30", "Promedio ponderado de 2 compras (16/04/2026 a 20/08/2026)"],
  ["11200", "NKE", "2026-07-02", "Compra del 02/07/2026"],
  ["11200", "NU", "2026-08-20", "Compra del 20/08/2026"],
  ["11200", "NVDA", "2026-08-16", "Promedio ponderado de 4 compras (29/05/2026 a 20/10/2026)"],
  ["11200", "PAMP", "2025-05-04", "Promedio ponderado de 2 compras (13/02/2025 a 28/05/2025)"],
  ["11200", "SUPV", "2025-07-10", "Promedio ponderado de 3 compras (06/01/2025 a 28/08/2025)"],
  ["11200", "T30A7", "2026-02-10", "Promedio ponderado de 2 compras (05/02/2026 a 20/02/2026)"],
  ["11200", "TGNO4", "2025-06-13", "Promedio ponderado de 3 compras (07/11/2024 a 29/10/2025)"],
  ["11200", "TGSU2", "2026-05-07", "Compra del 07/05/2026"],
  ["11200", "TSM", "2026-10-27", "Compra del 27/10/2026 (verificar: los movimientos suman 615 y Nasini informa 1.005)"],
  ["11200", "TY30P", "2025-06-19", "Compra del 19/06/2025"],
  ["11200", "TZX28", "2026-04-23", "Compra del 23/04/2026"],
  ["11200", "UBER", "2026-09-22", "Compra del 22/09/2026"],
  ["11200", "YPFD", "2025-06-17", "Compra del 17/06/2025 (verificar: los movimientos suman 339 y Nasini informa 3.390)"],
  ["11287", "T30J7", "2026-01-19", "Compra del 19/01/2026"],
  ["11287", "T31Y7", "2026-07-17", "Promedio ponderado de 4 compras (22/05/2026 a 28/10/2026)"],
  ["11287", "TMF28", "2026-10-14", "Compra del 14/10/2026"],
  ["11287", "TMG28", "2026-09-22", "Promedio ponderado de 2 compras (30/07/2026 a 23/10/2026)"],
  ["11287", "TML27", "2026-09-11", "Promedio ponderado de 3 compras (27/08/2026 a 23/09/2026)"],
  ["11287", "TMVE8", "2026-10-15", "Promedio ponderado de 3 compras (14/10/2026 a 20/10/2026)"],
  ["11287", "TY30P", "2025-12-05", "Compra del 05/12/2025 (verificar: los movimientos suman 16.582.532 y Nasini informa 144.728.599)"],
  ["11287", "TZX28", "2026-05-14", "Compra del 14/05/2026"],
  ["11287", "TZXM8", "2026-07-02", "Compra del 02/07/2026"],
  ["11587", "T31Y7", "2026-06-21", "Promedio ponderado de 4 compras (22/05/2026 a 05/08/2026)"],
  ["11587", "TMF28", "2026-10-14", "Compra del 14/10/2026"],
  ["11587", "TMG27", "2026-08-21", "Promedio ponderado de 2 compras (21/08/2026 a 02/09/2026)"],
  ["11587", "TMG28", "2026-07-13", "Promedio ponderado de 4 compras (08/07/2026 a 13/08/2026)"],
  ["11710", "TZV27", "2026-09-21", "Compra del 21/09/2026"],
  ["11710", "TZV28", "2026-09-21", "Compra del 21/09/2026 (verificar: los movimientos suman 116.400 y Nasini informa 179.453)"],
  ["11750", "AO28", "2026-09-10", "Compra del 10/09/2026"],
  ["11750", "IBM", "2026-09-06", "Promedio ponderado de 2 compras (02/09/2026 a 09/09/2026)"],
  ["11750", "MCD", "2026-09-09", "Compra del 09/09/2026"],
  ["11750", "MU", "2026-09-02", "Compra del 02/09/2026 (verificar: los movimientos suman 9 y Nasini informa 18)"],
  ["11750", "NVDA", "2026-09-26", "Promedio ponderado de 2 compras (02/09/2026 a 27/10/2026)"],
  ["11750", "TMG27", "2026-09-02", "Compra del 02/09/2026"],
  ["11750", "TMG28", "2026-09-02", "Compra del 02/09/2026"],
  ["11750", "TSM", "2026-09-05", "Promedio ponderado de 2 compras (02/09/2026 a 09/09/2026) (verificar: los movimientos suman 69 y Nasini informa 88)"],
  ["11750", "TXMJ8", "2026-09-02", "Compra del 02/09/2026"],
  ["11750", "TZV28", "2026-09-14", "Promedio ponderado de 2 compras (02/09/2026 a 15/09/2026)"],
  ["11750", "TZX28", "2026-09-02", "Compra del 02/09/2026"]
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
      if (x && x.fecha) return;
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
