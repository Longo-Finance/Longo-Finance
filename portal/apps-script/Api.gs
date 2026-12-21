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
  return salida_(c && /^[A-Za-z0-9]{20,64}$/.test(c) ? datos_(c) : { ok: false, error: NO_VALIDO });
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

// Evolución diaria de cada cuenta (hoja "Historial portal", la llena Portal.gs): [fecha, total en pesos, total en dólares, variación %, MEP].
function agregarHistoria_(ss, cuentas) {
  const H = ss.getSheetByName('Historial portal');
  if (!H || H.getLastRow() < 2) return;
  const ctas = {}; cuentas.forEach(d => { ctas[d.cuenta] = d; d.historia = []; });
  const tz = ss.getSpreadsheetTimeZone(), n = v => typeof v === 'number' && isFinite(v) ? v : null;
  H.getRange(2, 1, H.getLastRow() - 1, 6).getValues().forEach(r => {
    const d = ctas[String(r[1]).trim()], f = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(r[0]).trim();
    if (d && /^\d{4}-\d\d-\d\d$/.test(f)) d.historia.push([f, n(r[2]), n(r[3]), n(r[4]), n(r[5])]);
  });
  cuentas.forEach(d => { d.historia.sort((a, b) => a[0] < b[0] ? -1 : 1); d.historia = d.historia.slice(-800); });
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
