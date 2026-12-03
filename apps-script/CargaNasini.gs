/**
 * Carga de un Resumen de Posiciones de Nasini en la planilla (una sola vez por versión).
 * La corre sola el disparador de precios (actualizarPrecios) o el menú Carteras → Cargar resumen Nasini.
 * Antes de escribir guarda un respaldo en valores de Posiciones, Cuentas y Cheques en hojas ocultas "Respaldo …".
 *
 * Qué actualiza:
 * - Posiciones: Cant. Nasini (H) y Precio Nasini (L) de cada cuenta/especie. Las especies que ya no figuran quedan en 0.
 * - Cuentas: Efectivo ARS/USD Nasini (neto de cauciones) y Caución ARS/USD.
 * - Cheques: factor Nasini y fecha de acreditación de cada ECHEQ; borra los que ya no figuran (acreditados antes del corte).
 * - Config: fecha de tenencias (B7) y MEP Nasini (B3).
 */
const CARGA_NASINI = 
{"version":"nasini-2026-11-30","fecha":"30/11/2026","mep":1656.92,"posiciones":[["11054","AE38",60000.0,67.0],["11054","AGRO",40143.0,21.3],["11054","ALUA",18129.0,852.0],["11054","BBAR",125.0,5385.0],["11054","BPOC7",38.0,103.789474],["11054","BPOD7",35.0,103.0],["11054","DICP",27900.0,48380.0],["11054","ECOG",6542.0,2038.0],["11054","ETHA",68.0,13250.0],["11054","GD30",62.0,51.596774],["11054","GD35",50.0,67.7],["11054","GD38",1896.0,73.260021],["11054","GGAL",1086.0,4982.5],["11054","IBIT",985.0,5955.0],["11054","INVJ",7238.0,318.0],["11054","IRSA",5218.0,2060.0],["11054","LOMA",5244.0,3070.0],["11054","MELI",2580.0,22430.0],["11054","METR",2828.0,1914.0],["11054","MU",109.0,226675.0],["11054","NFLX",7600.0,2220.0],["11054","NU",2080.0,11490.0],["11054","NVDA",1625.0,10990.0],["11054","PAMP",598.0,4500.0],["11054","SUPV",18843.0,1771.0],["11054","T31Y7",7378014.0,131.705],["11054","TMF28",65599790.0,114.5],["11054","TMG27",42338539.0,122.95],["11054","TML27",8655846.0,113.95],["11054","TSM",326.0,68975.0],["11054","TZXM8",25913341.0,104.6],["11054","YPFD",2390.0,5850.0],["11200","AAL",4700.0,11210.0],["11200","AL35",37700.0,64.04],["11200","BMA",2598.0,9225.0],["11200","BYMA",67774.0,196.5],["11200","COME",241800.0,30.44],["11200","ECOG",7985.0,2038.0],["11200","ETHA",79.0,13250.0],["11200","EWZ",70.0,29160.0],["11200","GGAL",2873.0,4982.5],["11200","GOOGL",12627.0,8370.0],["11200","JD",1597.0,11990.0],["11200","MCD",2153.0,20640.0],["11200","MELI",3074.0,22430.0],["11200","META",1466.0,46040.0],["11200","METR",14088.0,1914.0],["11200","MR35O",40000.0,33400.0],["11200","MU",331.0,226675.0],["11200","NFLX",37765.0,2220.0],["11200","NKE",8877.0,5440.0],["11200","NU",3800.0,11490.0],["11200","NVDA",7076.0,10990.0],["11200","PAMP",5570.0,4500.0],["11200","SUPV",17213.0,1771.0],["11200","T30A7",34305000.0,140.269],["11200","TGNO4",6134.0,2642.5],["11200","TGSU2",2684.0,7385.0],["11200","TSM",1005.0,68975.0],["11200","TY30P",16904091.0,99.7],["11200","TZX28",18900000.0,365.45],["11200","UBER",1229.0,58625.0],["11200","YPFD",3390.0,5850.0],["11287","T30J7",54130661.0,132.102],["11287","T31Y7",98682639.0,131.705],["11287","TMF28",47153074.0,114.5],["11287","TMG28",35506113.0,109.35],["11287","TML27",53572865.0,113.95],["11287","TMVE8",208707.0,148500.0],["11287","TY30P",144728599.0,99.7],["11287","TZX28",15340330.0,365.45],["11287","TZXM8",31200000.0,104.6],["11587","T31Y7",101259316.0,131.705],["11587","TMF28",60724328.0,114.5],["11587","TMG27",22611991.0,122.95],["11587","TMG28",74403341.0,109.35],["11710","AL35",56982.0,64.039995],["11710","AO28",73044.0,79.880004],["11710","TZV27",68000.0,159100.0],["11710","TZV28",179453.0,128030.0],["11750","AO28",2134.0,79.880037],["11750","GOOGL",760.0,8370.0],["11750","IBIT",182.0,5955.0],["11750","IBM",170.0,29140.0],["11750","IRSA",610.0,2060.0],["11750","LOMA",274.0,3070.0],["11750","MCD",266.0,20640.0],["11750","MELI",153.0,22430.0],["11750","MU",18.0,226675.0],["11750","NVDA",341.0,10990.0],["11750","PAMP",280.0,4500.0],["11750","SNDK",1576.0,882.0],["11750","SPY",117.0,21410.0],["11750","SUPV",269.0,1771.0],["11750","TGSU2",84.0,7385.0],["11750","TMG27",4301216.0,122.95],["11750","TMG28",4693159.0,109.35],["11750","TSM",88.0,68975.0],["11750","TXMJ8",3012154.0,104.0],["11750","TZV28",25966.0,128030.0],["11750","TZX28",857152.0,365.45],["11287","T30A7",0,null]],"cuentas":{"11200":[-693358350.34,-160393.2,693358350.34,162146.45],"11710":[-13244364.75,-231671.07,13244364.75,232028.36],"11750":[-20273898.47,95.96,20273898.47,0],"11054":[-236623392.9,-142236.99,236623392.9,143432.94],"11287":[-826434786.25,7.79,826434786.25,0],"11587":[-287045725.06,0,287045725.06,0]},"cheques":{"11287":{"MAV011201404":[0.9974659787,"03/12/2026"],"MAV021201170":[0.996655207,"04/12/2026"],"MAV050101259":[0.9671523836,"07/01/2027"],"MAV060101209":[0.9682114578,"08/01/2027"],"MAV060301362":[0.9172548067,"10/03/2027"],"MAV061201162":[0.990375,"11/12/2026"],"MAV070100962":[0.9638198379,"11/01/2027"],"MAV071200850":[0.9908553485,"11/12/2026"],"MAV071200859":[0.9908245946,"11/12/2026"],"MAV080401414":[0.8928740643,"12/04/2027"],"MAV081200636":[0.9909454367,"11/12/2026"],"MAV100101369":[0.962162162,"13/01/2027"],"MAV111201276":[0.9869207769,"15/12/2026"],"MAV121201579":[0.986157459,"16/12/2026"],"MAV140101213":[0.9585047182,"18/01/2027"],"MAV151201743":[0.9860410555,"17/12/2026"],"MAV161201231":[0.9851226005,"18/12/2026"],"MAV170401388":[0.8863572164,"21/04/2027"],"MAV180301366":[0.9082365417,"22/03/2027"],"MAV200201465":[0.9280051213,"24/02/2027"],"MAV200301792":[0.9030573127,"29/03/2027"],"MAV221201210":[0.9772700916,"28/12/2026"],"MAV230501283":[0.8537253467,"27/05/2027"],"MAV250500785":[0.8408743817,"28/05/2027"],"MAV250601490":[0.8176156385,"29/06/2027"],"MAV260201163":[0.9233032577,"02/03/2027"],"MAV281101460":[0.9982484675,"02/12/2026"],"MAV281201024":[0.9738870928,"30/12/2026"]}}};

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
    const anterior = String(cfg_(ss).getRange(CFG.tenencias).getDisplayValue()).replace(/\//g, '-');
    ['Posiciones', 'Cuentas', 'Cheques'].forEach(n => respaldarHoja_(ss, n, 'Respaldo ' + anterior + ' ' + n));

    // Posiciones
    const X = ss.getSheetByName('Posiciones');
    const nX = Math.max(X.getLastRow() - 1, 1);
    const id = X.getRange(2, 1, nX, 3).getValues();
    const H = X.getRange(2, 8, nX, 1).getValues(), Lp = X.getRange(2, 12, nX, 1).getValues();
    const fila = {};
    id.forEach((r, i) => { if (r[2]) fila[String(r[0]) + '|' + String(r[2]).trim()] = i; });
    const faltan = [];
    let n = 0;
    C.posiciones.forEach(([cta, tk, cant, px]) => {
      const i = fila[cta + '|' + tk];
      if (i == null) { if (cant) faltan.push(cta + ' ' + tk); return; }
      H[i][0] = cant; if (px != null) Lp[i][0] = px; n++;
    });
    X.getRange(2, 8, nX, 1).setValues(H);
    X.getRange(2, 12, nX, 1).setValues(Lp);

    // Cuentas: C Efectivo ARS Nasini, D Efectivo USD Nasini, E Caución ARS, F Caución USD
    const K = ss.getSheetByName('Cuentas');
    const nK = Math.max(K.getLastRow() - 1, 1), ctas = K.getRange(2, 1, nK, 1).getValues();
    ctas.forEach((r, i) => { const v = C.cuentas[String(r[0])]; if (v) K.getRange(i + 2, 3, 1, 4).setValues([v]); });

    // Cheques
    const Q = ss.getSheetByName('Cheques');
    const borrar = [];
    if (Q.getLastRow() > 1) {
      const q = Q.getRange(2, 1, Q.getLastRow() - 1, 9).getValues();
      const zona = ss.getSpreadsheetTimeZone();   // fecha a medianoche en la zona de la planilla (la usa HOY())
      const parse = s => { const m = String(s || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? Utilities.parseDate(m[3] + '-' + m[2] + '-' + m[1], zona, 'yyyy-MM-dd') : null; };
      q.forEach((r, i) => {
        const lista = C.cheques[String(r[0])];
        if (!lista || !r[2]) return;
        const x = lista[String(r[2]).trim()];
        if (!x) { borrar.push(i + 2); return; }
        Q.getRange(i + 2, 9).setValue(x[0]);
        const liq = parse(x[1]); if (liq) Q.getRange(i + 2, 7).setValue(liq);
      });
      borrar.reverse().forEach(f => Q.deleteRow(f));
    }

    const G = cfg_(ss);
    G.getRange(CFG.tenencias).setValue("'" + C.fecha);   // como texto, igual que antes
    G.getRange('B3').setValue(C.mep);
    SpreadsheetApp.flush();
    P.setProperty('CARGA_NASINI', C.version);
    const msg = 'Resumen Nasini ' + C.fecha + ' cargado: ' + n + ' posiciones, ' + Object.keys(C.cuentas).length + ' cuentas, ' +
      borrar.length + ' cheques ya acreditados borrados.' + (faltan.length ? ' Sin fila en Posiciones: ' + faltan.join(', ') + '.' : '');
    estado_(ss, msg);
    return msg;
  } finally { lock.releaseLock(); }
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
