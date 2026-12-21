/**
 * Portal de clientes — fuente de datos
 *
 * Proyecto de Apps Script aparte de "Carteras en vivo": corre con la cuenta del dueño y lo puede llamar cualquiera, sin
 * iniciar sesión. Recibe el código del link personal del cliente (?codigo=...), lo busca en la hoja "Clientes" de la planilla
 * y, si está activo, devuelve solo la foto de esa cuenta (hoja "Portal", la arma Portal.gs del proyecto principal).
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
    const fila = C && C.getLastRow() > 1 ? C.getRange(2, 1, C.getLastRow() - 1, 4).getValues().find(r => String(r[2]).trim() === c) : null;
    if (!fila || !String(fila[0]).trim() || /^no$/i.test(String(fila[3]).trim())) out = { ok: false, error: NO_VALIDO };
    else {
      const cta = String(fila[0]).trim();
      const foto = P && P.getLastRow() > 1 ? P.getRange(2, 1, P.getLastRow() - 1, 3).getValues().find(r => String(r[0]).trim() === cta) : null;
      if (!foto) out = { ok: false, error: 'Sus datos se están preparando. Vuelva a intentar en unos minutos.' };
      else { out = JSON.parse(foto[2]); out.ok = true; if (fila[1]) out.cliente = String(fila[1]); }
    }
  } catch (err) {
    console.warn('Portal: ' + err.message);
    return { ok: false, error: 'No se pudieron obtener los datos en este momento. Vuelva a intentar en unos minutos.' };
  }
  try { cache.put(k, JSON.stringify(out), 60); } catch (err) { /* demasiado grande para la caché */ }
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
