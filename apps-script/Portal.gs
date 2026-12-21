/**
 * Portal de clientes — datos para la página de cada cliente
 *
 * Cada cliente entra con un link personal (hoja "Clientes": cuenta, código y si está activo) a una página publicada en
 * GitHub Pages (carpeta portal/ del repositorio). La página le pide los datos a un proyecto de Apps Script aparte
 * ("Portal clientes", carpeta portal/apps-script), que corre como el dueño y solo devuelve lo de la cuenta del código.
 *
 * Este archivo arma, para cada cuenta con link activo, una foto con lo único que ve ese cliente: su cartera, sus
 * tenencias y lo que le toca de los últimos informes premarket y postmarket. Las fotos quedan en la hoja oculta
 * "Portal" y se rehacen en cada corrida del disparador de precios (cada 15 minutos) y al generar un informe.
 * Nunca incluye datos de otras cuentas ni el total de las carteras.
 */

const PORTAL_URL = 'https://longo-finance.github.io/Longo-Finance/';   // se puede cambiar con la propiedad PORTAL_URL
const PORTAL_HOJA = 'Portal';
const CLIENTES_ENC = ['Cuenta', 'Cliente', 'Código', 'Activo', 'Link'];
const PORTAL_MERCADOS_PRE = ['Futuro S&P 500', 'Futuro Nasdaq 100', 'Bono del Tesoro EE.UU. 10 años (%)', 'Petróleo WTI', 'Oro'];
const PORTAL_DOLARES = ['Oficial', 'MEP', 'Contado con liquidación'];
// Redondeo a dos decimales: r2_ está en Codigo.gs.

function portalUrl_() { return PropertiesService.getScriptProperties().getProperty('PORTAL_URL') || PORTAL_URL; }
function hojaClientes_(ss) { return hoja_(ss, 'Clientes', CLIENTES_ENC); }

// Menú: crea el link de cada cuenta de la hoja Cuentas que todavía no tiene uno y rehace las fotos.
function generarLinksPortal() {
  const ss = SpreadsheetApp.getActive(), sh = hojaClientes_(ss);
  const ya = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]).trim()) : [];
  const K = ss.getSheetByName('Cuentas');
  const ctas = K.getRange(2, 1, Math.max(K.getLastRow() - 1, 1), 2).getValues().filter(r => /^\d+$/.test(String(r[0]).trim()));
  const nuevas = ctas.filter(r => ya.indexOf(String(r[0]).trim()) < 0).map(r => {
    const cod = codigoPortal_();
    return [String(r[0]).trim(), r[1] || '', cod, 'Sí', portalUrl_() + '#' + cod];
  });
  if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 5).setValues(nuevas);
  sh.getRange('A:A').setNumberFormat('@');
  const msg = actualizarPortal_(ss);
  SpreadsheetApp.getUi().alert((nuevas.length ? nuevas.length + ' link(s) nuevo(s) en la hoja Clientes.' : 'Todas las cuentas ya tenían link.') +
    '\n\n' + msg + '\n\nPara cortarle el acceso a un cliente, poner "No" en la columna Activo. Para cambiarle el link, borrar su código ' +
    'y la columna Link, y volver a usar esta opción (se crea uno nuevo; el anterior deja de funcionar).');
}

// Código al azar de 32 caracteres (unos 190 bits): imposible de adivinar.
function codigoPortal_() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now());
  let s = '';
  for (let i = 0; i < 32; i++) s += abc[(b[i] + 256) % abc.length];
  return s;
}

// Rellena la columna Link de las filas con código y sin link (por ejemplo, si se cargó un código a mano).
function completarLinks_(sh) {
  if (sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues();
  let cambio = false;
  v.forEach(r => {
    if (!r[2] && r[0]) { r[2] = codigoPortal_(); r[3] = r[3] || 'Sí'; cambio = true; }
    const link = r[2] ? portalUrl_() + '#' + r[2] : '';
    if (r[4] !== link) { r[4] = link; cambio = true; }
  });
  if (cambio) sh.getRange(2, 1, v.length, 5).setValues(v);
  return v;
}

// Rehace la foto de cada cuenta con link activo. Lo llaman el disparador de precios y la generación de informes.
function actualizarPortal_(ss) {
  ss = ss || SpreadsheetApp.getActive();
  const C = ss.getSheetByName('Clientes');
  if (!C || C.getLastRow() < 2) return 'Portal: no hay clientes cargados.';
  const activas = completarLinks_(C).filter(r => r[0] && r[2] && !/^no$/i.test(String(r[3]).trim()));
  if (!activas.length) return 'Portal: no hay links activos.';
  SpreadsheetApp.flush();

  const num = v => typeof v === 'number' && isFinite(v) ? v : null;
  const X = ss.getSheetByName('Posiciones');
  const lines = X.getRange(2, 1, Math.max(X.getLastRow() - 1, 1), 19).getValues().filter(r => r[2] && Number(r[9])).map(r => ({
    cuenta: String(r[0]).trim(), ticker: String(r[2]), nombre: String(r[3] || ''), clase: String(r[4] || ''), moneda: String(r[5] || ''),
    cantidad: num(r[9]), precio: num(r[13]), var: num(r[15]) != null ? r[15] * 100 : null, valor: num(r[16]) || 0, varHoy: num(r[17]) || 0, costo: num(r[18]) }));
  const K = ss.getSheetByName('Cuentas'), dinero = {};
  K.getRange(2, 1, Math.max(K.getLastRow() - 1, 1), 6).getValues().filter(r => /^\d+$/.test(String(r[0]).trim())).forEach(r => {
    dinero[String(r[0]).trim()] = { ars: (num(r[2]) || 0) + (num(r[4]) || 0), usd: (num(r[3]) || 0) + (num(r[5]) || 0) }; });
  let resumen = {};
  try { cartera_(ss).cuentas.forEach(c => { if (c.cuenta) resumen[c.cuenta] = c; }); } catch (e) { console.warn('Portal, resumen: ' + e.message); }
  const inf = ultimosInformes_(ss);
  const cfg = cfg_(ss), act = cfg.getRange(CFG.actualizado).getValue(), mep = num(cfg.getRange(CFG.mepUsado).getValue());

  const filas = activas.map(r => {
    const cta = String(r[0]).trim(), mias = lines.filter(l => l.cuenta === cta);
    const foto = {
      cuenta: cta, cliente: String(r[1] || ''), generado: Date.now(), actualizado: act instanceof Date ? act.getTime() : null, mep,
      resumen: resumenCuenta_(resumen[cta], mias, dinero[cta]), dinero: dinero[cta] || { ars: 0, usd: 0 },
      tenencias: mias.map(l => ({ t: l.ticker, n: l.nombre, clase: l.clase, mon: l.moneda, cant: l.cantidad, precio: l.precio, var: r2_(l.var),
        valor: Math.round(l.valor), hoy: Math.round(l.varHoy), res: l.costo ? Math.round(l.valor - l.costo) : null,
        resPct: l.costo ? r2_((l.valor / l.costo - 1) * 100) : null })).sort((a, b) => b.valor - a.valor),
      pre: inf.premarket ? prePortal_(inf.premarket, cta) : null,
      post: inf.postmarket ? postPortal_(inf.postmarket, cta, mias) : null,
    };
    return [cta, new Date(), JSON.stringify(foto)];
  }).filter(f => f[2].length < 49000);

  let P = ss.getSheetByName(PORTAL_HOJA);
  if (!P) { P = hoja_(ss, PORTAL_HOJA, ['Cuenta', 'Actualizado', 'Datos (JSON)']); P.hideSheet(); }
  if (P.getLastRow() > 1) P.getRange(2, 1, P.getLastRow() - 1, 3).clearContent();
  P.getRange('A:A').setNumberFormat('@');
  if (filas.length) P.getRange(2, 1, filas.length, 3).setValues(filas);
  return 'Portal: ' + filas.length + ' cliente(s) actualizado(s).';
}


// Totales de la cuenta: los de la hoja Resumen si la cuenta figura ahí; si no, calculados con sus tenencias.
function resumenCuenta_(R, mias, din) {
  if (R) return { cartera: Math.round(R.cartera), varHoy: Math.round(R.varHoy), varPct: r2_(R.varPct), pnl: Math.round(R.pnl), pnlPct: r2_(R.pnlPct), efectivo: Math.round(R.efectivo) };
  const valor = mias.reduce((s, l) => s + l.valor, 0), hoy = mias.reduce((s, l) => s + l.varHoy, 0);
  const conCosto = mias.filter(l => l.costo), costo = conCosto.reduce((s, l) => s + l.costo, 0), vc = conCosto.reduce((s, l) => s + l.valor, 0);
  const ef = din ? din.ars : 0;
  return { cartera: Math.round(valor + ef), varHoy: Math.round(hoy), varPct: valor - hoy ? r2_(hoy / (valor - hoy) * 100) : null,
    pnl: costo ? Math.round(vc - costo) : null, pnlPct: costo ? r2_((vc / costo - 1) * 100) : null, efectivo: Math.round(ef) };
}

// Último premarket y último postmarket guardados en la hoja Informes (sin balances ni oportunidades).
function ultimosInformes_(ss) {
  const sh = ss.getSheetByName('Informes'), out = { premarket: null, postmarket: null };
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(r => {
    if ((r[0] === 'premarket' || r[0] === 'postmarket') && !out[r[0]]) { try { out[r[0]] = JSON.parse(r[3]); } catch (e) { /* fila dañada */ } }
  });
  return out;
}

function dolaresPortal_(d) { return (d || []).filter(x => PORTAL_DOLARES.indexOf(x.nombre) >= 0).map(x => ({ nombre: x.nombre, venta: x.venta })); }
function chequesPortal_(inf, cta) {
  return ((inf.agenda && inf.agenda.cheques) || []).filter(c => String(c.cuenta) === cta).map(c => ({ fecha: c.fecha, librador: c.librador, nominal: c.nominal }));
}

function prePortal_(inf, cta) {
  const a = inf.argentina || {};
  return {
    fecha: inf.fecha, generado: inf.generado,
    mercados: (inf.macro || []).filter(m => PORTAL_MERCADOS_PRE.indexOf(m.nombre) >= 0).map(m => ({ nombre: m.nombre, valor: m.valor, var: r2_(m.var) })),
    merval: a.merval || null, riesgo: a.riesgo || null, dolares: dolaresPortal_(a.dolares),
    cartera: (inf.porCuenta && inf.porCuenta[cta]) || null,
    cheques: chequesPortal_(inf, cta),
  };
}

function postPortal_(inf, cta, mias) {
  const r = inf.rueda || {}, c = ((inf.cartera && inf.cartera.cuentas) || []).find(x => x.cuenta === cta);
  const tengo = mias.map(l => l.ticker);
  return {
    fecha: inf.fecha, generado: inf.generado,
    mercados: [['S&P 500', r.spx], ['Nasdaq', r.ndx], ['Dow Jones', r.dji]].filter(x => x[1] && x[1].valor != null).map(x => ({ nombre: x[0], valor: x[1].valor, var: r2_(x[1].var) })),
    merval: r.merval || null, riesgo: r.riesgo || null, riesgoAnterior: r.riesgoAnterior || null, dolares: dolaresPortal_(r.dolares),
    resultado: c ? { cartera: Math.round(c.cartera), varHoy: Math.round(c.varHoy), varPct: r2_(c.varPct), cupones: c.cupones ? Math.round(c.cupones) : null } : null,
    movimientos: (inf.porCuenta && inf.porCuenta[cta]) || null,
    afterHours: (inf.afterHours || []).filter(x => tengo.indexOf(x.ticker) >= 0).map(x => ({ ticker: x.ticker, cierre: r2_(x.varCierre), post: r2_(x.post) })),
    cheques: chequesPortal_(inf, cta),
  };
}

// Para los informes: lo de cada cuenta, en forma compacta, para que el portal muestre a cada cliente solo lo suyo.
// Premarket: impacto esperado del premarket de Nueva York sobre los CEDEARs de cada cuenta.
function porCuentaPremarket_(pos, us) {
  const out = {};
  pos.filter(p => p.clase === 'CEDEARs').forEach(p => {
    const x = out[p.cuenta] = out[p.cuenta] || { exposicion: 0, impacto: 0, cedears: [] };
    const u = us[p.ticker] || {}, pre = typeof u.premarket_change === 'number' ? u.premarket_change : null;
    x.exposicion += p.valor;
    if (pre != null) { const imp = p.valor * pre / 100; x.impacto += imp; x.cedears.push({ ticker: p.ticker, pre: r2_(pre), impacto: Math.round(imp) }); }
  });
  Object.keys(out).forEach(k => { const x = out[k];
    x.cedears = x.cedears.sort((a, b) => Math.abs(b.impacto) - Math.abs(a.impacto)).slice(0, 8);
    x.pct = x.exposicion ? r2_(x.impacto / x.exposicion * 100) : null; x.exposicion = Math.round(x.exposicion); x.impacto = Math.round(x.impacto); });
  return out;
}
// Postmarket: las especies de cada cuenta que más sumaron y más restaron en el día (con renta y amortización cobradas).
function porCuentaPostmarket_(pos) {
  const out = {};
  pos.filter(p => p.var != null && CLASES_PRECIO.indexOf(p.clase) >= 0 && p.varHoy).forEach(p => {
    (out[p.cuenta] = out[p.cuenta] || []).push({ ticker: p.ticker, nombre: p.nombre, var: r2_(p.var), aporte: Math.round(p.varHoy), cupon: p.cupon ? Math.round(p.cupon) : null });
  });
  Object.keys(out).forEach(k => { const l = out[k];
    out[k] = { suben: l.filter(x => x.aporte > 0).sort((a, b) => b.aporte - a.aporte).slice(0, 4), bajan: l.filter(x => x.aporte < 0).sort((a, b) => a.aporte - b.aporte).slice(0, 4) }; });
  return out;
}
