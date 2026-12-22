/**
 * Robot de Nasini en GitHub (para no depender de la Mac).
 *
 * Los días hábiles desde las 18:00 la planilla le pide a GitHub que corra el robot (.github/workflows/nasini.yml).
 * Cuando termina, baja el resultado, deja nasini_AAAAMMDD.json (y, a principio de mes, mensual/AAAA-MM/) en la carpeta
 * "Nasini automático" de Drive y lo borra de GitHub. Desde ahí la carga sigue igual que con la Mac (CargaNasini.gs).
 * La Mac queda de respaldo: corre más tarde y solo si el archivo del día no está.
 *
 * Todo esto lo llama el disparador de precios (cada 15 minutos). Si no está configurado el acceso, no hace nada.
 * Menú Carteras → "Conectar el robot de GitHub": pide un token de GitHub con permiso sobre Actions de este repositorio.
 */
const GH_REPO = 'Longo-Finance/Longo-Finance';
const GH_WORKFLOW = 'nasini.yml';
const GH_RAMA = 'main';
const GH_HORA = 18 * 60;          // minutos: desde qué hora se dispara el robot
const GH_INTENTOS = 2;            // corridas por día como máximo (la segunda, solo si la primera no dejó resultado)

function configurarRobotGitHub() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Robot de Nasini en GitHub',
    'Token de GitHub (empieza con github_pat_). Se guarda en la configuración privada del script; no queda en la planilla.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK || !r.getResponseText().trim()) return;
  const P = PropertiesService.getScriptProperties();
  P.setProperty('NASINI_GH_TOKEN', r.getResponseText().trim());
  // 1) La llave ve el repositorio.
  try { ghApi_('get', ''); } catch (e) {
    P.deleteProperty('NASINI_GH_TOKEN');
    return ui.alert('Robot de Nasini en GitHub', 'La llave no tiene acceso al repositorio ' + GH_REPO + ' (' + e.message + ').\n' +
      'Crear una llave nueva eligiendo en "Resource owner" la organización Longo-Finance (no el usuario), en "Repository access" ' +
      'el repositorio Longo-Finance y en permisos "Actions: Read and write". Si queda pendiente de aprobación, aprobarla en la ' +
      'configuración de la organización.', ui.ButtonSet.OK);
  }
  // 2) La llave tiene permiso sobre Actions y GitHub ya registró el robot.
  try {
    const w = ghApi_('get', '/actions/workflows/' + GH_WORKFLOW);
    ui.alert('Robot de Nasini en GitHub', 'Conexión correcta (' + w.name + ').\nDesde ahora, los días hábiles a las 18:00 la planilla ' +
      'corre el robot en GitHub y carga el resultado sola. Para probarlo ya: menú Carteras → "Correr el robot de Nasini ahora (GitHub)".', ui.ButtonSet.OK);
  } catch (e) {
    let actions = true;
    try { ghApi_('get', '/actions/workflows'); } catch (x) { actions = false; }
    if (!actions) {
      P.deleteProperty('NASINI_GH_TOKEN');
      return ui.alert('Robot de Nasini en GitHub', 'La llave ve el repositorio pero no tiene permiso sobre Actions (' + e.message + ').\n' +
        'Crear una llave nueva con el permiso "Actions: Read and write".', ui.ButtonSet.OK);
    }
    // La llave está bien: se guarda igual y el robot se usa apenas GitHub lo registre.
    ui.alert('Robot de Nasini en GitHub', 'La llave está bien y quedó guardada, pero GitHub todavía no registró el robot ' +
      '(".github/workflows/' + GH_WORKFLOW + '": ' + e.message + ').\nApenas aparezca "Robot de Nasini" en ' +
      'github.com/' + GH_REPO + '/actions, la planilla lo empieza a usar sola.', ui.ButtonSet.OK);
  }
}
function correrRobotGitHubAhora() {
  const ui = SpreadsheetApp.getUi();
  if (!ghToken_()) return ui.alert('Primero: menú Carteras → "Conectar el robot de GitHub".');
  try {
    dispararRobot_(hoyK_(), true);
    ui.alert('Robot de Nasini', 'Listo: GitHub ya está corriendo el robot (tarda unos 10 minutos). La planilla carga el resultado sola ' +
      'en los 15 minutos siguientes. Se puede seguir en github.com/' + GH_REPO + '/actions.', ui.ButtonSet.OK);
  } catch (e) { ui.alert('Robot de Nasini', 'No se pudo disparar: ' + e.message, ui.ButtonSet.OK); }
}

// La llama el disparador de precios, antes de cargarNasiniPendiente_().
function robotGitHub_() {
  if (!ghToken_()) return;
  try {
    const ss = SpreadsheetApp.getActive(), hoy = hoyK_();
    traerResultados_(ss);
    const P = PropertiesService.getScriptProperties();
    const min = +Utilities.formatDate(new Date(), TZ, 'H') * 60 + +Utilities.formatDate(new Date(), TZ, 'm');
    if (!diaHabil_() || min < GH_HORA || cierreHecho_(hoy)) return;
    const d = JSON.parse(P.getProperty('NASINI_GH_DIA') || '{}');
    if (d.fecha === hoy && (d.n >= GH_INTENTOS || d.pendiente)) return;
    dispararRobot_(hoy, false);
  } catch (e) {
    console.warn('Robot de GitHub: ' + e.message);
    if (/401|403|Bad credentials/i.test(e.message)) {
      try { alertaNasini_(SpreadsheetApp.getActive(), 'NASGHTOKEN-' + hoyK_(), 'Robot de Nasini en GitHub: el token no funciona',
        'GitHub rechazó el token (' + e.message + '). Puede estar vencido. Crear uno nuevo y cargarlo en el menú Carteras → ' +
        '"Conectar el robot de GitHub". Mientras tanto, la Mac sigue de respaldo.', ''); } catch (x) {}
    }
  }
}

// Ya está la posición de cierre de hoy: un archivo del día generado después de las 17 h (la Mac o una corrida anterior).
// Una corrida pedida durante la rueda (menú o a mano) deja el archivo del día, pero no reemplaza la de cierre.
function cierreHecho_(hoy) {
  const carpeta = carpetaNasini_(), x = carpeta && archivosNasini_(carpeta).find(f => f.fecha === hoy);
  if (!x) return false;
  try { const g = String(JSON.parse(x.file.getBlob().getDataAsString('UTF-8')).generado || ''); return !g || +g.slice(11, 13) >= 17; }
  catch (e) { return true; }
}

function dispararRobot_(hoy, manual) {
  const P = PropertiesService.getScriptProperties();
  const ultima = P.getProperty('NASINI_FECHA') || '';
  // Movimientos desde el día anterior al último archivo cargado (como la Mac); si nunca se cargó, los últimos 7 días.
  const desde = ultima ? Utilities.formatDate(new Date(new Date(ultima + 'T12:00:00-03:00').getTime() - 86400000), TZ, 'yyyy-MM-dd') : '';
  ghApi_('post', '/actions/workflows/' + GH_WORKFLOW + '/dispatches',
    { ref: GH_RAMA, inputs: { desde: desde, mensual: mesPendiente_(), periodo: periodoPendiente_(), historial: '' } });
  const d = JSON.parse(P.getProperty('NASINI_GH_DIA') || '{}');
  P.setProperty('NASINI_GH_DIA', JSON.stringify({ fecha: hoy, n: (d.fecha === hoy ? d.n : 0) + (manual ? 0 : 1), pendiente: true,
    desde: Date.now() }));
}

// Desde el 15 de enero, abril, julio y octubre (ya salió la inflación): el trimestre cerrado (y en enero, el año),
// si su carpeta en "Nasini automático/periodos" todavía no tiene los informes.
function periodoPendiente_() {
  const h = new Date(), mes = +Utilities.formatDate(h, TZ, 'M'), dia = +Utilities.formatDate(h, TZ, 'd'), anio = +Utilities.formatDate(h, TZ, 'yyyy');
  if ([1, 4, 7, 10].indexOf(mes) < 0 || dia < 15) return '';
  const pa = mes === 1 ? anio - 1 : anio, nombres = [pa + '-T' + (mes === 1 ? 4 : (mes - 1) / 3)].concat(mes === 1 ? [String(pa)] : []);
  const c = carpetaNasini_(), per = c && subcarpeta_(c, 'periodos', false);
  return nombres.filter(n => { const x = per && subcarpeta_(per, n, false); return !(x && x.searchFiles("title contains 'Informe ' and mimeType = 'application/pdf'").hasNext()); }).join(',');
}
// Menú: patrimonio de cada cuenta al cierre de cada mes, desde Nasini, para el gráfico de evolución del portal.
function historialNasiniGitHub() {
  const ui = SpreadsheetApp.getUi();
  if (!ghToken_()) return ui.alert('Primero: menú Carteras → "Conectar el robot de GitHub".');
  const r = ui.prompt('Evolución del patrimonio desde Nasini', 'Desde qué mes traer los cierres (AAAA-MM, por ejemplo 2025-01). ' +
    'El robot consulta la rentabilidad Dietz de cada cuenta mes a mes y la planilla completa el gráfico del portal hacia atrás.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const m = r.getResponseText().trim().match(/^(\d{4})-(\d\d)$/);
  if (!m || +m[2] < 1 || +m[2] > 12) return ui.alert('Formato: AAAA-MM, por ejemplo 2025-01.');
  try {
    ghApi_('post', '/actions/workflows/' + GH_WORKFLOW + '/dispatches', { ref: GH_RAMA, inputs: { desde: '', mensual: '', periodo: '', historial: m[0] + '-01' } });
    ui.alert('Evolución del patrimonio', 'Listo: el robot ya está corriendo. En unos 20 minutos la planilla trae los cierres y el gráfico del portal los muestra.', ui.ButtonSet.OK);
  } catch (e) { ui.alert('Evolución del patrimonio', 'No se pudo disparar: ' + e.message, ui.ButtonSet.OK); }
}
// Si ya hay un archivo bajado en Drive (historial/dietz_mensual.json), lo vuelve a cargar en el historial del portal.
function cargarHistorialNasiniAhora() {
  const c = carpetaNasini_(), h = c && subcarpeta_(c, 'historial', false), it = h && h.getFilesByName('dietz_mensual.json');
  if (!it || !it.hasNext()) return console.log('No está historial/dietz_mensual.json en la carpeta de Nasini.');
  console.log('Cierres mensuales cargados: ' + cargarHistorialNasini_(SpreadsheetApp.getActive(), it.next().getBlob().getDataAsString('UTF-8')));
}

// Menú: informes trimestrales o anuales de períodos ya cerrados (por ejemplo, trimestres anteriores), con el robot de GitHub.
function informesPeriodoGitHub() {
  const ui = SpreadsheetApp.getUi();
  if (!ghToken_()) return ui.alert('Primero: menú Carteras → "Conectar el robot de GitHub".');
  const r = ui.prompt('Informes trimestrales o anuales', 'Períodos separados por coma. Trimestre: 2026-T3 (julio a septiembre). Año: 2026.\n' +
    'El robot entra a Nasini, arma los PDF y la planilla los guarda en Drive y en el portal (unos 15 minutos por período).', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const lista = r.getResponseText().split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
  if (!lista.length || lista.some(x => !/^\d{4}(-T[1-4])?$/.test(x))) return ui.alert('Formato: 2026-T3 para un trimestre o 2026 para el año, separados por coma.');
  try {
    ghApi_('post', '/actions/workflows/' + GH_WORKFLOW + '/dispatches', { ref: GH_RAMA, inputs: { desde: '', mensual: '', periodo: lista.join(','), historial: '' } });
    ui.alert('Informes trimestrales o anuales', 'Listo: el robot ya está corriendo (' + lista.join(', ') + '). Los informes aparecen en la carpeta ' +
      '"Nasini automático/periodos" y en el portal de clientes cuando la planilla traiga el resultado.', ui.ButtonSet.OK);
  } catch (e) { ui.alert('Informes trimestrales o anuales', 'No se pudo disparar: ' + e.message, ui.ButtonSet.OK); }
}

// Mes anterior, los primeros 5 días del mes, si su carpeta mensual todavía no tiene datos.json.
function mesPendiente_() {
  if (+Utilities.formatDate(new Date(), TZ, 'd') > 5) return '';
  const hoy = new Date(), ant = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
  const mes = Utilities.formatDate(ant, TZ, 'yyyy-MM');
  const c = carpetaNasini_();
  if (!c) return mes;
  const m = subcarpeta_(c, 'mensual', false), x = m && subcarpeta_(m, mes, false);
  return x && x.getFilesByName('datos.json').hasNext() ? '' : mes;
}

// Corridas terminadas del robot que todavía no se procesaron: baja el resultado a Drive y lo borra de GitHub.
function traerResultados_(ss) {
  const P = PropertiesService.getScriptProperties();
  const hechas = JSON.parse(P.getProperty('NASINI_GH_HECHAS') || '[]');
  const desde = Utilities.formatDate(new Date(Date.now() - 3 * 86400000), 'UTC', 'yyyy-MM-dd');
  const runs = (ghApi_('get', '/actions/workflows/' + GH_WORKFLOW + '/runs?event=workflow_dispatch&per_page=20&created=%3E%3D' + desde)
    .workflow_runs || []).filter(r => !hechas.includes(r.id));
  const d = JSON.parse(P.getProperty('NASINI_GH_DIA') || '{}');
  const activas = runs.filter(r => r.status !== 'completed');
  if (d.pendiente && !activas.length && Date.now() - (d.desde || 0) > 60 * 60000) {   // no arrancó en una hora: se puede volver a pedir
    d.pendiente = false; P.setProperty('NASINI_GH_DIA', JSON.stringify(d));
  }
  runs.filter(r => r.status === 'completed').sort((a, b) => a.id - b.id).forEach(r => {
    let n = 0;
    try { n = guardarArtefactos_(r); } catch (e) { console.warn('Robot de GitHub, corrida ' + r.id + ': ' + e.message); return; }
    hechas.push(r.id);
    P.setProperty('NASINI_GH_HECHAS', JSON.stringify(hechas.slice(-30)));
    const dd = JSON.parse(P.getProperty('NASINI_GH_DIA') || '{}');
    dd.pendiente = false; P.setProperty('NASINI_GH_DIA', JSON.stringify(dd));
    if (!n || r.conclusion !== 'success') {
      alertaNasini_(ss, 'NASGH-' + r.id, 'Robot de Nasini en GitHub: ' + (n ? 'terminó con fallas' : 'no dejó resultado'),
        (n ? 'La corrida terminó con errores en alguna cuenta; lo que se pudo leer se carga igual y la carga avisa qué cuentas fallaron.'
           : 'La corrida no pudo leer Nasini (puede haber rechazado el ingreso desde el servidor o pedido un código). ' +
             (dd.n < GH_INTENTOS ? 'Se vuelve a intentar en 15 minutos. ' : '') + 'La Mac queda de respaldo.') +
        '\nDetalle: ' + r.html_url, '');
    }
  });
}

// Baja los artefactos de una corrida, los guarda en la carpeta de Nasini y los borra de GitHub. Devuelve cuántos archivos guardó.
function guardarArtefactos_(run) {
  const arts = ghApi_('get', '/actions/runs/' + run.id + '/artifacts').artifacts || [];
  let n = 0;
  arts.filter(a => !a.expired).forEach(a => {
    const r = UrlFetchApp.fetch(a.archive_download_url, { headers: ghHeaders_(), followRedirects: false, muteHttpExceptions: true });
    let zip;
    if (r.getResponseCode() === 302) zip = UrlFetchApp.fetch(r.getHeaders()['Location'] || r.getHeaders()['location']).getBlob();
    else if (r.getResponseCode() === 200) zip = r.getBlob();
    else throw new Error('No se pudo bajar el resultado: HTTP ' + r.getResponseCode());
    zip.setContentType('application/zip');
    n += guardarEnNasini_(Utilities.unzip(zip));
    ghApi_('delete', '/actions/artifacts/' + a.id);
  });
  return n;
}

// Guarda los archivos del resultado: nasini_AAAAMMDD.json en la carpeta, mensual/AAAA-MM/… y periodos/<2026-T3 | 2026>/…
// (datos, posiciones y los PDF de los informes trimestrales o anuales) en sus subcarpetas.
// Si ya hay un archivo con el mismo nombre, lo reemplaza (la carga detecta que cambió).
function guardarEnNasini_(blobs) {
  let carpeta = carpetaNasini_();
  if (!carpeta) {
    const eq = DriveApp.getFoldersByName('Longo Finance - Equipo');
    carpeta = (eq.hasNext() ? eq.next() : DriveApp.getRootFolder()).createFolder(NASINI_CARPETA);
    PropertiesService.getScriptProperties().setProperty('NASINI_CARPETA_ID', carpeta.getId());
  }
  let n = 0, informes = false;
  blobs.forEach(b => {
    const partes = String(b.getName()).replace(/\\/g, '/').split('/').filter(Boolean);
    const nombre = partes.pop();
    const periodo = partes[0] === 'periodos' && partes.length === 2 && /^\d{4}(-T[1-4])?$/.test(partes[1]);
    if (partes.length === 1 && partes[0] === 'historial' && nombre === 'dietz_mensual.json') {   // patrimonio mes a mes
      const texto = b.getDataAsString('UTF-8'), dest = subcarpeta_(carpeta, 'historial', true), ya = dest.getFilesByName(nombre);
      if (ya.hasNext()) ya.next().setContent(texto); else dest.createFile(nombre, texto, 'application/json');
      try { console.log('Historial de Nasini: ' + cargarHistorialNasini_(SpreadsheetApp.getActive(), texto) + ' cierres mensuales'); }
      catch (e) { console.warn('Historial de Nasini: ' + e.message); }
      n++;
      return;
    }
    if (!nombre || nombre.startsWith('.') || (/\.pdf$/i.test(nombre) && !(periodo && /^Informe /.test(nombre)))) return;
    const raiz = partes.length === 0 && /^nasini_\d{8}\.json$/.test(nombre);
    const mensual = partes[0] === 'mensual' && partes.length === 2 && /^\d{4}-\d\d$/.test(partes[1]);
    if (!raiz && !mensual && !periodo) return;
    let destino = carpeta;
    partes.forEach(p => { destino = subcarpeta_(destino, p, true); });
    if (/\.pdf$/i.test(nombre)) {   // informe armado: se reemplaza el anterior del mismo nombre
      const ya = destino.getFilesByName(nombre);
      while (ya.hasNext()) ya.next().setTrashed(true);
      destino.createFile(b.copyBlob().setName(nombre).setContentType('application/pdf'));
      n++; informes = true;
      return;
    }
    const ya = destino.getFilesByName(nombre), texto = b.getDataAsString('UTF-8');
    const tipo = /\.json$/.test(nombre) ? 'application/json' : 'text/plain';
    if (ya.hasNext()) ya.next().setContent(texto); else destino.createFile(nombre, texto, tipo);
    n++;
  });
  limpiarNasini_(carpeta);
  if (informes) try { indexarInformes_(SpreadsheetApp.getActive(), true); } catch (e) { console.warn('Informes del portal: ' + e.message); }
  return n;
}
// Lo que antes borraba la Mac: archivos diarios de más de 7 días y datos mensuales de más de 13 meses (van a la papelera).
function limpiarNasini_(carpeta) {
  const limite = hoyK_(-7), it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next(), m = f.getName().match(/^nasini_(\d{4})(\d\d)(\d\d)\.json$/);
    if (m && m[1] + '-' + m[2] + '-' + m[3] < limite) f.setTrashed(true);
  }
  const men = subcarpeta_(carpeta, 'mensual', false);
  if (!men) return;
  const h = new Date(), corte = Utilities.formatDate(new Date(h.getFullYear(), h.getMonth() - 13, 1), TZ, 'yyyy-MM'), it2 = men.getFolders();
  while (it2.hasNext()) { const d = it2.next(); if (/^\d{4}-\d\d$/.test(d.getName()) && d.getName() < corte) d.setTrashed(true); }
}
function subcarpeta_(padre, nombre, crear) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : (crear ? padre.createFolder(nombre) : null);
}

// ---------------------------------------------------------------- API de GitHub
function ghToken_() { return PropertiesService.getScriptProperties().getProperty('NASINI_GH_TOKEN') || ''; }
function ghHeaders_() {
  return { Authorization: 'Bearer ' + ghToken_(), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
}
function ghApi_(metodo, ruta, cuerpo) {
  const o = { method: metodo, headers: ghHeaders_(), muteHttpExceptions: true };
  if (cuerpo) { o.contentType = 'application/json'; o.payload = JSON.stringify(cuerpo); }
  const r = UrlFetchApp.fetch('https://api.github.com/repos/' + GH_REPO + (ruta || ''), o), c = r.getResponseCode();
  if (c >= 300) {
    let m = ''; try { m = JSON.parse(r.getContentText()).message; } catch (e) { m = r.getContentText().slice(0, 120); }
    throw new Error('GitHub ' + c + (m ? ': ' + m : ''));
  }
  return c === 204 || !r.getContentText() ? {} : JSON.parse(r.getContentText());
}
