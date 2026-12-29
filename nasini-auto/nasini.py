#!/usr/bin/env python3
"""Nasini automático (solo lectura) para la Mac de Santiago.

Comandos:
  clave     Guarda usuario y contraseña de Nasini en el Llavero de la Mac (una sola vez).
  probar    Abre Nasini a la vista, se loguea solo y se cierra: sirve para ver que anda.
  explorar  Abre Nasini a la vista, se loguea solo y graba lo que la página pide al servidor
            mientras vos hacés a mano un "Resumen de cuentas". Con esa grabación se arma
            la descarga diaria.
  diario    Lo que corre todos los días solo (sin ventana): baja los movimientos nuevos y la posición de cada
            cuenta y deja el archivo del día para la planilla en Drive ('Nasini automático/nasini_AAAAMMDD.json').
            Los primeros días del mes también corre 'mensual'. Al final borra lo que ya no hace falta.
  mensual   Datos del informe de un mes (--mes 2026-11): Dietz, movimientos y posiciones inicial y final.
  periodo   Datos del informe trimestral o anual (--periodo 2026-T4 o 2026): Dietz en pesos y en dólares del período
            (con el detalle mes a mes) y la posición final. Después arma los PDF con informes/periodo.py.
            Desde el 15 de enero, abril, julio y octubre (ya publicada la inflación) 'diario' lo corre solo una vez.

La contraseña nunca se escribe en un archivo: se lee del Llavero en cada corrida.
Nunca usa "Cargar Órden", "Órd. y Op.", "Enviar" ni nada que opere: solo lee.
"""
import argparse
import datetime as dt
import json
import re
import subprocess
import sys
from pathlib import Path

URL = "https://nasini.aunesa.com/Irmo/"
SERVICIO = "nasini-auto"
BASE = Path.home() / "Library" / "Application Support" / "nasini-auto"
PERFIL = BASE / "perfil"          # cookies del navegador propio del programa


# Archivos de trabajo (PDF y textos del día, capturas de error, estado): quedan en la Mac, en una carpeta que no se
# sube a Drive (Documentos sí se sube cuando está activa la copia de "Computadoras").
SALIDA = Path(__import__("os").environ.get("NASINI_SALIDA") or (BASE / "trabajo")).expanduser()
VIEJA_SALIDA = Path.home() / "Documents" / "Nasini"     # versiones anteriores guardaban acá
# En Drive van solo el archivo del día para la planilla y los datos del informe mensual, en una carpeta propia
# que se limpia sola. Puede estar en la raíz de "Mi unidad" o dentro de la carpeta del equipo.
CARPETA_DRIVE = "Nasini automático"
CARPETA_EQUIPO = "Longo Finance - Equipo"
DIAS_DRIVE = 7          # días que se conservan los archivos diarios en Drive
DIAS_TRABAJO = 30       # días que se conservan en la Mac los PDF y textos diarios y las capturas de error
MESES_MENSUAL = 13      # meses que se conservan los datos del informe mensual


def carpeta_drive():
    """Carpeta 'Nasini automático' de Google Drive para escritorio (None si Drive no está en la Mac).

    Usa la que ya exista: dentro de 'Longo Finance - Equipo', en la raíz de 'Mi unidad' o dentro de cualquier otra
    carpeta de la raíz (así se la puede mover en Drive sin tocar nada). Si no existe, la crea dentro de la carpeta del
    equipo, o en la raíz si esa carpeta no está. La planilla la sigue por su identificador, no por su ubicación."""
    import os
    if os.environ.get("NASINI_DRIVE"):
        return Path(os.environ["NASINI_DRIVE"]).expanduser()
    nube = Path.home() / "Library" / "CloudStorage"
    for d in sorted(nube.glob("GoogleDrive-*")) if nube.exists() else []:
        for nombre in ("Mi unidad", "My Drive"):
            unidad = d / nombre
            if not unidad.is_dir():
                continue
            equipo = unidad / CARPETA_EQUIPO
            for candidata in [equipo / CARPETA_DRIVE, unidad / CARPETA_DRIVE] + sorted(unidad.glob("*/" + CARPETA_DRIVE)):
                if candidata.is_dir():
                    return candidata
            return (equipo if equipo.is_dir() else unidad) / CARPETA_DRIVE
    return None


def carpeta_periodo(nombre):
    """Datos y PDF del informe trimestral o anual: 'Nasini automático/periodos/<2026-T4 | 2026>'."""
    drive = carpeta_drive()
    return ((drive / "periodos") if drive else (SALIDA / "periodos")) / nombre


def rango_periodo(nombre):
    """'2026-T4' -> (1/10/2026, 1/1/2027); '2026' -> (1/1/2026, 1/1/2027). El fin es el día siguiente al cierre,
    como en el mensual (Nasini toma la posición del inicio de ese día)."""
    m = re.fullmatch(r"(\d{4})(?:-T([1-4]))?", nombre)
    if not m:
        raise ValueError("Período inválido: use AAAA-Tn (trimestre) o AAAA (año)")
    a = int(m.group(1))
    if not m.group(2):
        return dt.date(a, 1, 1), dt.date(a + 1, 1, 1)
    t = int(m.group(2))
    ini = dt.date(a, 3 * t - 2, 1)
    return ini, (dt.date(a + 1, 1, 1) if t == 4 else dt.date(a, 3 * t + 1, 1))


def periodos_vencidos(hoy=None):
    """Trimestre (y año, en enero) que terminaron el mes pasado, si hoy es uno de los primeros días del trimestre."""
    hoy = hoy or dt.date.today()
    if hoy.month not in (1, 4, 7, 10):
        return []
    previo = hoy.replace(day=1) - dt.timedelta(days=1)
    out = [f"{previo.year}-T{(previo.month - 1) // 3 + 1}"]
    if hoy.month == 1:
        out.append(str(previo.year))
    return out


def carpeta_mensual(mes=None):
    """Datos del informe mensual: en Drive ('Nasini automático/mensual'), para que el informe se arme desde ahí."""
    drive = carpeta_drive()
    base = (drive / "mensual") if drive else (SALIDA / "mensual")
    return base / mes if mes else base
CUENTAS = ["11200", "11710", "11750", "11287", "11587", "11054"]  # sacar o agregar acá

# Palabras que nunca se clickean (para no operar ni mandar nada).
PROHIBIDO = re.compile(r"cargar\s*[óo]rden|[óo]rd\.\s*y\s*op|enviar|confirmar", re.I)


def avisar(texto):
    """Notificación de macOS (aparece arriba a la derecha y en el celular si está vinculado). En otro sistema
    (el servidor de GitHub), solo la escribe en el registro."""
    print(texto)
    if sys.platform != "darwin":
        return
    try:
        subprocess.run(["osascript", "-e",
                        f'display notification "{texto}" with title "Nasini automático"'],
                       check=False, timeout=10)
    except Exception:
        pass


def leer_clave():
    """Devuelve (usuario, contraseña): de NASINI_USUARIO y NASINI_CLAVE si están (servidor de GitHub, desde sus
    secretos) o, en la Mac, del Llavero."""
    import os
    if os.environ.get("NASINI_USUARIO") and os.environ.get("NASINI_CLAVE"):
        return limpiar(os.environ["NASINI_USUARIO"]), os.environ["NASINI_CLAVE"]
    r = subprocess.run(["security", "find-generic-password", "-s", SERVICIO],
                       capture_output=True, text=True)
    if r.returncode != 0:
        avisar("Falta la clave de Nasini en el Llavero: corré 'nasini.py clave'.")
        sys.exit(3)
    m = re.search(r'"acct"<blob>=(?:0x([0-9A-Fa-f]+))?\s*"?([^"\n]*)', r.stdout)
    usuario = bytes.fromhex(m.group(1)).decode("utf-8", "ignore") if (m and m.group(1)) else (m.group(2) if m else "")
    usuario = limpiar(usuario)
    if not usuario:
        avisar("El usuario guardado de Nasini está vacío: corré 'nasini.py clave' de nuevo.")
        sys.exit(3)
    pw = subprocess.run(["security", "find-generic-password", "-s", SERVICIO, "-w"],
                        capture_output=True, text=True).stdout.rstrip("\n")
    return usuario, pw


def limpiar(texto):
    """Saca flechas, espacios y caracteres invisibles que se cuelan al tipear."""
    texto = re.sub(r"\x1b\[[0-9;]*[A-Za-z]|\^\[\[[A-D]", "", texto)
    return re.sub(r"[\x00-\x1f\x7f\s]", "", texto)


def guardar_clave():
    usuario = limpiar(input("Usuario de Nasini (sin espacios, y Enter): "))
    while not usuario:
        usuario = limpiar(input("Usuario de Nasini: "))
    # Borrar lo guardado antes (por si quedó un usuario mal escrito).
    while subprocess.run(["security", "delete-generic-password", "-s", SERVICIO],
                         capture_output=True).returncode == 0:
        pass
    print(f"Usuario: {usuario}")
    print("Ahora escribí la contraseña (no se ve mientras escribís) y repetila:")
    subprocess.run(["security", "add-generic-password", "-U", "-s", SERVICIO,
                    "-a", usuario, "-w"], check=True)  # -w al final: la pide sin que quede en el historial
    print("Listo: quedó guardada en el Llavero como 'nasini-auto'.")


def abrir(pw_ctx, visible):
    PERFIL.mkdir(parents=True, exist_ok=True)
    ctx = pw_ctx.chromium.launch_persistent_context(
        str(PERFIL), headless=not visible, accept_downloads=True,
        viewport={"width": 1440, "height": 900}, locale="es-AR")
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    return ctx, page


def loguear(page):
    """Entra a Nasini. Si la sesión sigue abierta no hace nada. Devuelve True si quedó adentro."""
    page.goto(URL, wait_until="domcontentloaded", timeout=60000)
    clave_campo = page.locator("input[type=password]:visible")
    try:
        clave_campo.first.wait_for(timeout=8000)
    except Exception:
        return True  # no apareció el login: la sesión seguía abierta
    usuario, pw = leer_clave()
    page.locator("input:visible:not([type=password]):not([type=hidden])"
                 ":not([type=checkbox]):not([type=submit]):not([type=button])").first.fill(usuario)
    clave_campo.first.fill(pw)
    clave_campo.first.press("Enter")
    try:
        page.locator("input[type=password]:visible").first.wait_for(state="detached", timeout=30000)
    except Exception:
        pass
    page.wait_for_timeout(3000)
    texto = page.inner_text("body")[:3000].lower()
    n_claves = page.locator("input[type=password]:visible").count()
    if n_claves:
        # Qué dice la pantalla (sin datos de acceso: el texto de la página no incluye lo tipeado en los campos).
        lineas = [l.strip() for l in page.inner_text("body").splitlines() if l.strip()]
        motivo = [l for l in lineas if re.search(r"contrase|clave|usuario|bloque|vencid|expir|incorrect|inv[aá]lid|intento|error", l, re.I)]
        print("Pantalla de Nasini después del login:", " | ".join((motivo or lineas)[:6])[:400])
        if n_claves >= 2 or re.search(r"vencid|expir|cambi[aá]r? (la |su )?contrase|nueva contrase", texto):
            avisar("Nasini pide cambiar la contraseña: entrá vos a la web, cambiala y cargá la nueva en GitHub (secreto NASINI_CLAVE) y en la Mac.")
        else:
            avisar("Nasini no aceptó el login (¿cambió la contraseña?). No reintento para no bloquear la cuenta.")
        return False
    if re.search(r"c[óo]digo|token|verificaci[óo]n", texto) and page.locator("input:visible").count() <= 3:
        avisar("Nasini pide un código de verificación: hace falta que entres vos esta vez.")
        return False
    return True


def explorar(page, ctx, pw):
    SALIDA.mkdir(parents=True, exist_ok=True)
    archivo = SALIDA / f"explorar-{dt.datetime.now():%Y%m%d-%H%M}.jsonl"
    f = archivo.open("w", encoding="utf-8")

    def tapar(s):
        return s.replace(pw, "***") if (s and pw) else s

    def al_responder(resp):
        req = resp.request
        if req.resource_type not in ("xhr", "fetch", "document"):
            return
        try:
            ctype = resp.headers.get("content-type", "")
            cuerpo = resp.text() if re.search(r"json|xml|text|html", ctype) else ""
        except Exception:
            ctype, cuerpo = "", ""
        f.write(json.dumps({
            "hora": dt.datetime.now().isoformat(timespec="seconds"),
            "metodo": req.method, "url": req.url, "estado": resp.status, "tipo": ctype,
            "envio": tapar(req.post_data), "respuesta": tapar(cuerpo)[:300000],
        }, ensure_ascii=False) + "\n")
        f.flush()

    def al_descargar(d):
        destino = SALIDA / d.suggested_filename
        d.save_as(str(destino))
        print("Descargado:", destino)

    ctx.on("response", al_responder)
    page.on("download", al_descargar)
    print("\nYa estás adentro. En la ventana hacé a mano, para UNA cuenta:\n"
          "  Menú rápido → 'Resumen de cuentas (AN/AP)' → Movimientos detallado → Ver resumen.\n"
          "  (Si podés, también 'Rentabilidad de cartera (Dietz Modified)' y 'Consulta de posición valuada'.)\n"
          "Cuando termines, cerrá la ventana del navegador.\n")
    ctx.wait_for_event("close", timeout=0)
    f.close()
    print("Grabación guardada en:", archivo)


# ---------------------------------------------------------------- manejo de pantallas de Nasini (Vaadin)
BASE_URL = "https://nasini.aunesa.com/Irmo/"


def fecha(d):
    return d.strftime("%d/%m/%Y")


def visible(loc):
    try:
        return loc.count() > 0 and loc.first.is_visible()
    except Exception:
        return False


def menu_rapido(page):
    """Caja de 'Menú rápido' (se escribe el nombre de la consulta y se elige la sugerencia)."""
    for sel in ['input[placeholder*="men" i]', 'input[placeholder*="buscar" i]',
                'xpath=//*[contains(normalize-space(text()),"Menú rápido")]/following::input[1]',
                'xpath=//*[contains(normalize-space(text()),"Menu rapido")]/following::input[1]']:
        loc = page.locator(sel)
        if visible(loc):
            return loc.first
    raise RuntimeError("No encontré el 'Menú rápido'")


def _esperar_pantalla(page):
    page.locator(".v-caption", has_text="Filtros").first.wait_for(timeout=30000)
    page.wait_for_timeout(1500)


def _por_menu_rapido(page, nombre):
    caja = menu_rapido(page)
    caja.click()
    caja.fill("")
    caja.type(nombre.split(" (")[0], delay=50)
    op = page.get_by_text(f"{nombre} ::", exact=False).first
    op.wait_for(timeout=15000)
    op.click()


def _item_submenu(page, texto):
    return page.locator(".v-menubar-popup .v-menubar-menuitem", has_text=texto).first


def _por_recientes(page, nombre):
    """Menú del reloj (pantallas usadas hace poco)."""
    reloj = page.locator('.v-menubar-menuitem:has(img[src*="clock"])').first
    reloj.click()
    item = _item_submenu(page, f"{nombre} ::")
    item.wait_for(timeout=8000)
    item.click()


def _por_menu_principal(page, nombre):
    """Gestión bursátil → Consultas → pantalla."""
    page.locator(".v-menubar-menuitem", has_text="Gestión bursátil").first.click()
    consultas = _item_submenu(page, "Consultas")
    consultas.wait_for(timeout=8000)
    consultas.hover()
    consultas.click()
    item = page.locator(".v-menubar-popup .v-menubar-menuitem").filter(
        has_text=re.compile("^\\s*" + re.escape(nombre))).first
    item.wait_for(timeout=8000)
    item.click()


def ir_a(page, nombre):
    """Abre una consulta (p. ej. 'Resumen de cuentas (AN/AP)') probando los tres caminos de Nasini."""
    errores = []
    for camino in (_por_menu_rapido, _por_recientes, _por_menu_principal):
        try:
            camino(page, nombre)
            _esperar_pantalla(page)
            return
        except Exception as e:
            errores.append(f"{camino.__name__}: {str(e).splitlines()[0][:80]}")
            page.keyboard.press("Escape")
            page.wait_for_timeout(500)
    raise RuntimeError(f"No pude abrir '{nombre}' ({' | '.join(errores)})")


def campo(page, caption, espera=15):
    """input del campo cuyo rótulo es 'caption'. En Nasini cada rótulo (.v-caption) dice
    en su atributo 'for' el id de su campo; si no, se busca el input dentro del mismo bloque."""
    exacto = re.compile(r"^\s*" + re.escape(caption) + r"\s*\*?\s*$")
    limite = dt.datetime.now() + dt.timedelta(seconds=espera)
    while True:
        rotulos = page.locator(".v-caption >> visible=true").filter(
            has=page.locator(".v-captiontext", has_text=exacto))
        for i in range(rotulos.count()):
            r = rotulos.nth(i)
            fid = r.get_attribute("for")
            loc = page.locator(f'[id="{fid}"]') if fid else r.locator(
                "xpath=ancestor::*[contains(@class,'slot') or contains(@class,'v-formlayout-row')][1]"
                "//input[not(@type='hidden')]")
            if loc.count() and loc.first.is_visible() and loc.first.is_enabled():
                return loc.first
        if dt.datetime.now() > limite:
            raise RuntimeError(f"No encontré (o está deshabilitado) el campo '{caption}'")
        page.wait_for_timeout(500)


def elegir(page, caption, texto, buscar=None, exacto=False):
    """Combo de Vaadin: escribe y clickea la sugerencia que contiene 'buscar' (o 'texto')."""
    inp = campo(page, caption)
    inp.click()
    inp.press("ControlOrMeta+a")
    inp.press("Backspace")
    inp.type(texto, delay=60)
    patron = re.compile(r"^\s*" + re.escape(buscar or texto) + r"\s*$") if exacto else (buscar or texto)
    sug = page.locator(".v-filterselect-suggestpopup td >> visible=true").filter(has_text=patron).first
    sug.wait_for(timeout=15000)
    sug.click()
    page.wait_for_timeout(800)


def poner_fecha(page, caption, d):
    inp = campo(page, caption)
    inp.click()
    inp.press("ControlOrMeta+a")
    inp.press("Backspace")
    inp.type(fecha(d) if d else "", delay=30)
    inp.press("Tab")
    page.wait_for_timeout(500)


def tildar(page, texto, valor):
    caja = page.locator(f'xpath=//label[starts-with(normalize-space(.),"{texto}")]/../input[@type="checkbox"]')
    if caja.count():
        caja = caja.filter(visible=True) if hasattr(caja, "filter") else caja
    if caja.count() and caja.first.is_visible():
        if caja.first.is_checked() != valor:
            caja.first.click()
            page.wait_for_timeout(500)
        return
    caja = page.locator(f'xpath=//label[starts-with(normalize-space(.),"{texto}")]/preceding-sibling::input[@type="checkbox"]'
                        f' | //label[starts-with(normalize-space(.),"{texto}")]/../input[@type="checkbox"]')
    if not visible(caja) and caja.count() == 0:
        raise RuntimeError(f"No encontré la casilla '{texto}'")
    if caja.first.is_checked() != valor:
        page.locator(f'xpath=//label[starts-with(normalize-space(.),"{texto}")]').first.click()
        page.wait_for_timeout(500)


def boton(page, texto):
    if PROHIBIDO.search(texto):
        raise RuntimeError(f"Botón prohibido: {texto}")
    page.locator(".v-button >> visible=true", has_text=texto).first.click()


def error_en_pantalla(page):
    n = page.locator(".v-Notification")
    return n.first.inner_text() if visible(n) else ""


def leer_tabla(page, espera=180, primera_col=None):
    """Lee la grilla de resultados (con scroll, porque Nasini carga filas de a poco)."""
    limite = dt.datetime.now() + dt.timedelta(seconds=espera)
    cuerpo = page.locator(".v-table-body >> visible=true").last
    while dt.datetime.now() < limite:
        err = error_en_pantalla(page)
        if "error" in err.lower():
            raise RuntimeError(err.strip())
        primeras = cuerpo.evaluate("el => Array.from(el.querySelectorAll('tr')).map("
                                   "tr => (tr.querySelector('td') || {innerText: ''}).innerText.trim())")
        if primeras and (primera_col is None or primera_col in primeras):
            break
        page.wait_for_timeout(2000)
    encabezado = page.locator(".v-table-header >> visible=true").last.locator(".v-table-caption-container").all_inner_texts()
    filas, vistas, quietas = [], set(), 0
    while quietas < 3 and dt.datetime.now() < limite:
        nuevas = cuerpo.evaluate("el => Array.from(el.querySelectorAll('tr')).map("
                                 "tr => Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim()))")
        antes = len(filas)
        for f in nuevas:
            if primera_col is not None and (not f or f[0] != primera_col):
                continue
            k = "|".join(f)
            if k not in vistas:
                vistas.add(k)
                filas.append(f)
        quietas = quietas + 1 if len(filas) == antes else 0
        cuerpo.evaluate("el => el.scrollTop += 600")
        page.wait_for_timeout(1500)
    return {"columnas": [c.strip() for c in encabezado], "filas": filas}


def guardar_diagnostico(page, nombre):
    d = SALIDA / "errores"
    d.mkdir(parents=True, exist_ok=True)
    marca = f"{dt.datetime.now():%Y%m%d-%H%M%S}-{nombre}"
    try:
        page.screenshot(path=str(d / f"{marca}.png"), full_page=True)
        (d / f"{marca}.html").write_text(page.content(), encoding="utf-8")
    except Exception:
        pass


# ---------------------------------------------------------------- consultas
def bajar_resumen(page, cuenta, tipo, hasta, carpeta, nombre, desde=None, cotiz=None):
    """Resumen de cuentas → tipo → Ver resumen. Guarda el PDF y su texto; devuelve (pdf, texto)."""
    urls = []

    def mirar(resp):
        if "/UIDL/" in resp.url or "/PUSH" in resp.url:
            try:
                urls.extend(re.findall(r'app://(APP/connector/[^"]+?\.pdf)', resp.text().replace("\\/", "/")))
            except Exception:
                pass

    page.on("response", mirar)
    try:
        elegir(page, "Cuenta", cuenta, f"[{cuenta}]")
        elegir(page, "Tipo de resumen", tipo, tipo, exacto=True)
        poner_fecha(page, "Concertación hasta", hasta)
        if desde:
            poner_fecha(page, "Detalle de movimientos desde", desde)
        if cotiz:
            poner_fecha(page, "Usar otra fecha de cotizaciones", cotiz)
        urls.clear()
        boton(page, "Ver resumen")
        limite = dt.datetime.now() + dt.timedelta(seconds=180)
        while not urls and dt.datetime.now() < limite:
            err = error_en_pantalla(page)
            if "error" in err.lower():
                raise RuntimeError(err.strip())
            page.wait_for_timeout(1500)
        if not urls:
            raise RuntimeError("Nasini no generó el PDF del resumen")
        pdf = page.request.get(BASE_URL + urls[-1]).body()
    finally:
        page.remove_listener("response", mirar)
    carpeta.mkdir(parents=True, exist_ok=True)
    destino = carpeta / nombre
    destino.write_bytes(pdf)
    texto = ""
    try:
        from pypdf import PdfReader
        texto = "\n".join(pg.extract_text() or "" for pg in PdfReader(str(destino)).pages)
        destino.with_suffix(".txt").write_text(texto, encoding="utf-8")
    except Exception as e:
        print("No pude leer el texto del PDF:", e)
    return destino, texto


def resumen_movimientos(page, cuenta, desde, hasta, carpeta):
    return bajar_resumen(page, cuenta, "Movimientos detallado", hasta, carpeta,
                         f"movimientos_{cuenta}_{desde:%Y%m%d}-{hasta:%Y%m%d}.pdf", desde=desde)


def resumen_posiciones(page, cuenta, al, carpeta):
    """Tenencias valuadas a una fecha (con cotizaciones de esa fecha)."""
    return bajar_resumen(page, cuenta, "Posiciones", al, carpeta,
                         f"posiciones_{cuenta}_{al:%Y%m%d}.pdf", cotiz=al)[0].name


def dietz(page, cuenta, desde, hasta, moneda="ARS"):
    elegir(page, "Cuenta", cuenta, f"[{cuenta}]")
    poner_fecha(page, "Fecha desde", desde)
    poner_fecha(page, "Hasta", hasta)
    elegir(page, "Moneda de análisis", moneda, moneda)
    tildar(page, "Actualizar cotizaciones", False)   # tildado dispara la 'regeneración de caché'
    for intento in range(4):
        boton(page, "Consultar")
        try:
            return leer_tabla(page, primera_col=cuenta)
        except RuntimeError as e:
            if "caché" not in str(e) or intento == 3:
                raise
            print("Nasini está regenerando la caché; espero 3 minutos…")
            page.wait_for_timeout(180000)


def posicion(page, cuenta, al):
    """Consulta de posición valuada a una fecha (nivel especie x cuenta). Experimental."""
    elegir(page, "Cuenta", cuenta, f"[{cuenta}]")
    for cap in ("Fecha hasta", "Hasta", "Fecha"):
        try:
            poner_fecha(page, cap, al)
            break
        except RuntimeError:
            continue
    try:
        tildar(page, "Actualizar cotizaciones", False)
    except RuntimeError:
        pass
    boton(page, "Consultar")
    return leer_tabla(page, espera=600)


# ---------------------------------------------------------------- lectura de movimientos
IMPORTE = r"(-?[\d.]+,\d+)\s+([AD])"
ENCABEZADO = re.compile(r"^(C\.U\.I\.T\.|I\.V\.A\.|ING\. BRUTOS|NASINI SA|Rosario,|Tel:|E-mail:|Web:|Resumen de cuenta$|"
                        r"Resumen de Movimientos detallado|Resumen emitido|Fecha:$|Dinero$|Detalle\s*Liquidaci|"
                        r"Concertaci[óo]n$)")
INICIO = re.compile(r"^(?:(\d\d/\d\d/\d{4})\s+(\d\d/\d\d/\d{4})\s+)?([A-Z][A-Za-z]{0,3})\s+(\d{7,})\s+(.*)$")


def a_numero(t, signo="A"):
    v = float(t.replace(".", "").replace(",", "."))
    return v if signo == "A" else -v


def clasificar(desc):
    d = desc.lower()
    for clave, tipo in (("caución tomadora", "Caución tomadora"), ("caución colocadora", "Caución colocadora"),
                        ("compra", "Compra"), ("venta", "Venta"), ("dividend", "Dividendo"), ("renta", "Renta"),
                        ("interest", "Renta"), ("caja de valores - especie", "Renta / amortización"),
                        ("extracci", "Retiro"), ("dep[óo]sito", "Aporte"), ("ingreso", "Aporte"),
                        ("recupero gastos", "Gastos"), ("ret gcias", "Retención"),
                        ("amortiz", "Amortización"), ("diferencias diarias", "Futuros (dif. diarias)"),
                        ("futuro", "Futuros"), ("liquidación de divisas", "Divisas"), ("márgenes", "Márgenes MtR"),
                        ("garant", "Garantías"), ("retenci", "Retención"), ("transfer", "Transferencia"),
                        ("cheque", "Cheque"), ("echeq", "Cheque"), ("bonificaci", "Bonificación")):
        if re.search(clave, d):
            tipo_final = tipo
            if tipo.startswith("Caución"):
                tipo_final += " (apertura)" if "apertura" in d else " (cierre)" if "cierre" in d else ""
            return tipo_final
    return "Otro"


def separar_movimientos(texto):
    """Lee el 'Resumen de Movimientos detallado' de Nasini y devuelve un movimiento por comprobante."""
    movs, actual = [], None
    sub, moneda, fc, fl = "", "", "", ""

    def cerrar():
        if actual:
            movs.append(actual)

    for linea in texto.splitlines():
        linea = " ".join(linea.split())
        if not linea or ENCABEZADO.match(linea):
            continue
        m = re.match(r"^(.*?)\s*-\s*Subcuenta\s+(\S+)\s*\(([^)]*)\)\s*([A-Z]+)$", linea)
        if m:
            cerrar(); actual = None
            sub, moneda, fc, fl = f"{m.group(2)} {m.group(1)}", m.group(4), "", ""
            continue
        m = INICIO.match(linea)
        m2 = re.match(r"^\(#(\d+)\)\s+(.*)$", linea)
        if m or m2 or linea.startswith("Liquidación de cancelación"):
            cerrar()
            if m:
                if m.group(1):
                    fl, fc = m.group(1), m.group(2)   # Nasini muestra liquidación y luego concertación
                comp, desc = f"{m.group(3)} {m.group(4)}", m.group(5)
            elif m2:
                comp, desc = f"#{m2.group(1)}", m2.group(2)
            else:
                comp, desc = "", linea
            actual = {"Subcuenta": sub, "Moneda": moneda, "Fecha conc.": fc, "Fecha liq.": fl,
                      "Comprobante": comp, "desc": [], "Bruto": None, "Gastos": 0.0, "Neto": None}
            linea = desc
        if actual is None:
            continue
        n = re.search(r"\bNeto\s+" + IMPORTE + r"$", linea)
        if n:
            actual["Neto"] = a_numero(n.group(1), n.group(2))
            linea = linea[:n.start()].strip()
            if linea:
                actual["desc"].append(linea)
            continue
        b = re.match(r"^Total Bruto\s+" + IMPORTE + r"$", linea)
        if b:
            actual["Bruto"] = a_numero(b.group(1), b.group(2))
            continue
        g = re.match(r"^(.*?)\s+" + IMPORTE + r"$", linea)
        if g:
            if re.search(r"arancel|cargo|derecho|gasto|iva|retenci|comisi|impuesto|sellado", g.group(1), re.I):
                actual["Gastos"] += a_numero(g.group(2), g.group(3))
            continue          # renglones de liquidación ('F', 'D', 'Rl'...): no suman
        actual["desc"].append(linea)
    cerrar()

    # Fechas faltantes: tomar las del mismo comprobante en otra subcuenta.
    fechas = {m["Comprobante"]: (m["Fecha conc."], m["Fecha liq."]) for m in movs if m["Fecha conc."]}
    salida = []
    for m in movs:
        desc = " ".join(m.pop("desc")).strip()
        if not m["Fecha conc."] and m["Comprobante"] in fechas:
            m["Fecha conc."], m["Fecha liq."] = fechas[m["Comprobante"]]
        if not m["Fecha conc."]:
            f = re.search(r"\d\d/\d\d/\d{4}", desc)      # p. ej. 'Diferencias diarias - [WTI] - 02/11/2026'
            if f:
                m["Fecha conc."] = f.group(0)
            else:
                f = re.search(r"TR (20\d\d)(\d\d)(\d\d)", desc)   # 'Extracción - TR 20261125140506'
                if f:
                    m["Fecha conc."] = f"{f.group(3)}/{f.group(2)}/{f.group(1)}"
        if m["Neto"] == 0:
            m["Neto"] = 0.0
        esp = re.search(r"\[([A-Z0-9.]+)\]", desc) or re.search(r"\bs/\s*([A-Z0-9.]{2,10})\b", desc)
        cp = re.search(r"([\d.]+(?:,\d+)?)@([\d.]+(?:,\d+)?%?)", desc)
        m.update({
            "Tipo": clasificar(desc), "Especie": esp.group(1) if esp else "",
            "Cantidad": a_numero(cp.group(1)) if cp else None,
            "Precio / tasa": (cp.group(2) if cp.group(2).endswith("%") else a_numero(cp.group(2))) if cp else None,
            "Gastos": round(m["Gastos"], 2) or None, "Descripción": desc,
        })
        salida.append(m)
    return salida


# ---------------------------------------------------------------- corridas
def leer_estado():
    f = SALIDA / "estado.json"
    if not f.exists() and (VIEJA_SALIDA / "estado.json").exists():   # mudanza desde Documentos/Nasini
        SALIDA.mkdir(parents=True, exist_ok=True)
        f.write_bytes((VIEJA_SALIDA / "estado.json").read_bytes())
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def guardar_estado(e):
    SALIDA.mkdir(parents=True, exist_ok=True)
    (SALIDA / "estado.json").write_text(json.dumps(e, ensure_ascii=False, indent=2), encoding="utf-8")


def diario(page, desde_forzado=None):
    """Baja los movimientos nuevos de cada cuenta (con 1 día de solapamiento) y la posición del día, y deja en Drive
    el archivo que lee la planilla."""
    import carga
    hoy = dt.date.today()
    estado = leer_estado()
    ultimos = estado.setdefault("ultimo_dia", {})
    fallas, movs, textos_pos = [], {}, {}
    trabajo = SALIDA / "diario" / f"{hoy:%Y-%m-%d}"
    ir_a(page, "Resumen de cuentas (AN/AP)")
    for c in CUENTAS:
        desde = desde_forzado or (dt.date.fromisoformat(ultimos[c]) - dt.timedelta(days=1)
                                  if c in ultimos else hoy - dt.timedelta(days=7))
        try:
            _, texto = resumen_movimientos(page, c, desde, hoy, trabajo)
            movs[c] = separar_movimientos(texto)
        except Exception as e:
            guardar_diagnostico(page, f"mov-{c}")
            fallas.append(f"movimientos {c} ({str(e)[:60]})")
    # Posición del día: después del cierre (17 h) con los precios de hoy; antes, con el último cierre.
    cotiz = hoy if dt.datetime.now().hour >= 17 and hoy.weekday() < 5 else hoy - dt.timedelta(days=1)
    while cotiz.weekday() >= 5:
        cotiz -= dt.timedelta(days=1)
    for c in CUENTAS:
        try:
            _, texto = bajar_resumen(page, c, "Posiciones", hoy, trabajo, f"posiciones_{c}_{hoy:%Y%m%d}.pdf", cotiz=cotiz)
            if not texto:
                raise RuntimeError("no se pudo leer el texto del PDF")
            textos_pos[c] = texto
        except Exception as e:
            guardar_diagnostico(page, f"pos-{c}")
            fallas.append(f"posiciones {c} ({str(e)[:60]})")

    C = carga.armar(textos_pos, movs, hoy, fallas)
    destino = guardar_carga(C, hoy)
    for c in movs:   # la próxima corrida arranca desde acá (si bajó los movimientos)
        ultimos[c] = hoy.isoformat()

    # Aviso: cuentas listas, movimientos y variaciones fuertes del patrimonio contra la corrida anterior.
    patrimonio = estado.setdefault("patrimonio", {})
    fuertes, ok = [], 0
    for c, r in C["cuentas"].items():
        total = r["control"]["total_nasini"]
        if r["control"]["ok"]:
            ok += 1
        if total and patrimonio.get(c):
            var = (total / patrimonio[c] - 1) * 100
            if abs(var) >= 5:
                fuertes.append(f"{c} {var:+.1f}%")
        if total:
            patrimonio[c] = total
    nuevos = sum(len(v) for v in movs.values())
    estado["ultima_corrida"] = dt.datetime.now().isoformat(timespec="seconds")
    estado["ultimo_ok"] = {"fecha": hoy.isoformat(), "cuentas_ok": ok, "cuentas": len(CUENTAS), "movimientos": nuevos,
                           "fallas": C["fallas"], "archivo": str(destino) if destino else None, "precios_del": cotiz.isoformat()}
    guardar_estado(estado)
    avisar(f"Nasini: {ok}/{len(CUENTAS)} cuentas para la planilla, {nuevos} movimientos"
           + ("" if destino else " · NO SE PUDO GUARDAR EN DRIVE")
           + (" · Variación fuerte: " + ", ".join(fuertes) if fuertes else "")
           + (" · FALLÓ " + "; ".join(C["fallas"]) if C["fallas"] else ""))
    return not C["fallas"] and bool(destino)


def guardar_carga(C, fecha):
    """Escribe nasini_AAAAMMDD.json en la carpeta de Drive (y una copia en la Mac). Devuelve la ruta de Drive o None."""
    texto = json.dumps(C, ensure_ascii=False, separators=(",", ":"))
    local = SALIDA / "diario" / f"{fecha:%Y-%m-%d}" / f"nasini_{fecha:%Y%m%d}.json"
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_text(texto, encoding="utf-8")
    drive = carpeta_drive()
    if drive is None:
        print("No encontré Google Drive para escritorio en la Mac: el archivo quedó solo en", local)
        return None
    tmp = drive / f".nasini_{fecha:%Y%m%d}.tmp"
    final = drive / f"nasini_{fecha:%Y%m%d}.json"
    try:
        drive.mkdir(parents=True, exist_ok=True)
        tmp.write_text(texto, encoding="utf-8")
        try:
            tmp.replace(final)      # aparece completo de una vez (Drive no sube un archivo a medio escribir)
        except PermissionError:
            # Google Drive para escritorio no deja renombrar encima de un archivo que ya existe (segunda corrida
            # del mismo día): se borra el anterior y se renombra.
            final.unlink(missing_ok=True)
            tmp.rename(final)
        return final
    except OSError as e:
        print("No se pudo guardar en Drive:", e, "· el archivo quedó en", local)
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return None


def limpiar_archivos(hoy=None):
    """Borra lo que ya no hace falta: archivos diarios de Drive (más de DIAS_DRIVE días), PDF/textos diarios y
    capturas de error en la Mac (más de DIAS_TRABAJO días) y datos mensuales viejos (más de MESES_MENSUAL meses)."""
    import shutil
    hoy = hoy or dt.date.today()
    mes = lambda a, m: a * 12 + m - 1
    borrados = 0
    drive = carpeta_drive()
    if drive and drive.is_dir():
        for f in drive.iterdir():
            m = re.match(r"\.?nasini_(\d{8})\.(json|tmp)$", f.name)
            if m and (hoy - dt.datetime.strptime(m.group(1), "%Y%m%d").date()).days > DIAS_DRIVE:
                f.unlink(); borrados += 1
    for d in (SALIDA / "diario").glob("*") if (SALIDA / "diario").is_dir() else []:
        try:
            viejo = (hoy - dt.date.fromisoformat(d.name)).days > DIAS_TRABAJO
        except ValueError:
            continue
        if viejo and d.is_dir():
            shutil.rmtree(d); borrados += 1
    for f in (SALIDA / "errores").glob("*") if (SALIDA / "errores").is_dir() else []:
        if f.is_file() and (hoy - dt.date.fromtimestamp(f.stat().st_mtime)).days > DIAS_TRABAJO:
            f.unlink(); borrados += 1
    for base in {SALIDA / "mensual", carpeta_mensual()}:
        for d in base.glob("*") if base.is_dir() else []:
            m = re.match(r"(\d{4})-(\d{2})$", d.name)
            if m and d.is_dir() and mes(int(m.group(1)), int(m.group(2))) < mes(hoy.year, hoy.month) - MESES_MENSUAL:
                shutil.rmtree(d); borrados += 1
    # Carpetas por mes que dejaban versiones anteriores de este programa (se conserva el mes actual y el anterior).
    for vieja in ("movimientos", "posiciones"):
        for d in (SALIDA / vieja).glob("*") if (SALIDA / vieja).is_dir() else []:
            m = re.match(r"(\d{4})-(\d{2})$", d.name)
            if m and d.is_dir() and mes(int(m.group(1)), int(m.group(2))) < mes(hoy.year, hoy.month) - 1:
                shutil.rmtree(d); borrados += 1
    if borrados:
        print(f"Limpieza: {borrados} archivos o carpetas viejas borradas.")
    return borrados


def mensual(page, mes):
    """Datos para el informe del mes 'AAAA-MM': Dietz y movimientos del mes (las posiciones salen de IOL/Rava)."""
    ini = dt.date.fromisoformat(mes + "-01")
    fin = (ini + dt.timedelta(days=32)).replace(day=1)
    previo = ini - dt.timedelta(days=1)
    carpeta = carpeta_mensual(mes)
    carpeta.mkdir(parents=True, exist_ok=True)
    datos, fallas = {}, []
    pasos = [("Rentabilidad de cartera (Dietz Modified) (AN/AP)", "dietz", lambda c: dietz(page, c, ini, fin)),
             ("Resumen de cuentas (AN/AP)", "movimientos",
              lambda c: resumen_movimientos(page, c, previo, fin, carpeta)[0].name),
             ("Resumen de cuentas (AN/AP)", "posicion_inicial", lambda c: resumen_posiciones(page, c, previo, carpeta)),
             ("Resumen de cuentas (AN/AP)", "posicion_final", lambda c: resumen_posiciones(page, c, fin, carpeta))]
    for pantalla, clave, hacer in pasos:
        try:
            ir_a(page, pantalla)
        except Exception as e:
            guardar_diagnostico(page, f"menu-{clave}")
            fallas.append(f"{clave}: {e}")
            continue
        for c in CUENTAS:
            try:
                datos.setdefault(c, {})[clave] = hacer(c)
            except Exception as e:
                guardar_diagnostico(page, f"{clave}-{c}")
                fallas.append(f"{clave} {c}: {str(e)[:80]}")
            (carpeta / "datos.json").write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    estado = leer_estado()
    estado.setdefault("mensual_hecho", {})[mes] = not fallas
    guardar_estado(estado)
    avisar(f"Datos de {mes} listos" + (f" · {len(fallas)} fallas (ver carpeta errores)" if fallas else ""))
    if fallas:
        (carpeta / "fallas.txt").write_text("\n".join(fallas), encoding="utf-8")
    return not fallas

def periodo(page, nombre):
    """Datos del informe trimestral o anual: Dietz en pesos y en dólares (Nasini lo abre mes a mes y da el total del
    período) y la posición final valuada, por cuenta. Después arma los PDF (informes/periodo.py), si está instalado."""
    ini, fin = rango_periodo(nombre)
    carpeta = carpeta_periodo(nombre)
    carpeta.mkdir(parents=True, exist_ok=True)
    datos, fallas = {"_periodo": {"nombre": nombre, "desde": ini.isoformat(), "hasta": fin.isoformat()}}, []
    pasos = [("Rentabilidad de cartera (Dietz Modified) (AN/AP)", "dietz", lambda c: dietz(page, c, ini, fin)),
             ("Rentabilidad de cartera (Dietz Modified) (AN/AP)", "dietz_usd", lambda c: dietz(page, c, ini, fin, "USD")),
             ("Resumen de cuentas (AN/AP)", "posicion_final", lambda c: resumen_posiciones(page, c, fin, carpeta))]
    for pantalla, clave, hacer in pasos:
        try:
            ir_a(page, pantalla)
        except Exception as e:
            guardar_diagnostico(page, f"menu-{clave}")
            fallas.append(f"{clave}: {e}")
            continue
        for c in CUENTAS:
            try:
                datos.setdefault(c, {})[clave] = hacer(c)
            except Exception as e:
                guardar_diagnostico(page, f"{clave}-{c}")
                fallas.append(f"{clave} {c}: {str(e)[:80]}")
            (carpeta / "datos.json").write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    # Sin la rentabilidad en pesos no hay informe; la de dólares es opcional (si falta, se estima con el MEP).
    criticas = [f for f in fallas if not f.startswith("dietz_usd")]
    estado = leer_estado()
    estado.setdefault("periodo_hecho", {})[nombre] = not criticas
    guardar_estado(estado)
    if fallas:
        (carpeta / "fallas.txt").write_text("\n".join(fallas), encoding="utf-8")
    # En la Mac, el generador que copió instalar.sh; en el robot de GitHub, el del repositorio.
    generador = next((g for g in (BASE / "informes" / "periodo.py", Path(__file__).resolve().parent.parent / "informes" / "periodo.py") if g.exists()), None)
    if not criticas and generador:
        try:
            subprocess.run([sys.executable, str(generador), "--datos", str(carpeta), "--salida", str(carpeta)], check=True, timeout=900)
        except Exception as e:
            fallas.append(f"informe: {e}")
    avisar(f"Informe {nombre}: " + ("listo" if not fallas else f"{len(fallas)} fallas (ver carpeta)"))
    return not criticas


def historial(page, desde):
    """Patrimonio al cierre de cada mes, desde `desde` hasta el primer día del mes actual, por cuenta: la rentabilidad
    Dietz de Nasini abre el rango mes a mes (valor inicial, fondeo, valor final y rentabilidad). Lo usa el gráfico de
    evolución del portal para los meses anteriores a que empezara a guardar los cierres diarios."""
    hasta = dt.date.today().replace(day=1)
    drive = carpeta_drive()
    carpeta = (drive or SALIDA) / "historial"
    carpeta.mkdir(parents=True, exist_ok=True)
    datos, fallas = {"desde": desde.isoformat(), "hasta": hasta.isoformat(), "cuentas": {}}, []
    ir_a(page, "Rentabilidad de cartera (Dietz Modified) (AN/AP)")
    for c in CUENTAS:
        try:
            datos["cuentas"][c] = dietz(page, c, desde, hasta)
        except Exception as e:
            guardar_diagnostico(page, f"historial-{c}")
            fallas.append(f"{c}: {str(e)[:80]}")
    (carpeta / "dietz_mensual.json").write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Historial: {len(datos['cuentas'])} cuentas" + (f", {len(fallas)} fallas" if fallas else ""))
    avisar("Historial de patrimonio: " + ("listo" if not fallas else f"{len(fallas)} fallas"))
    return bool(datos["cuentas"])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("comando", choices=["clave", "probar", "explorar", "diario", "mensual", "periodo", "historial"])
    ap.add_argument("--periodo", help="en 'periodo': AAAA-Tn (trimestre) o AAAA (año)")
    ap.add_argument("--mes", help="en 'mensual': AAAA-MM (por defecto, el mes anterior)")
    ap.add_argument("--desde", help="en 'diario': fecha AAAA-MM-DD desde la que bajar movimientos; en 'historial': desde cuándo")
    ap.add_argument("--ver", action="store_true", help="en 'diario', mostrar la ventana")
    ap.add_argument("--si-falta", action="store_true",
                    help="en 'diario', no correr si el archivo de hoy ya está en Drive (lo dejó el robot de GitHub)")
    ap.add_argument("--sin-mensual", action="store_true",
                    help="en 'diario', no bajar los datos del mes anterior aunque sea principio de mes")
    a = ap.parse_args()

    if a.comando == "diario" and a.si_falta and not a.desde:
        drive = carpeta_drive()
        pendiente = dt.date.today().day >= 15 and any(not leer_estado().get("periodo_hecho", {}).get(n) for n in periodos_vencidos())
        if drive and (drive / f"nasini_{dt.date.today():%Y%m%d}.json").exists() and not pendiente:
            print("El archivo de hoy ya está en Drive (lo dejó el robot de GitHub): no hace falta entrar a Nasini.")
            return

    if a.comando == "clave":
        return guardar_clave()

    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        visible = a.comando in ("probar", "explorar") or a.ver
        ctx, page = abrir(p, visible)
        try:
            if not loguear(page):
                sys.exit(2)
            if a.comando == "probar":
                print("Login OK. Cierro en 10 segundos.")
                page.wait_for_timeout(10000)
            elif a.comando == "explorar":
                explorar(page, ctx, leer_clave()[1])
            elif a.comando == "mensual":
                mes = a.mes or (dt.date.today().replace(day=1) - dt.timedelta(days=1)).strftime("%Y-%m")
                ok = mensual(page, mes)
                sys.exit(0 if ok else 1)
            elif a.comando == "historial":
                desde = dt.date.fromisoformat(a.desde) if a.desde else dt.date(dt.date.today().year - 1, 1, 1)
                sys.exit(0 if historial(page, desde.replace(day=1)) else 1)
            elif a.comando == "periodo":
                if not a.periodo:
                    sys.exit("Falta --periodo (AAAA-Tn o AAAA)")
                sys.exit(0 if periodo(page, a.periodo) else 1)
            else:
                ok = diario(page, dt.date.fromisoformat(a.desde) if a.desde else None)
                # Los primeros días hábiles del mes, también los datos del mes anterior (una vez).
                mes = (dt.date.today().replace(day=1) - dt.timedelta(days=1)).strftime("%Y-%m")
                if not a.sin_mensual and dt.date.today().day <= 5 and not leer_estado().get("mensual_hecho", {}).get(mes):
                    ok = mensual(page, mes) and ok
                # Desde el 15 del mes que sigue al cierre (ya salió la inflación del INDEC), el informe del trimestre
                # que cerró (y en enero, del año). Una vez.
                if not a.sin_mensual and dt.date.today().day >= 15:
                    for nombre in periodos_vencidos():
                        if not leer_estado().get("periodo_hecho", {}).get(nombre):
                            ok = periodo(page, nombre) and ok
                try:
                    limpiar_archivos()
                except Exception as e:
                    print("No se pudo limpiar:", e)
                sys.exit(0 if ok else 1)
        finally:
            try:
                ctx.close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
