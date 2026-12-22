/**
 * Portal de clientes — fuente de datos
 *
 * Proyecto de Apps Script aparte de "Carteras en vivo": corre con la cuenta del dueño y lo puede llamar cualquiera, sin
 * iniciar sesión. Recibe el código del link personal del cliente (?codigo=...), lo busca en la hoja "Clientes" de la planilla
 * y, si está activo, devuelve solo la foto de esa cuenta (hoja "Portal", la arma Portal.gs del proyecto principal). Si el
 * mismo código figura en varias filas (un cliente con varias cuentas), devuelve las fotos de todas: { varias: true, cuentas }.
 * Con cualquier otro código devuelve el mismo error, sin decir si existe o si está desactivado.
 *
 * El ID de la planilla lo escribe la publicación automática en Config.gs (variable PLANILLA_ID del repositorio);
 * también se puede cargar como propiedad del script PLANILLA_ID.
 */

const NO_VALIDO = 'El link no es válido o fue desactivado. Por favor, consulte a su asesor.';

function doGet(e) {
  // El parámetro se llama "codigo": Apps Script se reserva "c" y responde con un error de Drive.
  const c = String((e && e.parameter && e.parameter.codigo) || '').trim();
  if (!c || !/^[A-Za-z0-9]{20,64}$/.test(c)) return salida_({ ok: false, error: NO_VALIDO });
  const ficha = String((e.parameter && e.parameter.ficha) || '').trim().toUpperCase();
  const informe = String((e.parameter && e.parameter.informe) || '').trim();
  if (informe) return salida_(/^[A-Za-z0-9_-]{10,100}$/.test(informe) ? informe_(c, informe) : { ok: false, error: NO_VALIDO });
  if (ficha) return salida_(/^[A-Z0-9]{1,12}$/.test(ficha) ? ficha_(c, ficha) : { ok: false, error: NO_VALIDO });
  return salida_(datos_(c));
}

function datos_(c) {
  const cache = CacheService.getScriptCache(), k = 'p_' + c, guardado = cache.get(k);
  if (guardado) return JSON.parse(guardado);
  let out;
  try {
    const ss = SpreadsheetApp.openById(planillaId_());
    const C = ss.getSheetByName('Clientes'), P = ss.getSheetByName('Portal');
    // Un mismo código puede estar en varias filas: un cliente con varias cuentas entra a todas con un solo link.
    const filas = C && C.getLastRow() > 1 ? C.getRange(2, 1, C.getLastRow() - 1, 4).getValues()
      .filter(r => String(r[2]).trim() === c && String(r[0]).trim() && !/^no$/i.test(String(r[3]).trim())) : [];
    if (!filas.length) out = { ok: false, error: NO_VALIDO };
    else {
      const fotos = P && P.getLastRow() > 1 ? P.getRange(2, 1, P.getLastRow() - 1, 3).getValues() : [];
      const cuentas = filas.map(f => {
        const cta = String(f[0]).trim(), foto = fotos.find(r => String(r[0]).trim() === cta);
        if (!foto) return null;
        const d = JSON.parse(foto[2]); if (f[1]) d.cliente = String(f[1]); return d;
      }).filter(Boolean);
      try { agregarHistoria_(ss, cuentas); } catch (e) { console.warn('Historial: ' + e.message); }
      try { agregarInformes_(ss, cuentas); } catch (e) { console.warn('Informes: ' + e.message); }
      if (!cuentas.length) out = { ok: false, error: 'Sus datos se están preparando. Vuelva a intentar en unos minutos.' };
      else if (cuentas.length === 1) { out = cuentas[0]; out.ok = true; }
      else out = { ok: true, varias: true, cliente: cuentas[0].cliente, cuentas };
    }
  } catch (err) {
    console.warn('Portal: ' + err.message);
    return { ok: false, error: 'No se pudieron obtener los datos en este momento. Vuelva a intentar en unos minutos.' };
  }
  try { cache.put(k, JSON.stringify(out), 60); } catch (err) { /* demasiado grande para la caché */ }
  return out;
}

// Evolución de cada cuenta (hoja "Historial portal", la llena Portal.gs): [fecha, total en pesos, total en dólares, variación %, MEP,
// 1 si es un cierre mensual de Nasini].
function agregarHistoria_(ss, cuentas) {
  const H = ss.getSheetByName('Historial portal');
  if (!H || H.getLastRow() < 2) return;
  const ctas = {}; cuentas.forEach(d => { ctas[d.cuenta] = d; d.historia = []; });
  const tz = ss.getSpreadsheetTimeZone(), n = v => typeof v === 'number' && isFinite(v) ? v : null;
  H.getRange(2, 1, H.getLastRow() - 1, Math.max(6, Math.min(7, H.getLastColumn()))).getValues().forEach(r => {
    const d = ctas[String(r[1]).trim()], f = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(r[0]).trim();
    if (d && /^\d{4}-\d\d-\d\d$/.test(f)) d.historia.push([f, n(r[2]), n(r[3]), n(r[4]), n(r[5])].concat(r[6] === 'Nasini' ? [1] : []));
  });
  cuentas.forEach(d => { d.historia.sort((a, b) => a[0] < b[0] ? -1 : 1); d.historia = d.historia.slice(-800); });
}

// Informes en PDF de cada cuenta (hoja "Informes portal", la llena Portal.gs): [{ id, tipo, per, tit }], el más nuevo primero.
function agregarInformes_(ss, cuentas) {
  const H = ss.getSheetByName('Informes portal');
  cuentas.forEach(d => { d.informes = []; });
  if (!H || H.getLastRow() < 2) return;
  H.getRange(2, 1, H.getLastRow() - 1, 5).getValues().forEach(r => {
    const ctas = String(r[0]).split(',').map(x => x.trim());
    cuentas.forEach(d => { if (ctas.indexOf(String(d.cuenta)) >= 0 && r[4]) d.informes.push({ id: String(r[4]), tipo: String(r[1]), per: String(r[2]), tit: String(r[3]) }); });
  });
}
// El PDF de un informe, solo si es de alguna cuenta del link: { ok, nombre, b64 }.
function informe_(c, id) {
  const d = datos_(c);
  if (!d.ok) return d;
  const inf = (d.cuentas || [d]).map(x => (x.informes || []).find(y => y.id === id)).find(Boolean);
  if (!inf) return { ok: false, error: 'No encontramos ese informe.' };
  try {
    const H = SpreadsheetApp.openById(planillaId_()).getSheetByName('Informes portal');
    const ids = H.getRange(2, 5, H.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
    const i = ids.indexOf(id);
    if (i < 0) return { ok: false, error: 'El informe ya no está disponible.' };
    const fila = i + 2, partes = Number(H.getRange(fila, 7).getValue()) || 0;
    if (!partes) return { ok: false, error: 'El informe ya no está disponible.' };
    return { ok: true, nombre: inf.tit + '.pdf', b64: H.getRange(fila, 8, 1, partes).getValues()[0].join('') };
  } catch (err) {
    console.warn('Informe: ' + err.message);
    return { ok: false, error: 'No se pudo obtener el informe en este momento.' };
  }
}

// Historia de precios de una especie para la ficha del portal: solo si está en alguna cuenta del link.
// Devuelve { ok, t, serie: [[fecha, cierre]], mep: [[fecha, MEP]] } (hoja "Precios portal", la llena Portal.gs).
function ficha_(c, t) {
  const d = datos_(c);
  if (!d.ok) return d;
  const tiene = (d.cuentas || [d]).some(x => (x.tenencias || []).some(y => String(y.t).toUpperCase() === t));
  if (!tiene) return { ok: false, error: 'No encontramos esa especie en su cartera.' };
  const cache = CacheService.getScriptCache(), k = 'f_' + t, g = cache.get(k);
  if (g) return JSON.parse(g);
  let out;
  try {
    const H = SpreadsheetApp.openById(planillaId_()).getSheetByName('Precios portal');
    const filas = H && H.getLastRow() > 1 ? H.getRange(2, 1, H.getLastRow() - 1, 3).getValues() : [];
    const fila = filas.find(r => String(r[0]).trim() === t), mep = filas.find(r => String(r[0]).trim() === '_MEP');
    out = { ok: true, t, serie: fila ? JSON.parse(fila[2]) : [], mep: mep ? JSON.parse(mep[2]) : [] };
  } catch (err) {
    console.warn('Ficha: ' + err.message);
    return { ok: false, error: 'No se pudo obtener la historia de precios en este momento.' };
  }
  try { cache.put(k, JSON.stringify(out), 1800); } catch (err) { /* demasiado grande para la caché */ }
  return out;
}

function planillaId_() {
  const p = PropertiesService.getScriptProperties().getProperty('PLANILLA_ID');
  const id = p || (typeof PLANILLA_ID !== 'undefined' ? PLANILLA_ID : '');
  if (!id) throw new Error('Falta el ID de la planilla (PLANILLA_ID).');
  return id;
}

function salida_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Correr una vez desde el editor para dar los permisos (acceso a la planilla) antes de la primera implementación.
function probar() {
  const ss = SpreadsheetApp.openById(planillaId_());
  console.log('Planilla: ' + ss.getName() + ' · hoja Clientes: ' + (ss.getSheetByName('Clientes') ? 'sí' : 'todavía no') +
    ' · hoja Portal: ' + (ss.getSheetByName('Portal') ? 'sí' : 'todavía no'));
}
