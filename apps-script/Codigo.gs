/**
 * Carteras en vivo — Google Apps Script
 *
 * - actualizarPrecios(): cada 15 min, lunes a viernes 10:30–18:15 (hora Argentina; BYMA opera acciones y CEDEARs hasta las 18:00),
 *   trae precios de Rava. Fuera de la rueda de Nueva York guarda además la evolución de ADRs y futuros (after-hours, overnight y premarket).
 * - revisarAlertas(): todos los días a las 9, registra en la pestaña Alertas los cheques que se acreditan ese día.
 * - generarPremarket() cada 30 min entre 8:00 y 11:30, generarPostmarket() cada 30 min entre 18:00 y 20:00 (lunes a viernes;
 *   fuera de esas franjas no hace nada) y generarSemanal() lunes 8:00:
 *   arman los informes con datos públicos (Rava, TradingView, DolarApi, ArgentinaDatos), diarios y portales (Ámbito, Infobae,
 *   El Cronista, iProfesional, La Nación, CNBC, MarketWatch, Yahoo Finance, Google Noticias) y, si están configurados, X y la portada con Claude.
 * - Nasini: la Mac deja cada día hábil a las 18:00 un archivo en Drive (carpeta "Nasini automático") con la posición y los
 *   movimientos de cada cuenta; el disparador de precios lo aplica solo (CargaNasini.gs).
 * - doGet(): sirve la página web (Portfolio, Alertas e Informes).
 * - Portal de clientes (Portal.gs): foto de la cartera y de los informes de cada cliente para su link personal.
 *
 * No envía mails. Instalación: menú Carteras → "Instalar automatizaciones" (una sola vez).
 */

const TZ = 'America/Argentina/Buenos_Aires';
const RAVA_URL = 'https://mercado.rava.com/api/prices/arg';
const CLASES_PRECIO = ['Acciones', 'CEDEARs', 'Bonos', 'Letras', 'ONs'];
const CLASES_BONO = ['Bonos', 'Letras', 'ONs'];
const RAVA_USD = { BPOC7: 'BPC7D', BPOD7: 'BPD7D' };   // BOPREAL en USD
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const CFG = { mepVivo: 'B2', mepUsado: 'B4', actualizado: 'B5', tenencias: 'B7', alertasActivas: 'B8', diasProx: 'B9', estado: 'B10' };
const HANDLERS = ['actualizarPrecios', 'revisarAlertas', 'avisoCheques', 'generarPremarket', 'generarPostmarket', 'generarSemanal', 'balancesIA'];

// ================================================================ menú e instalación
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Carteras')
    .addItem('Actualizar precios ahora', 'actualizarPreciosAhora')
    .addItem('Revisar alertas ahora', 'revisarAlertasAhora')
    .addItem('Cargar posiciones de Nasini ahora', 'cargarResumenNasini')
    .addItem('Correr el robot de Nasini ahora (GitHub)', 'correrRobotGitHubAhora')
    .addItem('Informes trimestrales o anuales (GitHub)', 'informesPeriodoGitHub')
    .addItem('Evolución del patrimonio desde Nasini (GitHub)', 'historialNasiniGitHub')
    .addItem('Actualizar pagos de bonos (renta y amortización)', 'pagosBonosAhora')
    .addSeparator()
    .addItem('Generar informe premarket', 'premarketAhora')
    .addItem('Generar informe postmarket', 'postmarketAhora')
    .addItem('Generar informe semanal', 'semanalAhora')
    .addItem('Analizar balances de empresas en cartera', 'balancesIAAhora')
    .addItem('Generar informe de oportunidades', 'oportunidadesAhora')
    .addSeparator()
    .addItem('Portal de clientes: generar links', 'generarLinksPortal')
    .addSeparator()
    .addItem('Configurar la clave de Claude', 'configurarClaude')
    .addItem('Configurar Invertir Online', 'configurarIOL')
    .addItem('Conectar el robot de GitHub', 'configurarRobotGitHub')
    .addItem('Instalar automatizaciones', 'instalar')
    .addToUi();
}

// Versión de los disparadores: al cambiar horarios en el código, subir este número. El disparador de precios
// (que corre cada 15 minutos) detecta la versión nueva y reinstala todo solo, sin pasar por el menú.
const VERSION_DISPARADORES = 4;

function instalar() {
  crearDisparadores_();
  const r = [actualizarPrecios_(true), revisarAlertas_(), generarInforme_('premarket', true), generarInforme_('postmarket', true), generarInforme_('semanal', true)];
  SpreadsheetApp.getUi().alert('Automatizaciones instaladas:\n· Precios cada 15 minutos en horario de mercado\n· Alertas de cheques 9:00 h\n· Informe premarket cada 30 min de 8:00 a 11:30 h y postmarket cada 30 min de 18:00 a 20:00 h (lunes a viernes)\n· Informe semanal los lunes 8:00 h\n· Análisis de balances de empresas en cartera desde las 21:00 h\n\n' + r.join('\n'));
}
function crearDisparadores_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (HANDLERS.includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('actualizarPrecios').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('revisarAlertas').timeBased().atHour(9).nearMinute(0).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger('generarPremarket').timeBased().everyMinutes(30).create();    // solo actúa de 8:00 a 11:30
  ScriptApp.newTrigger('generarPostmarket').timeBased().everyMinutes(30).create();   // solo actúa de 18:00 a 20:00
  ScriptApp.newTrigger('generarSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).nearMinute(0).inTimezone(TZ).create();
  ScriptApp.newTrigger('balancesIA').timeBased().everyHours(1).create();   // manda a analizar desde las 21 h y recoge los resultados
  hoja_(SpreadsheetApp.getActive(), 'Agenda', ['Fecha', 'Hora', 'Evento', 'Importancia (Alta/Media)']);   // eventos locales del calendario
  PropertiesService.getScriptProperties().setProperty('VERSION_DISPARADORES', String(VERSION_DISPARADORES));
}
// La llama el disparador de precios: si el código trae disparadores nuevos, los reinstala.
function sincronizarDisparadores_() {
  const P = PropertiesService.getScriptProperties();
  if (+P.getProperty('VERSION_DISPARADORES') === VERSION_DISPARADORES) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    if (+P.getProperty('VERSION_DISPARADORES') !== VERSION_DISPARADORES) {
      crearDisparadores_();
      // Con la versión nueva publicada, regenera en el momento el informe que esté en su franja horaria.
      ['premarket', 'postmarket'].forEach(t => { if (enVentana_(t)) generarInforme_(t, false); });
    }
  }
  catch (e) { console.warn('No se pudieron actualizar los disparadores: ' + e.message); }
  finally { lock.releaseLock(); }
}

function actualizarPreciosAhora() { SpreadsheetApp.getUi().alert(actualizarPrecios_(true)); }
function revisarAlertasAhora() { SpreadsheetApp.getUi().alert(revisarAlertas_()); }
function premarketAhora() { SpreadsheetApp.getUi().alert(generarInforme_('premarket', true)); }
function postmarketAhora() { SpreadsheetApp.getUi().alert(generarInforme_('postmarket', true)); }
function semanalAhora() { SpreadsheetApp.getUi().alert(generarInforme_('semanal', true)); }

function cfg_(ss) { return ss.getSheetByName('Config'); }
function estado_(ss, msg) { cfg_(ss).getRange(CFG.estado).setValue(Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm') + ' · ' + msg); }

// ================================================================ precios
function actualizarPrecios() {   // la llama el disparador
  sincronizarDisparadores_(); try { hojaBalances_(SpreadsheetApp.getActive()); } catch (e) { /* sin acceso */ } try { registrarFueraDeRueda_(); } catch (e) { console.warn('Fuera de la rueda: ' + e.message); } robotGitHub_(); cargarNasiniPendiente_(); actualizarPrecios_(false);
  try { pedidosPendientes_(); } catch (e) { console.warn('Pedidos: ' + e.message); }
  try { cargarFechasPendiente_(); } catch (e) { console.warn('Carga de fechas de compra: ' + e.message); }
  try { sincronizarFechasCompra_(SpreadsheetApp.getActive()); } catch (e) { console.warn('Fechas de compra: ' + e.message); }
  try { actualizarPagosBonos_(SpreadsheetApp.getActive(), false); } catch (e) { console.warn('Pagos de bonos: ' + e.message); }
  try { actualizarPortal_(SpreadsheetApp.getActive()); } catch (e) { console.warn('Portal de clientes: ' + e.message); }
}

// Pedidos puntuales desde el repositorio: para generar un informe ya, sin pasar por el menú, se cambia el valor de su clave
// (por ejemplo, la fecha del pedido). El disparador de precios lo ve en menos de 15 minutos y lo corre una sola vez.
const PEDIDOS = { semanal: '2026-12-20c' };
function pedidosPendientes_() {
  const P = PropertiesService.getScriptProperties();
  const tareas = { semanal: () => generarInforme_('semanal', true), premarket: () => generarInforme_('premarket', true),
    postmarket: () => generarInforme_('postmarket', true), oportunidades: () => oportunidadesAuto_(true) };
  Object.keys(PEDIDOS).forEach(k => {
    const clave = 'PEDIDO_' + k;
    if (!tareas[k] || P.getProperty(clave) === PEDIDOS[k]) return;
    P.setProperty(clave, PEDIDOS[k]);   // antes de correr: si falla, no se repite cada 15 minutos
    try { console.log('Pedido ' + k + ': ' + tareas[k]()); } catch (e) { console.warn('Pedido ' + k + ': ' + e.message); }
  });
}

function enHorario_() {
  const now = new Date();
  const dow = +Utilities.formatDate(now, TZ, 'u');            // 1 = lunes … 7 = domingo
  const min = +Utilities.formatDate(now, TZ, 'H') * 60 + +Utilities.formatDate(now, TZ, 'm');
  return dow <= 5 && min >= 10 * 60 + 25 && min <= 18 * 60 + 15;
}

// ================================================================ Invertir Online (fuente principal de cotizaciones)
// API oficial de IOL Inversiones (https://api.iolinversiones.com, documentación en el mismo dominio) con el usuario
// del dueño: credenciales en Propiedades del script, cargadas desde el menú. Cotización plazo T1 de cada especie en
// BYMA: precio real del CEDEAR, bono, letra, ON o acción. Si IOL no está configurado o no responde, se usa Rava.
const IOL_API = 'https://api.iolinversiones.com';
const IOL_PLAZO = 'T1';

function iolConfigurado_() { const P = PropertiesService.getScriptProperties(); return !!(P.getProperty('IOL_USUARIO') && P.getProperty('IOL_CLAVE')); }
function iolError_(r) { try { const j = JSON.parse(r.getContentText()); return (j.error && j.error.message) || ('HTTP ' + r.getResponseCode()); } catch (e) { return 'HTTP ' + r.getResponseCode(); } }
function iolPedirToken_(cuerpo) {
  return UrlFetchApp.fetch(IOL_API + '/auth/token', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(cuerpo) });
}
function iolToken_(renovar) {
  const cache = CacheService.getScriptCache();
  if (!renovar) { const t = cache.get('iol_token'); if (t) return t; }
  let r = null;
  const ref = cache.get('iol_refresh');
  if (ref) { r = iolPedirToken_({ grant_type: 'refresh_token', refresh_token: ref }); if (r.getResponseCode() !== 200) r = null; }
  if (!r) {
    const P = PropertiesService.getScriptProperties();
    r = iolPedirToken_({ grant_type: 'password', username: P.getProperty('IOL_USUARIO'), password: P.getProperty('IOL_CLAVE') });
  }
  if (r.getResponseCode() !== 200) throw new Error('Invertir Online rechazó el ingreso (' + iolError_(r) + '). Revise usuario y contraseña.');
  const d = (JSON.parse(r.getContentText()).data) || {};
  if (!d.access_token) throw new Error('Invertir Online no devolvió un token de acceso.');
  cache.put('iol_token', d.access_token, Math.max(60, Math.min(Number(d.expires_in) || 900, 21600) - 60));
  if (d.refresh_token && String(d.refresh_token).length < 90000) cache.put('iol_refresh', d.refresh_token, 21600);
  return d.access_token;
}
// Devuelve { SIMBOLO: { ult, ant, hora, plazo } } para los símbolos pedidos (BYMA, plazo T1).
function iolCotizaciones_(simbolos) {
  const syms = [...new Set(simbolos)].filter(Boolean);
  const pedir = token => UrlFetchApp.fetchAll(syms.map(sym => ({
    url: IOL_API + '/broker/market-data/' + encodeURIComponent(sym) + '/quote?market=BCBA&term=' + IOL_PLAZO,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, muteHttpExceptions: true })));
  let res = pedir(iolToken_(false));
  if (res.some(r => r.getResponseCode() === 401)) res = pedir(iolToken_(true));   // token vencido
  const out = {};
  res.forEach((r, i) => {
    if (r.getResponseCode() !== 200) return;
    try {
      const q = JSON.parse(r.getContentText()).data || {}, pr = q.prices || {};
      const ult = Number(pr.current) || 0;
      let ant = Number(pr.previous_close) || 0;
      if (!(ant > 0) && q.change && Number(q.change.percent) > -100) ant = ult / (1 + Number(q.change.percent) / 100);
      if (ult > 0) out[syms[i]] = { ult, ant, hora: q.last_updated ? Utilities.formatDate(new Date(q.last_updated), TZ, 'HH:mm:ss') : '', plazo: IOL_PLAZO };
    } catch (e) { /* especie sin datos */ }
  });
  return out;
}
// Menú: carga o cambia el usuario y la clave de IOL y prueba la conexión.
// Guarda la clave de la API de Claude (la usan la portada de los informes, los balances y las oportunidades), la prueba y ofrece
// generar el informe de oportunidades. Queda en la configuración privada del script, no en la planilla.
function configurarClaude() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Clave de Claude', 'Pegue la clave de la API de Claude (empieza con sk-ant-). Se crea en console.anthropic.com → API keys.\n' +
    'Se guarda en la configuración privada del script; no queda en la planilla.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const key = r.getResponseText().trim();
  if (!/^sk-ant-/.test(key)) { ui.alert('Clave de Claude', 'Esa clave no tiene el formato esperado (empieza con sk-ant-). No se guardó nada.', ui.ButtonSet.OK); return; }
  try { apiClaude_(key, 'https://api.anthropic.com/v1/models?limit=1'); }
  catch (e) { ui.alert('Clave de Claude', 'Claude rechazó la clave, así que no se guardó: ' + e.message, ui.ButtonSet.OK); return; }
  PropertiesService.getScriptProperties().setProperty('ANTHROPIC_API_KEY', key);
  const b = ui.alert('Clave de Claude', 'Clave guardada y verificada. Desde ahora funcionan la portada con Claude, los análisis de balances y el informe de oportunidades.\n\n¿Generar ahora el informe de oportunidades?', ui.ButtonSet.YES_NO);
  if (b === ui.Button.YES) ui.alert(oportunidadesIA_(true));
}
function configurarIOL() {
  const ui = SpreadsheetApp.getUi();
  const u = ui.prompt('Invertir Online', 'Usuario de Invertir Online (el mismo con el que ingresa a la web):', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK || !u.getResponseText().trim()) return;
  const c = ui.prompt('Invertir Online', 'Contraseña de Invertir Online.\nSe guarda en la configuración privada del script; no queda en la planilla.', ui.ButtonSet.OK_CANCEL);
  if (c.getSelectedButton() !== ui.Button.OK || !c.getResponseText()) return;
  const P = PropertiesService.getScriptProperties();
  P.setProperties({ IOL_USUARIO: u.getResponseText().trim(), IOL_CLAVE: c.getResponseText() });
  CacheService.getScriptCache().removeAll(['iol_token', 'iol_refresh']);
  try {
    const q = iolCotizaciones_(['GGAL', 'AL30', 'AL30D']);
    const ok = Object.keys(q);
    ui.alert('Invertir Online conectado', ok.length ? 'Conexión correcta. Prueba: ' + ok.map(k => k + ' ' + q[k].ult).join(' · ') + '\nDesde ahora las cotizaciones salen de Invertir Online.' : 'El ingreso funcionó pero no se obtuvieron cotizaciones. Puede ser un horario sin operaciones; se reintenta solo cada 15 minutos.', ui.ButtonSet.OK);
    actualizarPrecios_(true);
  } catch (e) {
    ui.alert('Invertir Online', 'No se pudo conectar: ' + e.message + '\nMientras tanto las cotizaciones siguen saliendo de Rava.', ui.ButtonSet.OK);
  }
}

function actualizarPrecios_(forzar) {
  if (!forzar && !enHorario_()) return 'Fuera de horario de mercado.';
  const ss = SpreadsheetApp.getActive();
  try {
    agregarPosicionesNuevas_(ss);
    const want = especiesAPedir_(ss);
    // 1) Invertir Online (fuente principal)
    let iol = null, nota = '';
    if (iolConfigurado_()) {
      try { iol = iolCotizaciones_(Object.keys(want).map(t => want[t].sym).concat(['AL30', 'AL30D'])); }
      catch (e) { nota = ' IOL no disponible (' + e.message + '); se usó Rava.'; }
      if (iol && Object.keys(iol).length < 10) { nota = ' IOL devolvió pocos precios; se completó con Rava.'; }
    }
    // 2) Rava solo si hace falta completar
    const best = {};
    const sinIol = iol ? Object.keys(want).filter(t => !iol[want[t].sym]).length : Infinity;
    const faltanIol = sinIol > 5;   // especies sin operaciones quedan con el último precio de Nasini; Rava solo si IOL falla de verdad
    const datos = faltanIol ? (() => { try { const r = UrlFetchApp.fetch(RAVA_URL, { muteHttpExceptions: true, headers: { Accept: 'application/json' } });
      return r.getResponseCode() === 200 ? (JSON.parse(r.getContentText()).datos || []) : []; } catch (e) { return []; } })() : [];
    datos.forEach(x => {
      if (x.plazo !== 1 && x.plazo !== 2) return;
      const ult = parseFloat(x.ultimo) || 0, ant = parseFloat(x.anterior) || 0;
      const k = x.simbolo + '|' + x.moneda;
      const score = (ult > 0 ? 2 : 0) + (x.plazo === 2 ? 1 : 0);   // 24 hs con precio primero
      if (!best[k] || score > best[k].score) best[k] = { score, ult, ant, hora: x.hora, plazo: x.plazo, sym: x.simbolo };
    });
    if (iol) Object.keys(iol).forEach(sym => {   // IOL tiene prioridad sobre Rava
      const q = iol[sym];
      ['ARS', 'USD'].forEach(mon => { best[sym + '|' + mon] = { score: 9, ult: q.ult, ant: q.ant, hora: q.hora, plazo: q.plazo, sym, fuente: 'IOL' }; });
    });

    const filas = [], faltan = [];
    Object.keys(want).sort().forEach(t => {
      const w = want[t], b = best[w.sym + '|' + w.mon];
      if (!b || b.ult <= 0) { faltan.push(t); return; }
      if (w.ref && !(b.ult / w.ref > 0.4 && b.ult / w.ref < 2.5)) { faltan.push(t); return; }   // precio absurdo
      let chg = b.ant > 0 ? b.ult / b.ant - 1 : 0;
      if (Math.abs(chg) >= 0.5) chg = 0;
      filas.push([t, b.ult, b.ant, chg, b.hora, b.fuente === 'IOL' ? 'IOL ' + b.plazo : 'Rava ' + b.plazo, b.sym]);
    });
    if (filas.length < 10) throw new Error('Las fuentes devolvieron muy pocos precios (' + filas.length + '). No se tocó nada.' + nota);

    const P = ss.getSheetByName('Precios');
    const last = P.getLastRow();
    if (last > 1) P.getRange(2, 1, last - 1, 7).clearContent();
    P.getRange(2, 1, filas.length, 7).setValues(filas);

    const a = best['AL30|ARS'], d = best['AL30D|USD'];
    if (a && d && a.ult > 0 && d.ult > 0) cfg_(ss).getRange(CFG.mepVivo).setValue(Math.round(a.ult / d.ult * 100) / 100);
    cfg_(ss).getRange(CFG.actualizado).setValue(new Date());
    const nIol = filas.filter(f => String(f[5]).startsWith('IOL')).length;
    const msg = 'Precios OK: ' + filas.length + ' especies (' + (nIol ? nIol + ' de Invertir Online' + (nIol < filas.length ? ', ' + (filas.length - nIol) + ' de Rava' : '') : 'Rava') + ')' + (faltan.length ? '. Sin precio: ' + faltan.join(', ') : '') + '.' + nota;
    estado_(ss, msg);
    return msg;
  } catch (e) {
    const msg = 'Error al actualizar precios: ' + e.message;
    estado_(ss, msg);
    return msg;
  }
}

function especiesAPedir_(ss) {
  const X = ss.getSheetByName('Posiciones');
  const v = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 12).getValues();
  const want = {};
  v.forEach(r => {
    const t = String(r[2]).trim(), clase = r[4], mon = r[5];
    if (!t || !CLASES_PRECIO.includes(clase)) return;
    const usd = mon === 'USD' && CLASES_BONO.includes(clase);
    if (!want[t]) want[t] = { sym: usd ? (RAVA_USD[t] || t + 'D') : t, mon: usd ? 'USD' : 'ARS', ref: Number(r[11]) || null };
  });
  return want;
}

// Si en Movimientos hay una compra de una especie que la cuenta no tenía, le agrega la fila en Posiciones.
function agregarPosicionesNuevas_(ss) {
  const X = ss.getSheetByName('Posiciones'), M = ss.getSheetByName('Movimientos');
  const pos = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 12).getValues();
  const tiene = new Set(pos.filter(r => r[2]).map(r => r[0] + '|' + r[2]));
  const modelo = {};
  pos.forEach(r => { if (r[2] && !modelo[r[2]]) modelo[r[2]] = r; });
  const movs = M.getRange(2, 1, Math.max(M.getLastRow() - 1, 1), 6).getValues();
  let fila = pos.findIndex(r => !r[2]); fila = fila < 0 ? pos.length + 2 : fila + 2;
  movs.forEach(m => {
    const cta = String(m[1]).trim(), t = String(m[2]).trim().toUpperCase();
    if (!cta || !t || m[3] !== 'Compra' || tiene.has(cta + '|' + t)) return;
    const mod = modelo[t];
    const cliente = (pos.find(r => String(r[0]) === cta) || [])[1] || '';
    const f9 = X.getRange(2, 9).getFormulaR1C1(), f10 = X.getRange(2, 10).getFormulaR1C1();
    X.getRange(fila, 1, 1, 8).setValues([[cta, cliente, t, mod ? mod[3] : '(completar)', mod ? mod[4] : 'Acciones', mod ? mod[5] : 'ARS', mod ? mod[6] : 1, 0]]);
    X.getRange(fila, 9, 1, 2).setFormulasR1C1([[f9, f10]]);
    X.getRange(fila, 12).setValue(mod ? mod[11] : m[5]);
    tiene.add(cta + '|' + t); fila++;
  });
}

// ================================================================ alertas
function revisarAlertas() { revisarAlertas_(); }   // la llama el disparador

function revisarAlertas_() {
  const ss = SpreadsheetApp.getActive();
  if (String(cfg_(ss).getRange(CFG.alertasActivas).getValue()).trim().toUpperCase() === 'NO') return 'Alertas pausadas en Config.';
  const A = ss.getSheetByName('Alertas');
  const claves = new Set(A.getLastRow() > 1 ? A.getRange(2, 7, A.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : []);
  const hoyK = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const clave = 'CHQ-' + hoyK;
  if (claves.has(clave)) return 'La alerta de cheques de hoy ya estaba registrada.';

  const ch = chequesRaw_(ss).filter(c => c.acred && Utilities.formatDate(c.acred, TZ, 'yyyy-MM-dd') === hoyK);
  if (!ch.length) return 'Hoy no se acredita ningún cheque.';
  const total = ch.reduce((s, c) => s + c.nominal, 0);
  const dmy = d => Utilities.formatDate(d, TZ, 'dd/MM/yyyy');
  let det = ch.map(c => '- ' + c.cliente + ' (Cta. ' + c.cuenta + ') - Titular: ' + c.librador + (c.numero ? ' - N° de cheque: ' + c.numero : '') +
    (c.vto ? ' - Vencimiento: ' + dmy(c.vto) : '') + ' - Monto nominal: ' + pesos_(c.nominal)).join('\n');
  det += '\n\nTotal a acreditar hoy (' + ch.length + (ch.length === 1 ? ' cheque' : ' cheques') + '): ' + pesos_(total) +
    '\nLos fondos quedan disponibles en la cuenta comitente para su posterior aplicación. Fechas según la liquidación informada por Nasini; montos nominales.';
  const ctas = [...new Set(ch.map(c => c.cuenta))].join(', ');
  A.insertRowAfter(1);
  A.getRange(2, 1, 1, 7).setValues([[new Date(), 'Cheques', 'Acreditación de cheques – ' + dmy(new Date()), det, ctas, total, clave]]);
  return 'Alerta registrada: ' + ch.length + ' cheques por ' + pesos_(total) + '.';
}

function chequesRaw_(ss) {
  const Q = ss.getSheetByName('Cheques');
  const n = Q.getLastRow() - 1;
  if (n < 1) return [];
  return Q.getRange(2, 1, n, 11).getValues().filter(r => r[2]).map(r => ({
    cuenta: String(r[0]), cliente: r[1], codigo: r[2], librador: r[3], numero: String(r[4] || ''),
    vto: r[5] instanceof Date ? r[5] : null, acred: r[6] instanceof Date ? r[6] : null,
    nominal: Number(r[7]) || 0, estado: r[9], valor: Number(r[10]) || 0,
  }));
}

function pesos_(x) {
  const s = (Math.round((Number(x) || 0) * 100) / 100).toFixed(2).split('.');
  return '$' + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + s[1];
}

// ================================================================ informes (premarket, postmarket, semanal)
// Se arman con datos públicos. La portada (titular, bajada, claves) puede redactarla Claude si existe la propiedad
// ANTHROPIC_API_KEY; los posteos de X requieren X_BEARER_TOKEN. Sin esas propiedades todo sigue funcionando. Se guardan como JSON en la pestaña "Informes"
// (premarket y postmarket se sobrescriben; los semanales se acumulan) y la página los muestra.

const TV_SCAN = 'https://scanner.tradingview.com/global/scan';
const MACRO = [
  ['SP:SPX', 'S&P 500', 'eeuu'], ['NASDAQ:IXIC', 'Nasdaq Composite', 'eeuu'], ['DJ:DJI', 'Dow Jones', 'eeuu'],
  ['CME_MINI:ES1!', 'Futuro S&P 500', 'futuros'], ['CME_MINI:NQ1!', 'Futuro Nasdaq 100', 'futuros'], ['CBOT_MINI:YM1!', 'Futuro Dow Jones', 'futuros'],
  ['CBOE:VIX', 'VIX (volatilidad)', 'riesgo'], ['TVC:US10Y', 'Bono del Tesoro EE.UU. 10 años (%)', 'riesgo'], ['TVC:US02Y', 'Bono del Tesoro EE.UU. 2 años (%)', 'riesgo'],
  ['TVC:DXY', 'Índice dólar (DXY)', 'riesgo'], ['NYMEX:CL1!', 'Petróleo WTI', 'commodities'], ['ICEEUR:BRN1!', 'Petróleo Brent', 'commodities'],
  ['COMEX:GC1!', 'Oro', 'commodities'], ['BITSTAMP:BTCUSD', 'Bitcoin', 'commodities'],
  ['XETR:DAX', 'DAX (Alemania)', 'global'], ['TVC:SX5E', 'Euro Stoxx 50', 'global'], ['TVC:UKX', 'FTSE 100 (Reino Unido)', 'global'],
  ['TVC:NI225', 'Nikkei 225 (Japón)', 'global'], ['TVC:HSI', 'Hang Seng (Hong Kong)', 'global'],
];
const ADRS = ['GGAL', 'YPF', 'PAM', 'BMA', 'SUPV', 'TGS', 'CEPU', 'IRS', 'LOMA', 'BBAR', 'TEO', 'EDN', 'CRESY', 'VIST', 'MELI', 'GLOB'];
// Diarios y portales: [fuente, url, sección]. Una fuente caída no frena el informe.
const RSS = [
  ['Ámbito', 'https://www.ambito.com/rss/pages/finanzas.xml', 'argentina'],
  ['Ámbito', 'https://www.ambito.com/rss/pages/economia.xml', 'argentina'],
  ['Ámbito', 'https://www.ambito.com/rss/pages/negocios.xml', 'argentina'],
  ['Infobae', 'https://www.infobae.com/arc/outboundfeeds/rss/category/economia/', 'argentina'],
  ['El Cronista', 'https://www.cronista.com/arc/outboundfeeds/rss/?outputType=xml', 'argentina'],
  ['iProfesional', 'https://www.iprofesional.com/rss/finanzas', 'argentina'],
  ['iProfesional', 'https://www.iprofesional.com/rss/economia', 'argentina'],
  ['iProfesional', 'https://www.iprofesional.com/rss/negocios', 'argentina'],
  ['La Nación', 'https://www.lanacion.com.ar/arc/outboundfeeds/rss/category/economia/?outputType=xml', 'argentina'],
  ['CNBC', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'mundo'],
  ['MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories', 'mundo'],
  ['Yahoo Finance', 'https://finance.yahoo.com/news/rssindex', 'mundo'],
];
// Filtro de noticias: solo pasan las que mencionan al menos un término de mercados, economía o negocios
// (palabra completa) y ninguno de los temas excluidos.
const PALABRAS = ['merval', 'riesgo país', 'riesgo pais', 'bono', 'bonos', 'dólar', 'dolar', 'bcra', 'banco central', 'wall street', 'reserva federal', 'fed',
  'acciones', 'adr', 'adrs', 'inflación', 'licitación', 'tesoro', 'cedear', 'cedears', 'tasa', 'tasas', 'caución', 'mercado', 'mercados', 'byma', 'cnv', 'fmi',
  'deuda', 'reservas', 'economía', 'económica', 'económico', 'empresa', 'empresas', 'inversión', 'inversiones', 'inversores', 'exportaciones', 'importaciones',
  'balance', 'ganancias', 'facturación', 'petróleo', 'vaca muerta', 'soja', 'agro', 'impuestos', 'fiscal', 'superávit', 'déficit', 'ipc', 'indec', 'salarios',
  'crédito', 'créditos', 'banco', 'bancos', 'bolsa', 'plazo fijo', 'lecap', 'bopreal', 'devaluación', 'brecha', 'cepo', 'ministerio de economía', 'caputo',
  's&p', 'nasdaq', 'dow jones', 'stocks', 'stock', 'shares', 'treasury', 'treasuries', 'yields', 'bond', 'bonds', 'inflation', 'earnings', 'oil', 'dollar',
  'rates', 'rate cut', 'powell', 'tariff', 'tariffs', 'jobs report', 'payrolls', 'economy', 'market', 'markets', 'investors', 'gdp', 'revenue', 'profit',
  'ipo', 'bitcoin', 'crypto', 'merger', 'acquisition', 'deal', 'fusión', 'adquisición'];
const EXCLUIDAS = ['fútbol', 'futbol', 'gimnasia', 'gimnasta', 'campeona', 'campeón', 'campeonato', 'mundial de fútbol', 'copa del mundo', 'selección argentina', 'messi', 'boca juniors', 'river plate',
  'tenis', 'rugby', 'básquet', 'olímpico', 'olímpicos', 'olímpica', 'deporte', 'deportes', 'deportivo', 'horóscopo', 'receta', 'recetas', 'famoso', 'famosa', 'famosos',
  'actriz', 'actor', 'cantante', 'espectáculo', 'farándula', 'telenovela', 'película', 'policial', 'asesinato', 'asesinó', 'crimen', 'femicidio',
  'sports', 'nfl', 'nba', 'soccer', 'celebrity', 'movie', 'pronóstico del tiempo', 'tormenta', 'quiniela', 'lotería'];
// ¿El texto contiene el término como palabra completa?
function tiene_(texto, termino) {
  const e = termino.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^a-z0-9áéíóúñü])' + e + '($|[^a-z0-9áéíóúñü])').test(texto);
}
// Cuentas de X que se siguen si no se configura la propiedad X_CUENTAS (ver README).
const X_CUENTAS = ['FinanzasArgy', 'BCRAoficial', 'LuisCaputoAR', 'Ambitocom', 'cronistacom', 'infobae', 'WSJmarkets', 'federalreserve', 'DeItaone'];
// Canales públicos de Telegram que se leen sin clave (vista web t.me/s/...). Se cambian con la propiedad TELEGRAM_CANALES.
const TELEGRAM_CANALES = ['finanzasargy'];
const IA_MODELO = 'claude-opus-5-5';
const EMPRESAS = { GGAL: 'galicia', YPFD: 'ypf', PAMP: 'pampa', BMA: 'macro', SUPV: 'supervielle', TGSU2: 'transportadora de gas del sur',
  TGNO4: 'gas del norte', METR: 'metrogas', ECOG: 'ecogas', LOMA: 'loma negra', IRSA: 'irsa', ALUA: 'aluar', TXAR: 'ternium', BBAR: 'bbva',
  BYMA: 'byma', COME: 'comercial del plata', CEPU: 'central puerto', AGRO: 'agrometal', INVJ: 'juramento', MELI: 'mercadolibre', NVDA: 'nvidia',
  MU: 'micron', TSM: 'tsmc', GOOGL: 'google', META: 'meta', NFLX: 'netflix', NKE: 'nike', MCD: "mcdonald", UBER: 'uber', IBM: 'ibm', AAL: 'american airlines',
  JD: 'jd.com', NU: 'nubank', SNDK: 'sandisk', WMT: 'walmart', MSFT: 'microsoft' };

// Franjas de actualización automática (hora Argentina, lunes a viernes). Fuera de ellas el informe queda congelado
// hasta el día siguiente; desde el menú de la planilla se puede regenerar a mano en cualquier momento.
const VENTANA = { premarket: [8 * 60, 11 * 60 + 30], postmarket: [18 * 60, 20 * 60] };
function enVentana_(tipo) {
  const now = new Date(), min = +Utilities.formatDate(now, TZ, 'H') * 60 + +Utilities.formatDate(now, TZ, 'm');
  return diaHabil_() && min >= VENTANA[tipo][0] && min <= VENTANA[tipo][1];
}
function generarPremarket() { if (enVentana_('premarket')) generarInforme_('premarket', false); }
function generarPostmarket() { if (enVentana_('postmarket')) generarInforme_('postmarket', false); }
function generarSemanal() { generarInforme_('semanal', false); }
function diaHabil_() { return +Utilities.formatDate(new Date(), TZ, 'u') <= 5; }

function generarInforme_(tipo, manual) {
  const ss = SpreadsheetApp.getActive();
  try {
    if (tipo === 'postmarket') { actualizarPrecios_(true); SpreadsheetApp.flush(); }
    const inf = tipo === 'premarket' ? armarPremarket_(ss) : tipo === 'postmarket' ? armarPostmarket_(ss) : armarSemanal_(ss);
    if (tipo !== 'semanal') inf.editorial = editorialIA_(tipo, datosEditorial_(inf));
    inf.fuentes = fuentes_(inf);
    guardarInforme_(ss, tipo, recortar_(inf));
    if (tipo === 'postmarket') guardarHistorial_(ss, inf);
    if (tipo !== 'semanal') try { actualizarPortal_(ss); } catch (e) { console.warn('Portal de clientes: ' + e.message); }
    const msg = 'Informe ' + tipo + ' generado (' + Utilities.formatDate(new Date(), TZ, 'dd/MM HH:mm') + ').';
    estado_(ss, msg);
    return msg;
  } catch (e) {
    const msg = 'Error al generar el informe ' + tipo + ': ' + e.message;
    estado_(ss, msg);
    return msg;
  }
}

// ---------------------------------------------------------------- almacenamiento
function hoja_(ss, nombre, encabezado) {
  let sh = ss.getSheetByName(nombre);
  if (!sh) { sh = ss.insertSheet(nombre); sh.getRange(1, 1, 1, encabezado.length).setValues([encabezado]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function guardarInforme_(ss, tipo, inf) {
  const sh = hoja_(ss, 'Informes', ['Tipo', 'Fecha', 'Generado', 'Contenido (JSON)']);
  const json = JSON.stringify(inf);
  if (json.length > 49000) throw new Error('el informe supera el tamaño de una celda');
  const fila = [tipo, inf.fecha, new Date(), json];
  const n = sh.getLastRow() - 1;
  if (tipo !== 'semanal' && n > 0) {
    const tipos = sh.getRange(2, 1, n, 1).getValues().map(r => r[0]);
    const i = tipos.indexOf(tipo);
    if (i >= 0) { sh.getRange(i + 2, 1, 1, 4).setValues([fila]); return; }   // se sobrescribe
  }
  if (tipo === 'semanal' && n > 0) {   // si se regenera la misma semana (mismo día o mismo cierre), reemplaza
    const v = sh.getRange(2, 1, n, 4).getValues(), hasta = inf.periodo && inf.periodo.hasta;
    const mismoCierre = r => { try { return !!hasta && JSON.parse(r[3]).periodo.hasta === hasta; } catch (e) { return false; } };
    const i = v.findIndex(r => r[0] === 'semanal' && (r[1] === inf.fecha || mismoCierre(r)));
    if (i >= 0) { sh.getRange(i + 2, 1, 1, 4).setValues([fila]); return; }
  }
  sh.insertRowAfter(1);
  sh.getRange(2, 1, 1, 4).setValues([fila]);
  const sem = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map((r, i) => r[0] === 'semanal' ? i + 2 : 0).filter(Boolean);
  sem.slice(26).reverse().forEach(r => sh.deleteRow(r));   // conserva 26 semanas
}
function guardarHistorial_(ss, inf) {
  const sh = hoja_(ss, 'Historial', ['Fecha', 'Contenido (JSON)']);
  const X = ss.getSheetByName('Posiciones');
  const v = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 14).getValues();
  const precios = {};
  v.forEach(r => { if (r[2] && typeof r[13] === 'number') precios[r[2]] = r[13]; });
  const snap = { fecha: inf.fecha, precios, mep: cfg_(ss).getRange(CFG.mepUsado).getValue(),
    merval: inf.rueda && inf.rueda.merval, riesgo: inf.rueda && inf.rueda.riesgo, dolares: inf.rueda && inf.rueda.dolares,
    spx: inf.rueda && inf.rueda.spx, curvas: inf.curvas || null, cuentas: inf.cartera.cuentas.map(c => ({ cuenta: c.cuenta, cartera: c.cartera, capital: c.capital })) };
  const n = sh.getLastRow() - 1;
  const fechas = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(r => r[0]) : [];
  const i = fechas.indexOf(inf.fecha);
  if (i >= 0) sh.getRange(i + 2, 2).setValue(JSON.stringify(snap));
  else { sh.insertRowAfter(1); sh.getRange(2, 1, 1, 2).setValues([[inf.fecha, JSON.stringify(snap)]]); }
  if (sh.getLastRow() > 400) sh.deleteRows(401, sh.getLastRow() - 400);
}
function historial_(ss) {
  const sh = ss.getSheetByName('Historial');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().map(r => { try { return JSON.parse(r[1]); } catch (e) { return null; } }).filter(Boolean);
}

// ---------------------------------------------------------------- fuentes
function fetchJson_(url, opts) {
  const r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true, headers: { Accept: 'application/json' } }, opts || {}));
  if (r.getResponseCode() !== 200) throw new Error(url.split('/')[2] + ' respondió HTTP ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function tvScan_(tickers, cols) {
  try {
    const d = fetchJson_(TV_SCAN, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ symbols: { tickers }, columns: cols }) });
    const o = {};
    (d.data || []).forEach(x => { const v = {}; cols.forEach((c, i) => v[c] = x.d[i]); o[x.s] = v; });
    return o;
  } catch (e) { return {}; }
}
// Acciones de EE.UU. por ticker (prueba NASDAQ, NYSE y AMEX y se queda con la que exista).
function tvEEUU_(nombres) {
  const cols = ['close', 'change', 'premarket_change', 'premarket_close', 'postmarket_change', 'postmarket_close', 'earnings_release_next_date', 'description'];
  const raw = tvScan_([].concat(...nombres.map(n => ['NASDAQ:' + n, 'NYSE:' + n, 'AMEX:' + n])), cols);
  const o = {};
  Object.keys(raw).forEach(s => { const n = s.split(':')[1]; if (!o[n]) o[n] = Object.assign({ simbolo: s }, raw[s]); });
  return o;
}
// ================================================================ fuera de la rueda (Wall Street 23×5)
// Desde el 7/12/2026 Nasdaq y NYSE Arca operan 23 horas: premarket 4:00–9:30, rueda 9:30–16:00, after-hours 16:00–20:00,
// pausa 20:00–21:00 y overnight 21:00–4:00 (hora de Nueva York; el domingo abre el overnight a las 21:00).
// Cada 15 min, fuera de la rueda, se guarda una foto de los ADRs argentinos y de los futuros de EE.UU. para ver cómo se mueven
// entre el cierre de una rueda y la apertura de la siguiente. La serie se reinicia con cada nuevo cierre.
const FDR_ADRS = ['GGAL', 'YPF', 'PAM', 'BMA', 'VIST', 'CEPU', 'TGS', 'SUPV', 'BBAR', 'LOMA', 'MELI'];
const FDR_FUT = [['CME_MINI:ES1!', 'Futuro S&P 500'], ['CME_MINI:NQ1!', 'Futuro Nasdaq 100']];
const FDR_PROP = 'FUERA_RUEDA';
// Sesión de Wall Street en este momento y fecha (Nueva York) de la rueda cuyo cierre es la referencia.
function sesionEEUU_(d) {
  d = d || new Date();
  const ny = 'America/New_York', dow = +Utilities.formatDate(d, ny, 'u'), min = +Utilities.formatDate(d, ny, 'H') * 60 + +Utilities.formatDate(d, ny, 'm');
  const dia = k => Utilities.formatDate(new Date(d.getTime() + k * 864e5), ny, 'yyyy-MM-dd');
  const habilAnterior = () => dia(dow === 1 ? -3 : dow === 7 ? -2 : dow === 6 ? -1 : -1);
  if (dow === 6 || (dow === 5 && min >= 20 * 60) || (dow === 7 && min < 21 * 60)) return { s: 'cerrado', ciclo: dow === 5 ? dia(0) : dia(dow === 6 ? -1 : -2) };
  if (dow === 7) return { s: 'overnight', ciclo: dia(-2) };                     // domingo desde las 21: referencia, el viernes
  if (min < 4 * 60) return { s: 'overnight', ciclo: habilAnterior() };
  if (min < 9 * 60 + 30) return { s: 'pre', ciclo: habilAnterior() };
  if (min < 16 * 60) return { s: 'rueda', ciclo: dia(0) };
  if (min < 20 * 60) return { s: 'post', ciclo: dia(0) };
  if (min < 21 * 60) return { s: 'pausa', ciclo: dia(0) };
  return dow === 5 ? { s: 'cerrado', ciclo: dia(0) } : { s: 'overnight', ciclo: dia(0) };
}
// Horarios de cada sesión expresados en hora argentina (cambian con el horario de verano de EE.UU.).
function horariosEEUU_() {
  const ny = 'America/New_York', hoy = Utilities.formatDate(new Date(), ny, 'yyyy-MM-dd');
  const off = Utilities.formatDate(new Date(), ny, 'Z');                        // -0500 o -0400
  const h = (hh, mm) => Utilities.formatDate(new Date(hoy + 'T' + ('0' + hh).slice(-2) + ':' + mm + ':00' + off.slice(0, 3) + ':' + off.slice(3)), TZ, 'H:mm');
  return { pre: [h(4, '00'), h(9, '30')], rueda: [h(9, '30'), h(16, '00')], post: [h(16, '00'), h(20, '00')], overnight: [h(21, '00'), h(4, '00')] };
}
function leerFdr_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(FDR_PROP) || 'null'); } catch (e) { return null; } }
// Toma una foto si corresponde (fuera de la rueda y con al menos `cada` minutos desde la anterior). Devuelve la serie.
function registrarFueraDeRueda_(cada) {
  const ses = sesionEEUU_();
  let f = leerFdr_();
  if (['rueda', 'pausa', 'cerrado'].indexOf(ses.s) >= 0) return f;
  if (f && f.ultimo && Date.now() - f.ultimo < (cada == null ? 13 : cada) * 60000) return f;
  const cols = ['close', 'change', 'premarket_close', 'postmarket_close', 'overnight_close', 'description'];
  const us = tvScan_([].concat(...FDR_ADRS.map(n => ['NASDAQ:' + n, 'NYSE:' + n])), cols);
  const fut = tvScan_(FDR_FUT.map(x => x[0]), ['close']);
  const adr = {};
  Object.keys(us).forEach(s => { const n = s.split(':')[1]; if (!adr[n]) adr[n] = us[s]; });
  if (!Object.keys(adr).length && !Object.keys(fut).length) return f;           // TradingView sin respuesta
  const num = v => typeof v === 'number' && isFinite(v) ? v : null;
  if (!f || f.ciclo !== ses.ciclo) {
    f = { ciclo: ses.ciclo, tk: FDR_ADRS.filter(t => adr[t]), cierre: [], fut: FDR_FUT.map(x => x[1]), base: [], pts: [] };
    f.cierre = f.tk.map(t => num(adr[t].close));
    f.base = FDR_FUT.map(x => fut[x[0]] ? num(fut[x[0]].close) : null);       // futuros: base = primera foto después del cierre
  }
  const campo = { post: 'postmarket_close', pre: 'premarket_close', overnight: 'overnight_close' }[ses.s];
  const r2 = v => v == null ? null : Math.round(v * 100) / 100;
  const v = f.tk.map((t, i) => { const p = adr[t] && num(adr[t][campo]), c = f.cierre[i]; return p && c ? r2((p / c - 1) * 100) : null; });
  const fv = FDR_FUT.map((x, i) => { const p = fut[x[0]] && num(fut[x[0]].close), b = f.base[i]; return p && b ? r2((p / b - 1) * 100) : null; });
  f.pts.push({ h: Utilities.formatDate(new Date(), TZ, 'HH:mm'), d: Utilities.formatDate(new Date(), TZ, 'u'), s: ses.s, v, f: fv });
  if (f.pts.length > 90) f.pts = f.pts.slice(-90);
  f.ultimo = Date.now();
  try { PropertiesService.getScriptProperties().setProperty(FDR_PROP, JSON.stringify(f)); } catch (e) { console.warn('Fuera de la rueda: ' + e.message); }
  return f;
}
// Bloque para los informes: serie del ciclo actual y, por ADR, la última variación de cada sesión contra el cierre.
function fueraDeRueda_() {
  let f = null;
  try { f = registrarFueraDeRueda_(5); } catch (e) { console.warn('Fuera de la rueda: ' + e.message); f = leerFdr_(); }
  const horarios = horariosEEUU_(), sesion = sesionEEUU_().s;
  if (!f || !f.pts || !f.pts.length) return { ciclo: f ? f.ciclo : null, sesion, horarios, pts: [], adrs: [], fut: [] };
  const ult = (i, s) => { for (let k = f.pts.length - 1; k >= 0; k--) { const p = f.pts[k]; if ((!s || p.s === s) && p.v[i] != null) return p.v[i]; } return null; };
  const adrs = f.tk.map((t, i) => ({ ticker: t, cierre: f.cierre[i], post: ult(i, 'post'), overnight: ult(i, 'overnight'), pre: ult(i, 'pre'), ultimo: ult(i) }));
  const futU = f.fut.map((n, i) => { for (let k = f.pts.length - 1; k >= 0; k--) if (f.pts[k].f[i] != null) return { nombre: n, var: f.pts[k].f[i] }; return { nombre: n, var: null }; });
  return { ciclo: f.ciclo, sesion, horarios, tk: f.tk, fut: f.fut, pts: f.pts, adrs, futUlt: futU };
}

function macro_() {
  let m = {};
  for (let i = 0; i < 3 && !Object.keys(m).length; i++) {   // TradingView a veces rechaza un pedido suelto: hasta tres intentos
    if (i) Utilities.sleep(4000);
    m = tvScan_(MACRO.map(x => x[0]), ['close', 'change', 'Perf.W', 'Perf.1M']);
  }
  if (!Object.keys(m).length) m = tvScan_(MACRO.map(x => x[0]), ['close', 'change']);   // por si rechaza las columnas de rendimiento
  const n_ = v => typeof v === 'number' && isFinite(v) ? v : null;
  return MACRO.map(([s, n, g]) => ({ nombre: n, grupo: g, valor: m[s] ? m[s].close : null, var: m[s] ? m[s].change : null,
    sem: m[s] ? n_(m[s]['Perf.W']) : null, mes: m[s] ? n_(m[s]['Perf.1M']) : null }));
}
function dolares_() {
  try {
    const d = fetchJson_('https://dolarapi.com/v1/dolares');
    const nom = { oficial: 'Oficial', blue: 'Blue', bolsa: 'MEP', contadoconliqui: 'Contado con liquidación', mayorista: 'Mayorista', cripto: 'Cripto' };
    return d.filter(x => nom[x.casa]).map(x => ({ nombre: nom[x.casa], compra: x.compra, venta: x.venta, hora: x.fechaActualizacion }));
  } catch (e) { return []; }
}
function riesgoPais_() {
  try { const d = fetchJson_('https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais/ultimo'); return { valor: d.valor, fecha: d.fecha }; }
  catch (e) { return null; }
}
function ravaArg_() {
  const datos = fetchJson_(RAVA_URL).datos || [];
  const best = {};
  datos.forEach(x => {
    if (x.plazo !== 1 && x.plazo !== 2) return;
    const ult = parseFloat(x.ultimo) || 0, ant = parseFloat(x.anterior) || 0;
    const k = x.simbolo + '|' + x.moneda, score = (ult > 0 ? 2 : 0) + (x.plazo === 2 ? 1 : 0);
    if (!best[k] || score > best[k].score) best[k] = { score, ult, ant, var: ant > 0 && ult > 0 ? (ult / ant - 1) * 100 : null };
  });
  const mv = datos.find(x => x.simbolo === 'SPMERVAL' || x.especie === 'SPMERVAL');
  const merval = mv ? { valor: parseFloat(mv.ultimo) || null, anterior: parseFloat(mv.anterior) || null } : null;
  if (merval && merval.valor && merval.anterior && merval.valor !== merval.anterior) merval.var = (merval.valor / merval.anterior - 1) * 100;
  const mervalOk = merval && merval.var != null;
  return { best, merval: mervalOk ? merval : null };
}
function ravaBonos_() {
  try {
    const o = {};
    (fetchJson_('https://mercado.rava.com/api/prices/bonos').datos || []).forEach(x => {
      o[x.especie] = { tir: parseFloat(x.tir) * 100, dm: parseFloat(x.dm), paridad: parseFloat(x.paridad) * 100, vto: x.vencimiento ? x.vencimiento.slice(0, 10) : '' };
    });
    return o;
  } catch (e) { return {}; }
}
// Aforos de caución: Circular N°3572, Anexo I "Listas de especies aceptadas como garantía".
// Porcentaje del valor de mercado que computa como garantía. Lo que no figura (ECHEQ, BYMA, MR35O, INVJ…) computa 0%.
// Si existe la hoja "Aforos" (columnas Especie | Aforo %), sus valores reemplazan o agregan a esta lista.
const AFOROS = {
  // Títulos públicos
  T30A7: 90, TZXM8: 90, TMG27: 90, TMG28: 90, TZX28: 80, TY30P: 80, TML27: 80, T31Y7: 90, T30J7: 85, TMF28: 90, TMVE8: 80,
  TXMJ8: 90, TZV27: 90, TZV28: 85, AL35: 85, AO28: 85, AE38: 85, AL29: 85, AL30: 85, AL41: 85, AN29: 85, AO27: 85, AO29: 85,
  GD29: 90, GD30: 85, GD35: 85, GD38: 85, GD41: 90, GD46: 80, BPOA7: 90, BPOB7: 90, BPOC7: 85, BPOD7: 85, BPOA8: 85, BPOB8: 85,
  DICP: 85, PARP: 70, CUAP: 70, TX26: 85, TX28: 85, TX31: 85, TZX26: 85, TZX27: 85, TZXD6: 95, TZXD7: 80, TZXD8: 80, TMF27: 90,
  TZXM7: 85, TZXA7: 90, TZXY7: 85, TZXS7: 85, TZXS8: 85, TXMJ9: 90, T15E7: 85, TTD26: 85, D31M7: 80, D10Y7: 85, S29E7: 85, S26F7: 85,
  // Acciones
  GGAL: 80, YPFD: 85, BBAR: 70, BMA: 70, CEPU: 80, LOMA: 80, PAMP: 85, SUPV: 70, TGSU2: 80, TRAN: 70, VALO: 75, COME: 75, METR: 75,
  TGNO4: 70, ECOG: 70, IRSA: 75, ALUA: 80, AGRO: 60,
  // CEDEARs
  AAL: 85, EWZ: 85, GOOGL: 85, IBM: 85, JD: 85, MCD: 85, MELI: 85, META: 85, MU: 85, NFLX: 85, NKE: 85, NU: 85, NVDA: 85,
  SNDK: 85, SPY: 85, TSM: 85, UBER: 85, ETHA: 80, IBIT: 80,
};
function aforos_(ss) {
  const o = Object.assign({}, AFOROS), h = ss.getSheetByName('Aforos');
  if (h && h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 2).getValues().forEach(r => {
    const t = String(r[0] || '').trim().toUpperCase(), v = Number(r[1]);
    if (t && isFinite(v)) o[t] = v <= 1 ? v * 100 : v;   // acepta 0,85 o 85
  });
  return o;
}
// TIR y vencimiento (Rava) de los bonos que hay en cartera, para la sección de aforo de la página. Se guarda 30 min.
function bonosWeb_(lines) {
  const pedidos = {};
  lines.filter(l => l.clase === 'Bonos' || l.clase === 'Letras').forEach(l => {
    pedidos[l.ticker] = RAVA_USD[l.ticker] || (l.moneda === 'USD' ? l.ticker + 'D' : l.ticker);
  });
  const claves = Object.keys(pedidos).sort();
  if (!claves.length) return {};
  const cache = CacheService.getScriptCache(), k = 'bonosWeb:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, claves.join(',')));
  const c = cache.get(k);
  if (c) return JSON.parse(c);
  const ref = ravaBonos_(), out = {};
  claves.forEach(t => { const b = ref[pedidos[t]] || ref[t]; if (b && isFinite(b.tir)) out[t] = { tir: b.tir, vto: b.vto }; });
  if (Object.keys(out).length) cache.put(k, JSON.stringify(out), 1800);
  return out;
}
// Tasa de caución en pesos (TNA %) del plazo con más volumen en Rava. Se guarda 30 min.
function caucionWeb_() {
  const cache = CacheService.getScriptCache(), c = cache.get('caucionWeb');
  if (c) return JSON.parse(c);
  try {
    const x = (fetchJson_(RAVA_URL).datos || []).filter(d => /^PESOS-\d{4}$/.test(d.simbolo) && parseFloat(d.ultimo) > 0)
      .sort((a, b) => (parseFloat(b.volefectivo) || 0) - (parseFloat(a.volefectivo) || 0))[0];
    const out = x ? { tna: parseFloat(x.ultimo), hora: x.hora || '', plazo: x.simbolo } : null;
    if (out) cache.put('caucionWeb', JSON.stringify(out), 1800);
    return out;
  } catch (e) { return null; }
}
// Curvas de bonos al estilo de El Dashboard: cada familia con sus puntos (x = duration modificada o días al
// vencimiento, y = TIR o TEM en %). Con datos de Rava; se guardan en el Historial para comparar con el cierre anterior.
const FAMILIAS = [
  // [clave, nombre, regex sobre la especie de Rava, eje x, medida]
  ['bonares', 'Bonares', /^(AO|AN|AL|AE)\d\dD$/, 'dm', 'tir'],
  ['globales', 'Globales', /^GD\d\dD$/, 'dm', 'tir'],
  ['bopreales', 'Bopreales', /^BP[A-D]\dD$/, 'dm', 'tir'],   // cotización en USD (BPC7D = BPOC7)
  ['lecap', 'LECAP', /^S\d\d[A-Z]\d$/, 'dm', 'tem'],
  ['boncap', 'BONCAP', /^T\d\d[A-Z]\d$/, 'dm', 'tem'],
  ['cer', 'CER (LECER y Boncer)', /^(TZX[A-Z0-9]{2,3}|X\d\d[A-Z]\d|TX\d\d)$/, 'dm', 'tem'],
  ['dl', 'Dólar linked', /^(D\d\d[A-Z]\d|TZV[A-Z0-9]{2,3})$/, 'dias', 'tir'],
];
function curvas_(bonosRef) {
  const out = {}, hoy = Date.parse(hoyK_() + 'T12:00:00-03:00');
  FAMILIAS.forEach(([k, , re, ex, med]) => {
    const pts = [];
    Object.keys(bonosRef).forEach(esp => {
      if (!re.test(esp)) return;
      const b = bonosRef[esp], tir = b.tir;
      if (!isFinite(tir) || Math.abs(tir) > 80) return;
      const dias = b.vto ? Math.round((Date.parse(b.vto + 'T12:00:00-03:00') - hoy) / 86400000) : null;
      const x = ex === 'dias' ? dias : b.dm;
      if (!isFinite(x) || x <= 0) return;
      const y = med === 'tem' ? (Math.pow(1 + tir / 100, 1 / 12) - 1) * 100 : tir;
      const t = k === 'bopreales' ? 'BPO' + esp.slice(2, 4) : k === 'bonares' || k === 'globales' ? esp.slice(0, -1) : esp;   // AL30D → AL30
      if (!pts.some(p => p.t === t)) pts.push({ t, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
    });
    if (pts.length) out[k] = pts.sort((a, b) => a.x - b.x);
  });
  return out;
}
// Spread por legislación: TIR del Bonar (ley local) menos la del Global (ley NY) del mismo año.
function legislacion_(c) {
  const al = {}, gd = {};
  (c.bonares || []).forEach(p => { const m = p.t.match(/^A[LE](\d\d)$/); if (m) al[m[1]] = p; });
  (c.globales || []).forEach(p => { const m = p.t.match(/^GD(\d\d)$/); if (m) gd[m[1]] = p; });
  return Object.keys(al).filter(k => gd[k]).sort().map(k => ({ anio: '20' + k, local: al[k].t, tirLocal: al[k].y, ny: gd[k].t, tirNy: gd[k].y, spread: Math.round((al[k].y - gd[k].y) * 100) }));
}

// Texto plano a partir del HTML/entidades que traen los RSS y X.
function texto_(s) {
  return String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
}
function plano_(html) { return texto_(texto_(html).replace(/<[^>]+>/g, ' ')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
function corto_(s, n) { if (s.length <= n) return s; const c = s.slice(0, n); return c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)).replace(/[,;:.\s]+$/, '') + '…'; }

// Ítems de un RSS/Atom: título, link, fecha, resumen e imagen.
function rssItems_(xml) {
  return (xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/g) || []).map(it => {
    const g = tag => { const m = it.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>')); return m ? m[1].trim() : ''; };
    const at = re => { const m = it.match(re); return m ? texto_(m[1]) : ''; };
    const cuerpo = texto_(g('description') || g('content:encoded') || g('summary') || g('content'));
    const im = cuerpo.match(/<img[^>]+src=["']([^"']+)["']/i);
    let link = plano_(g('link')) || at(/<link[^>]*href="([^"]+)"/);
    const imagen = at(/<media:content[^>]*url="([^"]+)"[^>]*(?:medium="image"|type="image)/) || at(/<media:content[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i)
      || at(/<media:thumbnail[^>]*url="([^"]+)"/) || at(/<enclosure[^>]*url="([^"]+)"[^>]*type="image/) || (im ? im[1] : '');
    return { titulo: plano_(g('title')), link, fecha: Date.parse(plano_(g('pubDate') || g('published') || g('updated') || g('dc:date'))),
      resumen: plano_(cuerpo), imagen: /^https:\/\//.test(imagen) ? imagen : '', fuente: plano_(g('source')) };
  });
}

// Titulares de diarios argentinos, portales internacionales y Google Noticias (empresas en cartera),
// puntuados por palabras clave y tenencias. Devuelve como máximo `max`, repartidos entre secciones.
function noticias_(horas, max, claves) {
  const desde = Date.now() - horas * 3600000, vistos = new Set(), out = [];
  const fuentes = RSS.slice();
  if (claves.length) {
    const q = '(' + claves.slice(0, 10).map(c => '"' + c + '"').join(' OR ') + ') (acciones OR mercado OR balance OR empresa OR inversión OR bolsa OR resultados) when:' + Math.max(1, Math.ceil(horas / 24)) + 'd';
    fuentes.push(['Google Noticias', 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=es-419&gl=AR&ceid=AR:es-419', 'cartera']);
  }
  let resp = [];
  try { resp = UrlFetchApp.fetchAll(fuentes.map(f => ({ url: f[1], muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }))); } catch (e) { resp = []; }
  fuentes.forEach(([fuente, url, seccion], i) => {
    try {
      const r = resp[i];
      if (!r || r.getResponseCode() !== 200) return;
      rssItems_(r.getContentText()).forEach(x => {
        let titulo = x.titulo, medio = fuente;
        if (seccion === 'cartera') { const m = titulo.match(/^(.*)\s+-\s+([^-]{2,60})$/); if (m) { titulo = m[1]; medio = x.fuente || m[2]; } }
        if (!titulo || !/^https:\/\//.test(x.link) || !(x.fecha >= desde)) return;
        const t = titulo.toLowerCase(), key = t.replace(/[^a-z0-9áéíóúñ]/g, '').slice(0, 60);
        if (vistos.has(key)) return;
        const todo = t + ' ' + x.resumen.toLowerCase();
        if (EXCLUIDAS.some(p => tiene_(todo, p))) return;              // deportes, espectáculos, policiales, etc.
        const fin = PALABRAS.filter(p => tiene_(todo, p)).length;
        if (!fin) return;                                              // solo mercados, economía y negocios
        let score = fin + (seccion === 'cartera' ? 2 : 0);
        claves.forEach(c => { if (tiene_(t, c)) score += 3; });
        vistos.add(key);
        let resumen = x.resumen;
        if (resumen.toLowerCase().startsWith(t.slice(0, 40)) || resumen.length < 25) resumen = '';   // Google Noticias repite el título
        out.push({ titulo, link: x.link, fuente: medio, seccion, fecha: x.fecha, resumen: corto_(resumen, 260), imagen: x.imagen, score });
      });
    } catch (e) { /* una fuente caída no frena el informe */ }
  });
  out.sort((a, b) => b.score - a.score || b.fecha - a.fecha);
  const tope = Math.ceil(max / 2), cuenta = {}, sel = [];
  out.forEach(x => { if (sel.length < max && (cuenta[x.seccion] = (cuenta[x.seccion] || 0) + 1) <= tope) sel.push(x); });
  return sel.map(({ score, ...x }) => traducirNoticia_(x));
}

// Traducción al español de titulares y posteos en inglés (LanguageApp de Google: sin costo y sin tokens).
const EN_PAL = ['the', 'and', 'of', 'to', 'in', 'is', 'for', 'on', 'with', 'as', 'its', 'are', 'after', 'from', 'by', 'stocks', 'shares', 'says', 'will', 'has', 'than', 'merger', 'talks', 'rally', 'falls', 'rises', 'earnings', 'deal', 'market', 'markets', 'rate', 'cuts', 'hike', 'surge', 'slump', 'record', 'week', 'investors', 'why', 'what', 'how', 'be', 'at', 'it', 'this'];
const ES_PAL = ['de', 'la', 'el', 'que', 'en', 'los', 'las', 'por', 'con', 'del', 'para', 'una', 'se', 'su', 'al', 'es', 'y'];
function esIngles_(s) {
  const w = String(s || '').toLowerCase().match(/[a-záéíóúñ']+/g) || [];
  const en = w.filter(x => EN_PAL.includes(x)).length, es = w.filter(x => ES_PAL.includes(x)).length;
  return w.length >= 4 && en >= 2 && en > es * 1.5;
}
function traducir_(s) {
  if (!s) return s;
  const C = CacheService.getScriptCache();
  const k = 'tr_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8));
  const c = C.get(k);
  if (c) return c;
  try { const t = LanguageApp.translate(s, 'en', 'es'); if (t) { C.put(k, t, 21600); return t; } } catch (e) { console.warn('Traducción: ' + e.message); }
  return s;
}
function traducirNoticia_(x) {
  if (!esIngles_(x.titulo + ' ' + (x.resumen || ''))) return x;
  const t = traducir_(x.titulo);
  return Object.assign({}, x, { titulo: t, resumen: x.resumen ? corto_(traducir_(x.resumen), 260) : '', traducido: t !== x.titulo });
}

// Posteos recientes de X de las cuentas seguidas. Requiere la propiedad del script X_BEARER_TOKEN
// (API de X). Sin token devuelve null y la página muestra cómo activarlo.
function posteosX_(claves) {
  const P = PropertiesService.getScriptProperties(), token = P.getProperty('X_BEARER_TOKEN');
  if (!token) return null;
  const cuentas = (P.getProperty('X_CUENTAS') || X_CUENTAS.join(',')).split(',').map(c => c.trim().replace(/^@/, '')).filter(Boolean).slice(0, 20);
  const q = '(' + cuentas.map(c => 'from:' + c).join(' OR ') + ') -is:retweet -is:reply';
  try {
    const d = fetchJson_('https://api.x.com/2/tweets/search/recent?max_results=50&query=' + encodeURIComponent(q) +
      '&tweet.fields=created_at,public_metrics,author_id&expansions=author_id,attachments.media_keys&user.fields=name,username,profile_image_url&media.fields=url,preview_image_url,type',
      { headers: { Authorization: 'Bearer ' + token } });
    const U = {}, M = {};
    ((d.includes && d.includes.users) || []).forEach(u => U[u.id] = u);
    ((d.includes && d.includes.media) || []).forEach(m => M[m.media_key] = m.url || m.preview_image_url || '');
    const hace = Date.now() - 24 * 3600000;
    return (d.data || []).map(t => {
      const u = U[t.author_id] || {}, pm = t.public_metrics || {}, txt = texto_(t.text).replace(/\s*https:\/\/t\.co\/\w+$/, '');
      const low = txt.toLowerCase(), fecha = Date.parse(t.created_at);
      let score = (pm.like_count || 0) + 2 * (pm.retweet_count || 0);
      claves.forEach(c => { if (low.includes(c)) score *= 1.5; });
      const media = ((t.attachments && t.attachments.media_keys) || []).map(k => M[k]).find(x => /^https:\/\//.test(x || '')) || '';
      return { texto: corto_(txt, 400), autor: u.name || '', usuario: u.username || '', avatar: /^https:\/\//.test(u.profile_image_url || '') ? u.profile_image_url : '',
        fecha, likes: pm.like_count || 0, rts: pm.retweet_count || 0, imagen: media, link: 'https://x.com/' + (u.username || 'i') + '/status/' + t.id, score: fecha >= hace ? score : score / 4 };
    }).sort((a, b) => b.score - a.score).slice(0, 8).map(({ score, ...x }) => x);
  } catch (e) { return []; }
}

// Últimos mensajes de canales públicos de Telegram (vista web, sin clave).
function telegram_(horas) {
  const P = PropertiesService.getScriptProperties();
  const canales = (P.getProperty('TELEGRAM_CANALES') || TELEGRAM_CANALES.join(',')).split(',').map(c => c.trim().replace(/^@/, '')).filter(Boolean).slice(0, 6);
  const desde = Date.now() - horas * 3600000, out = [];
  let resp = [];
  try { resp = UrlFetchApp.fetchAll(canales.map(c => ({ url: 'https://t.me/s/' + encodeURIComponent(c), muteHttpExceptions: true, followRedirects: false, headers: { 'User-Agent': 'Mozilla/5.0' } }))); } catch (e) { resp = []; }
  canales.forEach((c, i) => {
    try {
      const r = resp[i];
      if (!r || r.getResponseCode() !== 200) return;
      const html = r.getContentText();
      const nombre = plano_((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || c);
      html.split('tgme_widget_message_wrap').slice(1).forEach(b => {
        const post = (b.match(/data-post="([\w]+\/\d+)"/) || [])[1];
        const txt = (b.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1];
        const fecha = Date.parse((b.match(/<time[^>]*datetime="([^"]+)"/) || [])[1] || '');
        if (!post || !txt || !(fecha >= desde)) return;
        const imagen = (b.match(/tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/) || [])[1] || '';
        out.push({ texto: corto_(plano_(txt.replace(/<br\s*\/?>/gi, '\n')), 400), autor: nombre, usuario: c, avatar: '', fecha, likes: null, rts: null,
          imagen: /^https:\/\//.test(imagen) ? imagen : '', link: 'https://t.me/' + post, red: 'Telegram' });
      });
    } catch (e) { /* un canal caído no frena el informe */ }
  });
  return out.sort((a, b) => b.fecha - a.fecha).slice(0, 6);
}
// Redes: X (si hay token) + Telegram. Devuelve null solo si no hay nada configurado ni publicado.
function redes_(claves, horas) {
  const x = posteosX_(claves), tg = telegram_(horas);
  if (x == null && !tg.length) return null;
  return (x || []).map(p => Object.assign({ red: 'X' }, p)).concat(tg).slice(0, 12)
    .map(p => { if (!esIngles_(p.texto)) return p; const t = traducir_(p.texto); return Object.assign({}, p, { texto: t, traducido: t !== p.texto }); });
}

// Titular, bajada, claves y lectura del día redactados por Claude a partir de los datos del informe.
// Opcional: requiere la propiedad del script ANTHROPIC_API_KEY. Ante cualquier error devuelve null
// y la página arma la portada con reglas fijas.
function editorialIA_(tipo, datos) {
  const key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) return null;
  const momento = tipo === 'premarket' ? 'antes de la apertura de la rueda (qué mirar hoy)' : 'al cierre de la rueda (qué dejó el día y qué queda para mañana)';
  const sistema = 'Sos el editor de un informe de mercado diario, estilo diario financiero, para un asesor que administra carteras en Argentina. ' +
    'Escribís ' + momento + '. Usá exclusivamente los datos y titulares que se te pasan en JSON: no inventes cifras, hechos ni citas, ' +
    'y si un dato falta no lo menciones. No des recomendaciones de compra o venta. Español rioplatense formal, frases cortas, cifras con coma decimal. ' +
    'titular: hasta 90 caracteres, informativo, sin signos de exclamación. bajada: una o dos oraciones que amplíen el titular con cifras. ' +
    'claves: entre 4 y 6 puntos breves (hasta 160 caracteres cada uno) que crucen mercados, noticias y la cartera. ' +
    'lectura: un párrafo de 70 a 120 palabras con la interpretación del día.';
  const schema = { type: 'object', additionalProperties: false, required: ['titular', 'bajada', 'claves', 'lectura'],
    properties: { titular: { type: 'string' }, bajada: { type: 'string' }, claves: { type: 'array', items: { type: 'string' } }, lectura: { type: 'string' } } };
  try {
    const r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      payload: JSON.stringify({ model: IA_MODELO, max_tokens: 4000, fallbacks: 'default', system: sistema,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: JSON.stringify(datos) }] }),
    });
    if (r.getResponseCode() !== 200) { console.warn('Claude respondió HTTP ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300)); return null; }
    const d = JSON.parse(r.getContentText());
    if (d.stop_reason !== 'end_turn') { console.warn('Editorial no generada: stop_reason ' + d.stop_reason); return null; }
    const e = JSON.parse((d.content || []).filter(c => c.type === 'text').map(c => c.text).join(''));
    return { titular: String(e.titular).slice(0, 140), bajada: String(e.bajada).slice(0, 400), claves: (e.claves || []).slice(0, 6).map(x => String(x).slice(0, 220)),
      lectura: String(e.lectura).slice(0, 1200), ia: true };
  } catch (e) { console.warn('Editorial no generada: ' + e.message); return null; }
}
// Lo que se le pasa a Claude: cifras redondeadas y titulares, sin datos personales de los clientes.
function datosEditorial_(inf) {
  const r2 = v => typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : null;
  const pct = inf.cartera && inf.cartera.total ? r2(inf.cartera.total.varPct) : null;
  return {
    informe: inf.tipo, fecha: inf.fecha,
    mercados: (inf.macro || []).map(m => [m.nombre, r2(m.valor), r2(m.var)]),
    argentina: inf.tipo === 'premarket' ? { riesgoPais: inf.argentina.riesgo && inf.argentina.riesgo.valor, merval: inf.argentina.merval, dolares: (inf.argentina.dolares || []).map(d => [d.nombre, d.venta]) }
      : { riesgoPais: inf.rueda.riesgo && inf.rueda.riesgo.valor, riesgoPaisAnterior: inf.rueda.riesgoAnterior, merval: inf.rueda.merval, dolares: (inf.rueda.dolares || []).map(d => [d.nombre, d.venta]) },
    adrs: (inf.adrs || []).map(a => [a.ticker, r2(a.varCierre), r2(a.pre)]),
    cartera: inf.tipo === 'premarket' ? { impactoCedearsPct: inf.impacto && r2(inf.impacto.pct), mayoresCedears: (inf.cedears || []).slice(0, 5).map(c => [c.ticker, r2(c.pre)]) }
      : { variacionDiaPct: pct, suben: (inf.suben || []).slice(0, 3).map(x => [x.ticker, r2(x.var)]), bajan: (inf.bajan || []).slice(0, 3).map(x => [x.ticker, r2(x.var)]),
        afterHours: (inf.afterHours || []).slice(0, 5).map(a => [a.ticker, r2(a.post)]) },
    fueraDeLaRueda: inf.fueraRueda && inf.fueraRueda.adrs && inf.fueraRueda.adrs.length ? { referencia: 'variación % contra el cierre de Nueva York del ' + inf.fueraRueda.ciclo,
      adrs: inf.fueraRueda.adrs.map(a => [a.ticker, a.post, a.overnight, a.pre]), futuros: (inf.fueraRueda.futUlt || []).map(f => [f.nombre, f.var]), columnas: ['ticker', 'after-hours', 'overnight', 'premarket'] } : null,
    balancesProximos: ((inf.agenda && inf.agenda.balances) || []).map(b => [b.ticker, b.fecha]),
    calendarioEconomico: (inf.calendario || []).map(c => [c.dia, c.hora, c.pais, c.evento, c.impacto, c.estimado, c.anterior]),
    titulares: (inf.noticias || []).map(n => ({ seccion: n.seccion, fuente: n.fuente, titulo: n.titulo, resumen: n.resumen })),
    x: (inf.x || []).map(p => ({ cuenta: p.usuario, texto: p.texto })),
    researchIOL: inf.iol ? { noticiasDeMercado: inf.iol.diario ? inf.iol.diario.resumen : null,
      reportesIOL: (inf.iol.especiales || []).map(e => e.categoria + ' · ' + e.titulo + ': ' + corto_(e.resumen, 200)) } : null,
  };
}
// Riesgo país, Merval y MEP de las últimas ruedas registradas (más antigua primero), para los gráficos de tendencia.
function serie_(hist, hoy) {
  const s = hist.filter(h => !hoy || h.fecha < hoy.fecha).slice(0, 20).reverse()
    .map(h => ({ fecha: h.fecha, riesgo: h.riesgo ? h.riesgo.valor : null, merval: h.merval ? h.merval.valor : null, mep: h.mep || null }));
  if (hoy) s.push(hoy);
  return s;
}
// Si el informe no entra en una celda, recorta lo menos importante.
function recortar_(inf) {
  const largo = () => JSON.stringify(inf).length;
  while (largo() > 48000 && inf.noticias && inf.noticias.length > 6) inf.noticias.pop();
  if (largo() > 48000 && inf.noticias) inf.noticias.forEach(n => { n.resumen = corto_(n.resumen || '', 120); n.imagen = ''; });
  while (largo() > 48000 && inf.x && inf.x.length > 3) inf.x.pop();
  if (largo() > 48000 && inf.iol && inf.iol.diario) inf.iol.diario.secciones.forEach(s => { s.puntos = s.puntos.slice(0, 3).map(p => ({ t: corto_(p.t, 200), d: '' })); });
  return inf;
}

// Calendario económico: Forex Factory (semana en curso; EE.UU., zona euro, China, Reino Unido y Japón, impacto alto y medio)
// más los eventos locales que se carguen en la pestaña "Agenda" (licitaciones, INDEC, BCRA, etc.).
const FF_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const PAISES = { USD: 'EE.UU.', EUR: 'Zona euro', CNY: 'China', GBP: 'Reino Unido', JPY: 'Japón' };
function calendario_(ss, desde, hasta) {
  const cache = CacheService.getScriptCache();
  let ev = null;
  try { ev = JSON.parse(cache.get('ff_semana') || 'null'); } catch (e) { ev = null; }
  if (!ev) {
    try {
      const r = UrlFetchApp.fetch(FF_URL, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.getResponseCode() === 200) {
        ev = JSON.parse(r.getContentText()).filter(e => PAISES[e.country] && ['High', 'Medium', 'Holiday'].includes(e.impact))
          .map(e => ({ evento: String(e.title || ''), pais: e.country, f: Date.parse(e.date), impacto: e.impact, estimado: e.forecast || '', anterior: e.previous || '' }))
          .filter(e => e.evento && isFinite(e.f));
        try { cache.put('ff_semana', JSON.stringify(ev), 3600); } catch (e) { /* sin cache */ }   // el sitio pide no consultarlo seguido
      }
    } catch (e) { ev = null; }
  }
  const k = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  const out = (ev || []).filter(e => k(new Date(e.f)) >= desde && k(new Date(e.f)) <= hasta && (e.impacto !== 'Holiday' || e.pais === 'USD'))
    .map(e => ({ dia: k(new Date(e.f)), hora: e.impacto === 'Holiday' ? '' : Utilities.formatDate(new Date(e.f), TZ, 'HH:mm'), pais: PAISES[e.pais],
      evento: e.impacto === 'Holiday' ? 'Feriado: ' + e.evento : e.evento, impacto: e.impacto === 'High' ? 'alta' : e.impacto === 'Medium' ? 'media' : 'feriado',
      estimado: e.estimado, anterior: e.anterior }));
  const A = ss.getSheetByName('Agenda');
  if (A && A.getLastRow() > 1) {
    A.getRange(2, 1, A.getLastRow() - 1, 4).getValues().forEach(r => {
      if (!(r[0] instanceof Date) || !r[2]) return;
      const dia = k(r[0]); if (dia < desde || dia > hasta) return;
      const hora = r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'HH:mm') : String(r[1] || '').trim();
      out.push({ dia, hora, pais: 'Argentina', evento: String(r[2]), impacto: /alta/i.test(r[3]) ? 'alta' : 'media', estimado: '', anterior: '' });
    });
  }
  return out.sort((a, b) => (a.dia + (a.hora || '00:00')) < (b.dia + (b.hora || '00:00')) ? -1 : 1).slice(0, 40);
}
// Próximo día hábil (lunes a viernes), como clave yyyy-MM-dd.
function proximoHabil_() { const d = +Utilities.formatDate(new Date(), TZ, 'u'); return hoyK_(d === 5 ? 3 : d === 6 ? 2 : 1); }

// ---------------------------------------------------------------- datos propios
function cartera_(ss) {
  const R = ss.getSheetByName('Resumen').getRange('A5:I11').getValues();
  const num = v => typeof v === 'number' && isFinite(v) ? v : 0;
  const cuentas = R.slice(0, 6).map(r => { const m = String(r[0]).match(/^(.*?)\s*\((\d+)\)$/);
    return { cuenta: m ? m[2] : '', nombre: m ? m[1] : r[0], cartera: num(r[1]), varHoy: num(r[2]), varPct: num(r[3]) * 100, pnl: num(r[4]), pnlPct: num(r[5]) * 100, efectivo: num(r[6]), capital: num(r[7]) }; });
  const t = R[6];
  return { cuentas, total: { cartera: num(t[1]), varHoy: num(t[2]), varPct: num(t[3]) * 100, pnl: num(t[4]), pnlPct: num(t[5]) * 100, efectivo: num(t[6]), capital: num(t[7]) } };
}
function posiciones_(ss) {
  const X = ss.getSheetByName('Posiciones');
  return X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 18).getValues().filter(r => r[2] && Number(r[9])).map(r => ({
    cuenta: String(r[0]), ticker: String(r[2]), nombre: r[3], clase: r[4], moneda: r[5], div: Number(r[6]) || 1, cantidad: Number(r[9]),
    precio: Number(r[13]) || null, precioNasini: Number(r[11]) || null, fuente: r[14], var: typeof r[15] === 'number' ? r[15] * 100 : null,
    valor: Number(r[16]) || 0, varHoy: Number(r[17]) || 0 }));
}
function porEspecie_(pos) {
  const m = {};
  pos.forEach(p => { const x = m[p.ticker] = m[p.ticker] || { ticker: p.ticker, nombre: p.nombre, clase: p.clase, moneda: p.moneda, precio: p.precio, var: p.var, fuente: p.fuente, valor: 0, varHoy: 0, cuentas: [] };
    x.valor += p.valor; x.varHoy += p.varHoy; if (p.cupon) x.cupon = (x.cupon || 0) + p.cupon; if (!x.cuentas.includes(p.cuenta)) x.cuentas.push(p.cuenta); });
  return Object.values(m);
}
function claves_(pos) {
  const c = new Set();
  pos.forEach(p => { if (EMPRESAS[p.ticker]) c.add(EMPRESAS[p.ticker]); });
  return [...c];
}
function chequesEntre_(ss, d0, d1) {
  const k = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  return chequesRaw_(ss).filter(c => c.acred && k(c.acred) >= d0 && k(c.acred) <= d1)
    .map(c => ({ fecha: k(c.acred), cuenta: c.cuenta, librador: c.librador, numero: c.numero, nominal: c.nominal }))
    .sort((a, b) => a.fecha < b.fecha ? -1 : 1);
}
function balances_(us, dias) {
  const lim = Date.now() + dias * 86400000, out = [];
  Object.keys(us).forEach(n => { const e = us[n].earnings_release_next_date; if (e && e * 1000 >= Date.now() - 43200000 && e * 1000 <= lim) out.push({ ticker: n, empresa: us[n].description, fecha: Utilities.formatDate(new Date(e * 1000), TZ, 'yyyy-MM-dd') }); });
  return out.sort((a, b) => a.fecha < b.fecha ? -1 : 1);
}
function hoyK_(offsetDias) { return Utilities.formatDate(new Date(Date.now() + (offsetDias || 0) * 86400000), TZ, 'yyyy-MM-dd'); }
function cedearsUS_(pos) { return [...new Set(pos.filter(p => p.clase === 'CEDEARs').map(p => p.ticker))]; }
function fuentes_(inf) {
  const f = [iolConfigurado_() ? 'BYMA vía Invertir Online' : 'BYMA vía Rava Bursátil', 'Rava Bursátil (curvas de bonos)', 'TradingView (EE.UU.)', 'DolarApi', 'ArgentinaDatos'];
  const medios = [...new Set(((inf && inf.noticias) || []).map(n => n.fuente))];
  f.push(...(medios.length ? medios : ['Ámbito', 'Infobae', 'El Cronista']));
  if (inf && inf.iol) f.push('Invertir Online (Noticias de Mercado, Alternativas de inversión Argentina e Informes especiales)');
  [...new Set(((inf && inf.x) || []).map(p => p.red === 'Telegram' ? 'Telegram (' + p.autor + ')' : 'X'))].forEach(r => f.push(r));
  if (inf && inf.editorial && inf.editorial.ia) f.push('Portada redactada con Claude (Anthropic) sobre los datos del informe');
  f.push('Resumen de Posiciones Nasini');
  return f;
}

// ---------------------------------------------------------------- research de Invertir Online
// Noticias de Mercado (diario), Alternativas de inversión Argentina e Informes especiales, de la sección pública Reportes de IOL.
const IOL_WEB = 'https://www.invertironline.com';
function iolPedirWeb_(rutas) {
  const rs = UrlFetchApp.fetchAll(rutas.map(r => ({ url: IOL_WEB + r, muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': 'Mozilla/5.0 (LongoFinance)', Accept: 'text/html' } })));
  return rs.map(r => r.getResponseCode() === 200 ? r.getContentText() : '');
}
function iolTexto_(s) { return plano_(String(s || '').replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))).replace(/\s+([,.;:)%?!])/g, '$1').replace(/\(\s+/g, '('); }
function iolMeta_(html, prop) {
  const m = html.match(new RegExp('<meta (?:name|property)="' + prop + '" content="([^"]*)"'));
  return m ? iolTexto_(m[1]).replace(/\s*\|\s*IOL invertironline\s*$/, '') : '';
}
// Cuerpo del informe: desde <main> hasta el descargo legal.
function iolCuerpo_(html) {
  const i = Math.max(html.indexOf('<main'), 0), f = html.indexOf('Este reporte tiene el solo', i);
  return html.slice(i, f > i ? f : html.length);
}
// Viñeta: texto completo y, si lo hay, el tramo destacado en negrita por IOL.
function iolPunto_(li, max) {
  const t = iolTexto_(li), d = iolTexto_((li.match(/<strong[^>]*>[\s\S]*?<\/strong>/g) || []).join(' ').replace(/<\/?strong[^>]*>/g, ''));
  return { t: corto_(t, max), d: d.length >= 25 && d.length <= 220 && corto_(t, max).indexOf(d) >= 0 ? d : '' };
}
// Secciones (títulos h1-h3) con sus viñetas, en el orden de la página.
function iolSecciones_(cuerpo, maxPuntos, maxLargo) {
  const out = []; let s = null;
  const re = /<(h[1-3])[^>]*>([\s\S]*?)<\/\1>|<li[^>]*>([\s\S]*?)<\/li>/g; let m;
  while ((m = re.exec(cuerpo))) {
    if (m[1]) {
      const t = iolTexto_(m[2]);
      if (!t) continue;
      if (/Conocé nuestro canal|Explorá nuestros reportes|Un buen inversor/i.test(t)) break;
      s = { titulo: t, puntos: [] }; out.push(s);
    } else if (s && s.puntos.length < maxPuntos) {
      const p = iolPunto_(m[3], maxLargo);
      if (p.t.length > 30) s.puntos.push(p);
    }
  }
  return out.filter(x => x.puntos.length);
}
// Ruta más reciente (por la fecha DD-MM-YYYY del final) entre los informes publicados que coinciden con el patrón.
function iolUltima_(html, patron) {
  const v = {}; let m; const re = new RegExp('(' + patron + '-(\\d\\d)-(\\d\\d)-(\\d{4}))(?![\\w-])', 'g');
  while ((m = re.exec(html))) v[m[4] + '-' + m[3] + '-' + m[2]] = '/posts/reportes/' + m[1];
  const k = Object.keys(v).sort().pop();
  return k ? { ruta: v[k], fecha: k } : null;
}
function iolDiario_(index) {
  const ult = iolArchivo_(index).filter(x => /^rdm-noticiasdemercado-/.test(x.uid)).sort((a, b) => a.fecha < b.fecha ? 1 : -1)[0];
  let u = ult ? { ruta: '/posts/reportes/' + ult.uid, fecha: ult.fecha } : iolUltima_(index, 'rdm-noticiasdemercado');
  if (!u) {   // sin índice: se prueba con hoy y los días anteriores
    for (let d = 0; d < 5 && !u; d++) { const f = hoyK_(-d), r = '/posts/reportes/rdm-noticiasdemercado-' + f.slice(8) + '-' + f.slice(5, 7) + '-' + f.slice(0, 4);
      if (iolPedirWeb_([r])[0]) u = { ruta: r, fecha: f }; }
    if (!u) return null;
  }
  const html = iolPedirWeb_([u.ruta])[0];
  if (!html) return null;
  const sec = iolSecciones_(iolCuerpo_(html), 4, 280).filter(x => !/^Noticias de Mercado/i.test(x.titulo));
  if (!sec.length) return null;
  return { titulo: iolMeta_(html, 'og:title') || 'Noticias de Mercado', resumen: iolMeta_(html, 'description'), fecha: u.fecha, link: IOL_WEB + u.ruta, secciones: sec };
}
// Últimos reportes publicados en la sección Reportes (la lista "Buscar Reportes" viene embebida en la página):
// identificador, fecha, título, bajada y categoría de cada uno.
const IOL_CATEGORIAS = { 'alternativas-de-inversion-argentina': 'Alternativas de inversión Argentina', 'informes-especiales': 'Informes especiales' };
function iolArchivo_(index) {
  const t = index.replace(/\\"/g, '"'), i = t.indexOf('"items":{"results":[');
  if (i < 0) return [];
  const sin = x => x ? x.replace(/\\u0026/g, '&').replace(/\\"/g, '"').replace(/\\\\/g, '\\') : '';
  const pos = [], re = /\{"id":"[^"]+","uid":"([^"]+)","url":null,"type":"post"/g; let m;
  re.lastIndex = i;
  while ((m = re.exec(t))) pos.push([m.index, m[1]]);
  return pos.map(([a, uid], k) => {
    const it = t.slice(a, k + 1 < pos.length ? pos[k + 1][0] : a + 300000);
    const g = r => { const x = it.match(r); return x ? sin(x[1]) : ''; };
    return { uid, fecha: g(/"first_publication_date":"(\d{4}-\d\d-\d\d)/),
      titulo: g(/"title":\[\{"type":"heading\d","text":"((?:[^"\\]|\\.)*)"/).trim(),
      resumen: g(/"excerpt":\[\{"type":"paragraph","text":"((?:[^"\\]|\\.)*)"/).trim(),
      categoria: g(/"category":\{"id":"[^"]+","type":"categoria"[^}]*?"slug":"([^"]+)"/) };
  });
}
// Alternativas de inversión Argentina e Informes especiales recientes (de la lista y de las tarjetas destacadas).
function iolReportes_(index) {
  const out = [], vistos = {};
  const add = (uid, fecha, titulo, resumen, cat) => {
    if (vistos[uid] || !IOL_CATEGORIAS[cat] || !titulo) return;
    vistos[uid] = 1;
    out.push({ titulo: iolTexto_(titulo), resumen: corto_(iolTexto_(resumen), 300), fecha, categoria: IOL_CATEGORIAS[cat], link: IOL_WEB + '/posts/reportes/' + uid });
  };
  iolArchivo_(index).forEach(x => add(x.uid, x.fecha, x.titulo, x.resumen, x.categoria));
  let m; const re = /<a title="([^"]*)"[^>]*href="\/posts\/(?:reportes\/)?([^"]+)"><article[\s\S]*?<span[^>]*>\s*\/\s*([^<]+)<\/span><\/h4>[\s\S]*?<div class="mb-2">([\s\S]*?)<\/div>/g;
  while ((m = re.exec(index))) {
    const f = m[2].match(/(\d\d)-(\d\d)-(\d{4})$/), cat = iolTexto_(m[3]).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-');
    add(m[2], f ? f[3] + '-' + f[2] + '-' + f[1] : '', m[1], m[4], cat);
  }
  out.sort((a, b) => a.fecha < b.fecha ? 1 : -1);
  const recientes = out.filter(x => x.fecha >= hoyK_(-21));
  return (recientes.length ? recientes : out).slice(0, 8);
}
// Junta ambos con caché de 1 hora. tenidas = { TICKER: [cuentas] } para marcar los informes sobre especies en cartera.
function iolResearch_(tenidas) {
  const C = CacheService.getScriptCache();
  let r = null;
  try { const v = C.get('iolr_v3'); if (v) r = JSON.parse(v); } catch (e) { r = null; }
  if (!r) {
    let index = '';
    try { index = iolPedirWeb_(['/reportes'])[0]; } catch (e) { console.warn('IOL reportes: ' + e.message); }
    let diario = null, especiales = [];
    try { diario = iolDiario_(index); } catch (e) { console.warn('IOL diario: ' + e.message); }
    try { especiales = iolReportes_(index); } catch (e) { console.warn('IOL reportes: ' + e.message); }
    if (!diario && !especiales.length) return null;
    r = { diario, especiales };
    C.put('iolr_v3', JSON.stringify(r), 3600);
  }
  r.especiales.forEach(x => {
    const tk = (x.titulo + ' ' + x.resumen).match(/\b[A-Z][A-Z0-9]{1,6}\b/g) || [];
    x.cuentas = [...new Set([].concat(...tk.map(t => tenidas[t] || [])))];
  });
  return r;
}
function tenidas_(pos) { const t = {}; pos.forEach(p => { (t[p.ticker] = t[p.ticker] || []).includes(p.cuenta) || t[p.ticker].push(p.cuenta); }); return t; }

// Pago de un bono que explica la baja de su precio en una ventana (para los informes). l: tenencia con ticker, clase,
// moneda, cantidad, div y precio (cada 100 VN); varPct: variación del precio en la ventana. Cuenta el pago solo si su
// fecha está entre d0 y d1 y el precio bajó al menos la mitad de lo pagado (corte de cupón o amortización en esa ventana).
// Devuelve { ars, p100, pagos } o null.
function cobroEnVentana_(pagos, l, varPct, d0, d1, mep) {
  if (!CLASES_BONO.includes(l.clase) || !l.precio || varPct == null) return null;
  const lista = (pagos[String(l.ticker).trim().toUpperCase()] || []).filter(x => x.fecha > d0 && x.fecha <= d1);
  if (!lista.length) return null;
  const usdLinea = l.moneda === 'USD';
  const conv = x => { const m = x.moneda || (!usdLinea && l.precio > 2000 ? 'USD' : usdLinea ? 'USD' : 'ARS');
    return m === 'USD' && !usdLinea ? mep : m === 'ARS' && usdLinea ? 1 / mep : 1; };
  const p100 = lista.reduce((t, x) => t + (x.renta + x.amort) * conv(x), 0);
  const ant = l.precio / (1 + varPct / 100);
  if (!(p100 > 0) || !(varPct < -50 * p100 / ant)) return null;
  return { p100, ars: p100 * (Number(l.cantidad) || 0) / (l.div || 1) * (usdLinea ? mep : 1), pagos: lista.map(x => x.fecha) };
}
function sumarDias_(k, n) { return new Date(Date.parse(k + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

// ---------------------------------------------------------------- premarket
function armarPremarket_(ss) {
  const pos = posiciones_(ss), esp = porEspecie_(pos), ced = cedearsUS_(pos);
  const us = tvEEUU_([...new Set(ced.concat(ADRS))]);
  const rava = ravaArg_();
  const cedears = esp.filter(e => e.clase === 'CEDEARs').map(e => { const u = us[e.ticker] || {};
    const pre = typeof u.premarket_change === 'number' ? u.premarket_change : null;
    return { ticker: e.ticker, empresa: u.description || e.nombre, valor: e.valor, cierre: u.close, varCierre: u.change, pre, impacto: pre != null ? e.valor * pre / 100 : null, cuentas: e.cuentas }; })
    .sort((a, b) => Math.abs(b.impacto || 0) - Math.abs(a.impacto || 0));
  const impactoTotal = cedears.reduce((s, c) => s + (c.impacto || 0), 0);
  const expCed = cedears.reduce((s, c) => s + c.valor, 0);
  const adrs = ADRS.filter(t => us[t]).map(t => ({ ticker: t, empresa: us[t].description, cierre: us[t].close, varCierre: us[t].change,
    pre: typeof us[t].premarket_change === 'number' ? us[t].premarket_change : null, local: (rava.best[(t === 'YPF' ? 'YPFD' : t === 'PAM' ? 'PAMP' : t === 'TGS' ? 'TGSU2' : t === 'IRS' ? 'IRSA' : t === 'TEO' ? 'TECO2' : t === 'CRESY' ? 'CRES' : t) + '|ARS'] || {}).var }));
  const car = cartera_(ss), claves = claves_(pos);
  return {
    tipo: 'premarket', fecha: hoyK_(), generado: Date.now(),
    macro: macro_(), adrs, cedears: cedears.slice(0, 25), impacto: { total: impactoTotal, exposicion: expCed, pct: expCed ? impactoTotal / expCed * 100 : null, cartera: car.total.cartera },
    argentina: { merval: rava.merval, riesgo: riesgoPais_(), dolares: dolares_(), mep: cfg_(ss).getRange(CFG.mepUsado).getValue() },
    calendario: calendario_(ss, hoyK_(), hoyK_()),
    agenda: { cheques: chequesEntre_(ss, hoyK_(), hoyK_()), balances: balances_(us, 7) },
    fueraRueda: fueraDeRueda_(),
    noticias: noticias_(20, 16, claves), x: redes_(claves, 20), serie: serie_(historial_(ss)),
    iol: iolResearch_(tenidas_(pos)),
    porCuenta: porCuentaPremarket_(pos, us),   // para el portal de clientes (Portal.gs)
  };
}

// ---------------------------------------------------------------- postmarket
function armarPostmarket_(ss) {
  const pos = posiciones_(ss), ced = cedearsUS_(pos);
  // Renta y amortización: el día del corte el precio baja por lo pagado; se suma al resultado del día.
  const pagos = (() => { try { return leerPagos_(ss); } catch (e) { return {}; } })(), mepP = Number(cfg_(ss).getRange(CFG.mepUsado).getValue()) || 1;
  const cobCta = {};
  pos.forEach(p => { const c = cobroEnVentana_(pagos, p, p.var, hoyK_(-4), hoyK_(7), mepP);
    if (c) { p.cupon = c.ars; p.varHoy += c.ars; cobCta[p.cuenta] = (cobCta[p.cuenta] || 0) + c.ars; } });
  const esp = porEspecie_(pos);
  const us = tvEEUU_([...new Set(ced.concat(ADRS))]);
  const rava = ravaArg_(), bonosRef = ravaBonos_(), mac = macro_(), car = cartera_(ss);
  const ajustar = (x, c) => { if (!c) return; const prev = x.cartera - x.varHoy; x.varHoy += c; x.cupones = c; x.varPct = prev ? x.varHoy / prev * 100 : x.varPct; };
  car.cuentas.forEach(x => ajustar(x, cobCta[x.cuenta]));
  ajustar(car.total, Object.keys(cobCta).reduce((t, k) => t + cobCta[k], 0));
  const m = n => mac.find(x => x.nombre === n) || {};
  const conVar = esp.filter(e => e.fuente === 'Rava' && e.var != null && CLASES_PRECIO.includes(e.clase));
  const contrib = conVar.map(e => ({ ticker: e.ticker, nombre: e.nombre, clase: e.clase, var: e.var, aporte: e.varHoy, valor: e.valor, cuentas: e.cuentas,
    cupon: e.cupon || null, varTotal: e.cupon && e.valor ? e.var + e.cupon / (e.valor - (e.varHoy - e.cupon)) * 100 : null }));
  const suben = contrib.filter(x => x.aporte > 0).sort((a, b) => b.aporte - a.aporte).slice(0, 6);
  const bajan = contrib.filter(x => x.aporte < 0).sort((a, b) => a.aporte - b.aporte).slice(0, 6);
  const curvas = curvas_(bonosRef);
  const after = [...new Set(ced.concat(ADRS))].filter(t => us[t] && typeof us[t].postmarket_change === 'number' && Math.abs(us[t].postmarket_change) >= 0.01)
    .map(t => ({ ticker: t, empresa: us[t].description, cierre: us[t].close, varCierre: us[t].change, post: us[t].postmarket_change, cartera: ced.includes(t) }))
    .sort((a, b) => Math.abs(b.post) - Math.abs(a.post)).slice(0, 10);
  const dol = dolares_(), rp = riesgoPais_();
  const hist = historial_(ss), prev = hist.find(h => h.fecha < hoyK_()), claves = claves_(pos);
  const mepHoy = (dol.find(d => d.nombre === 'MEP') || {}).venta || cfg_(ss).getRange(CFG.mepUsado).getValue();
  const adrs = ADRS.filter(t => us[t]).map(t => ({ ticker: t, empresa: us[t].description, cierre: us[t].close, varCierre: us[t].change,
    post: typeof us[t].postmarket_change === 'number' ? us[t].postmarket_change : null }));
  return {
    tipo: 'postmarket', fecha: hoyK_(), generado: Date.now(),
    rueda: { merval: rava.merval, riesgo: rp, riesgoAnterior: prev && prev.riesgo ? prev.riesgo.valor : null, dolares: dol,
      spx: { valor: m('S&P 500').valor, var: m('S&P 500').var }, ndx: { valor: m('Nasdaq Composite').valor, var: m('Nasdaq Composite').var },
      dji: { valor: m('Dow Jones').valor, var: m('Dow Jones').var }, vix: { valor: m('VIX (volatilidad)').valor, var: m('VIX (volatilidad)').var },
      us10: { valor: m('Bono del Tesoro EE.UU. 10 años (%)').valor, var: m('Bono del Tesoro EE.UU. 10 años (%)').var } },
    macro: mac, cartera: car, suben, bajan, adrs, afterHours: after, fueraRueda: fueraDeRueda_(),
    curvas, curvasAnt: (prev && prev.curvas) || null, curvasAntFecha: prev && prev.curvas ? prev.fecha : null, legislacion: legislacion_(curvas),
    serie: serie_(hist, { fecha: hoyK_(), riesgo: rp ? rp.valor : null, merval: rava.merval ? rava.merval.valor : null, mep: mepHoy }),
    calendario: calendario_(ss, proximoHabil_(), proximoHabil_()), calendarioDia: proximoHabil_(),
    agenda: { cheques: chequesEntre_(ss, hoyK_(1), hoyK_(4)), balances: balances_(us, 7) },
    noticias: noticias_(12, 16, claves), x: redes_(claves, 12),
    iol: iolResearch_(tenidas_(pos)),
    porCuenta: porCuentaPostmarket_(pos),   // para el portal de clientes (Portal.gs)
  };
}

// ---------------------------------------------------------------- semanal
function armarSemanal_(ss) {
  const pos = posiciones_(ss), hist = historial_(ss);   // historial: más reciente primero
  const mep = Number(cfg_(ss).getRange(CFG.mepUsado).getValue()) || 1;
  const fin = hist[0] || null;
  const corte = fin ? fin.fecha : hoyK_();
  const limite = Utilities.formatDate(new Date(Date.parse(corte + 'T12:00:00-03:00') - 6 * 86400000), TZ, 'yyyy-MM-dd');
  const ini = hist.find(h => h.fecha <= limite) || hist[hist.length - 1] || null;
  const usaNasini = !ini || ini === fin;
  const base = t => usaNasini ? null : ini.precios[t];
  const ult = t => fin && fin.precios[t] != null ? fin.precios[t] : null;
  const pagosS = (() => { try { return leerPagos_(ss); } catch (e) { return {}; } })();
  const filas = pos.filter(p => CLASES_PRECIO.includes(p.clase)).map(p => {
    const p1 = ult(p.ticker) != null ? ult(p.ticker) : p.precio, p0 = base(p.ticker) != null ? base(p.ticker) : p.precioNasini;
    const k = p.cantidad / p.div * (p.moneda === 'USD' ? mep : 1);
    const vs = p0 && p1 ? (p1 / p0 - 1) * 100 : null;
    const cob = vs != null ? cobroEnVentana_(pagosS, Object.assign({}, p, { precio: p1 }), vs, sumarDias_(usaNasini ? (fechaK_(cfg_(ss).getRange(CFG.tenencias).getValue()) || corte) : ini.fecha, -4), sumarDias_(corte, 7), mep) : null;
    return Object.assign({}, p, { p0, p1, aporte: (p0 && p1 ? (p1 - p0) * k : 0) + (cob ? cob.ars : 0), cupon: cob ? cob.ars : 0, v0: p0 ? p0 * k : 0, v1: p1 ? p1 * k : 0,
      varSem: vs, varTotal: cob && p0 ? vs + cob.p100 / p0 * 100 : null });
  });
  const cuentas = ['11200', '11710', '11750', '11054', '11287', '11587'].map(cta => {
    const f = filas.filter(x => x.cuenta === cta), v0 = f.reduce((s, x) => s + x.v0, 0), ap = f.reduce((s, x) => s + x.aporte, 0);
    const c = cartera_(ss).cuentas.find(x => x.cuenta === cta) || {};
    return { cuenta: cta, nombre: c.nombre, aporte: ap, cupones: f.reduce((s, x) => s + (x.cupon || 0), 0), pct: v0 ? ap / v0 * 100 : null, capital: c.capital, cartera: c.cartera };
  });
  const esp = {};
  filas.forEach(x => { const e = esp[x.ticker] = esp[x.ticker] || { ticker: x.ticker, nombre: x.nombre, clase: x.clase, varSem: x.varSem, varTotal: x.varTotal, aporte: 0, cupon: 0, cuentas: [] };
    e.aporte += x.aporte; e.cupon += x.cupon || 0; if (!e.cuentas.includes(x.cuenta)) e.cuentas.push(x.cuenta); });
  const lista = Object.values(esp);
  const totAp = cuentas.reduce((s, c) => s + c.aporte, 0), totV0 = filas.reduce((s, x) => s + x.v0, 0);
  const ced = cedearsUS_(pos), us = tvEEUU_([...new Set(ced.concat(ADRS))]);
  const serie = hist.filter(h => h.fecha >= (ini ? ini.fecha : '0') && h.fecha <= corte).reverse()
    .map(h => ({ fecha: h.fecha, riesgo: h.riesgo ? h.riesgo.valor : null, merval: h.merval ? h.merval.valor : null, mep: h.mep }))
    .filter((h, i, a) => i === a.length - 1 || a[i + 1].fecha !== h.fecha);   // el historial guarda varias fotos por día: queda la última
  return {
    tipo: 'semanal', fecha: hoyK_(), generado: Date.now(),
    periodo: { desde: usaNasini ? 'Resumen Nasini ' + cfg_(ss).getRange(CFG.tenencias).getDisplayValue() : ini.fecha, hasta: corte, baseNasini: usaNasini },
    total: { aporte: totAp, pct: totV0 ? totAp / totV0 * 100 : null, aporteUSD: totAp / mep, cupones: cuentas.reduce((s, c) => s + c.cupones, 0), capital: cartera_(ss).total.capital, mep },
    cuentas, suman: lista.filter(x => x.aporte > 0).sort((a, b) => b.aporte - a.aporte).slice(0, 5), restan: lista.filter(x => x.aporte < 0).sort((a, b) => a.aporte - b.aporte).slice(0, 5),
    mercado: { inicio: ini && !usaNasini ? { riesgo: ini.riesgo, merval: ini.merval, mep: ini.mep, spx: ini.spx } : null, fin: fin ? { riesgo: fin.riesgo, merval: fin.merval, mep: fin.mep, spx: fin.spx } : null, serie },
    macro: macro_(),
    agenda: { cheques: chequesEntre_(ss, hoyK_(), hoyK_(6)), balances: balances_(us, 7) },
    noticias: noticias_(72, 8, claves_(pos)),
  };
}

function informesParaWeb_(ss) {
  const sh = ss.getSheetByName('Informes');
  const out = { premarket: null, postmarket: null, semanales: [], balances: null, oportunidades: null };
  try { out.balances = balancesParaWeb_(ss); } catch (e) { console.warn('Balances: ' + e.message); }
  try { out.oportunidades = oportunidadesParaWeb_(ss); } catch (e) { console.warn('Oportunidades: ' + e.message); }
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(r => {
    let j = null; try { j = JSON.parse(r[3]); } catch (e) { return; }
    if (r[0] === 'premarket' && !out.premarket) out.premarket = j;
    else if (r[0] === 'postmarket' && !out.postmarket) out.postmarket = j;
    else if (r[0] === 'semanal' && out.semanales.length < 12) out.semanales.push(j);
  });
  return out;
}

// ================================================================ balances de empresas en cartera
// Hoja "Balances": un análisis por fila, en Markdown, con el mismo formato que el documento "Análisis de Balances"
// (README → "Informes → Balances"). Los escribe la tarea programada de Claude "Balances de empresas en cartera"; se
// pueden agregar a mano. Si una empresa tiene varios análisis, la app muestra el más nuevo y deja abrir los anteriores.
const BAL_ENC = ['Fecha', 'Ticker', 'Empresa', 'Período', 'Análisis (Markdown)'];
// Acciones locales con ADR en Nueva York (para cruzar el análisis del ADR con la tenencia local).
const LOCAL_ADR = { YPFD: 'YPF', PAMP: 'PAM', TGSU2: 'TGS', IRSA: 'IRS', TECO2: 'TEO', CRES: 'CRESY', GGAL: 'GGAL', BMA: 'BMA', SUPV: 'SUPV',
  CEPU: 'CEPU', LOMA: 'LOMA', BBAR: 'BBAR', EDN: 'EDN', VIST: 'VIST', MELI: 'MELI', GLOB: 'GLOB' };
const tickerNY_ = p => p.clase === 'CEDEARs' ? p.ticker : p.clase === 'Acciones' ? (LOCAL_ADR[p.ticker] || null) : null;
function hojaBalances_(ss) { return hoja_(ss, 'Balances', BAL_ENC); }
function filasBalances_(ss) {
  const sh = hojaBalances_(ss);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().map((r, i) => ({
    fila: i + 2, fecha: r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') : fechaK_(r[0]) || String(r[0] || ''),
    ticker: String(r[1] || '').trim().toUpperCase(), empresa: String(r[2] || '').trim(), periodo: String(r[3] || '').trim(),
    md: String(r[4] || '') })).filter(x => x.ticker && x.md.trim());
}
function balancesParaWeb_(ss) {
  let pos = [];
  try { pos = posiciones_(ss); } catch (e) { /* sin posiciones */ }
  const tiene = {};   // ticker en Nueva York → cuentas que lo tienen (CEDEAR o acción local con ADR)
  pos.forEach(p => { const t = tickerNY_(p); if (t) (tiene[t] = tiene[t] || new Set()).add(p.cuenta); });
  const filas = filasBalances_(ss).sort((a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.fila - a.fila);
  const porTk = {};
  filas.forEach(x => { (porTk[x.ticker] = porTk[x.ticker] || []).push(x); });
  // el más nuevo de cada empresa va completo; los anteriores, solo la fecha (se piden con balanceAnterior)
  const analisis = Object.values(porTk).map(l => Object.assign({}, l[0], {
    cuentas: [...(tiene[l[0].ticker] || [])].sort(),
    locales: [l[0].ticker].concat(Object.keys(LOCAL_ADR).filter(k => LOCAL_ADR[k] === l[0].ticker)),
    anteriores: l.slice(1, 12).map(x => ({ fila: x.fila, fecha: x.fecha, periodo: x.periodo })) }))
    .sort((a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0);
  // próximos balances (60 días) de lo que hay en cartera; se guarda 6 horas en caché
  let proximos = [];
  const cache = CacheService.getScriptCache(), k = 'bal_prox';
  try { const c = cache.get(k); if (c) proximos = JSON.parse(c); else {
    proximos = balances_(tvEEUU_(Object.keys(tiene)), 60).map(b => Object.assign(b, { cuentas: [...(tiene[b.ticker] || [])].sort() }));
    cache.put(k, JSON.stringify(proximos), 21600); } } catch (e) { console.warn('Próximos balances: ' + e.message); }
  return { analisis, proximos };
}
// La llama la página para abrir un análisis anterior de la hoja Balances.
function balanceAnterior(fila) {
  fila = Number(fila);
  const x = filasBalances_(SpreadsheetApp.getActive()).find(r => r.fila === fila);
  if (!x) throw new Error('No se encontró ese análisis.');
  return x;
}

// ---------------------------------------------------------------- análisis automático con Claude
// Lo hace la propia app, sin tareas externas: el disparador "balancesIA" (cada hora) detecta con TradingView qué empresas
// en cartera presentaron balance y no tienen análisis posterior, y a partir de las 21 h manda hasta BAL_POR_DIA a Claude por la
// API de lotes (Message Batches, con búsqueda web). Una hora después recoge los resultados y los agrega a la hoja Balances.
// Requiere la propiedad del script ANTHROPIC_API_KEY (la misma de la portada de los informes). Las empresas en cartera que
// todavía no tienen ningún análisis se van completando de a BAL_POR_DIA por día, empezando por el balance más reciente.
const BAL_POR_DIA = 3, BAL_HORA = 21, BAL_REANUDAR = 1;   // una sola reanudación: la conversación no se guarda entre lotes
const BAL_API = 'https://api.anthropic.com/v1/messages/batches';
const BAL_FORMATO = [
  '# TICKER - Empresa', 'DD/MM/AAAA · Claude',
  '## Análisis integral (estructura Wall Street)',
  'Párrafo inicial: precio y variación, P/E sobre 12 meses y sobre el próximo año, consenso de analistas (cantidad, recomendación, objetivo promedio y recorrido) y una **Opinión:** de una oración.',
  '### 1. Negocio, foso y sector — tabla | Tema | Lectura | (Modelo e ingresos, Ventaja competitiva, Tendencias del sector); después "**Foso competitivo** (opinión, 1–10):" y tabla | Criterio | Nota | Por qué | (Marca, Efectos de red, Costos de cambio, Ventaja de costos, Patentes y tecnología, **Total** con el promedio y la comparación con pares).',
  '### 2. Salud financiera (5 años) — primero un gráfico de ingresos y flujo libre de los últimos 5 años (bloque grafico, tipo barras); después un párrafo con crecimiento compuesto de ingresos, utilidad neta, flujo libre, márgenes, ROE y deuda, y una **Lectura:** en negrita.',
  '### 3. Valoración y escenarios — tabla | Método | Bajista | Base | Alcista | (múltiplo de salida sobre EPS del próximo año, DCF simplificado, objetivo de analistas); párrafo con los supuestos del DCF (estimación propia) y la comparación de P/E con pares; **Conclusión (opinión):**.',
  '### 4. Riesgos (de mayor a menor) — lista numerada de 4 a 6.',
  '### 5. Potencial a 5–10 años — un párrafo.',
  '### 6. Mirada institucional — lista con **Por qué comprarla:**, **Por qué evitarla:** y **Tesis:**.',
  '### 7. Debate alcista vs. bajista — tabla | Alcista | Bajista | de 3 filas y **Conclusión equilibrada:**.',
  '### 8. En tus carteras — con los datos de cartera que se te pasan (sin nombres de clientes): cuántas cuentas la tienen, peso y resultado; **Recomendación (opinión):** Mantener, Aumentar o Reducir, con convicción baja/media/alta y por qué, en dos o tres oraciones.',
  '### 9. Último informe — una oración que remita al detalle de abajo; párrafo "Fuentes: …" y "No es asesoramiento financiero."',
  '## Resumen — un párrafo: a cuántas veces beneficios cotiza y por qué se mueve la acción tras el balance.',
  '## Resultados del <período> (<meses>) — párrafo y tabla | Métrica | <período> | <mismo período del año anterior> | Variación | (ingresos, resultado operativo, margen operativo, EPS diluido y lo propio del negocio); párrafo de contexto; **Guía para el próximo trimestre:**; "Fuente: [comunicado](https://…)".',
  '## Valuación: cuántas veces beneficios cotiza — párrafo y tabla | Métrica | Valor | Comentario | (precio de referencia, EPS 12 meses, P/E trailing, P/E próximos 12 meses, P/E mediana 5 años, pares, flujo de caja libre, deuda y caja); párrafo de interpretación.',
  '## Por qué <sube/cae> la acción — párrafo; **Hechos reportados** (lista con subtítulos en negrita) e **Interpretación (opinión, no dato)** (lista); "Fuentes: [..](https://..), …".',
  '## Qué mirar para las carteras (CEDEAR TICKER) — párrafo, tabla | Camino | Qué se gana | Qué se arriesga | (Mantener / promediar y Reducir / esperar), "Para el asesor, lo que conviene vigilar:" con 3 o 4 puntos, y "Esto es apoyo de análisis, no asesoramiento financiero; la decisión es del asesor según el perfil de cada cliente."',
  '## Guidance y proyecciones de analistas — párrafo; **Guía de la empresa** con tabla | Concepto | Guía actual | Guía previa o referencia | Lectura |; "Fuente: …"; **Qué proyectan los analistas** con tabla | Métrica | Consenso | Guía de la empresa | Lectura | (incluye Recomendación y Precio objetivo); un gráfico del precio objetivo (bloque grafico, tipo objetivo); "Interpretación: …".',
  '## Fuentes y datos no verificados — lista con enlaces y qué se tomó de cada una, y un párrafo "Limitaciones: …".',
].join('\n');
const BAL_SISTEMA = 'Sos analista de research de acciones y escribís, en español rioplatense formal, el análisis del último balance de una empresa ' +
  'que tienen las carteras de un asesor argentino (como CEDEAR o como acción local con ADR). Buscá en la web los datos de esta presentación: ' +
  'comunicado o carta a accionistas (SEC 8-K, sitio de relación con inversores), consenso y precios (TradingView, Yahoo Finance, MarketWatch) ' +
  'y prensa (Reuters, Bloomberg, CNBC, Ámbito, Infobae, El Cronista). Nunca uses cifras de memoria: todo número sale de una fuente de esta búsqueda ' +
  'o es un cálculo propio marcado como tal. Separá siempre hecho reportado, estimación propia y opinión, y marcá lo no verificado. ' +
  'Nunca recomiendes vender una posición que está en pérdida, ni des órdenes o propuestas de trade concretas. Cifras con coma decimal y punto de miles. ' +
  'La respuesta final es solo el documento en Markdown (sin texto antes ni después), con esta estructura exacta, en este orden:\n' + BAL_FORMATO +
  '\nMarkdown permitido: títulos #, ##, ###, párrafos, **negrita**, *cursiva*, enlaces [texto](https://…), listas, tablas con | y citas >. Nada de HTML ni imágenes. ' +
  'Los gráficos van como bloque de código con la etiqueta grafico y un JSON adentro, seguido de una cita "> Fuente del gráfico: …". Dos tipos: ' +
  '{"tipo":"barras","titulo":"Empresa: ingresos y flujo libre, 2021–2025","subtitulo":"USD mil M, año fiscal. Fuente: …","series":["Ingresos","Flujo libre"],"filas":[{"x":"2021","valores":[29.9,0.3]}]} ' +
  'y {"tipo":"objetivo","titulo":"El objetivo promedio para Empresa es USD 84,5, 28% sobre el precio","subtitulo":"Precio objetivo de los analistas, USD","minimo":57,"promedio":84.54,"maximo":125,"precio":65.85}. ' +
  'Números en el JSON con punto decimal; solo datos verificados. ' +
  'Largo total: entre 12.000 y 30.000 caracteres.';
const BAL_ETF = ['SPY', 'QQQ', 'DIA', 'IWM', 'EEM', 'EWZ', 'XLE', 'XLF', 'ARKK', 'GLD', 'SLV', 'IBIT', 'ETHA', 'VIST_ETF'];

function balancesIA() {   // la llama el disparador cada hora
  try { importarBalancesDrive_(SpreadsheetApp.getActive()); } catch (e) { console.warn('Importación de balances: ' + e.message); }
  try { balancesIA_(false); } catch (e) { console.warn('Balances con Claude: ' + e.message); }
  try { importarOportunidadesDrive_(SpreadsheetApp.getActive()); } catch (e) { console.warn('Importación de oportunidades: ' + e.message); }
  try { oportunidadesAuto_(false); } catch (e) { console.warn('Oportunidades: ' + e.message); }
  try { oportunidadesIA_(false); } catch (e) { console.warn('Oportunidades con Claude: ' + e.message); }
}
// Carga de análisis hechos fuera de la app: un archivo "balances-importar.json" en Drive con filas
// [fecha AAAA-MM-DD, ticker, empresa, período, Markdown]. Se agregan a la hoja Balances; si ya hay uno con el mismo ticker,
// fecha y período, se reemplaza su texto. El archivo va a la papelera. Así los datos viajan por Drive y nunca por el repositorio.
function importarBalancesDrive_(ss) {
  const it = DriveApp.getFilesByName('balances-importar.json');
  let n = 0;
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    const filas = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    const sh = hojaBalances_(ss), ya = {};
    filasBalances_(ss).forEach(b => { ya[b.ticker + '|' + b.fecha + '|' + b.periodo] = b.fila; });
    const validas = filas.filter(r => Array.isArray(r) && r.length >= 5 && /^\d{4}-\d\d-\d\d$/.test(r[0]) && String(r[4]).length < 50000)
      .map(r => [r[0], String(r[1]).toUpperCase(), r[2], r[3], r[4]]);
    const nuevas = [];
    validas.forEach(r => { const fila = ya[r[1] + '|' + r[0] + '|' + r[3]]; if (fila) sh.getRange(fila, 5).setValue(r[4]); else nuevas.push(r); });
    if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 5).setValues(nuevas);
    n += validas.length;
    f.setTrashed(true);
  }
  if (n) console.log('Análisis de balances importados de Drive: ' + n);
  return n;
}
function balancesIAAhora() { SpreadsheetApp.getUi().alert(balancesIA_(true)); }
function balancesIA_(forzar) {
  const P = PropertiesService.getScriptProperties(), key = P.getProperty('ANTHROPIC_API_KEY');
  if (!key) return 'Falta la propiedad del script ANTHROPIC_API_KEY.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Hay otra actualización en curso.';
  try {
    const ss = SpreadsheetApp.getActive(), lote = P.getProperty('BAL_LOTE');
    if (lote) return recogerLoteBalances_(ss, key, JSON.parse(lote));
    const hoy = hoyK_(), hora = +Utilities.formatDate(new Date(), TZ, 'H');
    if (!forzar && (hora < BAL_HORA || P.getProperty('BAL_DIA') === hoy)) return 'Sin nada que hacer por ahora.';
    const pend = balancesPendientes_(ss).slice(0, BAL_POR_DIA);
    P.setProperty('BAL_DIA', hoy);
    if (!pend.length) return 'No hay balances nuevos de empresas en cartera para analizar.';
    const reqs = pend.map(x => ({ custom_id: x.ticker + '_0', params: paramsBalance_(x) }));
    const id = crearLoteBalances_(key, reqs);
    P.setProperty('BAL_LOTE', JSON.stringify({ id, meta: pend.map(x => ({ ticker: x.ticker, empresa: x.empresa, periodo: x.periodo, p: x })) }));
    return 'Se mandaron a analizar: ' + pend.map(x => x.ticker).join(', ') + '. Los análisis aparecen en la app en alrededor de una hora.';
  } finally { lock.releaseLock(); }
}
// Empresas en cartera con un balance presentado después de su último análisis (o sin ninguno), la más reciente primero.
function balancesPendientes_(ss) {
  const X = ss.getSheetByName('Posiciones');
  const filas = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 19).getValues().filter(r => r[2] && Number(r[9]));
  const totCta = {}, porTk = {};
  filas.forEach(r => { totCta[r[0]] = (totCta[r[0]] || 0) + (Number(r[16]) || 0); });
  filas.forEach(r => {
    const t = tickerNY_({ clase: r[4], ticker: String(r[2]) });
    if (!t || BAL_ETF.includes(t)) return;
    const x = porTk[t] = porTk[t] || { ticker: t, cuentas: 0, valor: 0, costo: 0, pesos: [], especies: new Set() };
    x.cuentas++; x.valor += Number(r[16]) || 0; x.costo += Number(r[18]) || 0; x.especies.add(String(r[2]) + (r[4] === 'CEDEARs' ? ' (CEDEAR)' : ' (acción local)'));
    if (totCta[r[0]]) x.pesos.push((Number(r[16]) || 0) / totCta[r[0]] * 100);
  });
  const tks = Object.keys(porTk);
  if (!tks.length) return [];
  const tv = tvScan_([].concat(...tks.map(n => ['NASDAQ:' + n, 'NYSE:' + n, 'AMEX:' + n])),
    ['earnings_release_date', 'type', 'description', 'close', 'price_earnings_ttm']);
  const ultimo = {};
  filasBalances_(ss).forEach(b => { if (!ultimo[b.ticker] || b.fecha > ultimo[b.ticker]) ultimo[b.ticker] = b.fecha; });
  const limite = Date.now() - 120 * 864e5, out = [];
  Object.keys(tv).forEach(s => {
    const t = s.split(':')[1], v = tv[s], x = porTk[t];
    if (!x || x.simbolo || v.type === 'fund' || !v.earnings_release_date) return;
    const ms = v.earnings_release_date * 1000;
    if (ms > Date.now() || ms < limite) return;
    const f = Utilities.formatDate(new Date(ms), TZ, 'yyyy-MM-dd');
    if (ultimo[t] && ultimo[t] >= f) return;
    Object.assign(x, { simbolo: s, empresa: v.description, fechaBalance: f, ms, precio: v.close, pe: v.price_earnings_ttm });
    out.push(x);
  });
  return out.sort((a, b) => b.ms - a.ms).map(x => ({ ticker: x.ticker, simbolo: x.simbolo, empresa: x.empresa, fechaBalance: x.fechaBalance,
    precio: x.precio, pe: x.pe, periodo: '', cartera: { cuentas: x.cuentas, especies: [...x.especies],
      pesoPromedioPct: x.pesos.length ? Math.round(x.pesos.reduce((a, b) => a + b, 0) / x.pesos.length * 10) / 10 : null,
      resultadoPct: x.costo ? Math.round((x.valor / x.costo - 1) * 1000) / 10 : null } }));
}
function paramsBalance_(x) {
  const datos = { empresa: x.empresa, ticker: x.ticker, simbolo: x.simbolo, fechaDelBalance: x.fechaBalance, fechaDeHoy: hoyK_(),
    precioUltimoTradingView: x.precio, peTrailingTradingView: x.pe, cartera: x.cartera,
    notaCartera: 'cartera: cantidad de cuentas que la tienen, especies, peso promedio sobre cada cuenta (%) y resultado acumulado en pesos (%).' };
  return { model: IA_MODELO, max_tokens: 32000, system: BAL_SISTEMA, output_config: { effort: 'high' },
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 12 }, { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 8 }],
    messages: [{ role: 'user', content: 'Analizá el último balance de ' + x.empresa + ' (' + x.ticker + '), presentado el ' + x.fechaBalance +
      '. Datos de partida (JSON):\n' + JSON.stringify(datos) }] };
}
function apiClaude_(key, url, opt) {
  const r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true, headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21' } }, opt || {}));
  if (r.getResponseCode() !== 200) throw new Error('Claude respondió HTTP ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  return r.getContentText();
}
function crearLoteBalances_(key, requests) {
  return JSON.parse(apiClaude_(key, BAL_API, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ requests }) })).id;
}
function recogerLoteBalances_(ss, key, lote) {
  const P = PropertiesService.getScriptProperties();
  const b = JSON.parse(apiClaude_(key, BAL_API + '/' + lote.id));
  if (b.processing_status !== 'ended') return 'Análisis en curso (lote ' + lote.id + ').';
  const meta = {}; lote.meta.forEach(m => { meta[m.ticker] = m; });
  const sh = hojaBalances_(ss), seguir = [], ok = [], mal = [];
  apiClaude_(key, b.results_url).split('\n').filter(l => l.trim()).forEach(l => {
    const r = JSON.parse(l), [t, n] = r.custom_id.split('_'), m = meta[t];
    if (!m) return;
    if (r.result.type !== 'succeeded') { mal.push(t + ' (' + r.result.type + ')'); return; }
    const msg = r.result.message;
    if (msg.stop_reason === 'pause_turn' && +n < BAL_REANUDAR) {   // la búsqueda web pidió más vueltas: se retoma en un lote nuevo
      const p = paramsBalance_(m.p);
      p.messages = p.messages.concat([{ role: 'assistant', content: msg.content }]);
      seguir.push({ custom_id: t + '_' + (+n + 1), params: p }); return;
    }
    if (msg.stop_reason !== 'end_turn') { mal.push(t + ' (' + msg.stop_reason + ')'); return; }   // queda pendiente: se reintenta otro día
    let md = textoFinal_(msg.content);
    if (!/^#\s/m.test(md)) { mal.push(t + ' (sin documento)'); return; }
    md = md.slice(md.search(/^#\s/m));
    if (md.length > 49000) md = md.slice(0, md.lastIndexOf('\n## ', 49000)) + '\n\n> Análisis recortado por el tamaño máximo de la celda.';
    const per = (md.match(/^## Resultados del ([^(\n]+)/m) || [])[1] || '';
    sh.appendRow([hoyK_(), t, m.empresa || '', per.trim(), md]);
    ok.push(t);
  });
  P.deleteProperty('BAL_LOTE');
  CacheService.getScriptCache().remove('bal_prox');
  if (seguir.length) {
    const id = crearLoteBalances_(key, seguir);
    P.setProperty('BAL_LOTE', JSON.stringify({ id, meta: lote.meta.filter(m => seguir.some(s => s.custom_id.startsWith(m.ticker + '_'))) }));
  }
  if (mal.length) console.warn('Balances sin análisis: ' + mal.join(', '));
  return (ok.length ? 'Análisis agregados: ' + ok.join(', ') + '.' : 'No se agregó ningún análisis.') +
    (mal.length ? ' Sin resultado: ' + mal.join(', ') + '.' : '') + (seguir.length ? ' Se retoman: ' + seguir.map(s => s.custom_id.split('_')[0]).join(', ') + '.' : '');
}
// Texto de la respuesta final: los bloques de texto posteriores al último resultado de herramienta.
function textoFinal_(content) {
  let i = -1;
  content.forEach((c, k) => { if (/_tool_result$/.test(c.type) || c.type === 'server_tool_use') i = k; });
  return content.slice(i + 1).filter(c => c.type === 'text').map(c => c.text).join('').trim();
}

// ================================================================ oportunidades y rotaciones
// Hoja "Oportunidades": un informe por fila, en Markdown (README → "Informes → Oportunidades"). Lo arma la propia app por reglas,
// sin costo (oportunidadesAuto_, más abajo); si hay clave de Claude, además el domingo arma uno con IA y búsqueda web. Solo se proponen
// rotaciones de tenencias con ganancia en dólares; las que están en pérdida se informan pero no se tocan.
const OPO_ENC = ['Fecha', 'Informe (Markdown)'];
const OPO_DIA = 7, OPO_HORA = 10;   // domingo (1 = lunes … 7 = domingo), desde las 10 h
const OPO_TV = ['close', 'change', 'RSI', 'SMA50', 'SMA200', 'MACD.macd', 'MACD.signal', 'Recommend.All', 'price_52_week_high', 'price_52_week_low',
  'Perf.1M', 'Perf.3M', 'Perf.YTD', 'price_earnings_ttm', 'market_cap_basic', 'sector', 'total_revenue_yoy_growth_ttm', 'net_margin_ttm',
  'free_cash_flow_margin_ttm', 'debt_to_equity', 'return_on_equity', 'earnings_release_next_date', 'description'];
function hojaOportunidades_(ss) { return hoja_(ss, 'Oportunidades', OPO_ENC); }
function filasOportunidades_(ss) {
  const sh = hojaOportunidades_(ss);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().map((r, i) => ({
    fila: i + 2, fecha: r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') : fechaK_(r[0]) || String(r[0] || ''),
    md: String(r[1] || '') })).filter(x => x.md.trim()).sort((a, b) => a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.fila - a.fila);
}
function oportunidadesParaWeb_(ss) {
  const f = filasOportunidades_(ss).map(x => Object.assign(x, { tipo: x.md.indexOf(OPO_MARCA) >= 0 ? 'reglas' : 'completo' }));
  const c = f.find(x => x.tipo === 'completo');
  return { ultimo: f[0] || null, anteriores: f.slice(1, 26).map(x => ({ fila: x.fila, fecha: x.fecha, tipo: x.tipo })),
    completo: c && f[0] && c !== f[0] ? { fila: c.fila, fecha: c.fecha } : null };
}
// Carga de informes completos hechos fuera de la app (tarea programada de Claude o pedido en el chat): un archivo
// "oportunidades-importar.json" en Drive con filas [fecha AAAA-MM-DD, Markdown]. Si ya hay un informe completo de esa fecha,
// se reemplaza; los informes por reglas no se tocan. El archivo va a la papelera.
function importarOportunidadesDrive_(ss) {
  const it = DriveApp.getFilesByName('oportunidades-importar.json');
  let n = 0;
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    let filas = [];
    try { filas = JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) { console.warn('oportunidades-importar.json inválido: ' + e.message); }
    const sh = hojaOportunidades_(ss), ya = {};
    filasOportunidades_(ss).filter(x => x.md.indexOf(OPO_MARCA) < 0).forEach(x => { ya[x.fecha] = x.fila; });
    (Array.isArray(filas) ? filas : []).filter(r => Array.isArray(r) && r.length >= 2 && /^\d{4}-\d\d-\d\d$/.test(r[0]) && /^#\s/m.test(String(r[1])) && String(r[1]).length < 50000)
      .forEach(r => { if (ya[r[0]]) sh.getRange(ya[r[0]], 2).setValue(String(r[1])); else sh.appendRow([r[0], String(r[1])]); n++; });
    f.setTrashed(true);
  }
  if (n) console.log('Informes de oportunidades importados de Drive: ' + n);
  return n;
}
// La llama la página para abrir un informe anterior.
function oportunidadAnterior(fila) {
  fila = Number(fila);
  const x = filasOportunidades_(SpreadsheetApp.getActive()).find(r => r.fila === fila);
  if (!x) throw new Error('No se encontró ese informe.');
  return x;
}
const r1_ = v => v == null || !isFinite(v) ? null : Math.round(v * 10) / 10;
const r2_ = v => v == null || !isFinite(v) ? null : Math.round(v * 100) / 100;
// Resultado en dólares de cada tenencia, con el mismo criterio que la vista "Todo en USD" de la página:
// activos en dólares, precio contra precio de compra; CEDEARs y acciones con ADR, cotización en EE.UU. de hoy contra la del día
// de compra; el resto, valor de hoy al MEP de hoy contra el costo al MEP del día de compra. Sin fecha de compra no hay dato.
// No suma la renta cobrada de los bonos (criterio conservador). Devuelve una fila por especie, sin nombres de clientes.
function oportunidadesCartera_(ss) {
  const X = ss.getSheetByName('Posiciones');
  const lines = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 19).getValues().filter(r => r[2] && Number(r[9]) && CLASES_PRECIO.includes(r[4]))
    .map(r => ({ cuenta: String(r[0]), ticker: String(r[2]).trim(), nombre: String(r[3] || ''), clase: r[4], moneda: r[5], div: Number(r[6]) || 1,
      cantidad: Number(r[9]), ppc: Number(r[12]) || null, precio: Number(r[13]) || null, valorArs: Number(r[16]) || 0 }));
  const compras = comprasWeb_(ss, lines), mep = Number(cfg_(ss).getRange(CFG.mepUsado).getValue()) || null;
  const totCta = {};
  lines.forEach(l => { totCta[l.cuenta] = (totCta[l.cuenta] || 0) + l.valorArs; });
  const m = {};
  lines.forEach(l => {
    const c = compras[l.cuenta + '|' + l.ticker.toUpperCase()] || {};
    const u = l.precio != null ? l.precio / l.div : null, pc = l.ppc != null ? l.ppc / l.div : null;
    let ru = null, valU = mep ? l.valorArs / mep : null, costU = null;
    if (c.metodo === 'USD') { if (u != null && pc) ru = (u / pc - 1) * 100; }
    else if (c.metodo === 'EEUU' || c.metodo === 'ADR') { if (c.usHoy && c.usCompra) ru = (c.usHoy / c.usCompra - 1) * 100; }
    else if (u != null && pc && c.mepCompra && mep) { costU = pc * l.cantidad / c.mepCompra; ru = costU ? (u * l.cantidad / mep / costU - 1) * 100 : null; }
    if (ru != null && costU == null && valU != null) costU = valU / (1 + ru / 100);
    const x = m[l.ticker] = m[l.ticker] || { especie: l.ticker, nombre: l.nombre, clase: l.clase, moneda: l.moneda, referenciaUSD: c.us || null,
      metodoUSD: c.metodo || null, valorArs: 0, valU: 0, costU: 0, valArsConCosto: 0, costArs: 0, cuentasConGanancia: [], cuentasConPerdida: [],
      cuentasSinDato: [], pesos: [], porCuenta: [] };
    x.valorArs += l.valorArs;
    x.porCuenta.push({ cuenta: l.cuenta, ru, ars: l.valorArs, peso: totCta[l.cuenta] ? l.valorArs / totCta[l.cuenta] * 100 : null });
    if (totCta[l.cuenta]) x.pesos.push(l.valorArs / totCta[l.cuenta] * 100);
    if (pc && u != null) { x.valArsConCosto += u * l.cantidad; x.costArs += pc * l.cantidad; }
    if (ru == null) x.cuentasSinDato.push(l.cuenta);
    else { x.valU += valU || 0; x.costU += costU || 0; (ru > 0 ? x.cuentasConGanancia : x.cuentasConPerdida).push(l.cuenta + ' (' + pct_(ru) + ')'); }
  });
  const total = Object.values(m).reduce((s, x) => s + x.valorArs, 0) || 1;
  return Object.values(m).map(x => ({ especie: x.especie, nombre: x.nombre, clase: x.clase, moneda: x.moneda, referenciaUSD: x.referenciaUSD,
    metodoUSD: x.metodoUSD, pesoEnTotalPct: r1_(x.valorArs / total * 100),
    pesoPromedioEnCuentasPct: x.pesos.length ? r1_(x.pesos.reduce((a, b) => a + b, 0) / x.pesos.length) : null,
    resultadoUsdPct: x.costU ? r1_((x.valU / x.costU - 1) * 100) : null, resultadoArsPct: x.costArs ? r1_((x.valArsConCosto / x.costArs - 1) * 100) : null,
    cuentasConGanancia: x.cuentasConGanancia, cuentasConPerdida: x.cuentasConPerdida, cuentasSinDato: x.cuentasSinDato, porCuenta: x.porCuenta }))
    .sort((a, b) => b.pesoEnTotalPct - a.pesoEnTotalPct);
}
// Técnico y fundamentals de TradingView (EE.UU. para CEDEARs y ADR, BYMA para el resto de las acciones) y datos de Rava de los bonos.
function oportunidadesMercado_(cartera) {
  const ny = {}, ba = {};
  cartera.forEach(x => {
    if (x.clase === 'CEDEARs' || x.clase === 'Acciones') {
      const t = x.referenciaUSD || (x.clase === 'CEDEARs' ? x.especie : LOCAL_ADR[x.especie] || null);
      if (t) ny[x.especie] = t; else ba[x.especie] = x.especie;
    }
  });
  const tv = tvScan_([].concat(...Object.values(ny).map(t => ['NASDAQ:' + t, 'NYSE:' + t, 'AMEX:' + t]), Object.values(ba).map(t => 'BCBA:' + t)), OPO_TV);
  const porSim = {};
  Object.keys(tv).forEach(s => { porSim[s.split(':')[1] + (s.startsWith('BCBA:') ? '@BA' : '')] = Object.assign({ simbolo: s }, tv[s]); });
  const limpio = v => { if (!v) return null; const o = {}; Object.keys(v).forEach(k => { const z = v[k]; o[k] = typeof z === 'number' ? (k === 'market_cap_basic' ? Math.round(z / 1e6) : k === 'earnings_release_next_date' ? Utilities.formatDate(new Date(z * 1000), TZ, 'yyyy-MM-dd') : r2_(z)) : z; }); return o; };
  const acciones = {};
  Object.keys(ny).forEach(e => { acciones[e] = limpio(porSim[ny[e]]); });
  Object.keys(ba).forEach(e => { acciones[e] = limpio(porSim[e + '@BA']); });
  const rb = ravaBonos_(), bonos = {};
  cartera.filter(x => CLASES_BONO.includes(x.clase)).forEach(x => { const b = rb[x.especie] || rb[x.especie.replace(/D$/, '')]; if (b) bonos[x.especie] = { tirPct: r2_(b.tir), durationModificada: r2_(b.dm), paridadPct: r2_(b.paridad), vencimiento: b.vto }; });
  return { acciones, bonos, notaTradingView: 'market_cap_basic en USD millones; RSI de 14 días; Recommend.All entre -1 (venta fuerte) y +1 (compra fuerte); márgenes y crecimientos en %.' };
}
const OPO_FORMATO = [
  '# Oportunidades y rotaciones de la cartera', 'DD/MM/AAAA · Claude',
  '## Resumen — dos o tres párrafos y tabla | Tenencia | Resultado en USD | Lectura | Propuesta | Hacia | Convicción | con las ideas principales (entre 3 y 8). Propuesta: Mantener, Tomar ganancia parcial, Rotar o Aumentar.',
  '## Contexto de mercado — EE.UU. (tasas, Fed, resultados, sectores que lideran) y Argentina (riesgo país, dólar y bandas, tasas, BCRA y reservas, inflación, FMI, política), con cifras y fechas.',
  '## Acciones y CEDEARs con ganancia en dólares — una sección ### por tenencia con ganancia en USD (o las más relevantes si son muchas). En cada una: tabla | Fundamentals | Valor | Lectura | (P/E, crecimiento de ingresos, márgenes, flujo libre, deuda, ROE, consenso y precio objetivo de analistas, próximo balance); tabla | Técnico | Valor | Lectura | (precio contra medias de 50 y 200 ruedas, RSI, MACD, máximos y mínimos de 52 semanas, soportes y resistencias, tendencia); un gráfico del precio objetivo (bloque grafico, tipo objetivo) si hay consenso; y **Propuesta (opinión):** con la acción, el tamaño sugerido (por ejemplo, tomar un tercio) y hacia qué activo rotar y por qué.',
  '## Bonos y renta fija con ganancia en dólares — primero el contexto argentino que afecta a los bonos (riesgo país y su tendencia, curva soberana en dólares Ley NY y Ley Argentina, vencimientos y pagos próximos, reservas y compras del BCRA, programa con el FMI, acceso a mercados, inflación, tasas en pesos, CER, TAMAR y dólar linked, tipo de cambio y bandas, calendario político) con tabla | Variable | Situación | Efecto en los bonos |; después una sección ### por bono con ganancia (TIR, duration, paridad, precio contra la curva) y **Propuesta (opinión):** mantener, rotar a otro tramo o a otro bono, o tomar ganancia.',
  '## Qué dicen bancos, consultoras y especialistas — tabla | Fuente | Fecha | Qué dice | Para qué tenencia | con informes recientes (últimas semanas) de bancos internacionales, ALyCs y consultoras argentinas y especialistas reconocidos, cada uno con su enlace.',
  '## Oportunidades para rotar — tabla | Destino | Tipo | Por qué ahora | Riesgo principal | Desde qué tenencia con ganancia | con activos que hoy no están en cartera o están poco ponderados (CEDEARs, acciones, bonos, ONs), respetando un activo por sector.',
  '## Tenencias en pérdida en dólares — una tabla breve | Tenencia | Resultado en USD | Lectura | (sin proponer venderlas: solo si conviene mantener o promediar).',
  '## Riesgos y qué vigilar — lista de 4 a 6 puntos con fechas.',
  '## Fuentes — lista con enlaces y fecha de cada fuente, y "Esto es apoyo de análisis, no asesoramiento financiero; la decisión es del asesor según el perfil de cada cliente."',
].join('\n');
const OPO_SISTEMA = 'Sos estratega de inversiones de una ALyC argentina y escribís, en español rioplatense formal, el informe semanal de oportunidades y ' +
  'rotaciones de las carteras que administra el asesor. Reglas: solo podés proponer vender, reducir o rotar tenencias con resultado positivo en dólares ' +
  '(resultadoUsdPct mayor que cero, y solo en las cuentas de cuentasConGanancia); nunca propongas vender una tenencia en pérdida en dólares ni en las ' +
  'cuentas de cuentasConPerdida. Si el resultado en dólares no se conoce (cuentasSinDato), decilo y no propongas venta. Las acciones y los CEDEARs se ' +
  'analizan por fundamentals y por técnico; usá los datos de TradingView que se te pasan y verificalos o completalos con la web. Los bonos se analizan por ' +
  'el contexto argentino y todas las variables que pueden afectarlos. Buscá informes actualizados (de las últimas semanas) de bancos internacionales ' +
  '(JPMorgan, Morgan Stanley, Goldman Sachs, BofA, Citi, Barclays, UBS), ALyCs y consultoras argentinas (PPI, Balanz, Cohen, Adcap, Facimex, Delphos, ' +
  'IEB, Max Capital, Equilibra, LCG, EcoGo, Invecq, Analytica, Fundación Capital, Outlier, 1816) y especialistas reconocidos, y citalos con enlace y fecha; ' +
  'nunca inventes una cita, una cifra ni una fuente, y si no encontrás algo, decilo. Separá dato de opinión. Respetá el criterio del asesor de un activo por ' +
  'sector: una rotación cambia un activo por otro, no duplica sectores. No uses nombres de clientes; podés mencionar números de cuenta. Cifras con coma ' +
  'decimal y punto de miles. La respuesta final es solo el documento en Markdown (sin texto antes ni después), con esta estructura, en este orden:\n' + OPO_FORMATO +
  '\nMarkdown permitido: títulos #, ##, ###, párrafos, **negrita**, *cursiva*, enlaces [texto](https://…), listas, tablas con | y citas >. Nada de HTML ni imágenes. ' +
  'Los gráficos van como bloque de código con la etiqueta grafico y un JSON adentro, seguido de una cita "> Fuente del gráfico: …": ' +
  '{"tipo":"objetivo","titulo":"El objetivo promedio para Empresa es USD 84,5, 28% sobre el precio","subtitulo":"Precio objetivo de los analistas, USD","minimo":57,"promedio":84.54,"maximo":125,"precio":65.85}; ' +
  'números en el JSON con punto decimal. Largo total: entre 15.000 y 40.000 caracteres.';
function paramsOportunidades_(datos) {
  return { model: IA_MODELO, max_tokens: 40000, system: OPO_SISTEMA, output_config: { effort: 'high' },
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 25 }, { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 12 }],
    messages: [{ role: 'user', content: 'Armá el informe de oportunidades y rotaciones del ' + datos.fechaDeHoy + '. Datos de las carteras y del mercado (JSON):\n' + JSON.stringify(datos) }] };
}
function oportunidadesDatos_(ss) {
  const cartera = oportunidadesCartera_(ss);
  return { fechaDeHoy: hoyK_(), mepUsado: cfg_(ss).getRange(CFG.mepUsado).getValue(), riesgoPais: riesgoPais_(), dolares: dolares_(),
    cartera, mercado: oportunidadesMercado_(cartera),
    notaCartera: 'cartera: una fila por especie con su peso en el total administrado y el promedio sobre cada cuenta que la tiene, el resultado acumulado en ' +
      'dólares (resultadoUsdPct, criterio de la app, sin la renta cobrada de los bonos) y en pesos (resultadoArsPct), y las cuentas con ganancia o pérdida en dólares (con su %).' };
}
function oportunidadesAhora() { SpreadsheetApp.getUi().alert(oportunidadesAuto_(true)); }
// La llama el disparador horario de balances: el domingo desde OPO_HORA manda el pedido y en las horas siguientes recoge el resultado.
function oportunidadesIA_(forzar) {
  const P = PropertiesService.getScriptProperties(), key = P.getProperty('ANTHROPIC_API_KEY');
  if (!key) return 'Falta la propiedad del script ANTHROPIC_API_KEY.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Hay otra actualización en curso.';
  try {
    const ss = SpreadsheetApp.getActive(), lote = P.getProperty('OPO_LOTE');
    if (lote) return recogerLoteOportunidades_(ss, key, JSON.parse(lote));
    const hoy = hoyK_(), ahora = new Date();
    const dia = +Utilities.formatDate(ahora, TZ, 'u'), hora = +Utilities.formatDate(ahora, TZ, 'H');
    if (!forzar && (dia !== OPO_DIA || hora < OPO_HORA || P.getProperty('OPO_DIA') === hoy)) return 'Sin nada que hacer por ahora.';
    const datos = oportunidadesDatos_(ss);
    P.setProperty('OPO_DIA', hoy);
    if (!datos.cartera.length) return 'No hay tenencias para analizar.';
    const id = crearLoteBalances_(key, [{ custom_id: 'opo_0', params: paramsOportunidades_(datos) }]);
    P.setProperty('OPO_LOTE', JSON.stringify({ id }));
    CacheService.getScriptCache().put('opo_datos', JSON.stringify(datos), 21600);   // para retomar si la búsqueda pide más vueltas
    return 'Se mandó a armar el informe de oportunidades. Aparece en la app en alrededor de una hora.';
  } finally { lock.releaseLock(); }
}
function recogerLoteOportunidades_(ss, key, lote) {
  const P = PropertiesService.getScriptProperties();
  const b = JSON.parse(apiClaude_(key, BAL_API + '/' + lote.id));
  if (b.processing_status !== 'ended') return 'Informe de oportunidades en curso (lote ' + lote.id + ').';
  P.deleteProperty('OPO_LOTE');
  let msj = 'El informe de oportunidades no se pudo armar; se reintenta el próximo domingo o desde el menú.';
  apiClaude_(key, b.results_url).split('\n').filter(l => l.trim()).forEach(l => {
    const r = JSON.parse(l), n = +r.custom_id.split('_')[1];
    if (r.result.type !== 'succeeded') { msj += ' (' + r.result.type + ')'; return; }
    const m = r.result.message;
    if (m.stop_reason === 'pause_turn' && n < BAL_REANUDAR) {
      const c = CacheService.getScriptCache().get('opo_datos'), datos = c ? JSON.parse(c) : oportunidadesDatos_(ss);
      const p = paramsOportunidades_(datos);
      p.messages = p.messages.concat([{ role: 'assistant', content: m.content }]);
      const id = crearLoteBalances_(key, [{ custom_id: 'opo_' + (n + 1), params: p }]);
      P.setProperty('OPO_LOTE', JSON.stringify({ id }));
      msj = 'El informe de oportunidades pidió más búsquedas: se retoma.'; return;
    }
    if (m.stop_reason !== 'end_turn') { msj += ' (' + m.stop_reason + ')'; return; }
    let md = textoFinal_(m.content);
    if (!/^#\s/m.test(md)) { msj += ' (sin documento)'; return; }
    md = md.slice(md.search(/^#\s/m));
    if (md.length > 49000) md = md.slice(0, md.lastIndexOf('\n## ', 49000)) + '\n\n> Informe recortado por el tamaño máximo de la celda.';
    hojaOportunidades_(ss).appendRow([hoyK_(), md]);
    msj = 'Informe de oportunidades agregado.';
  });
  return msj;
}

// ---------------------------------------------------------------- versión por reglas (sin IA, sin costo)
// La arma la propia app con datos gratuitos: carteras (hoja Posiciones), TradingView (fundamentals, técnico y consenso de
// analistas), Rava (CEDEARs operados y curva de bonos), dolarapi y argentinadatos (riesgo país). Los días hábiles desde
// OPO_REGLAS_HORA, o cuando no hay ningún informe, y desde el menú. Un informe por día: si se vuelve a generar, se reemplaza.
const OPO_REGLAS_HORA = 19;
const OPO_REGLAS_VER = '2';   // subir al cambiar el formato del informe por reglas
const OPO_MARCA = 'Armado automático con reglas';
const OPO_TV2 = OPO_TV.concat(['price_target_average', 'price_target_high', 'price_target_low', 'recommendation_mark', 'type']);
const SECTOR_ES = { 'Electronic Technology': 'Tecnología electrónica', 'Technology Services': 'Servicios tecnológicos', 'Health Technology': 'Salud (farma y equipos)',
  'Health Services': 'Servicios de salud', 'Finance': 'Finanzas', 'Energy Minerals': 'Energía', 'Non-Energy Minerals': 'Minería y metales', 'Utilities': 'Servicios públicos',
  'Consumer Non-Durables': 'Consumo masivo', 'Consumer Durables': 'Consumo durable', 'Consumer Services': 'Servicios al consumidor', 'Retail Trade': 'Comercio minorista',
  'Producer Manufacturing': 'Industria', 'Process Industries': 'Industria de procesos', 'Industrial Services': 'Servicios industriales', 'Transportation': 'Transporte',
  'Communications': 'Telecomunicaciones', 'Commercial Services': 'Servicios comerciales', 'Distribution Services': 'Distribución', 'Miscellaneous': 'Varios' };
const nf_ = (v, d) => {
  if (v == null || !isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(d == null ? 1 : d).split('.');
  return (v < 0 ? '−' : '') + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (s[1] ? ',' + s[1] : '');
};
const pct_ = (v, d) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + nf_(v, d) + '%';
const fechaDmyInf_ = k => /^\d{4}-\d\d-\d\d$/.test(k || '') ? k.slice(8, 10) + '/' + k.slice(5, 7) + '/' + k.slice(0, 4) : k || '—';
const num_ = v => typeof v === 'number' && isFinite(v) ? v : null;
const celda_ = s => String(s == null ? '' : s).replace(/\|/g, '/').replace(/\n/g, ' ');
const tablaMd_ = (enc, filas) => ['| ' + enc.join(' | ') + ' |', '|' + enc.map(() => '---').join('|') + '|']
  .concat(filas.map(f => '| ' + f.map(celda_).join(' | ') + ' |')).join('\n');

// Lectura técnica y de consenso de un activo de TradingView. Devuelve números y textos para las tablas y la regla.
function lecturaTv_(t) {
  const c = num_(t.close), s50 = num_(t.SMA50), s200 = num_(t.SMA200), rsi = num_(t.RSI), m = num_(t['MACD.macd']), ms = num_(t['MACD.signal']);
  const hi = num_(t.price_52_week_high), lo = num_(t.price_52_week_low), tg = num_(t.price_target_average), rec = num_(t.recommendation_mark);
  return { c, s50, s200, rsi, macdArriba: m != null && ms != null ? m > ms : null,
    sobre50: c && s50 ? (c / s50 - 1) * 100 : null, sobre200: c && s200 ? (c / s200 - 1) * 100 : null,
    desdeMax: c && hi ? (c / hi - 1) * 100 : null, desdeMin: c && lo ? (c / lo - 1) * 100 : null,
    upside: c && tg ? (tg / c - 1) * 100 : null, rec, tg, tgHi: num_(t.price_target_high), tgLo: num_(t.price_target_low) };
}
const recTexto_ = r => r == null ? '—' : nf_(r, 2) + ' (' + (r <= 1.5 ? 'compra fuerte' : r <= 2.2 ? 'compra' : r <= 2.8 ? 'neutral' : r <= 3.5 ? 'venta' : 'venta fuerte') + ')';
// Regla para una tenencia con ganancia en dólares (g = resultado en USD, %).
function reglaAccion_(L, g) {
  if (L.c == null) return { p: 'Mantener', por: 'sin datos de mercado para evaluar' };
  if (L.s200 != null && L.c < L.s200 && L.macdArriba === false)
    return { p: 'Rotar', por: 'el precio perdió la media de 200 ruedas y el MACD está debajo de su señal: conviene proteger la ganancia en dólares' };
  const caro = [];
  if (L.rsi != null && L.rsi >= 70) caro.push('RSI de ' + nf_(L.rsi, 0) + ' (sobrecompra)');
  if (L.upside != null && L.upside < 5) caro.push('el precio está ' + (L.upside < 0 ? 'por encima del' : 'a menos de 5% del') + ' objetivo promedio de los analistas');
  if (L.sobre200 != null && L.sobre200 > 35) caro.push('cotiza ' + nf_(L.sobre200, 0) + '% sobre la media de 200 ruedas');
  if (caro.length && g >= 15) return { p: 'Tomar ganancia parcial', por: caro.join('; ') };
  if (L.s200 != null && L.c > L.s200 && L.upside != null && L.upside >= 15 && L.rec != null && L.rec <= 2)
    return { p: 'Mantener (sesgo a aumentar)', por: 'tendencia alcista, ' + nf_(L.upside, 0) + '% hasta el objetivo promedio y consenso comprador' };
  if (L.s200 != null && L.c < L.s200)
    return { p: 'Mantener (vigilar)', por: 'cotiza ' + nf_(-L.sobre200, 0) + '% debajo de la media de 200 ruedas (tendencia larga bajista), aunque el MACD muestra un rebote; si vuelve a perder impulso, conviene rotar' };
  if (L.s50 != null && L.c < L.s50 && L.macdArriba === false)
    return { p: 'Mantener (vigilar)', por: 'debilidad de corto plazo (debajo de la media de 50 y MACD negativo) sin quiebre de la tendencia de largo plazo' };
  return { p: 'Mantener', por: caro.length ? caro.join('; ') + ', con ganancia todavía chica' : 'sin señales de agotamiento' };
}
// Puntaje de una candidata a recibir la rotación; null si no pasa el filtro.
function puntajeCandidata_(t) {
  const L = lecturaTv_(t);
  if (t.type && t.type !== 'stock') return null;
  if (L.c == null || L.s200 == null || L.c <= L.s200 || L.rsi == null || L.rsi < 40 || L.rsi > 68) return null;
  if (!(L.macdArriba || (L.s50 != null && L.c > L.s50))) return null;
  if (L.upside == null || L.upside < 10 || L.rec == null || L.rec > 2.2 || (num_(t.market_cap_basic) || 0) < 1e10) return null;
  const crec = Math.max(0, Math.min(40, num_(t.total_revenue_yoy_growth_ttm) || 0));
  return Math.min(L.upside, 50) + (2.5 - L.rec) * 15 + crec / 2;
}
// Universo de CEDEARs con volumen en BYMA (Rava, tipo CD) → ticker en EE.UU.
function cedearsOperados_() {
  const v = {};
  (fetchJson_(RAVA_URL).datos || []).forEach(x => {
    if (x.securitytype === 'CD' && x.moneda === 'ARS') v[x.simbolo] = (v[x.simbolo] || 0) + (parseFloat(x.volefectivo) || 0);
  });
  return Object.keys(v).filter(k => v[k] >= 5e7).map(k => ({ cedear: k, us: CEDEAR_US[k] || k.replace('.', '-') }));
}
function tvPorTicker_(tickers, cols) {
  const raw = tvScan_([].concat(...tickers.map(n => ['NASDAQ:' + n, 'NYSE:' + n, 'AMEX:' + n])), cols), o = {};
  Object.keys(raw).forEach(s => { const n = s.split(':')[1]; if (!o[n]) o[n] = Object.assign({ simbolo: s }, raw[s]); });
  return o;
}
function riesgoPaisSerie_() {
  try {
    const d = fetchJson_('https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais');
    if (!d.length) return null;
    const u = d[d.length - 1], hace = dias => { const f = Utilities.formatDate(new Date(new Date(u.fecha + 'T12:00:00').getTime() - dias * 864e5), TZ, 'yyyy-MM-dd');
      for (let i = d.length - 1; i >= 0; i--) if (d[i].fecha <= f) return d[i].valor; return null; };
    const año = d.filter(x => x.fecha >= Utilities.formatDate(new Date(new Date(u.fecha + 'T12:00:00').getTime() - 365 * 864e5), TZ, 'yyyy-MM-dd')).map(x => x.valor);
    return { valor: u.valor, fecha: u.fecha, d30: hace(30), d90: hace(90), min12: Math.min.apply(null, año), max12: Math.max.apply(null, año) };
  } catch (e) { return null; }
}
// Curva de Rava: bonos con TIR y duration razonables.
function ravaCurva_() {
  try {
    return (fetchJson_('https://mercado.rava.com/api/prices/bonos').datos || []).map(x => ({ especie: x.especie, tipo: x.tipo, ley: x.ley,
      tir: parseFloat(x.tir) * 100, dm: parseFloat(x.dm), paridad: parseFloat(x.paridad) * 100, vto: x.vencimiento ? x.vencimiento.slice(0, 10) : '' }))
      .filter(b => isFinite(b.tir) && b.tir > -50 && b.tir < 100 && isFinite(b.dm) && b.dm >= 0 && b.dm < 40);
  } catch (e) { return []; }
}
const SOBERANO_USD = /^(GD|AL|AE|AN|AO)\d{2}D$/;   // Globales y Bonares, especie en dólares MEP

function oportunidadesAuto_(forzar) {
  const ss = SpreadsheetApp.getActive(), P = PropertiesService.getScriptProperties(), hoy = hoyK_(), ahora = new Date();
  const dia = +Utilities.formatDate(ahora, TZ, 'u'), hora = +Utilities.formatDate(ahora, TZ, 'H');
  const hay = filasOportunidades_(ss).length > 0;
  const formatoNuevo = P.getProperty('OPO_REGLAS_VER') !== OPO_REGLAS_VER;   // al cambiar el formato se rehace el informe de inmediato
  if (!forzar && hay && !formatoNuevo && (dia > 5 || hora < OPO_REGLAS_HORA || P.getProperty('OPO_REGLAS_DIA') === hoy)) return 'Sin nada que hacer por ahora.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Hay otra actualización en curso.';
  try {
    const md = oportunidadesReglasMd_(ss);
    P.setProperty('OPO_REGLAS_DIA', hoy); P.setProperty('OPO_REGLAS_VER', OPO_REGLAS_VER);
    if (!md) return 'No hay tenencias para analizar.';
    const sh = hojaOportunidades_(ss), f = filasOportunidades_(ss).find(x => x.fecha === hoy && x.md.indexOf(OPO_MARCA) >= 0);
    if (f) sh.getRange(f.fila, 2).setValue(md); else sh.appendRow([hoy, md]);
    return 'Informe de oportunidades actualizado. Ya se ve en la app (Informes → Oportunidades).';
  } finally { lock.releaseLock(); }
}

// Informe por reglas: una lista corta de ideas concretas (qué hacer, dónde, cuánto y por qué) y una tabla de las tenencias.
// Ideas, en orden de prioridad: rotaciones y tomas de ganancia de tenencias con ganancia en dólares; bonos que conviene
// cambiar; pesos y dólares sin invertir; tasa en pesos contra el futuro de dólar; concentración; ideas de compra; balances.
const fM_ = v => '$ ' + nf_(v / 1e6, 1) + ' M';
const fU_ = v => 'US$ ' + nf_(v, 0);
const tnaDe_ = (tea, d) => (Math.pow(1 + tea / 100, d / 365) - 1) * 365 / d * 100;   // TNA equivalente a una TEA para d días
const OPO_PESOS_MIN = 2e6, OPO_USD_MIN = 2000, OPO_CONC_MAX = 30;
function oportunidadesReglasMd_(ss) {
  const cartera = oportunidadesCartera_(ss);
  if (!cartera.length) return '';
  const esAcc = x => x.clase === 'CEDEARs' || x.clase === 'Acciones', esBono = x => CLASES_BONO.includes(x.clase);
  // Mercado de las tenencias y universo de CEDEARs
  const ny = {}, ba = {};
  cartera.filter(esAcc).forEach(x => { const t = x.referenciaUSD || (x.clase === 'CEDEARs' ? CEDEAR_US[x.especie] || x.especie.replace('.', '-') : LOCAL_ADR[x.especie] || null); if (t) ny[x.especie] = t; else ba[x.especie] = x.especie; });
  let univ = [];
  try { univ = cedearsOperados_(); } catch (e) { console.warn('CEDEARs de Rava: ' + e.message); }
  const tv = tvPorTicker_(Array.from(new Set(Object.values(ny).concat(univ.map(u => u.us)))), OPO_TV2);
  const tvBa = {}, rb = tvScan_(Object.keys(ba).map(t => 'BCBA:' + t), OPO_TV2);
  Object.keys(rb).forEach(s => tvBa[s.split(':')[1]] = rb[s]);
  const datoDe = x => ny[x.especie] ? tv[ny[x.especie]] : tvBa[x.especie];
  const sectorDe = t => t && t.sector ? SECTOR_ES[t.sector] || t.sector : '—';
  const sectoresEnCartera = new Set(cartera.filter(esAcc).map(x => datoDe(x)).filter(t => t && t.sector).map(t => t.sector));
  const enCartera = new Set(cartera.map(x => x.especie).concat(Object.values(ny)));
  const cand = univ.filter(u => !enCartera.has(u.cedear) && !enCartera.has(u.us) && tv[u.us]).map(u => ({ u, t: tv[u.us], s: puntajeCandidata_(tv[u.us]) }))
    .filter(c => c.s != null).sort((a, b) => b.s - a.s);
  const usadas = new Set();
  const destino = sector => {
    let c = cand.find(k => k.t.sector === sector && !usadas.has(k.u.cedear)), mismo = !!c;
    if (!c) c = cand.find(k => !sectoresEnCartera.has(k.t.sector) && !usadas.has(k.u.cedear));
    if (!c) return null;
    usadas.add(c.u.cedear);
    const Lc = lecturaTv_(c.t);
    return { tk: c.u.cedear, txt: c.u.cedear + ' (' + sectorDe(c.t) + (mismo ? ', mismo sector' : '') + '): ' + pct_(Lc.upside, 0) + ' hasta el objetivo de los analistas, consenso ' + recTexto_(Lc.rec).replace(/^[\d,]+ \((.*)\)$/, '$1') };
  };
  // Contexto
  const rp = riesgoPaisSerie_(), dol = dolares_(), dv = n => { const x = dol.find(d => d.nombre === n); return x ? x.venta : null; };
  const mep = dv('MEP'), ccl = dv('Contado con liquidación'), may = dv('Mayorista');
  const curva = ravaCurva_(), sob = curva.filter(b => SOBERANO_USD.test(b.especie)).sort((a, b) => a.dm - b.dm), porEspecie = {};
  curva.forEach(b => { porEspecie[b.especie] = b; });
  const rpTend = rp && rp.d30 ? (rp.valor / rp.d30 - 1) * 100 : null;
  const hoyMs = Date.parse(hoyK_() + 'T12:00:00-03:00'), diasA = k => Math.round((Date.parse(k + 'T12:00:00-03:00') - hoyMs) / 864e5);
  const cau = (() => { try { return caucionWeb_(); } catch (e) { return null; } })();
  const I = [], tabla = [], agenda = [];
  const conGan = x => (x.porCuenta || []).filter(c => c.ru != null && c.ru > 0);
  const dondeGan = (x, frac) => conGan(x).map(c => c.cuenta + ': ' + fM_(c.ars * (frac || 1)) + ' (' + pct_(c.ru, 0) + ' en USD)').join(' · ') +
    ((x.porCuenta || []).some(c => c.ru != null && c.ru <= 0) ? '. No se toca en las cuentas en pérdida.' : '');
  const may1 = s => s.charAt(0).toUpperCase() + s.slice(1);
  // Tenencias
  cartera.forEach(x => {
    const gan = x.resultadoUsdPct != null && x.resultadoUsdPct > 0 && conGan(x).length;
    if (esAcc(x)) {
      const t = datoDe(x) || {}, Lx = lecturaTv_(t);
      const senal = Lx.c == null ? '—' : (Lx.sobre200 != null ? (Lx.sobre200 >= 0 ? 'sobre' : 'bajo') + ' media 200' : '') + (Lx.rsi != null ? ', RSI ' + nf_(Lx.rsi, 0) : '') + (Lx.upside != null ? ', ' + pct_(Lx.upside, 0) + ' al objetivo' : '');
      const ne = num_(t.earnings_release_next_date);
      if (ne) { const k = Utilities.formatDate(new Date(ne * 1000), TZ, 'yyyy-MM-dd'), d = diasA(k); if (d >= 0 && d <= 14) agenda.push(x.especie + ' el ' + fechaDmyInf_(k).slice(0, 5) + ' (' + (x.porCuenta || []).map(c => c.cuenta).join(', ') + ')'); }
      if (!gan) { tabla.push([x.especie, pct_(x.resultadoUsdPct), senal, x.resultadoUsdPct == null ? 'Sin dato en USD (falta la fecha de compra)' : 'Mantener (en pérdida en USD)']); return; }
      const r = reglaAccion_(Lx, x.resultadoUsdPct), dest = /Rotar|ganancia/.test(r.p) ? destino(t.sector) : null;
      tabla.push([x.especie, pct_(x.resultadoUsdPct), senal, '**' + r.p + '**' + (dest ? ' → ' + dest.tk : '')]);
      if (r.p === 'Rotar') I.push({ prio: 1, titulo: (dest ? 'Rotar ' + x.especie + ' a ' + dest.tk : 'Vender ' + x.especie), donde: dondeGan(x), por: may1(r.por) + '.' + (dest ? ' Destino: ' + dest.txt + '.' : '') });
      else if (r.p === 'Tomar ganancia parcial') I.push({ prio: 2, titulo: 'Tomar ganancia en ' + x.especie + ' (un tercio)' + (dest ? ' y pasar a ' + dest.tk : ''), donde: dondeGan(x, 1 / 3), por: may1(r.por) + '.' + (dest ? ' Destino: ' + dest.txt + '.' : '') });
      else if (r.p === 'Mantener (sesgo a aumentar)') I.push({ prio: 6, titulo: 'Aumentar ' + x.especie, donde: 'cuentas que ya la tienen: ' + (x.porCuenta || []).map(c => c.cuenta + ' (' + nf_(c.peso, 0) + '% de la cartera)').join(', '), por: may1(r.por) + '.' });
      return;
    }
    if (esBono(x)) {
      const base = x.especie.replace(/[DC]$/, ''), b = porEspecie[base + 'D'] || porEspecie[x.especie] || porEspecie[base];
      let p = 'Mantener', hacia = '', por = '';
      if (b && gan && SOBERANO_USD.test(b.especie)) {
        const parecido = o => o.especie !== b.especie && Math.abs(o.dm - b.dm) <= 1;
        const alt = sob.filter(o => parecido(o) && o.ley === b.ley && o.tir >= b.tir + 0.75).sort((a, c) => c.tir - a.tir)[0] ||
          sob.filter(o => parecido(o) && o.ley !== b.ley && o.tir >= b.tir + 1.5).sort((a, c) => c.tir - a.tir)[0];
        const corto = ['=', '≠'].map(m => sob.filter(o => (m === '=') === (o.ley === b.ley) && o.dm < b.dm - 1.5 && o.tir >= b.tir - 2).sort((a, c) => a.dm - c.dm)[0]).filter(Boolean)[0];
        if (alt) { p = 'Rotar'; hacia = alt.especie; por = alt.especie + ' tiene duration parecida (' + nf_(alt.dm, 1) + ') y rinde ' + nf_(alt.tir - b.tir, 2) + ' p. p. más (TIR ' + pct_(alt.tir, 2) + ' contra ' + pct_(b.tir, 2) + ')' + (alt.ley !== b.ley ? '; ojo: pasa de ley ' + b.ley + ' a ley ' + alt.ley : '') + '.'; }
        else if (rpTend != null && rpTend > 10 && b.dm > 3 && corto) { p = 'Acortar duration'; hacia = corto.especie; por = 'El riesgo país subió ' + nf_(rpTend, 0) + '% en 30 días; ' + corto.especie + ' tiene duration ' + nf_(corto.dm, 1) + ' (contra ' + nf_(b.dm, 1) + ') con TIR ' + pct_(corto.tir, 2) + '.'; }
      } else if (b && gan && /Obligaci/.test(b.tipo || '') && b.paridad > 105 && b.tir < 6) {
        const s = sob.filter(o => Math.abs(o.dm - b.dm) <= 1).sort((a, c) => c.tir - a.tir)[0];
        p = 'Tomar ganancia parcial'; hacia = s ? s.especie : ''; por = 'Paridad de ' + nf_(b.paridad, 0) + '% y TIR de ' + pct_(b.tir, 2) + ': queda poco recorrido' + (s ? '; ' + s.especie + ' (soberano, duration parecida) rinde ' + pct_(s.tir, 2) + ', con más riesgo' : '') + '.';
      }
      tabla.push([x.especie, pct_(x.resultadoUsdPct), b ? 'TIR ' + pct_(b.tir, 1) + ', duration ' + nf_(b.dm, 1) : '—',
        x.resultadoUsdPct == null ? 'Sin dato en USD' : !gan ? 'Mantener (en pérdida en USD)' : '**' + p + '**' + (hacia ? ' → ' + hacia : '')]);
      if (p !== 'Mantener') I.push({ prio: 2, titulo: (p === 'Acortar duration' ? 'Acortar duration: ' : p === 'Rotar' ? 'Rotar ' : 'Tomar ganancia en ') + x.especie + (hacia ? (p === 'Tomar ganancia parcial' ? ' y pasar a ' : ' a ') + hacia : ''), donde: dondeGan(x, p === 'Tomar ganancia parcial' ? 1 / 3 : 1), por });
      return;
    }
    tabla.push([x.especie, pct_(x.resultadoUsdPct), '—', 'Mantener']);
  });
  // Concentración (acciones y CEDEARs que pesan más de OPO_CONC_MAX% de una cuenta)
  cartera.filter(esAcc).forEach(x => {
    const c = (x.porCuenta || []).filter(k => k.peso != null && k.peso > OPO_CONC_MAX);
    if (!c.length) return;
    const g = c.filter(k => k.ru != null && k.ru > 0);
    I.push({ prio: 5, titulo: 'Bajar el peso de ' + x.especie, donde: c.map(k => k.cuenta + ': ' + nf_(k.peso, 0) + '% de la cartera (' + fM_(k.ars) + ')').join(' · '),
      por: 'Una sola especie concentra más del ' + OPO_CONC_MAX + '% de la cartera valuada. ' + (g.length === c.length ? 'Tiene ganancia en dólares: se puede reducir sin realizar pérdida.' : 'Donde está en pérdida en dólares, conviene diversificar con lo nuevo que entre, sin vender.') });
  });
  // Pesos y dólares sin invertir (hoja Cuentas: efectivo neto + movimientos + cheques acreditados)
  const K = ss.getSheetByName('Cuentas'), libres = [];
  if (K && K.getLastRow() > 1) K.getRange(2, 1, K.getLastRow() - 1, 11).getValues().filter(r => /^\d+$/.test(String(r[0]))).forEach(r => {
    const n = v => num_(v) || 0;
    libres.push({ cuenta: String(r[0]), ars: n(r[2]) + n(r[6]) + n(r[8]), usd: n(r[3]) + n(r[7]) });
  });
  const letras = curva.filter(b => /^[ST]\d\d[A-Z]\d$/.test(b.especie) && b.vto && b.tir > 0).map(b => Object.assign({ d: diasA(b.vto) }, b)).filter(b => b.d >= 20);
  const pes = libres.filter(c => c.ars >= OPO_PESOS_MIN), totP = pes.reduce((s, c) => s + c.ars, 0);
  if (pes.length) {
    const corta = letras.filter(b => b.d <= 200).map(b => Object.assign({ tna: tnaDe_(b.tir, b.d) }, b)).sort((a, b) => b.tna - a.tna)[0];
    const cauT = cau && cau.tna ? cau.tna : null;
    const porP = corta && (!cauT || corta.tna > cauT + 1)
      ? corta.especie + ' (vence el ' + fechaDmyInf_(corta.vto) + ', en ' + corta.d + ' días) rinde ' + nf_(corta.tna, 1) + '% TNA (' + nf_(corta.tir, 1) + '% TEA)' + (cauT ? ' contra ' + nf_(cauT, 1) + '% de la caución' : '') + '. Lo que haga falta en el corto plazo, a caución.'
      : cauT ? 'La caución rinde ' + nf_(cauT, 1) + '% TNA' + (corta ? ', casi lo mismo que la letra corta más rendidora (' + corta.especie + ', ' + nf_(corta.tna, 1) + '% TNA)' : '') + ': colocar a caución y mantener la liquidez.' : 'Colocar a caución o en una Lecap corta.';
    I.push({ prio: 3, titulo: 'Invertir ' + fM_(totP) + ' en pesos sin colocar' + (corta && (!cauT || corta.tna > cauT + 1) ? ' en ' + corta.especie : ' a caución'),
      donde: pes.sort((a, b) => b.ars - a.ars).map(c => c.cuenta + ': ' + fM_(c.ars)).join(' · '), por: porP });
  }
  const usd = libres.filter(c => c.usd >= OPO_USD_MIN), totU = usd.reduce((s, c) => s + c.usd, 0);
  if (usd.length) {
    const b = sob.filter(o => o.dm <= 2.5 && o.tir > 0).sort((a, c) => c.tir - a.tir)[0];
    I.push({ prio: 3, titulo: 'Invertir ' + fU_(totU) + ' sin colocar' + (b ? ' en ' + b.especie : ''), donde: usd.sort((a, c) => c.usd - a.usd).map(c => c.cuenta + ': ' + fU_(c.usd)).join(' · '),
      por: b ? b.especie + ' rinde ' + pct_(b.tir, 1) + ' de TIR en dólares con duration ' + nf_(b.dm, 1) + ' (ley ' + b.ley + ', vence el ' + fechaDmyInf_(b.vto) + '): el bono corto que más paga de la curva.' : 'Hay dólares sin invertir; la curva de Rava no respondió para sugerir un bono.' });
  }
  // Tasa en pesos contra el futuro de dólar del mismo mes (mayorista)
  let fut = null;
  if (may && letras.length) {
    const sim = b => 'MATBAROFEX:DLR' + FUT_MES[+b.vto.slice(5, 7) - 1] + b.vto.slice(0, 4);
    const ft = (() => { try { return tvScan_(Array.from(new Set(letras.filter(b => b.d <= 400).map(sim))), ['close']); } catch (e) { return {}; } })();
    // El futuro vence el último día hábil del mes: solo se comparan letras que vencen a menos de 7 días de esa fecha y a 60 días o más.
    const vtoFut = k => { const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
    fut = letras.filter(b => b.d >= 60 && b.d <= 400 && ft[sim(b)] && num_(ft[sim(b)].close) && Math.abs(diasA(vtoFut(b.vto)) - b.d) <= 7).map(b => {
      const F = ft[sim(b)].close, dF = diasA(vtoFut(b.vto)), teaF = (Math.pow(F / may, 365 / dF) - 1) * 100;
      return { b, F, teaF, dif: b.tir - teaF, dlr: 'DLR' + b.vto.slice(5, 7) + b.vto.slice(0, 4) };
    }).sort((a, c) => Math.abs(c.dif) - Math.abs(a.dif))[0] || null;
    if (fut && fut.dif >= 2.5) I.push({ prio: 4, titulo: 'Tasa en pesos cubierta: ' + fut.b.especie + ' + compra de ' + fut.dlr,
      donde: 'cuentas con pesos para colocar hasta el ' + fechaDmyInf_(fut.b.vto),
      por: fut.b.especie + ' rinde ' + nf_(fut.b.tir, 1) + '% TEA y el futuro ' + fut.dlr + ' ($ ' + nf_(fut.F, 1) + ') implica una suba del mayorista de ' + nf_(fut.teaF, 1) + '% anual. Comprando el futuro por el mismo monto se asegura la diferencia: ≈ ' + nf_(((1 + fut.b.tir / 100) / (1 + fut.teaF / 100) - 1) * 100, 1) + '% anual en dólares.' });
    else if (fut && fut.dif <= -2.5) I.push({ prio: 4, titulo: 'Tasa y cobertura: comprar dólares y vender ' + fut.dlr,
      donde: 'cuentas con pesos para colocar hasta el ' + fechaDmyInf_(fut.b.vto),
      por: 'La venta del futuro ($ ' + nf_(fut.F, 1) + ' contra $ ' + nf_(may, 1) + ' del mayorista) asegura ' + nf_(fut.teaF, 1) + '% TEA en pesos, contra ' + nf_(fut.b.tir, 1) + '% de ' + fut.b.especie + ', del mismo plazo.' });
  }
  // Ideas de compra: hasta tres CEDEARs no usados como destino, uno por sector
  const compras = [], sect = new Set();
  cand.forEach(c => { if (compras.length < 3 && !usadas.has(c.u.cedear) && !sect.has(c.t.sector)) { sect.add(c.t.sector); compras.push(c); } });
  if (compras.length) I.push({ prio: 7, titulo: 'Ideas de compra: ' + compras.map(c => c.u.cedear).join(', ').replace(/, ([^,]*)$/, ' y $1'),
    donde: 'con la liquidez disponible o con lo que liberen las rotaciones',
    por: compras.map(c => { const Lc = lecturaTv_(c.t); return c.u.cedear + ' (' + sectorDe(c.t) + '): ' + pct_(Lc.upside, 0) + ' al objetivo, ' + recTexto_(Lc.rec).replace(/^[\d,]+ \((.*)\)$/, '$1') + ', ingresos ' + pct_(num_(c.t.total_revenue_yoy_growth_ttm), 0) + ' interanual'; }).join('; ') + '.' });
  if (agenda.length) I.push({ prio: 8, titulo: 'Balances en los próximos 14 días', donde: agenda.join(' · '), por: 'Antes del balance conviene no aumentar la posición; después, ver el análisis en Informes → Balances.' });
  I.sort((a, b) => a.prio - b.prio);
  // Markdown
  const L = ['# Oportunidades', Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy') + ' · ' + OPO_MARCA + ' (sin IA)', ''];
  L.push('## ' + (I.length ? I.length + ' idea' + (I.length > 1 ? 's' : '') + ' para hoy' : 'Ideas para hoy'), '');
  if (!I.length) L.push('Hoy ninguna regla se activa: la cartera queda como está.', '');
  I.slice(0, 10).forEach((d, k) => L.push('### ' + (k + 1) + '. ' + d.titulo, '', '- **Dónde:** ' + d.donde, '- **Por qué:** ' + d.por, ''));
  L.push('## Tenencias revisadas', '', tablaMd_(['Tenencia', 'Resultado en USD', 'Señal', 'Propuesta'], tabla), '');
  const dat = [];
  if (rp) dat.push('**Riesgo país:** ' + nf_(rp.valor, 0) + ' pb' + (rp.d30 ? ' (' + pct_((rp.valor / rp.d30 - 1) * 100, 0) + ' en 30 días' + (rpTend == null ? '' : rpTend < -3 ? ', favorece a los bonos largos' : rpTend > 3 ? ', conviene menos duration' : '') + ')' : '') + '.');
  if (mep) dat.push('**Dólar:** MEP $ ' + nf_(mep, 0) + (ccl ? ' · CCL $ ' + nf_(ccl, 0) + ' (canje ' + pct_((ccl / mep - 1) * 100) + ')' : '') + (may ? ' · mayorista $ ' + nf_(may, 0) : '') + '.');
  if (cau && cau.tna) dat.push('**Caución en pesos:** ' + nf_(cau.tna, 1) + '% TNA.');
  if (fut) dat.push('**Futuro de dólar:** ' + fut.dlr + ' a $ ' + nf_(fut.F, 1) + ', ' + nf_(fut.teaF, 1) + '% TEA implícita contra ' + nf_(fut.b.tir, 1) + '% de ' + fut.b.especie + '.');
  const pares = sob.filter(b => /^GD/.test(b.especie)).map(g => { const a = porEspecie['AL' + g.especie.slice(2)]; return a ? g.especie.slice(2, 4) + ': ' + nf_((a.tir - g.tir) * 100, 0) + ' pb' : null; }).filter(Boolean);
  if (pares.length) dat.push('**Ley local contra ley Nueva York** (Bonar − Global): ' + pares.join(' · ') + '.');
  if (dat.length) L.push('## Datos del día', '', dat.map(s => '- ' + s).join('\n'), '');
  L.push('## Criterios', '',
    '- Solo se propone vender o rotar lo que tiene ganancia en dólares, y solo en las cuentas con esa ganancia.',
    '- Acciones y CEDEARs: rotar si perdió la media de 200 ruedas con MACD negativo; tomar un tercio de ganancia con 15% o más y sobrecompra o el objetivo de los analistas cerca. Bonos: rotar si otro de duration parecida rinde 0,75 p. p. más; acortar si el riesgo país sube más de 10% en 30 días.',
    '- Liquidez: pesos desde ' + fM_(OPO_PESOS_MIN) + ' y dólares desde ' + fU_(OPO_USD_MIN) + ' por cuenta. Concentración: una especie con más del ' + OPO_CONC_MAX + '% de la cartera.',
    '- Fuentes: carteras de la app, TradingView, Rava, dolarapi y argentinadatos.', '',
    '> Apoyo de análisis, no asesoramiento financiero: la decisión es del asesor según el perfil de cada cliente.');
  let md = L.join('\n');
  if (md.length > 49000) md = md.slice(0, md.lastIndexOf('\n## ', 49000)) + '\n\n> Informe recortado por el tamaño máximo de la celda.';
  return md;
}

// ================================================================ futuros (dólar ROFEX)
// Nasini informa los contratos abiertos (clase Futuros, por ejemplo DLR062027 = dólar junio 2027) sin precio de entrada ni
// valuación. Un futuro no tiene valor de capital: su resultado se liquida en pesos por diferencias diarias. La página lo muestra
// con el precio del contrato (TradingView, MATBAROFEX), el precio de entrada y la estrategia que se cargan en la hoja "Futuros",
// el resultado acumulado y la tasa implícita (precio del futuro contra el dólar mayorista, anualizada).
const HOJA_FUTUROS = 'Futuros';
const ENC_FUTUROS = ['Cuenta', 'Contrato', 'Precio de entrada', 'Fecha de entrada (opcional)', 'Estrategia', 'Nota'];
const FUT_MES = 'FGHJKMNQUVXZ';   // códigos de mes de los futuros (F = enero … Z = diciembre)
function futurosWeb_(ss, lines) {
  const fl = lines.filter(l => l.clase === 'Futuros');
  if (!fl.length) return {};
  const nn = v => typeof v === 'number' && isFinite(v) ? v : null;
  const sh = hoja_(ss, HOJA_FUTUROS, ENC_FUTUROS), cfg = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(r => {
    if (r[0] && r[1]) cfg[String(r[0]).trim() + '|' + String(r[1]).trim().toUpperCase()] = {
      entrada: nn(typeof r[2] === 'number' ? r[2] : numAr_(r[2]) || null), fecha: fechaK_(r[3]) || '', estrategia: String(r[4] || '').trim(), nota: String(r[5] || '').trim() };
  });
  const mesAnio = t => { const m = String(t).toUpperCase().match(/^DLR(\d{2})(\d{4})$/); return m ? { mes: +m[1], anio: +m[2] } : null; };
  const tvSym = t => { const x = mesAnio(t); return x ? 'MATBAROFEX:DLR' + FUT_MES[x.mes - 1] + x.anio : null; };
  const syms = Array.from(new Set(fl.map(l => tvSym(l.ticker)).filter(Boolean)));
  const tv = syms.length ? tvScan_(syms, ['close', 'change']) : {};
  let spot = null, hist = null;
  try { spot = nn(fetchJson_('https://dolarapi.com/v1/dolares/mayorista').venta); } catch (e) { }
  const out = {};
  fl.forEach(l => {
    const tk = String(l.ticker).trim().toUpperCase(), k = l.cuenta + '|' + tk, c = cfg[k] || {}, s = tvSym(tk), x = mesAnio(tk);
    let vto = '';
    if (x) { const d = new Date(Date.UTC(x.anio, x.mes, 0)); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1); vto = d.toISOString().slice(0, 10); }
    let spotEntrada = null;
    if (c.fecha) {
      if (!hist) { try { hist = fetchJson_('https://api.argentinadatos.com/v1/cotizaciones/dolares/mayorista'); } catch (e) { hist = []; } }
      for (let i = hist.length - 1; i >= 0; i--) if (hist[i].fecha <= c.fecha) { spotEntrada = nn(hist[i].venta); break; }
    }
    out[k] = { precio: s && tv[s] ? nn(tv[s].close) : null, var: s && tv[s] ? nn(tv[s].change) : null, simbolo: s, mult: 1000, vto, spot,
      entrada: c.entrada || null, fecha: c.fecha || '', spotEntrada, estrategia: c.estrategia || '', nota: c.nota || '' };
  });
  return out;
}

// ================================================================ pagos de bonos (renta y amortización cobradas)
// Los precios de BYMA bajan cuando un bono paga renta o amortiza; sin sumar lo cobrado, el P&L de la tenencia da peor
// de lo que fue. Hoja "Pagos de bonos": un pago por fila, cada 100 nominales, en la moneda de pago.
// - Todos los días se lee el flujo de fondos de Rava de cada bono y ON en cartera y se guarda el cronograma próximo;
//   cuando la fecha de un pago queda atrás, se registra en la hoja ("Cronograma de Rava").
// - La primera vez que se ve un bono, los pagos ya hechos se estiman hacia atrás con el mismo cronograma (período,
//   renta y valor residual) desde la fecha de compra más antigua o la del resumen de Nasini ("Estimado ..."). No se
//   estiman los bonos ajustados por CER o tipo de cambio: esos pagos se cargan a mano.
// - Las filas se pueden corregir o agregar a mano; el proceso no pisa nada.
// La página suma a cada tenencia los pagos posteriores a su fecha de compra (o a la del resumen de Nasini si no la tiene).
const HOJA_PAGOS = 'Pagos de bonos';
const ENC_PAGOS = ['Especie', 'Fecha de pago', 'Renta c/100 VN', 'Amortización c/100 VN', 'Moneda', 'Origen'];
function hojaPagos_(ss) { const sh = hoja_(ss, HOJA_PAGOS, ENC_PAGOS); sh.getRange('B:B').setNumberFormat('dd/mm/yyyy'); return sh; }
function numAr_(x) { const v = parseFloat(String(x || '').replace(/\./g, '').replace(',', '.')); return isFinite(v) ? v : 0; }
function fechaAr_(d) { const m = String(d).match(/(\d\d)\/(\d\d)\/(\d{4})/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; }
// Flujo de fondos de la ficha de Rava: { moneda: 'ARS'|'USD'|'', ajustable, residual, flujos: [{ fecha, renta, amort, saldo }] }.
function ravaFlujo_(html) {
  const i = html.indexOf('id="p2-flujo"');
  if (i < 0) return null;
  const seg = html.slice(i, html.indexOf('</section>', i));
  const nota = ((seg.match(/p2-flujo-nota">([^<]*)</) || [])[1] || '').trim();
  const res = seg.match(/Valor residual<\/span><span class="p2-ret-val">([\d.,]+)%/);
  const flujos = []; let m;
  const re = /<tr>\s*<td>(\d\d\/\d\d\/\d{4})<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td><strong>[^<]*<\/strong><\/td>(?:\s*<td>([^<]*)<\/td>)?/g;
  while ((m = re.exec(seg))) flujos.push({ fecha: fechaAr_(m[1]), renta: numAr_(m[2]), amort: numAr_(m[3]), saldo: m[4] != null ? numAr_(m[4]) : null });
  return { moneda: /en d[oó]lares/i.test(nota) ? 'USD' : /en pesos/i.test(nota) ? 'ARS' : '', ajustable: /CER|tipo de cambio/i.test(nota),
    residual: res ? numAr_(res[1]) : (flujos[0] && flujos[0].saldo != null ? flujos[0].saldo + flujos[0].amort : null), flujos };
}
function sumarMeses_(k, n, dia) {
  const y = +k.slice(0, 4), mo = +k.slice(5, 7) - 1 + n, d = new Date(Date.UTC(y, mo, 1));
  const ult = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ult));
  return d.toISOString().slice(0, 10);
}
function mesesEntre_(a, b) { return Math.round(((+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)) + (+b.slice(8) - +a.slice(8)) / 30)); }
// Pagos anteriores al primero del cronograma, estimados hacia atrás hasta `desde`.
function estimarPagos_(f, desde) {
  const fl = f.flujos, out = [];
  if (f.ajustable || fl.length < 2) return out;
  const per = mesesEntre_(fl[0].fecha, fl[1].fecha);
  if (per < 1 || per > 12) return out;
  const dia = +fl[0].fecha.slice(8), limite = desde > hoyK_(-730) ? desde : hoyK_(-730);
  let resid = f.residual != null ? f.residual : 100, falta = f.residual != null ? Math.max(0, 100 - f.residual) : 0;
  const base = resid, a0 = fl[0].amort, r0 = fl[0].renta;
  for (let k = 1; k <= 8; k++) {
    const fecha = sumarMeses_(fl[0].fecha, -per * k, dia);
    if (fecha < limite) break;
    if (fecha > hoyK_()) continue;
    if (falta > 0.001 && !(a0 > 0)) break;   // amortizó antes pero el cronograma no dice cuánto
    const am = Math.min(a0 > 0 ? a0 : 0, falta);
    resid += am; falta -= am;
    out.push({ fecha, renta: base ? Math.round(r0 * resid / base * 10000) / 10000 : r0, amort: Math.round(am * 10000) / 10000 });
  }
  return out;
}
// Lee la hoja: { ESPECIE: [{ fecha, renta, amort, moneda, origen }] }
function leerPagos_(ss) {
  const sh = ss.getSheetByName(HOJA_PAGOS), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(r => {
    const t = String(r[0]).trim().toUpperCase(), f = fechaK_(r[1]);
    if (!t || !f) return;
    (out[t] = out[t] || []).push({ fecha: f, renta: Number(r[2]) || 0, amort: Number(r[3]) || 0, moneda: String(r[4] || '').trim().toUpperCase(), origen: String(r[5] || '').trim() });
  });
  return out;
}
const DIAS_K = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
// Una vez por día (o forzado desde el menú). Devuelve un mensaje.
function actualizarPagosBonos_(ss, forzar) {
  const P = PropertiesService.getScriptProperties(), hoy = hoyK_();
  if (!forzar && P.getProperty('pagos_dia') === hoy) return '';
  P.setProperty('pagos_dia', hoy);
  const X = ss.getSheetByName('Posiciones');
  const filas = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 10).getValues().filter(r => r[2] && Number(r[9]) && CLASES_BONO.includes(r[4]));
  if (!filas.length) return 'Sin bonos en cartera.';
  const compras = leerCompras_(ss), resumen = fechaK_(cfg_(ss).getRange(CFG.tenencias).getValue()) || hoyK_(-180);
  const desde = {};
  filas.forEach(r => { const t = String(r[2]).trim().toUpperCase(), c = compras[String(r[0]) + '|' + t], f = (c && c.fecha) || resumen;
    if (!desde[t] || f < desde[t]) desde[t] = f; });
  const tickers = Object.keys(desde), ya = leerPagos_(ss), nuevas = [];
  const existe = (t, f) => (ya[t] || []).some(x => DIAS_K(x.fecha, f) <= 5);
  const agregar = (t, x, moneda, origen) => { if (existe(t, x.fecha)) return; (ya[t] = ya[t] || []).push(x);
    nuevas.push([t, new Date(x.fecha + 'T12:00:00-03:00'), x.renta, x.amort, moneda, origen]); };
  const resp = UrlFetchApp.fetchAll(tickers.map(t => ({ url: 'https://www.rava.com/perfil/' + encodeURIComponent(t), muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
  let leidos = 0;
  tickers.forEach((t, i) => {
    let f = null;
    try { if (resp[i].getResponseCode() === 200) f = ravaFlujo_(resp[i].getContentText()); } catch (e) { f = null; }
    let prev = null; try { prev = JSON.parse(P.getProperty('flujo_' + t) || 'null'); } catch (e) { prev = null; }
    if (prev) prev.f.forEach(x => { if (x[0] <= hoy) agregar(t, { fecha: x[0], renta: x[1], amort: x[2] }, prev.m, 'Cronograma de Rava'); });
    if (!f || !f.flujos.length) return;
    leidos++;
    if (!prev) estimarPagos_(f, desde[t]).forEach(x => agregar(t, x, f.moneda, 'Estimado con el cronograma de Rava (verificar)'));
    P.setProperty('flujo_' + t, JSON.stringify({ m: f.moneda, f: f.flujos.filter(x => x.fecha > hoy).slice(0, 3).map(x => [x.fecha, x.renta, x.amort]) }));
  });
  if (nuevas.length) { const sh = hojaPagos_(ss); sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 6).setValues(nuevas); }
  return 'Pagos de bonos: ' + leidos + ' de ' + tickers.length + ' cronogramas leídos en Rava' + (nuevas.length ? ', ' + nuevas.length + ' pagos nuevos registrados' : '') + '.';
}
function pagosBonosAhora() { SpreadsheetApp.getUi().alert(actualizarPagosBonos_(SpreadsheetApp.getActive(), true)); }
// Para la página: pagos por especie y la fecha del resumen de Nasini (inicio por defecto).
function pagosWeb_(ss) {
  const p = leerPagos_(ss), out = {};
  Object.keys(p).forEach(t => { out[t] = p[t].map(x => [x.fecha, x.renta, x.amort, x.moneda, x.origen]); });
  return { pagos: out, desdeNasini: fechaK_(cfg_(ss).getRange(CFG.tenencias).getValue()) || null };
}

// ================================================================ fecha de compra y rentabilidad en USD
// Hoja "Fechas de compra" (una fila por cuenta y especie): la fecha se carga en la planilla o desde la página.
// Rentabilidad en USD de cada tenencia:
// - CEDEARs y acciones argentinas con ADR: cotización en EE.UU. de hoy contra el cierre en EE.UU. del día de compra.
// - Resto de los activos en pesos (acciones sin ADR, bonos y letras en pesos): precio de compra ÷ MEP de la fecha de
//   compra contra precio de hoy ÷ MEP de hoy.
// - Activos en dólares: el P&L en su moneda ya es en USD.
// Los cierres históricos (Yahoo Finance, con Nasdaq de respaldo) y el MEP histórico (ArgentinaDatos) se guardan en las
// propiedades del script: se piden una sola vez por especie y fecha.
const HOJA_COMPRAS = 'Fechas de compra';
const ENC_COMPRAS = ['Cuenta', 'Especie', 'Fecha de compra', 'Ticker EE.UU. (opcional)', 'Precio EE.UU. a la compra (opcional)', 'MEP a la compra (opcional)', 'Nota'];
const ADR_LOCAL = { GGAL: 'GGAL', YPFD: 'YPF', PAMP: 'PAM', BMA: 'BMA', SUPV: 'SUPV', TGSU2: 'TGS', CEPU: 'CEPU', IRSA: 'IRS', LOMA: 'LOMA',
  BBAR: 'BBAR', TECO2: 'TEO', EDN: 'EDN', CRES: 'CRESY', VIST: 'VIST', BIOX: 'BIOX' };
const CEDEAR_US = { BRKB: 'BRK-B', DISN: 'DIS', 'BA.C': 'BAC' };   // CEDEARs cuyo ticker en EE.UU. es distinto

function hojaCompras_(ss) {
  const sh = hoja_(ss, HOJA_COMPRAS, ENC_COMPRAS);
  sh.getRange('C:C').setNumberFormat('dd/mm/yyyy');
  return sh;
}
function fechaK_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d\d)-(\d\d)$/); if (m) return s;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
// Primera compra en Movimientos de las especies que la cuenta no tenía en el último resumen de Nasini.
function comprasMovimientos_(ss) {
  const M = ss.getSheetByName('Movimientos'), X = ss.getSheetByName('Posiciones'), out = {};
  if (!M || M.getLastRow() < 2) return out;
  const nasini = {};
  X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 8).getValues().forEach(r => { if (r[2]) nasini[String(r[0]) + '|' + String(r[2]).trim()] = Number(r[7]) || 0; });
  M.getRange(2, 1, M.getLastRow() - 1, 4).getValues().forEach(m => {
    const k = String(m[1]).trim() + '|' + String(m[2]).trim().toUpperCase(), f = fechaK_(m[0]);
    if (m[3] !== 'Compra' || !f || nasini[k]) return;
    if (!out[k] || f < out[k]) out[k] = f;
  });
  return out;
}
// Lee la hoja: { 'cuenta|especie': { fecha, us, usCompra, mepCompra, fila } }
function leerCompras_(ss) {
  const sh = ss.getSheetByName(HOJA_COMPRAS), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues().forEach((r, i) => {
    const k = String(r[0]).trim() + '|' + String(r[1]).trim().toUpperCase();
    if (!r[0] || !r[1] || out[k]) return;
    out[k] = { fecha: fechaK_(r[2]), us: String(r[3] || '').trim().toUpperCase(), usCompra: Number(r[4]) || null, mepCompra: Number(r[5]) || null, nota: String(r[6] || '').trim(), fila: i + 2 };
  });
  return out;
}
// Agrega a la hoja las tenencias que todavía no tienen fila (con la fecha de Movimientos si la hay). No pisa nada.
function sincronizarFechasCompra_(ss) {
  const X = ss.getSheetByName('Posiciones');
  const pos = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 10).getValues().filter(r => r[2] && Number(r[9]) && CLASES_PRECIO.includes(r[4]));
  const sh = hojaCompras_(ss), ya = leerCompras_(ss), mov = comprasMovimientos_(ss), nuevas = [];
  pos.forEach(r => {
    const k = String(r[0]) + '|' + String(r[2]).trim().toUpperCase();
    if (ya[k]) return;
    ya[k] = {};
    nuevas.push([String(r[0]), String(r[2]).trim(), mov[k] ? new Date(mov[k] + 'T12:00:00-03:00') : '', '', '', '', mov[k] ? 'Tomada de Movimientos' : '']);
  });
  if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 7).setValues(nuevas);
  return nuevas.length;
}
// La llama la página al cambiar una fecha. fecha: 'yyyy-mm-dd' o '' para borrarla. Devuelve los datos de esa tenencia.
function guardarFechaCompra(cuenta, especie, fecha) {
  cuenta = String(cuenta || '').trim(); especie = String(especie || '').trim().toUpperCase(); fecha = fechaK_(fecha);
  if (!cuenta || !especie) throw new Error('Falta la cuenta o la especie.');
  if (fecha && (fecha > hoyK_() || fecha < '2000-01-01')) throw new Error('La fecha de compra no es válida.');
  const ss = SpreadsheetApp.getActive(), sh = hojaCompras_(ss), ya = leerCompras_(ss)[cuenta + '|' + especie];
  const valor = fecha ? new Date(fecha + 'T12:00:00-03:00') : '';
  const nota = 'Cargada desde la página el ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy');
  if (ya) { sh.getRange(ya.fila, 3).setValue(valor); sh.getRange(ya.fila, 7).setValue(nota); }
  else sh.getRange(sh.getLastRow() + 1, 1, 1, 7).setValues([[cuenta, especie, valor, '', '', '', nota]]);
  SpreadsheetApp.flush();
  const X = ss.getSheetByName('Posiciones');
  const lines = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 6).getValues()
    .filter(r => String(r[0]) === cuenta && String(r[2]).trim().toUpperCase() === especie)
    .map(r => ({ cuenta, ticker: String(r[2]).trim(), clase: r[4], moneda: r[5] }));
  return comprasWeb_(ss, lines)[cuenta + '|' + especie] || { fecha };
}

// Método y referencia en EE.UU. de cada tenencia.
function metodoUSD_(l, usManual) {
  const t = String(l.ticker).trim().toUpperCase();
  if (l.moneda === 'USD') return { metodo: 'USD' };
  if (l.clase === 'CEDEARs') return { metodo: 'EEUU', us: usManual || CEDEAR_US[t] || t };
  if (l.clase === 'Acciones' && (usManual || ADR_LOCAL[t])) return { metodo: 'ADR', us: usManual || ADR_LOCAL[t] };
  return { metodo: 'MEP' };
}
// Todo lo que necesita la página para la fecha de compra y la rentabilidad en USD.
function comprasWeb_(ss, lines) {
  const hoja = leerCompras_(ss), mov = comprasMovimientos_(ss), out = {};
  lines.filter(l => CLASES_PRECIO.includes(l.clase)).forEach(l => {
    const k = l.cuenta + '|' + String(l.ticker).trim().toUpperCase();
    if (out[k]) return;
    const h = hoja[k] || {}, fecha = h.fecha || mov[k] || '';
    out[k] = Object.assign({ fecha, auto: !h.fecha && !!mov[k], nota: h.fecha ? h.nota || '' : mov[k] ? 'Tomada de Movimientos' : '' }, metodoUSD_(l, h.us));
    if (h.usCompra) out[k].usCompra = h.usCompra;
    if (h.mepCompra) out[k].mepCompra = h.mepCompra;
  });
  const v = Object.values(out);
  try {
    // Cierres en EE.UU. del día de compra
    const pedir = v.filter(x => (x.metodo === 'EEUU' || x.metodo === 'ADR') && x.fecha && !x.usCompra).map(x => [x.us, x.fecha]);
    const hist = cierresEEUU_(pedir);
    v.forEach(x => { if ((x.metodo === 'EEUU' || x.metodo === 'ADR') && x.fecha && !x.usCompra) x.usCompra = hist[x.us + '|' + x.fecha] || null; });
  } catch (e) { console.warn('Cierres históricos EE.UU.: ' + e.message); }
  try {
    // Cotización actual en EE.UU.
    const hoy = preciosEEUU_([...new Set(v.filter(x => x.us).map(x => x.us))]);
    v.forEach(x => { if (x.us && hoy[x.us]) { x.usHoy = hoy[x.us].p; x.usVar = hoy[x.us].chg; } });
  } catch (e) { console.warn('Precios EE.UU.: ' + e.message); }
  try {
    // MEP del día de compra
    const mep = mepHistorico_(v.filter(x => x.metodo === 'MEP' && x.fecha && !x.mepCompra).map(x => x.fecha));
    v.forEach(x => { if (x.metodo === 'MEP' && x.fecha && !x.mepCompra) x.mepCompra = mep[x.fecha] || null; });
  } catch (e) { console.warn('MEP histórico: ' + e.message); }
  return out;
}

// Último precio en EE.UU. y variación del día en % (TradingView; si no responde, Yahoo). Se guarda 10 minutos.
// { SYM: { p, chg } }
function preciosEEUU_(syms) {
  if (!syms.length) return {};
  const cache = CacheService.getScriptCache(), out = {}, faltan = [];
  const c = cache.getAll(syms.map(s => 'usHoy3|' + s));
  syms.forEach(s => { const x = c['usHoy3|' + s]; if (x) out[s] = JSON.parse(x); else faltan.push(s); });
  if (!faltan.length) return out;
  const tv = tvEEUU_(faltan.map(s => s.replace('-', '.')));
  faltan.forEach(s => { const x = tv[s.replace('-', '.')]; if (x && x.close > 0) out[s] = { p: x.close, chg: typeof x.change === 'number' ? x.change : null }; });
  const sinTv = faltan.filter(s => !out[s]);
  if (sinTv.length) {
    const res = UrlFetchApp.fetchAll(sinTv.map(s => ({ url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=5d&interval=1d',
      muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } })));
    // Con range=5d, chartPreviousClose es el cierre de hace 6 ruedas (daba la variación semanal): la referencia es
    // el último cierre diario anterior al día de la cotización actual.
    const diaNY = t => Utilities.formatDate(new Date(t * 1000), 'America/New_York', 'yyyy-MM-dd');
    res.forEach((r, i) => { try { const x = JSON.parse(r.getContentText()).chart.result[0], m = x.meta, p = m.regularMarketPrice;
      const hoyNY = diaNY(m.regularMarketTime || Date.now() / 1000), q = ((x.indicators || {}).quote || [{}])[0].close || [];
      let a = null; (x.timestamp || []).forEach((t, j) => { if (diaNY(t) < hoyNY && q[j] > 0) a = q[j]; });
      if (p > 0) out[sinTv[i]] = { p, chg: a > 0 ? (p / a - 1) * 100 : null }; } catch (e) {} });
  }
  const guardar = {};
  faltan.forEach(s => { if (out[s]) guardar['usHoy3|' + s] = JSON.stringify(out[s]); });
  if (Object.keys(guardar).length) cache.putAll(guardar, 600);
  return out;
}

// Cierre en EE.UU. de cada [símbolo, 'yyyy-mm-dd'] (o el último hábil anterior). { 'SYM|fecha': cierre }
function cierresEEUU_(pares) {
  const P = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache(), out = {}, faltan = [];
  [...new Set(pares.map(p => p[0] + '|' + p[1]))].forEach(k => {
    const g = P.getProperty('usc|' + k);
    if (g) out[k] = Number(g);
    else if (!cache.get('usc-x|' + k)) faltan.push(k.split('|'));
  });
  if (!faltan.length) return out;
  const seg = f => Math.floor(Date.parse(f + 'T00:00:00Z') / 1000);
  const elegir = (filas, f) => { let best = null; filas.forEach(([d, c]) => { if (d <= f && c > 0 && (!best || d > best[0])) best = [d, c]; }); return best ? best[1] : null; };
  // 1) Yahoo Finance
  const yh = UrlFetchApp.fetchAll(faltan.map(([s, f]) => ({
    url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?period1=' + (seg(f) - 10 * 86400) + '&period2=' + (seg(f) + 86400) + '&interval=1d',
    muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } })));
  const sinDato = [];
  yh.forEach((r, i) => {
    const [s, f] = faltan[i];
    let c = null;
    try {
      const x = JSON.parse(r.getContentText()).chart.result[0], q = x.indicators.quote[0].close;
      c = elegir((x.timestamp || []).map((t, j) => [Utilities.formatDate(new Date(t * 1000), 'America/New_York', 'yyyy-MM-dd'), q[j]]), f);
    } catch (e) {}
    if (c) out[s + '|' + f] = c; else sinDato.push([s, f]);
  });
  // 2) Nasdaq, de respaldo (acciones y ETF)
  if (sinDato.length) {
    const fmt = (f, d) => Utilities.formatDate(new Date(Date.parse(f + 'T12:00:00Z') + d * 86400000), 'UTC', 'yyyy-MM-dd');
    const reqs = [];
    sinDato.forEach(([s, f]) => ['stocks', 'etf'].forEach(ac => reqs.push({ s, f,
      url: 'https://api.nasdaq.com/api/quote/' + encodeURIComponent(s.replace('-', '.')) + '/historical?assetclass=' + ac + '&fromdate=' + fmt(f, -10) + '&todate=' + fmt(f, 0) + '&limit=30',
      muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } })));
    UrlFetchApp.fetchAll(reqs.map(({ url, muteHttpExceptions, headers }) => ({ url, muteHttpExceptions, headers }))).forEach((r, i) => {
      const { s, f } = reqs[i], k = s + '|' + f;
      if (out[k]) return;
      try {
        const rows = JSON.parse(r.getContentText()).data.tradesTable.rows || [];
        const c = elegir(rows.map(x => { const m = String(x.date).match(/(\d\d)\/(\d\d)\/(\d{4})/); return [m ? m[3] + '-' + m[1] + '-' + m[2] : '', parseFloat(String(x.close).replace(/[$,]/g, ''))]; }), f);
        if (c) out[k] = c;
      } catch (e) {}
    });
  }
  faltan.forEach(([s, f]) => {
    const k = s + '|' + f;
    if (out[k]) { if (f < hoyK_(-1)) { try { P.setProperty('usc|' + k, String(out[k])); } catch (e) {} } }   // el cierre de ayer u hoy puede no ser definitivo
    else cache.put('usc-x|' + k, '1', 3600);   // sin dato: se reintenta en una hora
  });
  return out;
}

// Dólar MEP (venta, ArgentinaDatos) de cada fecha, o del último día hábil anterior. { 'yyyy-mm-dd': mep }
function mepHistorico_(fechas) {
  const P = PropertiesService.getScriptProperties(), out = {}, faltan = [];
  [...new Set(fechas)].forEach(f => { const g = P.getProperty('mep|' + f); if (g) out[f] = Number(g); else faltan.push(f); });
  if (!faltan.length) return out;
  const cache = CacheService.getScriptCache();
  if (cache.get('mep-x')) return out;
  let serie;
  try { serie = fetchJson_('https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa'); }
  catch (e) { cache.put('mep-x', '1', 1800); return out; }
  const pts = serie.map(x => [String(x.fecha).slice(0, 10), Number(x.venta) || Number(x.compra) || 0]).filter(x => x[1] > 0).sort((a, b) => a[0] < b[0] ? -1 : 1);
  faltan.forEach(f => {
    let v = null;
    for (const [d, m] of pts) { if (d > f) break; v = m; }
    if (v) { out[f] = v; if (f < pts[pts.length - 1][0]) { try { P.setProperty('mep|' + f, String(v)); } catch (e) {} } }
  });
  return out;
}

// ================================================================ página web
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Carteras en vivo')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);   // permite insertarla en Google Sites
}

// Todo lo que muestra la página, en una sola llamada (las fechas van como milisegundos).
function getData() {
  const ss = SpreadsheetApp.getActive();
  const C = cfg_(ss);
  const ms = d => d instanceof Date ? d.getTime() : null;
  const num = v => typeof v === 'number' && isFinite(v) ? v : null;

  const X = ss.getSheetByName('Posiciones');
  const lines = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 21).getValues().filter(r => r[2] && Number(r[9])).map(r => ({
    cuenta: String(r[0]), cliente: r[1], ticker: String(r[2]), instrumento: r[3], clase: r[4], moneda: r[5], div: Number(r[6]) || 1,
    cantNasini: num(r[7]), cantidad: num(r[9]), ppc: num(r[12]), precioNasini: num(r[11]), precio: num(r[13]), fuente: r[14],
    varPct: num(r[15]), valorArs: num(r[16]), varHoy: num(r[17]), costoArs: num(r[18]) }));

  const K = ss.getSheetByName('Cuentas');
  const cuentas = K.getRange(2, 1, Math.max(K.getLastRow() - 1, 1), 11).getValues().filter(r => /^\d+$/.test(String(r[0]))).map(r => ({
    cuenta: String(r[0]), cliente: r[1],
    dineroARS: (num(r[2]) || 0) + (num(r[4]) || 0), dineroUSD: (num(r[3]) || 0) + (num(r[5]) || 0),   // efectivo neto + caución = dinero
    caucARS: num(r[4]) || 0, caucUSD: num(r[5]) || 0, movARS: num(r[6]) || 0, movUSD: num(r[7]) || 0, chqAcred: num(r[8]) || 0,
    efARS: num(r[9]) || 0, efUSD: num(r[10]) || 0 }));

  const cheques = chequesRaw_(ss).map(c => ({ cuenta: c.cuenta, cliente: c.cliente, codigo: c.codigo, librador: c.librador, numero: c.numero,
    vto: ms(c.vto), acred: ms(c.acred), nominal: c.nominal, estado: c.estado, valor: c.valor,
    factor: c.nominal ? c.valor / c.nominal : null }));

  const A = ss.getSheetByName('Alertas');
  const alertas = A.getLastRow() > 1 ? A.getRange(2, 1, Math.min(A.getLastRow() - 1, 100), 6).getValues().filter(r => r[2]).map(r => ({
    fecha: ms(r[0]), tipo: r[1], titulo: r[2], detalle: r[3], cuentas: String(r[4]), monto: num(r[5]) })) : [];

  const M = ss.getSheetByName('Movimientos');
  const movimientos = M.getLastRow() > 1 ? M.getRange(2, 1, M.getLastRow() - 1, 9).getValues().filter(r => r[1] && r[3]).map(r => ({
    fecha: ms(r[0]), cuenta: String(r[1]), ticker: String(r[2]), tipo: r[3], cantidad: num(r[4]), precio: num(r[5]), moneda: r[6],
    importe: num(r[7]), nota: r[8] })).slice(-50).reverse() : [];

  return {
    meta: { actualizado: ms(C.getRange(CFG.actualizado).getValue()), mep: num(C.getRange(CFG.mepUsado).getValue()),
      mepNasini: num(C.getRange('B3').getValue()), tenenciasAl: String(C.getRange(CFG.tenencias).getDisplayValue()),
      estado: String(C.getRange(CFG.estado).getValue()), diasProx: Number(C.getRange(CFG.diasProx).getValue()) || 30, ahora: Date.now() },
    lines, cuentas, cheques, alertas, movimientos, informes: informesParaWeb_(ss),
    aforos: aforos_(ss), bonos: bonosWeb_(lines), caucion: caucionWeb_(),
    compras: (() => { try { return comprasWeb_(ss, lines); } catch (e) { console.warn('Rentabilidad en USD: ' + e.message); return {}; } })(),
    futuros: (() => { try { return futurosWeb_(ss, lines); } catch (e) { console.warn('Futuros: ' + e.message); return {}; } })(),
    pagos: (() => { try { return pagosWeb_(ss); } catch (e) { console.warn('Pagos de bonos: ' + e.message); return null; } })(),
  };
}
