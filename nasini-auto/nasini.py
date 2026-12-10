#!/usr/bin/env python3
"""Nasini automático (solo lectura) para la Mac de Santiago.

Comandos:
  clave     Guarda usuario y contraseña de Nasini en el Llavero de la Mac (una sola vez).
  probar    Abre Nasini a la vista, se loguea solo y se cierra: sirve para ver que anda.
  explorar  Abre Nasini a la vista, se loguea solo y graba lo que la página pide al servidor
            mientras vos hacés a mano un "Resumen de cuentas". Con esa grabación se arma
            la descarga diaria.
  diario    Lo que corre todos los días solo (sin ventana): login y descarga de movimientos.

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
SALIDA = Path.home() / "Documents" / "Nasini"
CUENTAS = ["11200", "11710", "11750", "11287", "11587", "11054"]

# Palabras que nunca se clickean (para no operar ni mandar nada).
PROHIBIDO = re.compile(r"cargar\s*[óo]rden|[óo]rd\.\s*y\s*op|enviar|confirmar", re.I)


def avisar(texto):
    """Notificación de macOS (aparece arriba a la derecha y en el celular si está vinculado)."""
    print(texto)
    try:
        subprocess.run(["osascript", "-e",
                        f'display notification "{texto}" with title "Nasini automático"'],
                       check=False, timeout=10)
    except Exception:
        pass


def leer_clave():
    """Devuelve (usuario, contraseña) desde el Llavero."""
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
    if page.locator("input[type=password]:visible").count():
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


def diario(page):
    """Paso 2: la descarga diaria se completa con lo que muestre la grabación de 'explorar'.
    Por ahora deja constancia de que el login automático anda."""
    SALIDA.mkdir(parents=True, exist_ok=True)
    estado = {"fecha": dt.datetime.now().isoformat(timespec="seconds"), "login": "ok",
              "cuentas": CUENTAS, "movimientos": "pendiente de configurar (falta la grabación de 'explorar')"}
    (SALIDA / "estado.json").write_text(json.dumps(estado, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("comando", choices=["clave", "probar", "explorar", "diario"])
    ap.add_argument("--ver", action="store_true", help="en 'diario', mostrar la ventana")
    a = ap.parse_args()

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
            else:
                diario(page)
        finally:
            try:
                ctx.close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
