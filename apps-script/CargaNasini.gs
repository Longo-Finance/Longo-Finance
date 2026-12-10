/**
 * Carga de un Resumen de Posiciones de Nasini en la planilla (una sola vez por versión).
 * La corre sola el disparador de precios (actualizarPrecios) o el menú Carteras → Cargar resumen Nasini.
 * Antes de escribir guarda un respaldo en valores de Posiciones, Cuentas y Cheques en hojas ocultas "Respaldo …".
 *
 * Los datos los arma tools/nasini_carga.py a partir de los PDF de Nasini (ver README, "Carga automática de resúmenes").
 *
 * Qué actualiza (solo en las cuentas que trae el resumen):
 * - Posiciones: Cant. Nasini (H) y Precio Nasini (L) de cada cuenta/especie; las especies que ya no figuran quedan en 0.
 *   Agrega la fila de las especies nuevas. El PPC actual (que suma las compras de Movimientos) pasa a PPC Nasini (K).
 * - Cuentas: Efectivo ARS/USD Nasini (neto de cauciones) y Caución ARS/USD.
 * - Cheques: factor Nasini y fecha de acreditación de cada ECHEQ; borra los que ya no figuran (acreditados antes del corte)
 *   y agrega los nuevos.
 * - Movimientos: saca las filas con fecha hasta la del resumen (ya están incluidas en lo que informa Nasini).
 * - Config: fecha de tenencias (B7) y MEP Nasini (B3).
 */
const CARGA_NASINI = 
{"version":"nasini-2026-12-10-9b040278","fecha":"10/12/2026","mep":1657.88,"fuentes":[],"posiciones":[["11587","T31Y7",101259316.0,132.55],["11587","TMF28",60724328.0,114.25],["11587","TMG27",22611991.0,123.9],["11587","TMG28",74403341.0,109.9],["11750","AO28",2134.0,82.88],["11750","DLR062027",-25.0,null],["11750","GOOGL",760.0,8535.0],["11750","IBIT",658.0,4972.5],["11750","IBM",0.0,33140.0],["11750","IRSA",610.0,2015.0],["11750","LOMA",274.0,3367.5],["11750","MCD",130.0,20610.0],["11750","MELI",153.0,21220.0],["11750","MU",29.0,255400.0],["11750","NVDA",571.0,9605.0],["11750","PAMP",280.0,4362.5],["11750","SNDK",1576.0,948.0],["11750","SPY",117.0,21130.0],["11750","SUPV",269.0,1718.0],["11750","TGSU2",84.0,7415.0],["11750","TMG27",4301216.0,123.9],["11750","TMG28",4693159.0,109.9],["11750","TSM",88.0,66150.0],["11750","TXMJ8",3012154.0,104.75],["11750","TZV28",25966.0,133460.0],["11750","TZX28",857152.0,366.55],["11287","T30J7",54130661.0,133.28],["11287","T31Y7",98682639.0,132.55],["11287","TMF28",47153074.0,114.25],["11287","TMG27",49115942.0,123.9],["11287","TMG28",35506113.0,109.9],["11287","TMVE8",208707.0,150590.0],["11287","TXMJ8",53548270.0,104.75],["11287","TY30P",144728599.0,100.4],["11287","TZXM8",31200000.0,104.75],["11287","T30A7",0,null],["11287","TML27",0,null],["11287","TZX28",0,null],["11710","AL35",56982.0,64.6],["11710","AO28",73044.0,82.88],["11710","DLR062027",-190.0,null],["11710","TZV27",68000.0,160040.0],["11710","TZV28",179453.0,133460.0],["11054","AE38",60000.0,67.6],["11054","AGRO",40143.0,22.55],["11054","ALUA",18129.0,849.0],["11054","BBAR",125.0,5035.0],["11054","BPOC7",38.0,104.55],["11054","BPOD7",35.0,104.2],["11054","DICP",27900.0,49005.0],["11054","ECOG",6542.0,2303.0],["11054","ETHA",68.0,11920.0],["11054","GD30",62.0,52.5],["11054","GD35",50.0,68.62],["11054","GD38",1896.0,73.5],["11054","GGAL",1086.0,4772.5],["11054","IBIT",985.0,4972.5],["11054","INVJ",7238.0,347.0],["11054","IRSA",5218.0,2015.0],["11054","LOMA",5244.0,3367.5],["11054","MELI",2580.0,21220.0],["11054","METR",2828.0,2009.0],["11054","MU",109.0,255400.0],["11054","NFLX",7600.0,2186.0],["11054","NU",2080.0,11370.0],["11054","NVDA",1625.0,9605.0],["11054","PAMP",598.0,4362.5],["11054","SUPV",18843.0,1718.0],["11054","T31Y7",7378014.0,132.55],["11054","TMF28",65599790.0,114.25],["11054","TMG27",42338539.0,123.9],["11054","TML27",8655846.0,114.45],["11054","TSM",326.0,66150.0],["11054","TZXM8",25913341.0,104.75],["11054","YPFD",2390.0,5845.0],["11200","AAL",4700.0,10550.0],["11200","AL35",37700.0,64.6],["11200","BMA",2598.0,9280.0],["11200","BYMA",67774.0,226.75],["11200","COME",241800.0,35.68],["11200","ECOG",7985.0,2303.0],["11200","ETHA",79.0,11920.0],["11200","EWZ",70.0,27320.0],["11200","GGAL",2873.0,4772.5],["11200","GOOGL",12627.0,8535.0],["11200","JD",1597.0,11590.0],["11200","MCD",2153.0,20610.0],["11200","MELI",3074.0,21220.0],["11200","META",1466.0,47500.0],["11200","METR",14088.0,2009.0],["11200","MR35O",40000.0,33400.0],["11200","MU",331.0,255400.0],["11200","NFLX",37765.0,2186.0],["11200","NKE",8877.0,5135.0],["11200","NU",3800.0,11370.0],["11200","NVDA",7076.0,9605.0],["11200","PAMP",5570.0,4362.5],["11200","SUPV",17213.0,1718.0],["11200","T30A7",34305000.0,141.649],["11200","TGNO4",6134.0,2725.0],["11200","TGSU2",2684.0,7415.0],["11200","TSM",1005.0,66150.0],["11200","TY30P",16904091.0,100.4],["11200","TZX28",18900000.0,366.55],["11200","UBER",1229.0,53900.0],["11200","YPFD",3390.0,5845.0]],"nuevas":[],"cuentas":{"11587":[-289494322.46,0.0,280691437.49,0.0],"11750":[-21084599.34,95.96,21331571.24,0.0],"11287":[-819808862.08,7.79,0.0,0.0],"11710":[-19261374.64,-231722.17,21256374.53,231721.46],"11054":[-238571652.47,-142269.31,10653.48,142607.74],"11200":[-698929790.58,-160433.7,12046.38,161374.11]},"cheques":{"11587":{},"11750":{},"11287":{"MAV010401207":[0.89717801,"06/04/2027"],"MAV050101259":[0.975796493,"07/01/2027"],"MAV060101209":[0.9763623661,"08/01/2027"],"MAV060301362":[0.9255293259,"10/03/2027"],"MAV061201162":[0.999125,"11/12/2026"],"MAV070100962":[0.9724341619,"11/01/2027"],"MAV071200850":[0.999168668,"11/12/2026"],"MAV071200859":[0.9991658723,"11/12/2026"],"MAV080401414":[0.9009286459,"12/04/2027"],"MAV081200636":[0.9991768579,"11/12/2026"],"MAV100101369":[0.9707616708,"13/01/2027"],"MAV111201276":[0.9956402591,"15/12/2026"],"MAV121201579":[0.9948090471,"16/12/2026"],"MAV140101213":[0.966973143,"18/01/2027"],"MAV151201743":[0.9942521994,"17/12/2026"],"MAV161201231":[0.9933878226,"18/12/2026"],"MAV170401388":[0.8943602297,"21/04/2027"],"MAV170401406":[0.8855050116,"21/04/2027"],"MAV180301366":[0.9164297075,"22/03/2027"],"MAV180301436":[0.9091628735,"22/03/2027"],"MAV200201465":[0.9363766189,"24/02/2027"],"MAV200301792":[0.9112037569,"29/03/2027"],"MAV221201210":[0.985387916,"28/12/2026"],"MAV230501283":[0.8619430241,"27/05/2027"],"MAV250500785":[0.8497640811,"28/05/2027"],"MAV250601490":[0.8262594472,"29/06/2027"],"MAV260201163":[0.9316398588,"02/03/2027"],"MAV281201024":[0.9825913952,"30/12/2026"]},"11710":{},"11054":{},"11200":{}},"cheques_nuevos":{}};

function cargarResumenNasini() { SpreadsheetApp.getUi().alert(cargarNasini_(true)); }

// La llama el disparador de precios: aplica la carga solo si todavía no se aplicó esta versión.
function cargarNasiniPendiente_() {
  try {
    const P = PropertiesService.getScriptProperties();
    if (P.getProperty('FECHAS_CHEQUES') !== '1') corregirFechasCheques_();
    if (P.getProperty('CARGA_NASINI') === CARGA_NASINI.version) return;
    cargarNasini_(false);
  } catch (e) { try { estado_(SpreadsheetApp.getActive(), 'Error al cargar el resumen Nasini: ' + e.message); } catch (x) {} }
}

function cargarNasini_(forzar) {
  const C = CARGA_NASINI, P = PropertiesService.getScriptProperties();
  if (!forzar && P.getProperty('CARGA_NASINI') === C.version) return 'El resumen ' + C.fecha + ' ya estaba cargado.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'Otra carga está en curso.';
  try {
    if (!forzar && P.getProperty('CARGA_NASINI') === C.version) return 'El resumen ' + C.fecha + ' ya estaba cargado.';
    const ss = SpreadsheetApp.getActive();
    const zona = ss.getSpreadsheetTimeZone();   // fechas a medianoche en la zona de la planilla (la usa HOY())
    const parse = s => { const m = String(s || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? Utilities.parseDate(m[3] + '-' + m[2] + '-' + m[1], zona, 'yyyy-MM-dd') : null; };
    const ctas = new Set(Object.keys(C.cuentas));
    const anterior = String(cfg_(ss).getRange(CFG.tenencias).getDisplayValue()).replace(/\//g, '-');
    ['Posiciones', 'Cuentas', 'Cheques', 'Movimientos'].forEach(n => respaldarHoja_(ss, n, 'Respaldo ' + anterior + ' ' + n));
    // Antes de sacar de Movimientos lo que ya incluye el resumen, deja registradas las fechas de compra que salen de ahí.
    try { sincronizarFechasCompra_(ss); } catch (e) { console.warn('Fechas de compra: ' + e.message); }

    // Posiciones: filas nuevas para las especies que la cuenta no tenía (con las fórmulas de la fila 2).
    const X = ss.getSheetByName('Posiciones');
    const nuevas = agregarFilas_(X, (C.nuevas || []).map(([cta, cli, tk, ins, cla, mon, div, px]) =>
      ({ clave: cta + '|' + tk, valores: { 1: cta, 2: cli, 3: tk, 4: ins, 5: cla, 6: mon, 7: div, 8: 0, 11: px, 12: px } })),
      r => String(r[0]).trim() + '|' + String(r[2]).trim(), 3);
    const nX = Math.max(X.getLastRow() - 1, 1);
    const id = X.getRange(2, 1, nX, 3).getValues();
    const H = X.getRange(2, 8, nX, 1).getValues(), K = X.getRange(2, 11, nX, 1).getValues(),
          Lp = X.getRange(2, 12, nX, 1).getValues(), M = X.getRange(2, 13, nX, 1).getValues();
    const fila = {};
    id.forEach((r, i) => {
      if (!r[2]) return;
      const cta = String(r[0]).trim();
      fila[cta + '|' + String(r[2]).trim()] = i;
      // El PPC actual (que ya suma las compras de Movimientos) pasa a ser el PPC base.
      if (ctas.has(cta) && typeof M[i][0] === 'number' && M[i][0] > 0) K[i][0] = M[i][0];
    });
    const faltan = [];
    let n = 0;
    C.posiciones.forEach(([cta, tk, cant, px]) => {
      const i = fila[cta + '|' + tk];
      if (i == null) { if (cant) faltan.push(cta + ' ' + tk); return; }
      H[i][0] = cant; if (px != null) Lp[i][0] = px; n++;
    });
    X.getRange(2, 8, nX, 1).setValues(H);
    X.getRange(2, 11, nX, 1).setValues(K);
    X.getRange(2, 12, nX, 1).setValues(Lp);

    // Cuentas: C Efectivo ARS Nasini, D Efectivo USD Nasini, E Caución ARS, F Caución USD
    const Kc = ss.getSheetByName('Cuentas');
    const nK = Math.max(Kc.getLastRow() - 1, 1), filasCta = Kc.getRange(2, 1, nK, 1).getValues();
    filasCta.forEach((r, i) => { const v = C.cuentas[String(r[0]).trim()]; if (v) Kc.getRange(i + 2, 3, 1, 4).setValues([v]); });

    // Cheques: factor y acreditación de los que siguen en custodia; borra los que ya no están; agrega los nuevos.
    const Q = ss.getSheetByName('Cheques');
    const borrar = [];
    if (Q.getLastRow() > 1) {
      const q = Q.getRange(2, 1, Q.getLastRow() - 1, 9).getValues();
      q.forEach((r, i) => {
        const lista = C.cheques[String(r[0]).trim()];
        if (!lista || !r[2]) return;
        const x = lista[String(r[2]).trim()];
        if (!x) { borrar.push(i + 2); return; }
        if (x[0] != null) Q.getRange(i + 2, 9).setValue(x[0]);
        const liq = parse(x[1]); if (liq) Q.getRange(i + 2, 7).setValue(liq);
      });
      borrar.reverse().forEach(f => Q.deleteRow(f));
    }
    const chNuevos = [];
    Object.keys(C.cheques_nuevos || {}).forEach(cta => Object.keys(C.cheques_nuevos[cta]).forEach(cod => {
      const [cli, lib, nro, vto, liq, nom, fac] = C.cheques_nuevos[cta][cod];
      chNuevos.push({ clave: cod, valores: { 1: cta, 2: cli, 3: cod, 4: lib, 5: nro ? Number(nro) : '', 6: parse(vto) || '', 7: parse(liq) || '', 8: nom, 9: fac } });
    }));
    const nCh = agregarFilas_(Q, chNuevos, r => String(r[2]).trim(), 3);

    // Movimientos: saca los de estas cuentas hasta la fecha del resumen (ya están en las cantidades y el efectivo de Nasini).
    const nMov = limpiarMovimientos_(ss, ctas, parse(C.fecha));

    const G = cfg_(ss);
    G.getRange(CFG.tenencias).setValue("'" + C.fecha);   // como texto, igual que antes
    if (C.mep) G.getRange('B3').setValue(C.mep);
    SpreadsheetApp.flush();
    P.setProperty('CARGA_NASINI', C.version);
    const msg = 'Resumen Nasini ' + C.fecha + ' cargado: ' + n + ' posiciones (' + nuevas + ' nuevas), ' + Object.keys(C.cuentas).length + ' cuentas, ' +
      nCh + ' cheques nuevos, ' + borrar.length + ' cheques acreditados borrados, ' + nMov + ' movimientos ya incluidos sacados de Movimientos.' +
      (faltan.length ? ' Sin fila en Posiciones: ' + faltan.join(', ') + '.' : '');
    estado_(ss, msg);
    return msg;
  } finally { lock.releaseLock(); }
}

// Agrega filas al final de los datos de una hoja (primera fila sin valor en la columna clave). Copia las fórmulas de la
// fila 2 a las celdas de la fila nueva que no tengan. No agrega lo que ya está (según la función clave).
function agregarFilas_(sh, filas, clave, colClave) {
  if (!filas.length) return 0;
  const nc = sh.getLastColumn(), nr = Math.max(sh.getLastRow() - 1, 1);
  const datos = sh.getRange(2, 1, nr, nc).getValues();
  const ya = new Set(datos.filter(r => r[colClave - 1] !== '').map(clave));
  let libre = datos.findIndex(r => r[colClave - 1] === ''); libre = libre < 0 ? nr + 2 : libre + 2;
  const f2 = sh.getRange(2, 1, 1, nc).getFormulasR1C1()[0];
  let n = 0;
  filas.forEach(x => {
    if (ya.has(x.clave)) return;
    if (libre > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
    const fx = sh.getRange(libre, 1, 1, nc).getFormulasR1C1()[0];
    f2.forEach((f, j) => { if (f && !fx[j]) sh.getRange(libre, j + 1).setFormulaR1C1(f); });
    Object.keys(x.valores).forEach(c => sh.getRange(libre, +c).setValue(x.valores[c]));
    ya.add(x.clave); libre++; n++;
  });
  return n;
}

// Saca de Movimientos las filas de las cuentas cargadas con fecha hasta el corte. Reescribe solo los valores
// (A:F y la nota en I): las fórmulas de G, H, M, N y O no se tocan.
function limpiarMovimientos_(ss, ctas, corte) {
  const M = ss.getSheetByName('Movimientos');
  if (!M || !corte || M.getLastRow() < 2) return 0;
  const n = M.getLastRow() - 1;
  const af = M.getRange(2, 1, n, 6).getValues(), notas = M.getRange(2, 9, n, 1).getValues();
  const zona = ss.getSpreadsheetTimeZone(), hasta = Utilities.formatDate(corte, zona, 'yyyyMMdd');
  const quedan = [];
  let sacados = 0;
  af.forEach((r, i) => {
    if (r[1] === '' || r[1] == null) return;
    const f = r[0] instanceof Date ? Utilities.formatDate(r[0], zona, 'yyyyMMdd') : null;
    if (ctas.has(String(r[1]).trim()) && f && f <= hasta) { sacados++; return; }
    quedan.push({ af: r, nota: notas[i][0] });
  });
  if (!sacados) return 0;
  M.getRange(2, 1, n, 6).clearContent();
  M.getRange(2, 9, n, 1).clearContent();
  if (quedan.length) {
    M.getRange(2, 1, quedan.length, 6).setValues(quedan.map(x => x.af));
    M.getRange(2, 9, quedan.length, 1).setValues(quedan.map(x => [x.nota]));
  }
  return sacados;
}

function respaldarHoja_(ss, nombre, destino) {
  const src = ss.getSheetByName(nombre);
  if (!src || ss.getSheetByName(destino)) return;
  const v = src.getDataRange().getValues();
  const h = ss.insertSheet(destino, ss.getNumSheets());
  if (v.length) h.getRange(1, 1, v.length, v[0].length).setValues(v);
  h.hideSheet();
}

// Corrige las fechas de acreditación que la carga del 30/11 guardó con hora (medianoche de Buenos Aires vista desde la
// zona de la planilla: quedaban como 19:00 del día anterior). Las deja a medianoche del día correcto. Corre una vez.
function corregirFechasCheques_() {
  const ss = SpreadsheetApp.getActive(), Q = ss.getSheetByName('Cheques'), zona = ss.getSpreadsheetTimeZone();
  if (Q && Q.getLastRow() > 1) {
    const r = Q.getRange(2, 7, Q.getLastRow() - 1, 1), v = r.getValues();
    let n = 0;
    v.forEach(x => {
      const d = x[0];
      if (!(d instanceof Date) || Utilities.formatDate(d, zona, 'HH:mm') === '00:00') return;
      x[0] = Utilities.parseDate(Utilities.formatDate(d, TZ, 'yyyy-MM-dd'), zona, 'yyyy-MM-dd'); n++;
    });
    if (n) r.setValues(v);
  }
  PropertiesService.getScriptProperties().setProperty('FECHAS_CHEQUES', '1');
}
