/**
 * Carga diaria de Nasini en la planilla, sin pasos a mano.
 *
 * Todos los días hábiles a las 18:00 el robot (nasini-auto/nasini.py) entra a Nasini en modo lectura, baja la posición y los
 * movimientos de cada cuenta y deja un archivo en Google Drive: carpeta "Nasini automático", archivo nasini_AAAAMMDD.json
 * (se borran los de más de 7 días). El robot corre en un servidor de GitHub, disparado por la planilla (RobotGitHub.gs);
 * la Mac queda de respaldo a las 18:45, solo si el archivo del día no llegó. El disparador de precios (cada 15 minutos) llama a cargarNasiniPendiente_(): si hay un
 * archivo nuevo, lo aplica una sola vez.
 *
 * Qué hace con el archivo (solo en las cuentas cuyo control dio bien: lo leído suma el "Total general" de Nasini):
 * - Movimientos: agrega las compras y ventas del día (para el precio promedio y la fecha de compra) y después saca las filas
 *   con fecha hasta la del archivo, porque ya están incluidas en las cantidades y el efectivo de Nasini.
 * - Posiciones: Cant. Nasini (H) y Precio Nasini (L) de cada especie; las que ya no figuran quedan en 0. Agrega la fila de las
 *   especies nuevas. El PPC actual (M, que suma las compras de Movimientos) pasa a ser el PPC base (K).
 * - Cuentas: Efectivo ARS/USD Nasini (neto de cauciones) y Caución ARS/USD.
 * - Cheques: factor y fecha de acreditación; agrega los nuevos y borra los que ya no están en custodia.
 * - Config: fecha de tenencias (B7, solo si se cargaron todas las cuentas) y MEP Nasini (B3).
 * - Hojas de consulta: "Movimientos Nasini" (todos los movimientos, sin duplicados) y "Patrimonio Nasini" (total por cuenta y día).
 * Antes de escribir guarda respaldos ocultos "Respaldo …" (se conservan los de las últimas 3 cargas).
 * Si una cuenta no pasa el control, o si en un día hábil a las 19:30 todavía no llegó el archivo, deja un aviso en Alertas.
 *
 * Menú Carteras → "Cargar posiciones de Nasini ahora": vuelve a aplicar el último archivo (y la primera vez pide el permiso
 * para leer Drive).
 */
const NASINI_CARPETA = 'Nasini automático';
const NASINI_FORMATO = 1;
const NASINI_AVISO_FALTA = 19 * 60 + 30;   // minutos: hora desde la que se avisa si no llegó el archivo del día
const NASINI_RESPALDOS = 3;                // cargas cuyos respaldos ocultos se conservan
const HOJA_MOV_NASINI = 'Movimientos Nasini';
const ENC_MOV_NASINI = ['Cuenta', 'Fecha conc.', 'Fecha liq.', 'Comprobante', 'Tipo', 'Especie', 'Cantidad', 'Precio / tasa', 'Moneda',
  'Bruto', 'Gastos', 'Neto', 'Subcuenta', 'Descripción', 'Archivo'];
const HOJA_PATRIMONIO = 'Patrimonio Nasini';
const ENC_PATRIMONIO = ['Fecha', 'Cuenta', 'Total general ARS (Nasini)', 'MEP', 'Control'];

function cargarResumenNasini() { SpreadsheetApp.getUi().alert(cargarNasini_(true)); }

// La llama el disparador de precios.
function cargarNasiniPendiente_() {
  try {
    const P = PropertiesService.getScriptProperties();
    if (P.getProperty('FECHAS_CHEQUES') !== '1') corregirFechasCheques_();
    cargarNasini_(false);
  } catch (e) { try { estado_(SpreadsheetApp.getActive(), 'Error al cargar Nasini: ' + e.message); } catch (x) {} }
}

// ---------------------------------------------------------------- Drive
function carpetaNasini_() {
  const P = PropertiesService.getScriptProperties(), id = P.getProperty('NASINI_CARPETA_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* se busca de nuevo */ } }
  const it = DriveApp.getFoldersByName(NASINI_CARPETA);
  let mejor = null;
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && (!mejor || f.getLastUpdated() > mejor.getLastUpdated())) mejor = f; }
  if (mejor) P.setProperty('NASINI_CARPETA_ID', mejor.getId());
  return mejor;
}
// Archivos nasini_AAAAMMDD.json de la carpeta, del más viejo al más nuevo: [{ fecha: 'yyyy-MM-dd', file }]
function archivosNasini_(carpeta) {
  const out = [], it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next(), m = f.getName().match(/^nasini_(\d{4})(\d\d)(\d\d)\.json$/);
    if (m && !f.isTrashed()) out.push({ fecha: m[1] + '-' + m[2] + '-' + m[3], file: f });
  }
  return out.sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);
}
function leerArchivoNasini_(x) {
  const C = JSON.parse(x.file.getBlob().getDataAsString('UTF-8'));
  if (C.formato !== NASINI_FORMATO) throw new Error(x.file.getName() + ': formato ' + C.formato + ' (se esperaba ' + NASINI_FORMATO + ')');
  if (C.fecha !== x.fecha) throw new Error(x.file.getName() + ': la fecha de adentro (' + C.fecha + ') no coincide con el nombre');
  return C;
}

// ---------------------------------------------------------------- carga
function cargarNasini_(forzar) {
  const ss = SpreadsheetApp.getActive(), P = PropertiesService.getScriptProperties();
  const carpeta = carpetaNasini_();
  if (!carpeta) return 'No se encontró en Drive la carpeta "' + NASINI_CARPETA + '". La crea la Mac la primera vez que corre nasini.py diario.';
  const todos = archivosNasini_(carpeta);
  const ultimaFecha = P.getProperty('NASINI_FECHA') || '', ultimaVersion = P.getProperty('NASINI_VERSION') || '';
  avisarSiFalta_(ss, ultimaFecha, todos);
  if (!todos.length) return 'La carpeta "' + NASINI_CARPETA + '" no tiene archivos todavía.';
  // Pendientes: los posteriores al último aplicado. Si se forzó, al menos el último.
  let pend = todos.filter(x => x.fecha > ultimaFecha);
  if (forzar && !pend.length) pend = [todos[todos.length - 1]];
  const ultimoArchivo = todos[todos.length - 1];
  if (!pend.length && ultimoArchivo.fecha === ultimaFecha && !forzar) {
    // Mismo día corrido de nuevo en la Mac (otra versión): se vuelve a aplicar.
    if (ultimoArchivo.file.getLastUpdated().getTime() <= Number(P.getProperty('NASINI_LEIDO') || 0)) return 'Sin archivos nuevos de Nasini.';
    pend = [ultimoArchivo];
  }
  if (!pend.length) return 'Sin archivos nuevos de Nasini.';

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'Otra carga está en curso.';
  try {
    const cargas = pend.map(leerArchivoNasini_);
    const C = cargas[cargas.length - 1];
    P.setProperty('NASINI_LEIDO', String(Date.now()));
    if (C.version === ultimaVersion && !forzar) return 'El archivo de Nasini del ' + C.fecha + ' ya estaba cargado.';
    const msg = aplicarNasini_(ss, cargas);
    P.setProperties({ NASINI_FECHA: C.fecha, NASINI_VERSION: C.version });
    estado_(ss, msg);
    return msg;
  } finally { lock.releaseLock(); }
}

// Aplica la última carga (posiciones) y los movimientos de todas las cargas pendientes.
function aplicarNasini_(ss, cargas) {
  const C = cargas[cargas.length - 1];
  const zona = ss.getSpreadsheetTimeZone();   // fechas a medianoche en la zona de la planilla (la usa HOY())
  const dia = s => { const m = String(s || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/), k = m ? m[3] + '-' + m[2] + '-' + m[1] : String(s || '');
    return /^\d{4}-\d\d-\d\d$/.test(k) ? Utilities.parseDate(k, zona, 'yyyy-MM-dd') : null; };
  const X = ss.getSheetByName('Posiciones'), Q = ss.getSheetByName('Cheques'), Kc = ss.getSheetByName('Cuentas'), M = ss.getSheetByName('Movimientos');
  const nX = Math.max(X.getLastRow() - 1, 1);
  const plan = planNasini_(C, X.getRange(2, 1, nX, 12).getValues(),
    Q.getLastRow() > 1 ? Q.getRange(2, 1, Q.getLastRow() - 1, 3).getValues() : [],
    Kc.getRange(2, 1, Math.max(Kc.getLastRow() - 1, 1), 2).getValues());
  const movs = movimientosNasini_(cargas);

  // Hojas de consulta (todas las cuentas, aunque no hayan pasado el control).
  const nHist = registrarMovimientos_(ss, movs, dia);
  cargas.forEach(x => registrarPatrimonio_(ss, x, dia));
  if (!plan.ctas.length) {
    avisoNasini_(ss, C, plan);
    return 'Nasini ' + fechaDmy_(C.fecha) + ': ninguna cuenta pasó el control; no se tocaron las posiciones. ' + plan.fallas.join(' · ');
  }

  // Respaldo de cómo estaba todo antes de cargar este día (si el día se vuelve a cargar, queda el primero).
  const marca = fechaDmy_(C.fecha).replace(/\//g, '-');
  ['Posiciones', 'Cuentas', 'Cheques', 'Movimientos'].forEach(n => respaldarHoja_(ss, n, 'Respaldo ' + marca + ' ' + n));
  podarRespaldos_(ss);

  // 1) Compras y ventas a Movimientos (para el PPC y la fecha de compra) y filas de las especies nuevas.
  const nOps = agregarOperaciones_(M, movs.filter(m => plan.ctas.includes(m.cuenta)), dia);
  const nuevas = agregarFilas_(X, plan.nuevas.map(([cta, cli, tk, ins, cla, mon, div, px]) =>
    ({ clave: cta + '|' + tk, valores: { 1: cta, 2: cli, 3: tk, 4: ins, 5: cla, 6: mon, 7: div, 8: 0, 11: px, 12: px } })),
    r => String(r[0]).trim() + '|' + String(r[2]).trim(), 3);
  SpreadsheetApp.flush();
  try { fechasCompraNuevas_(ss, plan, movs, dia); sincronizarFechasCompra_(ss); } catch (e) { console.warn('Fechas de compra: ' + e.message); }

  // 2) Posiciones: cantidades y precios de Nasini; el PPC actual pasa a PPC base.
  const n2 = Math.max(X.getLastRow() - 1, 1);
  const id = X.getRange(2, 1, n2, 3).getValues();
  const H = X.getRange(2, 8, n2, 1).getValues(), K = X.getRange(2, 11, n2, 1).getValues(),
        Lp = X.getRange(2, 12, n2, 1).getValues(), Mp = X.getRange(2, 13, n2, 1).getValues();
  const fila = {};
  id.forEach((r, i) => {
    if (!r[2]) return;
    const cta = String(r[0]).trim();
    fila[cta + '|' + String(r[2]).trim()] = i;
    if (plan.ctas.includes(cta) && typeof Mp[i][0] === 'number' && Mp[i][0] > 0) K[i][0] = Mp[i][0];
  });
  const faltan = [];
  let n = 0;
  plan.posiciones.forEach(([cta, tk, cant, px]) => {
    const i = fila[cta + '|' + tk];
    if (i == null) { if (cant) faltan.push(cta + ' ' + tk); return; }
    H[i][0] = cant; if (px != null) Lp[i][0] = px; n++;
  });
  X.getRange(2, 8, n2, 1).setValues(H);
  X.getRange(2, 11, n2, 1).setValues(K);
  X.getRange(2, 12, n2, 1).setValues(Lp);

  // 3) Cuentas: C Efectivo ARS Nasini, D Efectivo USD Nasini, E Caución ARS, F Caución USD.
  const filasCta = Kc.getRange(2, 1, Math.max(Kc.getLastRow() - 1, 1), 1).getValues();
  filasCta.forEach((r, i) => { const v = plan.cuentas[String(r[0]).trim()]; if (v) Kc.getRange(i + 2, 3, 1, 4).setValues([v]); });

  // 4) Cheques: factor y acreditación; borra los que ya no están en custodia; agrega los nuevos.
  const borrar = [];
  if (Q.getLastRow() > 1) {
    const q = Q.getRange(2, 1, Q.getLastRow() - 1, 9).getValues();
    q.forEach((r, i) => {
      const lista = plan.cheques[String(r[0]).trim()];
      if (!lista || !r[2]) return;
      const x = lista[String(r[2]).trim()];
      if (!x) { borrar.push(i + 2); return; }
      if (x[0] != null) Q.getRange(i + 2, 9).setValue(x[0]);
      const liq = dia(x[1]); if (liq) Q.getRange(i + 2, 7).setValue(liq);
    });
    borrar.reverse().forEach(f => Q.deleteRow(f));
  }
  const nCh = agregarFilas_(Q, plan.chequesNuevos.map(([cta, cod, cli, lib, nro, vto, liq, nom, fac]) =>
    ({ clave: cod, valores: { 1: cta, 2: cli, 3: cod, 4: lib, 5: nro ? Number(nro) : '', 6: dia(vto) || '', 7: dia(liq) || '', 8: nom, 9: fac } })),
    r => String(r[2]).trim(), 3);

  // 5) Movimientos: saca los de estas cuentas hasta la fecha del archivo (ya están en lo que informa Nasini).
  const nMov = limpiarMovimientos_(ss, new Set(plan.ctas), dia(C.fecha));

  // 6) Config: la fecha de tenencias se mueve solo si se cargaron todas las cuentas (si no, las que faltan siguen
  //    sumando sus movimientos desde la fecha anterior).
  const G = cfg_(ss);
  if (plan.completas) G.getRange(CFG.tenencias).setValue("'" + fechaDmy_(C.fecha));   // como texto, igual que antes
  if (C.mep) G.getRange('B3').setValue(C.mep);
  SpreadsheetApp.flush();
  avisoNasini_(ss, C, plan);
  return 'Nasini ' + fechaDmy_(C.fecha) + ' cargado: ' + plan.ctas.length + ' cuentas, ' + n + ' posiciones (' + nuevas + ' nuevas), ' +
    nOps + ' operaciones, ' + nCh + ' cheques nuevos, ' + borrar.length + ' cheques acreditados borrados, ' + nMov + ' movimientos ya incluidos, ' +
    nHist + ' movimientos al historial.' + (faltan.length ? ' Sin fila en Posiciones: ' + faltan.join(', ') + '.' : '') +
    (plan.fallas.length ? ' Sin cargar: ' + plan.fallas.join(' · ') : '');
}

// Qué hay que escribir, a partir del archivo y de lo que ya tiene la planilla (sin tocarla).
// filasPos: Posiciones A:L · filasCheques: Cheques A:C · filasCuentas: Cuentas A:B.
function planNasini_(C, filasPos, filasCheques, filasCuentas) {
  const esCta = c => /^\d+$/.test(String(c).trim());
  const ctasPlanilla = filasCuentas.map(r => String(r[0]).trim()).filter(esCta);
  const cliente = {}, catalogo = {}, tiene = {}, chequesYa = {};
  filasCuentas.forEach(r => { if (esCta(r[0]) && r[1]) cliente[String(r[0]).trim()] = r[1]; });
  filasPos.forEach(r => {
    const cta = String(r[0]).trim(), tk = String(r[2]).trim();
    if (!tk) return;
    if (!cliente[cta] && r[1]) cliente[cta] = r[1];
    if (!catalogo[tk]) catalogo[tk] = { instrumento: r[3], clase: r[4], moneda: r[5], divisor: Number(r[6]) || 1 };
    (tiene[cta] = tiene[cta] || []).push(tk);
  });
  filasCheques.forEach(r => { if (r[2]) (chequesYa[String(r[0]).trim()] = chequesYa[String(r[0]).trim()] || new Set()).add(String(r[2]).trim()); });

  const plan = { ctas: [], posiciones: [], nuevas: [], cuentas: {}, cheques: {}, chequesNuevos: [], fallas: [], completas: false };
  Object.keys(C.cuentas || {}).sort().forEach(cta => {
    const R = C.cuentas[cta], ctl = R.control || {};
    if (!ctl.ok) {
      const ar = v => typeof v === 'number' ? Math.round(v).toLocaleString('es-AR') : '—';
      plan.fallas.push(cta + ': ' + (ctl.motivo || 'lo leído (' + ar(ctl.suma_leida) + ') no coincide con el Total general de Nasini (' + ar(ctl.total_nasini) + ')') + '; no se cargó');
      return;
    }
    plan.ctas.push(cta);
    const esp = R.especies || {};
    Object.keys(esp).sort().forEach(tk => {
      const e = esp[tk];
      plan.posiciones.push([cta, tk, e.cantidad, e.precio == null ? null : e.precio]);
      if (!(tiene[cta] || []).includes(tk)) {
        const t = catalogo[tk] || {};
        const bono = ['Bonos', 'Letras', 'ONs'].includes(t.clase || e.clase);
        plan.nuevas.push([cta, cliente[cta] || '', tk, t.instrumento || e.nombre || tk, t.clase || e.clase, t.moneda || e.moneda,
          t.divisor || (bono ? 100 : 1), e.precio == null ? '' : e.precio]);
      }
    });
    (tiene[cta] || []).forEach(tk => { if (!esp[tk]) plan.posiciones.push([cta, tk, 0, null]); });
    const ef = R.efectivo || {};
    plan.cuentas[cta] = [ef.ars || 0, ef.usd || 0, ef.caucion_ars || 0, ef.caucion_usd || 0];
    const ch = R.cheques || {};
    plan.cheques[cta] = {};
    Object.keys(ch).forEach(cod => {
      const x = ch[cod];
      plan.cheques[cta][cod] = [x.factor == null ? null : x.factor, x.liq || ''];
      if (!(chequesYa[cta] && chequesYa[cta].has(cod)))
        plan.chequesNuevos.push([cta, cod, cliente[cta] || '', x.librador || '', x.numero || '', x.vto || '', x.liq || '', x.nominal || 0, x.factor == null ? '' : x.factor]);
    });
  });
  // Fallas de la Mac (movimientos o posiciones que no se pudieron bajar); las de control ya están arriba por cuenta.
  (C.fallas || []).forEach(f => { const m = String(f).match(/^posiciones (\d+):/); if (!(m && plan.fallas.some(x => x.indexOf(m[1] + ':') === 0))) plan.fallas.push(f); });
  ctasPlanilla.forEach(cta => { if (!C.cuentas || !C.cuentas[cta]) plan.fallas.push(cta + ': no vino en el archivo; no se cargó'); });
  plan.completas = plan.ctas.length > 0 && ctasPlanilla.every(c => plan.ctas.includes(c));
  plan.fallas = [...new Set(plan.fallas)];
  return plan;
}

// Especies nuevas en una cuenta: fecha de compra = primera compra que trae Nasini (no pisa lo que ya esté en la hoja).
function fechasCompraNuevas_(ss, plan, movs, dia) {
  const ya = leerCompras_(ss), filas = [];
  plan.nuevas.forEach(([cta, , tk]) => {
    const k = cta + '|' + String(tk).toUpperCase();
    if (ya[k]) return;
    const f = movs.filter(m => m.cuenta === cta && m.tipo === 'Compra' && String(m.especie).toUpperCase() === String(tk).toUpperCase() && m.fecha)
      .map(m => m.fecha).sort()[0];
    if (!f) return;
    ya[k] = {};
    filas.push([cta, tk, new Date(f + 'T12:00:00-03:00'), '', '', '', 'Tomada de los movimientos de Nasini']);
  });
  if (filas.length) { const sh = hojaCompras_(ss); sh.getRange(sh.getLastRow() + 1, 1, filas.length, 7).setValues(filas); }
  return filas.length;
}

// Movimientos de todas las cargas, sin repetir (el solapamiento de un día entre corridas trae algunos dos veces).
function movimientosNasini_(cargas) {
  const out = [], ya = new Set();
  cargas.forEach(C => Object.keys(C.movimientos || {}).forEach(cta => (C.movimientos[cta] || []).forEach(m => {
    const k = claveMovNasini_(cta, m.subcuenta, m.moneda, m.comprobante, m.descripcion, m.neto);
    if (ya.has(k)) return;
    ya.add(k);
    out.push(Object.assign({ cuenta: cta, archivo: C.fecha }, m));
  })));
  return out;
}
function claveMovNasini_(cta, sub, mon, comp, desc, neto) {
  return [String(cta).trim(), sub || '', mon || '', comp || '', String(desc || '').trim(), neto == null || neto === '' ? '' : Math.round(Number(neto) * 100)].join('|');
}

// Compras y ventas de títulos a la hoja Movimientos (A Fecha, B Cuenta, C Especie, D Tipo, E Cantidad, F Precio, I Nota).
function agregarOperaciones_(M, movs, dia) {
  const ops = movs.filter(m => (m.tipo === 'Compra' || m.tipo === 'Venta') && m.especie && Number(m.cantidad));
  if (!ops.length) return 0;
  const nota = m => 'Nasini automático · ' + (m.comprobante || 's/comprobante') + ' · ' + m.especie;
  const n = Math.max(M.getLastRow() - 1, 1);
  const ya = new Set(M.getRange(2, 1, n, 9).getValues().filter(r => r[1] !== '' && r[1] != null).map(r => String(r[1]).trim() + '|' + String(r[8])));
  let libre = M.getRange(2, 2, n, 1).getValues().findIndex(r => r[0] === '' || r[0] == null);
  libre = libre < 0 ? n + 2 : libre + 2;
  const nc = M.getLastColumn(), f2 = M.getRange(2, 1, 1, nc).getFormulasR1C1()[0];
  let k = 0;
  ops.forEach(m => {
    const clave = m.cuenta + '|' + nota(m);
    if (ya.has(clave)) return;
    ya.add(clave);
    if (libre > M.getMaxRows()) M.insertRowsAfter(M.getMaxRows(), 1);
    const fx = M.getRange(libre, 1, 1, nc).getFormulasR1C1()[0];   // fórmulas de la fila 2 (moneda, importe…) si faltan
    f2.forEach((f, j) => { if (f && !fx[j] && j > 5 && j !== 8) M.getRange(libre, j + 1).setFormulaR1C1(f); });
    const precio = typeof m.precio === 'number' ? m.precio : '';
    M.getRange(libre, 1, 1, 6).setValues([[dia(m.fecha) || '', m.cuenta, m.especie, m.tipo, Math.abs(Number(m.cantidad)), precio]]);
    M.getRange(libre, 9).setValue(nota(m));
    libre++; k++;
  });
  return k;
}

// Historial completo de movimientos (todas las clases: operaciones, cauciones, rentas, gastos, transferencias…).
function registrarMovimientos_(ss, movs, dia) {
  if (!movs.length) return 0;
  const sh = hoja_(ss, HOJA_MOV_NASINI, ENC_MOV_NASINI);
  const n = sh.getLastRow() - 1;
  const ya = new Set(n > 0 ? sh.getRange(2, 1, n, 14).getValues().map(r => claveMovNasini_(r[0], r[12], r[8], r[3], r[13], r[11])) : []);
  const filas = [];
  movs.forEach(m => {
    const k = claveMovNasini_(m.cuenta, m.subcuenta, m.moneda, m.comprobante, m.descripcion, m.neto);
    if (ya.has(k)) return;
    ya.add(k);
    const v = x => x == null ? '' : x;
    filas.push([m.cuenta, dia(m.fecha) || '', dia(m.liquidacion) || '', v(m.comprobante), v(m.tipo), v(m.especie), v(m.cantidad), v(m.precio), v(m.moneda),
      v(m.bruto), v(m.gastos), v(m.neto), v(m.subcuenta), v(m.descripcion), m.archivo]);
  });
  if (!filas.length) return 0;
  filas.sort((a, b) => (a[1] || 0) - (b[1] || 0));
  sh.getRange(sh.getLastRow() + 1, 1, filas.length, filas[0].length).setValues(filas);
  sh.getRange('B:C').setNumberFormat('dd/mm/yyyy');
  return filas.length;
}

// Total general de Nasini por cuenta y día (una fila por cuenta y fecha; si se vuelve a cargar el día, se reemplaza).
function registrarPatrimonio_(ss, C, dia) {
  const sh = hoja_(ss, HOJA_PATRIMONIO, ENC_PATRIMONIO);
  const zona = ss.getSpreadsheetTimeZone();
  const f = dia(C.fecha), clave = r => (r[0] instanceof Date ? Utilities.formatDate(r[0], zona, 'yyyy-MM-dd') : fechaK_(r[0])) + '|' + String(r[1]).trim();
  const n = sh.getLastRow() - 1, v = n > 0 ? sh.getRange(2, 1, n, 5).getValues() : [];
  const idx = {};
  v.forEach((r, i) => { idx[clave(r)] = i; });
  const nuevas = [];
  Object.keys(C.cuentas || {}).sort().forEach(cta => {
    const ctl = C.cuentas[cta].control || {};
    if (ctl.total_nasini == null) return;
    const fila = [f, cta, ctl.total_nasini, C.mep || '', ctl.ok ? 'OK' : 'No coincide'];
    const i = idx[C.fecha + '|' + cta];
    if (i != null) v[i] = fila; else nuevas.push(fila);
  });
  if (n > 0) sh.getRange(2, 1, n, 5).setValues(v);
  if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 5).setValues(nuevas);
  sh.getRange('A:A').setNumberFormat('dd/mm/yyyy');
}

// ---------------------------------------------------------------- avisos
function alertaNasini_(ss, clave, titulo, detalle, cuentas) {
  const A = ss.getSheetByName('Alertas');
  if (!A) return;
  const ya = A.getLastRow() > 1 ? A.getRange(2, 7, A.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
  if (ya.includes(clave)) return;
  A.insertRowAfter(1);
  A.getRange(2, 1, 1, 7).setValues([[new Date(), 'Nasini', titulo, detalle, cuentas || '', '', clave]]);
}
function avisoNasini_(ss, C, plan) {
  if (!plan.fallas.length) return;
  alertaNasini_(ss, 'NAS-' + C.version, 'Nasini ' + fechaDmy_(C.fecha) + ': cuentas sin actualizar',
    plan.fallas.map(f => '- ' + f).join('\n') + '\n\nEsas cuentas quedaron con la posición anterior más los movimientos registrados. ' +
    'Revisar el aviso de la Mac y la carpeta de errores del robot (Application Support/nasini-auto/trabajo/errores); se puede volver a correr nasini.py diario.',
    [...new Set(plan.fallas.map(f => (f.match(/\d{5}/) || [''])[0]).filter(Boolean))].join(', '));
}
// En un día hábil, desde las 19:30, si todavía no llegó el archivo del día (y la carpeta ya existe).
function avisarSiFalta_(ss, ultimaFecha, todos) {
  const ahora = new Date(), min = +Utilities.formatDate(ahora, TZ, 'H') * 60 + +Utilities.formatDate(ahora, TZ, 'm'), hoy = hoyK_();
  if (!diaHabil_() || min < NASINI_AVISO_FALTA || ultimaFecha >= hoy || todos.some(x => x.fecha === hoy)) return;
  alertaNasini_(ss, 'NASFALTA-' + hoy, 'Nasini ' + fechaDmy_(hoy) + ': no llegó el archivo del día',
    'Ni el robot de GitHub ni la Mac dejaron todavía el archivo de hoy en Drive (carpeta "' + NASINI_CARPETA + '"). Las posiciones siguen al ' +
    (ultimaFecha ? fechaDmy_(ultimaFecha) : 'último resumen cargado') + ' más los movimientos registrados.\n' +
    'Se puede correr desde el menú Carteras → "Correr el robot de Nasini ahora (GitHub)" (revisar también las alertas del robot), o en la Mac con nasini.py diario.', '');
}
function fechaDmy_(k) { const m = String(k).match(/^(\d{4})-(\d\d)-(\d\d)$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(k); }

// ---------------------------------------------------------------- utilidades de hoja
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
// Conserva los respaldos de las últimas NASINI_RESPALDOS cargas y borra los más viejos.
function podarRespaldos_(ss) {
  const hojas = ss.getSheets().map(s => ({ s, m: s.getName().match(/^Respaldo (\d\d)-(\d\d)-(\d{4}) /) })).filter(x => x.m);
  const fechas = [...new Set(hojas.map(x => x.m[3] + x.m[2] + x.m[1]))].sort().reverse();
  const quedan = new Set(fechas.slice(0, NASINI_RESPALDOS));
  hojas.forEach(x => { if (!quedan.has(x.m[3] + x.m[2] + x.m[1])) ss.deleteSheet(x.s); });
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
