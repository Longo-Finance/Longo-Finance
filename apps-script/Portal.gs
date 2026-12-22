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
const PORTAL_HISTORIAL = 'Historial portal';
const PORTAL_INFORMES = 'Informes portal';   // índice de los PDF de informes por cuenta (y su contenido), para el portal
const CARPETA_INFORMES = 'Informes Mensuales Clientes';
const PORTAL_PRECIOS = 'Precios portal';     // historia diaria de precios de cada especie en cartera, para la ficha del portal   // total de cada cuenta al cierre de cada día, para el gráfico de evolución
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
    cuenta: String(r[0]).trim(), ticker: String(r[2]).trim(), nombre: String(r[3] || ''), clase: String(r[4] || ''), moneda: String(r[5] || ''),
    div: Number(r[6]) || 1, cantidad: num(r[9]), ppc: num(r[12]), precio: num(r[13]), varPct: num(r[15]),
    var: num(r[15]) != null ? r[15] * 100 : null, valor: num(r[16]) || 0, varHoy: num(r[17]) || 0, costo: num(r[18]) }));
  const K = ss.getSheetByName('Cuentas'), cuentas = {};
  K.getRange(2, 1, Math.max(K.getLastRow() - 1, 1), 11).getValues().filter(r => /^\d+$/.test(String(r[0]).trim())).forEach(r => {
    const n = v => num(v) || 0;
    cuentas[String(r[0]).trim()] = { dineroARS: n(r[2]) + n(r[4]) + n(r[6]) + n(r[8]), dineroUSD: n(r[3]) + n(r[5]) + n(r[7]),
      caucARS: n(r[4]), caucUSD: n(r[5]), efARS: n(r[9]), efUSD: n(r[10]) }; });
  const cfg = cfg_(ss), act = cfg.getRange(CFG.actualizado).getValue();
  const mep = num(cfg.getRange(CFG.mepUsado).getValue()) || num(cfg.getRange('B3').getValue()) || 1;
  const ctx = { mep, aforos: aforos_(ss), tasa: (() => { try { return caucionWeb_(); } catch (e) { return null; } })(),
    pagos: (() => { try { return leerPagos_(ss); } catch (e) { return {}; } })(), compras: (() => { try { return leerCompras_(ss); } catch (e) { return {}; } })(),
    desdeNasini: fechaK_(cfg.getRange(CFG.tenencias).getValue()) || null, flujos: flujosFuturos_(), bonos: (() => { try { return bonosPortal_(lines); } catch (e) { return {}; } })(), cheques: (() => { try { return chequesRaw_(ss); } catch (e) { return []; } })() };
  const inf = ultimosInformes_(ss), historia = [];

  const filas = activas.map(r => {
    const cta = String(r[0]).trim(), mias = lines.filter(l => l.cuenta === cta);
    const m = modeloCuenta_(cta, mias, cuentas[cta] || {}, ctx);
    const foto = {
      cuenta: cta, cliente: String(r[1] || ''), generado: Date.now(), actualizado: act instanceof Date ? act.getTime() : null, mep,
      kpis: m.kpis, efectivo: m.efectivo, cheques: m.cheques, caucion: m.caucion, cobros: m.cobros,
      tenencias: m.tenencias.sort((a, b) => b.valor - a.valor),
      pre: inf.premarket ? prePortal_(inf.premarket, cta) : null,
      post: inf.postmarket ? postPortal_(inf.postmarket, cta, mias) : null,
    };
    historia.push([cta, m.kpis]);
    return [cta, new Date(), JSON.stringify(foto)];
  }).filter(f => f[2].length < 49000);
  try { indexarInformes_(ss); } catch (e) { console.warn('Informes del portal: ' + e.message); }
  try { actualizarSeriesPortal_(ss, lines.filter(l => activas.some(a => String(a[0]).trim() === l.cuenta))); } catch (e) { console.warn('Precios del portal: ' + e.message); }
  try { if (act instanceof Date) guardarHistorial_(ss, Utilities.formatDate(act, TZ, 'yyyy-MM-dd'), historia, mep); } catch (e) { console.warn('Historial del portal: ' + e.message); }

  let P = ss.getSheetByName(PORTAL_HOJA);
  if (!P) { P = hoja_(ss, PORTAL_HOJA, ['Cuenta', 'Actualizado', 'Datos (JSON)']); P.hideSheet(); }
  if (P.getLastRow() > 1) P.getRange(2, 1, P.getLastRow() - 1, 3).clearContent();
  P.getRange('A:A').setNumberFormat('@');
  if (filas.length) P.getRange(2, 1, filas.length, 3).setValues(filas);
  return 'Portal: ' + filas.length + ' cliente(s) actualizado(s).';
}


// Los mismos números que la página de las carteras (Index.html: build, cobrados y aforoCuenta) para una sola cuenta:
// cartera sin caución, caución tomada, total general en pesos y en dólares, variación del día, P&L en pesos y en dólares
// (bonos y ONs con la renta y la amortización cobradas) y aforo de caución (Circular N°3572) contra la deuda de la cuenta.
function modeloCuenta_(cta, mias, c, ctx) {
  const TC = ctx.mep, hoy = hoyK_(), R = Math.round, sum = (l, f) => l.reduce((s, x) => s + (f(x) || 0), 0);
  const filas = [];
  const efectivo = [];
  const caja = (sec, tipo, nombre, imp) => { if (Math.abs(imp) > 0.005) { filas.push({ sec, imp, cash: true, ars: imp * (sec === 'ARS' ? 1 : TC) }); efectivo.push({ tipo, nombre, mon: sec, importe: r2_(imp), ars: R(imp * (sec === 'ARS' ? 1 : TC)) }); } };
  caja('ARS', 'dinero', 'Pesos', c.dineroARS || 0); caja('USD', 'dinero', 'Dólares MEP', c.dineroUSD || 0);
  caja('ARS', 'caucion', 'Caución tomadora en pesos', -(c.caucARS || 0)); caja('USD', 'caucion', 'Caución tomadora en dólares', -(c.caucUSD || 0));
  const tenencias = [];
  mias.filter(x => x.clase !== 'Futuros').forEach(x => {
    const sec = x.moneda === 'USD' ? 'USD' : 'ARS', fx = sec === 'ARS' ? 1 : TC, div = x.div || 1;
    const u = x.precio != null ? x.precio / div : null, pc = x.ppc != null ? x.ppc / div : null;
    const prev = u != null && x.varPct != null ? u / (1 + x.varPct) : null, imp = u != null ? u * x.cantidad : 0;
    let pl = pc != null && u != null ? (u - pc) * x.cantidad : null, cob = 0;
    if (['Bonos', 'ONs', 'Letras'].indexOf(x.clase) >= 0 && u != null) {   // renta y amortización cobradas (hoja "Pagos de bonos")
      const tk = x.ticker.toUpperCase(), lista = ctx.pagos[tk] || [], co = ctx.compras[cta + '|' + tk], desde = (co && co.fecha) || ctx.desdeNasini;
      if (desde && lista.length) {
        const mon = m => m || (sec === 'ARS' && x.precio > 2000 ? 'USD' : sec), f = m => m === sec ? 1 : m === 'USD' ? TC : 1 / TC;
        cob = sum(lista.filter(p => p.fecha > desde && p.fecha <= hoy), p => (p.renta + p.amort) / 100 * f(mon(p.moneda))) * x.cantidad;
        if (pl != null) pl += cob;
      }
    }
    const r = { sec, fx, imp, ars: imp * fx, vdAmt: prev != null ? (u - prev) * x.cantidad : 0, pl, costo: pc != null ? pc * x.cantidad : null, ticker: x.ticker.toUpperCase(), nombre: x.nombre, clase: x.clase };
    filas.push(r);
    tenencias.push(Object.assign({ t: x.ticker, n: x.nombre, clase: x.clase, mon: x.moneda, cant: x.cantidad, precio: x.precio, var: r2_(x.var),
      valor: R(r.ars), hoy: R(r.vdAmt * fx), res: pl != null ? R(pl * fx) : null, resPct: pl != null && r.costo ? r2_(pl / r.costo * 100) : null,
      resMon: sec, cobrado: cob ? R(cob * fx) : null, ppc: x.ppc, aforo: ctx.aforos[x.ticker.toUpperCase()] != null ? ctx.aforos[x.ticker.toUpperCase()] : 0,
      compra: (ctx.compras[cta + '|' + x.ticker.toUpperCase()] || {}).fecha || null }, ctx.bonos && ctx.bonos[x.ticker.toUpperCase()] || {}));
  });
  const cheques = ctx.cheques.filter(h => String(h.cuenta).trim() === cta && h.estado !== 'Acreditado').map(h => {
    filas.push({ sec: 'ARS', imp: h.valor, ars: h.valor, vdAmt: 0, echeq: true });
    return { librador: h.librador, acred: h.acred ? Utilities.formatDate(h.acred, TZ, 'yyyy-MM-dd') : null, nominal: R(h.nominal), valor: R(h.valor) };
  }).sort((a, b) => (a.acred || '9') < (b.acred || '9') ? -1 : 1);

  const pesos = sum(filas.filter(r => r.sec === 'ARS'), r => r.imp), usd = sum(filas.filter(r => r.sec === 'USD'), r => r.imp);
  const nc = filas.filter(r => !r.cash), gross = sum(nc, r => r.ars), vdArs = sum(filas, r => (r.vdAmt || 0) * (r.fx || 1));
  const wpl = filas.filter(r => r.pl != null);
  const plARS = sum(wpl.filter(r => r.sec === 'ARS'), r => r.pl), costARS = sum(wpl.filter(r => r.sec === 'ARS'), r => r.costo);
  const plUSD = sum(wpl.filter(r => r.sec !== 'ARS'), r => r.pl), costUSD = sum(wpl.filter(r => r.sec !== 'ARS'), r => r.costo);
  const kpis = { totalARS: R(pesos + usd * TC), totalUSD: r2_(pesos / TC + usd), cartera: R(gross), caucionARS: R(c.caucARS || 0), caucionUSD: r2_(c.caucUSD || 0),
    dineroARS: R(c.dineroARS || 0), dineroUSD: r2_(c.dineroUSD || 0), cheques: R(sum(cheques, h => h.valor)),
    varHoy: R(vdArs), varPct: gross - vdArs ? r2_(vdArs / (gross - vdArs) * 100) : null,
    plARS: costARS ? R(plARS) : null, plARSPct: costARS ? r2_(plARS / costARS * 100) : null,
    plUSD: costUSD ? r2_(plUSD) : null, plUSDPct: costUSD ? r2_(plUSD / costUSD * 100) : null };

  // Aforo: garantía computable = valor de mercado × aforo de la circular; deuda = efectivo neto deudor (incluye la caución).
  const porEsp = {};
  filas.filter(r => !r.cash && !r.echeq && r.ars > 0).forEach(r => { const x = porEsp[r.ticker] = porEsp[r.ticker] || { ticker: r.ticker, nombre: r.nombre, clase: r.clase, ars: 0 }; x.ars += r.ars; });
  const todos = Object.keys(porEsp).map(k => { const x = porEsp[k], af = ctx.aforos[k] != null ? ctx.aforos[k] : 0; return Object.assign(x, { aforo: af, computa: x.ars * af / 100 }); });
  const rows = todos.filter(x => x.aforo > 0).sort((a, b) => b.computa - a.computa);
  const dARS = Math.max(0, -(c.efARS || 0)), dUSD = Math.max(0, -(c.efUSD || 0)), deuda = dARS + dUSD * TC;
  const valor = sum(rows, x => x.ars), comp = sum(rows, x => x.computa), margen = comp - deuda;
  const tna = ctx.tasa && ctx.tasa.tna;
  const caucion = (deuda > 1 || c.caucARS || c.caucUSD) ? {
    tomadaARS: R(c.caucARS || 0), tomadaUSD: r2_(c.caucUSD || 0), deuda: R(deuda), deudaARS: R(dARS), deudaUSD: r2_(dUSD),
    garantia: R(comp), valorAforable: R(valor), aforoProm: valor ? r2_(comp / valor * 100) : null,
    uso: comp ? r2_(deuda / comp * 100) : (deuda ? null : 0), margen: R(margen), tolera: margen > 0 && comp ? r2_(margen / comp * 100) : 0,
    tna: tna ? r2_(tna) : null, plazo: ctx.tasa && ctx.tasa.plazo || null, costoMes: tna && dARS ? R(dARS * (Math.pow(1 + tna / 36500, 365 / 12) - 1)) : null,
    especies: rows.slice(0, 25).map(x => ({ ticker: x.ticker, nombre: x.nombre, valor: R(x.ars), aforo: x.aforo, computa: R(x.computa) })),
    fuera: todos.filter(x => x.aforo === 0).map(x => x.ticker),
  } : null;
  // Próximos cobros de renta y amortización: el cronograma de Rava que guarda actualizarPagosBonos_ (por cada 100 nominales).
  const cobros = [];
  mias.filter(x => ['Bonos', 'ONs', 'Letras'].indexOf(x.clase) >= 0 && x.cantidad > 0).forEach(x => {
    const fl = ctx.flujos[x.ticker.toUpperCase()];
    if (!fl) return;
    const sec = x.moneda === 'USD' ? 'USD' : 'ARS', mon = fl.m || (sec === 'ARS' && x.precio > 2000 ? 'USD' : sec);
    fl.f.filter(p => p[0] > hoy).forEach(p => {
      const renta = p[1] / 100 * x.cantidad, amort = p[2] / 100 * x.cantidad;
      if (renta + amort > 0.005) cobros.push({ fecha: p[0], t: x.ticker.toUpperCase(), n: x.nombre, mon, renta: r2_(renta), amort: r2_(amort), ars: R((renta + amort) * (mon === 'USD' ? TC : 1)) });
    });
  });
  cobros.sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : b.ars - a.ars);
  return { kpis, efectivo, cheques, caucion, tenencias, cobros: cobros.slice(0, 30) };
}

// ---------------------------------------------------------------- informes en PDF para el portal
// Busca (una vez por hora) los PDF de informes en Drive: la carpeta "Informes Mensuales Clientes" (con sus subcarpetas) y
// "Nasini automático/periodos" (trimestrales y anuales que arma la Mac). Reconoce el nombre que usan los generadores:
//   "Informe Noviembre 2026 - <cliente> (cta 11054).pdf", "Informe 4º trimestre 2026 - …", "Informe anual 2026 - …".
// La cuenta sale de "(cta N)"; si el nombre no la tiene, del cliente en la hoja Clientes, solo si todas las cuentas que
// coinciden comparten el mismo link (así nunca se muestra un informe a otro cliente). El portal no tiene permiso de
// Drive, así que el PDF se guarda en la hoja oculta "Informes portal" en base64 partido en celdas.
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function indexarInformes_(ss, forzar) {
  const P = PropertiesService.getScriptProperties();
  if (!forzar && Date.now() - Number(P.getProperty('informes_ts') || 0) < 3600000) return;
  P.setProperty('informes_ts', String(Date.now()));
  const archivos = [], visto = {};
  const recorrer = (carpeta, nivel) => {
    const fs = carpeta.getFilesByType(MimeType.PDF);
    while (fs.hasNext()) { const f = fs.next(); if (!visto[f.getId()] && /^Informe\s/i.test(f.getName())) { visto[f.getId()] = 1; archivos.push(f); } }
    if (nivel < 3) { const sub = carpeta.getFolders(); while (sub.hasNext()) recorrer(sub.next(), nivel + 1); }
  };
  const raices = DriveApp.getFoldersByName(CARPETA_INFORMES);
  while (raices.hasNext()) { const r = raices.next(); if (!r.isTrashed()) recorrer(r, 0); }
  try { const n = carpetaNasini_(); if (n) { const it = n.getFoldersByName('periodos'); while (it.hasNext()) recorrer(it.next(), 0); } } catch (e) { /* sin carpeta Nasini */ }

  const C = ss.getSheetByName('Clientes');
  const clientes = C && C.getLastRow() > 1 ? C.getRange(2, 1, C.getLastRow() - 1, 3).getValues().filter(r => r[0]).map(r => ({ cta: String(r[0]).trim(), nom: normal_(r[1]), cod: String(r[2]).trim() })) : [];
  let sh = ss.getSheetByName(PORTAL_INFORMES);
  if (!sh) { sh = hoja_(ss, PORTAL_INFORMES, ['Cuentas', 'Tipo', 'Período', 'Título', 'Archivo', 'Modificado', 'Partes', 'PDF (base64)']); sh.hideSheet(); sh.getRange('A:A').setNumberFormat('@'); sh.getRange('C:C').setNumberFormat('@'); }
  const previas = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach(r => { if (r[4]) previas[r[4]] = r; });
  const filas = [];
  archivos.forEach(f => {
    const inf = leerNombreInforme_(f.getName());
    if (!inf) return;
    let ctas = inf.ctas;
    if (!ctas.length && inf.nombre) {
      const pal = normal_(inf.nombre).split(' ').filter(w => w.length > 1), cand = clientes.filter(x => pal.length && pal.every(w => x.nom.split(' ').indexOf(w) >= 0));
      const cods = cand.map(x => x.cod).filter((v, i, a) => a.indexOf(v) === i);
      if (cand.length && cods.length === 1 && cods[0]) ctas = cand.map(x => x.cta);
    }
    if (!ctas.length || f.getSize() > 2.5e6) return;
    const mod = f.getLastUpdated().getTime(), prev = previas[f.getId()];
    let partes;
    if (prev && Number(prev[5]) === mod && Number(prev[6]) > 0) partes = prev.slice(7, 7 + Number(prev[6]));
    else { const b = Utilities.base64Encode(f.getBlob().getBytes()); partes = []; for (let i = 0; i < b.length; i += 45000) partes.push(b.slice(i, i + 45000)); }
    filas.push([ctas.join(','), inf.tipo, inf.per, f.getName().replace(/\.pdf$/i, ''), f.getId(), mod, partes.length].concat(partes));
  });
  filas.sort((a, b) => a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0);
  const ancho = Math.max(8, ...filas.map(r => r.length));
  const datos = filas.map(r => r.concat(Array(ancho - r.length).fill('')));
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
  if (sh.getMaxColumns() < ancho) sh.insertColumnsAfter(sh.getMaxColumns(), ancho - sh.getMaxColumns());
  if (datos.length) sh.getRange(2, 1, datos.length, ancho).setValues(datos);
  return datos.length;
}
// "Informe Noviembre 2026 - X (cta 11054).pdf" -> { tipo: 'Mensual', per: '2026-11', ctas: ['11054'], nombre: 'X' }
function leerNombreInforme_(n) {
  const s = String(n).replace(/\.pdf$/i, '').trim();
  let m, tipo, per, resto;
  if ((m = s.match(/^Informe\s+(\S+)\s+(\d{4})\s*-\s*(.+)$/i)) && MESES_ES.indexOf(normal_(m[1])) >= 0) { tipo = 'Mensual'; per = m[2] + '-' + ('0' + (MESES_ES.indexOf(normal_(m[1])) + 1)).slice(-2); resto = m[3]; }
  else if ((m = s.match(/^Informe\s+([1-4])\s*(?:º|°|er|do|ro|to)?\s+trimestre\s+(\d{4})\s*-\s*(.+)$/i))) { tipo = 'Trimestral'; per = m[2] + '-T' + m[1]; resto = m[3]; }
  else if ((m = s.match(/^Informe\s+anual\s+(\d{4})\s*-\s*(.+)$/i))) { tipo = 'Anual'; per = m[1]; resto = m[2]; }
  else return null;
  const c = resto.match(/\(\s*ctas?\.?\s*([\d\s,y]+)\)/i);
  return { tipo, per, ctas: c ? c[1].split(/[^\d]+/).filter(Boolean) : [], nombre: resto.replace(/\([^)]*\)/g, '').trim() };
}
function normal_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
// Para correr a mano desde el editor: reindexa los informes ya mismo.
function indexarInformesAhora() { return indexarInformes_(SpreadsheetApp.getActive(), true); }

// TIR, duration modificada y vencimiento (Rava) de los bonos, ONs y letras en cartera, para la ficha. Se guarda 30 min.
function bonosPortal_(lines) {
  const c = CacheService.getScriptCache(), g = c.get('bonosPortal');
  let ref = g ? JSON.parse(g) : null;
  if (!ref) { ref = {}; const r = ravaBonos_(); Object.keys(r).forEach(k => { const b = r[k]; ref[k] = [isFinite(b.tir) ? r2_(b.tir) : null, isFinite(b.dm) ? r2_(b.dm) : null, b.vto || '']; });
    try { c.put('bonosPortal', JSON.stringify(ref), 1800); } catch (e) { /* demasiado grande */ } }
  const out = {};
  lines.filter(l => ['Bonos', 'ONs', 'Letras'].indexOf(l.clase) >= 0).forEach(l => {
    const t = l.ticker.toUpperCase(), b = ref[RAVA_USD[t]] || ref[l.moneda === 'USD' ? t + 'D' : t] || ref[t] || ref[t + 'D'];
    if (b) out[t] = { tir: b[0] != null && Math.abs(b[0]) < 80 ? b[0] : null, dm: b[1], vto: b[2] || null };
  });
  return out;
}

// Una vez por día (después del cierre, o si falta): el cierre diario del último año de cada especie en cartera (Rava,
// descarga de históricos) y el dólar MEP diario (ArgentinaDatos). Hoja oculta "Precios portal": Especie | Actualizado | JSON.
function actualizarSeriesPortal_(ss, lines) {
  const P = PropertiesService.getScriptProperties(), hoy = hoyK_(), hora = +Utilities.formatDate(new Date(), TZ, 'H');
  let sh = ss.getSheetByName(PORTAL_PRECIOS);
  if (sh && (P.getProperty('series_dia') === hoy || hora < 18)) return;
  if (!sh) { sh = hoja_(ss, PORTAL_PRECIOS, ['Especie', 'Actualizado', 'Cierres diarios (JSON)']); sh.hideSheet(); sh.getRange('A:A').setNumberFormat('@'); }
  P.setProperty('series_dia', hoy);
  const desde = hoyK_(-400), tickers = [];
  lines.filter(l => l.clase !== 'Futuros').forEach(l => { const t = l.ticker.toUpperCase(); if (tickers.indexOf(t) < 0 && /^[A-Z0-9]{1,12}$/.test(t)) tickers.push(t); });
  const filas = [];
  const resp = UrlFetchApp.fetchAll(tickers.map(t => ({ url: 'https://www.rava.com/perfil/descarga-historicos/' + t, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } })));
  tickers.forEach((t, i) => {
    try { if (resp[i].getResponseCode() !== 200) return; const s = serieRava_(resp[i].getContentText(), desde); if (s.length > 5) filas.push([t, new Date(), JSON.stringify(s)]); } catch (e) { /* especie sin historia */ }
  });
  try {
    const mep = fetchJson_('https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa').filter(x => x.fecha >= desde && x.venta > 0).map(x => [x.fecha, x.venta]);
    if (mep.length) filas.push(['_MEP', new Date(), JSON.stringify(mep)]);
  } catch (e) { console.warn('MEP histórico: ' + e.message); }
  if (!filas.length) return;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  sh.getRange(2, 1, filas.length, 3).setValues(filas.filter(f => f[2].length < 49000));
}
// CSV de Rava (especie,apertura,maximo,minimo,ultimo,fecha,...): [[fecha, cierre], ...] desde `desde`. El índice MERVAL trae
// una columna menos, así que el cierre es el campo anterior a la fecha.
function serieRava_(csv, desde) {
  const out = [];
  csv.replace(/^\uFEFF/, '').split(/\r?\n/).slice(1).forEach(l => {
    const c = l.split(','), i = c.findIndex(v => /^\d{4}-\d\d-\d\d$/.test(v));
    if (i < 1 || c[i] < desde) return;
    const v = parseFloat(c[i - 1]);
    if (v > 0) out.push([c[i], v]);
  });
  return out;
}

// Cronogramas futuros guardados por actualizarPagosBonos_ (propiedades flujo_TICKER: { m: moneda, f: [[fecha, renta, amort], ...] }).
function flujosFuturos_() {
  const props = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(props).filter(k => k.indexOf('flujo_') === 0).forEach(k => { try { out[k.slice(6)] = JSON.parse(props[k]); } catch (e) { /* propiedad dañada */ } });
  return out;
}

// Una fila por cuenta y por día de precios: la última pasada del día pisa a las anteriores, así queda el cierre.
// Guarda el total general (pesos y dólares), la variación de mercado del día y el MEP, para el gráfico de evolución del portal.
function guardarHistorial_(ss, dia, historia, mep) {
  if (!historia.length) return;
  let sh = ss.getSheetByName(PORTAL_HISTORIAL);
  if (!sh) { sh = hoja_(ss, PORTAL_HISTORIAL, ['Fecha', 'Cuenta', 'Total en pesos', 'Total en dólares', 'Variación del día (%)', 'Dólar MEP']); sh.hideSheet(); sh.getRange('A:B').setNumberFormat('@'); }
  const n = sh.getLastRow() - 1, previas = n > 0 ? sh.getRange(2, 1, n, 2).getValues() : [], fila = {};
  const f = v => v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v).trim();
  previas.forEach((r, i) => { if (f(r[0]) === dia) fila[String(r[1]).trim()] = i + 2; });
  const nuevas = [];
  historia.forEach(h => {
    const k = h[1], v = [dia, h[0], k.totalARS, k.totalUSD, k.varPct == null ? '' : k.varPct, mep];
    if (fila[h[0]]) sh.getRange(fila[h[0]], 1, 1, 6).setValues([v]); else nuevas.push(v);
  });
  if (nuevas.length) sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, 6).setValues(nuevas);
}

// Cierres mensuales de Nasini (historial/dietz_mensual.json, lo deja el robot con "nasini.py historial") en la hoja del
// historial: completan el gráfico de evolución hacia atrás, antes del primer cierre diario de cada cuenta. La columna de
// variación lleva la rentabilidad Dietz del mes, así el rendimiento del portal sigue sin contar depósitos ni retiros.
function cargarHistorialNasini_(ss, texto) {
  const d = JSON.parse(texto), cuentas = d.cuentas || {};
  const num = t => { const v = parseFloat(String(t || '').replace(/[%\s$]/g, '').replace(/\./g, '').replace(',', '.')); return isFinite(v) ? v : null; };
  const iso = t => { const m = String(t || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
  let mep = [];
  try { mep = fetchJson_('https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa').map(x => [String(x.fecha), +x.venta]).sort((a, b) => a[0] < b[0] ? -1 : 1); } catch (e) { console.warn('MEP histórico: ' + e.message); }
  const mepAl = f => { let v = null; for (let i = 0; i < mep.length && mep[i][0] <= f; i++) v = mep[i][1]; return v; };
  let sh = ss.getSheetByName(PORTAL_HISTORIAL);
  if (!sh) { sh = hoja_(ss, PORTAL_HISTORIAL, ['Fecha', 'Cuenta', 'Total en pesos', 'Total en dólares', 'Variación del día (%)', 'Dólar MEP']); sh.hideSheet(); sh.getRange('A:B').setNumberFormat('@'); }
  if (sh.getLastColumn() < 7) sh.getRange(1, 7).setValue('Origen').setFontWeight('bold');
  const fmt = v => v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v).trim();
  const n = sh.getLastRow() - 1, previas = n > 0 ? sh.getRange(2, 1, n, 7).getValues() : [];
  const quedan = previas.filter(r => !(String(r[6]) === 'Nasini' && cuentas[String(r[1]).trim()]));   // se reemplaza lo cargado antes
  const primerDiario = {};
  quedan.forEach(r => { const c = String(r[1]).trim(), f = fmt(r[0]); if (!primerDiario[c] || f < primerDiario[c]) primerDiario[c] = f; });
  const nuevas = [];
  Object.keys(cuentas).forEach(c => {
    const meses = ((cuentas[c] || {}).filas || []).filter(f => String(f[0]) === c).map(f => ({ ini: iso(f[2]), fin: iso(f[3]), vi: num(f[5]), vf: num(f[7]), pct: num(f[9]) }))
      .filter(m => m.ini && m.fin && (new Date(m.fin) - new Date(m.ini)) <= 32 * 86400000 && (m.vi || m.vf))
      .filter((m, i, l) => l.findIndex(x => x.fin === m.fin) === i).sort((a, b) => a.fin < b.fin ? -1 : 1);
    if (!meses.length) return;
    const puntos = [[meses[0].ini, meses[0].vi, '']].concat(meses.map(m => [m.fin, m.vf, m.vi > 0 && m.pct != null ? m.pct : '']));
    puntos.filter(p => p[1] > 0 && (!primerDiario[c] || p[0] < primerDiario[c])).forEach(p => {
      const dm = mepAl(p[0]);
      nuevas.push([p[0], c, p[1], dm ? p[1] / dm : '', p[2], dm || '', 'Nasini']);
    });
  });
  const filas = quedan.map(r => [fmt(r[0])].concat(r.slice(1))).concat(nuevas).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  if (n > 0) sh.getRange(2, 1, n, 7).clearContent();
  if (filas.length) sh.getRange(2, 1, filas.length, 7).setValues(filas);
  return nuevas.length;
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
