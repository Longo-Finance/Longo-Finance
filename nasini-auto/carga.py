"""Archivo diario para la planilla "Carteras en vivo" a partir de lo que baja nasini.py.

armar(posiciones, movimientos, fecha) recibe, por cuenta, el texto del "Resumen de Posiciones" y la lista de movimientos
(de nasini.separar_movimientos) y devuelve el dict que se guarda como Drive/Nasini automático/nasini_AAAAMMDD.json.
Apps Script (CargaNasini.gs) lo lee y actualiza cantidades, efectivo, cauciones, cheques y movimientos.

Cada cuenta lleva un control: la suma de lo que se leyó (títulos, dinero, cauciones y cheques, valuados como en el
resumen) tiene que dar el "Total general" que informa Nasini. Si no da, la cuenta va marcada como no confiable y la
planilla no la toca.

Probar a mano con textos ya bajados:
    python3 carga.py posiciones_11200_20261211.txt [movimientos_11200_....txt] --fecha 2026-12-11
"""
import datetime as dt
import hashlib
import json
import re

TOLERANCIA = 0.01          # 1 % de diferencia entre lo leído y el Total general de Nasini
FORMATO = 1                # versión del formato del archivo (la valida Apps Script)

# ---------------------------------------------------------------- lector del Resumen de Posiciones (texto de pypdf)
NUM = r"[\d.]+,\d+"
ITEM = re.compile(
    r"^(?:\[(?P<code>[^\]]+)\]\s*)?(?P<desc>.*?)\s*(?P<lugar>\S+/\S+)\s+(?P<estado>Disponible|Garantía|Bloqueado|\S+)\s+"
    rf"(?P<liq>{NUM}) [AD]\s+(?P<tot>{NUM}) (?P<ts>[AD])\s+(?:\((?P<pxd>\d+/\d+)\)\s+)?(?P<px>{NUM}|[\d.]+|S/C)\s+"
    rf"(?P<imp>{NUM}) (?P<is>[AD])")
GRUPO = re.compile(r"^(?P<g>.+?) Estado Total Precio Importe")
SECC = re.compile(r"^Posiciones con cotización en .*\((?P<m>ARS|USD|USDC|USDL)\)(?:.*ARS (?P<tc>[\d.,]+))?")
TOTAL_SECC = re.compile(r"^Total (?:Pesos ARS|Dólares USD|Dólares cable USDC|Dólares Garantía ROFEX USDL|Dólares \S+ USDL) "
                        rf"({NUM}) ([AD])")
TOTAL_GRAL = re.compile(rf"^(ARS|USD) ({NUM}) ([AD])Total general")


def n(t):
    return float(t.replace(".", "").replace(",", "."))


def leer(texto):
    """Resumen de Posiciones -> {"s": {moneda: [[grupo, total, [items]]]}, "tot": {...}, "tcs": {...}, "fecha": "dd/mm/aaaa"}.

    Cada item: {"code", "desc", "lugar", "estado", "cant", "pxd", "px", "imp"} (cant e imp con signo)."""
    s, tot, tcs = {}, {}, {}
    sec = grupo = None
    buf = []
    m = re.search(r"Resumen de Posiciones al (\d\d/\d\d/\d{4})", texto)
    fecha = m.group(1) if m else None
    for linea in texto.splitlines():
        linea = linea.strip()
        m = SECC.match(linea)
        if m:
            sec, grupo, buf = m["m"], None, []
            s.setdefault(sec, [])
            if m["tc"]:
                tcs[sec] = n(m["tc"])
            continue
        m = TOTAL_SECC.match(linea)
        if m and sec:
            tot[sec] = n(m[1]) * (-1 if m[2] == "D" else 1)
            continue
        m = TOTAL_GRAL.match(linea)
        if m:
            tot["generalARS" if m[1] == "ARS" else "generalUSD"] = n(m[2]) * (-1 if m[3] == "D" else 1)
            continue
        m = GRUPO.match(linea)
        if m and sec:
            grupo, buf = m["g"], []
            s[sec].append([grupo, 0.0, []])
            continue
        if not grupo:
            continue
        sigue_echeq = buf and buf[0].startswith("[*") and not linea.startswith("[*")
        if (linea.startswith("[") and not sigue_echeq) or re.match(r"^(ARS|USD|USDC|USDL) \S+/\S+", linea):
            buf = [linea]
        elif buf:
            buf.append(linea)
        else:
            continue
        if len(buf) > 7:
            buf = []
            continue
        m = ITEM.match(" ".join(buf))
        if not m:
            continue
        buf = []
        sg = lambda v, d: n(v) * (-1 if d == "D" else 1)
        px = None if m["px"] == "S/C" else n(m["px"]) if "," in m["px"] else float(m["px"].replace(".", ""))
        it = {"code": m["code"] or "", "desc": m["desc"].strip(), "lugar": m["lugar"], "estado": m["estado"],
              "cant": sg(m["tot"], m["ts"]), "pxd": m["pxd"], "px": px, "imp": sg(m["imp"], m["is"])}
        g = s[sec][-1]
        g[2].append(it)
        g[1] += it["imp"]
    return {"s": {k: [g for g in v if g[2]] for k, v in s.items() if any(g[2] for g in v)}, "tot": tot, "tcs": tcs,
            "fecha": fecha}


# ---------------------------------------------------------------- de lo leído a la carga de la planilla
CLASES = {"Acciones": "Acciones", "Cedears": "CEDEARs", "Títulos Públicos": "Bonos", "Letras": "Letras",
          "Obligaciones Negociables": "ONs", "Futuros": "Futuros"}
MONEDAS_EFECTIVO = ("ARS", "USD", "USDC")   # USDL (garantía ROFEX) no es efectivo disponible


def clase_de(grupo):
    for k, v in CLASES.items():
        if grupo.startswith(k):
            return v
    if re.search(r"Títulos|Obligaciones", grupo):
        return "Bonos"
    return None


def titulo(t):
    t = " ".join(t.split()).title()
    return re.sub(r"\bS\. ?A\.?$", "S.A.", t)


def cuenta(texto):
    """Lo que la planilla necesita de una cuenta, más el control contra el Total general."""
    p = leer(texto)
    tc = p["tcs"].get("USD") or p["tcs"].get("USDC")
    fx = lambda sec: 1.0 if sec == "ARS" else (p["tcs"].get(sec) or tc or 0.0)
    r = {"fecha": p["fecha"], "mep": tc, "especies": {}, "cheques": {},
         "efectivo": {"ars": 0.0, "usd": 0.0, "caucion_ars": 0.0, "caucion_usd": 0.0}}
    suma = 0.0
    ef = r["efectivo"]
    for sec, grupos in p["s"].items():
        for grupo, _, items in grupos:
            for it in items:
                suma += it["imp"] * fx(sec)
                code, desc = it["code"], it["desc"]
                if not code:                                        # dinero y cauciones
                    mon = desc.split()[0] if desc else sec
                    if mon not in MONEDAS_EFECTIVO:
                        continue
                    clave = "ars" if mon == "ARS" else "usd"
                    ef[clave] += it["imp"]
                    if grupo == "Cauciones":
                        ef["caucion_" + clave] -= it["imp"]
                    continue
                if code == "07000":                                 # dólar billete: efectivo en USD
                    ef["usd"] += it["cant"]
                    continue
                if code.startswith("*"):                            # ECHEQ / pagaré en custodia
                    nro = re.search(r"ECHEQ\s+(\d+)|(\d{5,}) Vto\.", desc)
                    vto = re.search(r"Vto\. (\d\d/\d\d/\d{4})", desc)
                    liq = re.search(r"Liq\. (\d\d/\d\d/\d{4})", desc)
                    q = r["cheques"].setdefault(code[1:], {
                        "librador": titulo(desc.split(" [")[0]),
                        "numero": next((g for g in nro.groups() if g), "") if nro else "",
                        "vto": vto.group(1) if vto else "", "liq": liq.group(1) if liq else "",
                        "nominal": 0.0, "factor": it["px"] if it["px"] is not None and it["px"] <= 1.5 else None})
                    q["nominal"] += it["cant"]
                    continue
                cl = clase_de(grupo)
                if cl is None:
                    continue
                if cl == "Futuros" or code.startswith("DLR"):
                    tk, nombre = code, desc
                elif " - " in desc:
                    tk, nombre = desc.split(" - ", 1)
                else:
                    tk, nombre = (desc.split() or [code])[0], desc
                tk = tk.strip()
                e = r["especies"].setdefault(tk, {"cantidad": 0.0, "precio": it["px"], "nombre": titulo(nombre),
                                                  "clase": cl, "moneda": "ARS" if sec == "ARS" else "USD"})
                e["cantidad"] += it["cant"]
                if e["precio"] is None:
                    e["precio"] = it["px"]
    total = p["tot"].get("generalARS")
    dif = None if total is None else (suma - total) / abs(total) if total else (0.0 if abs(suma) < 1 else 1.0)
    r["control"] = {"total_nasini": total, "suma_leida": round(suma, 2), "diferencia": dif,
                    "ok": bool(p["fecha"]) and dif is not None and abs(dif) <= TOLERANCIA}
    for e in r["especies"].values():
        e["cantidad"] = round(e["cantidad"], 6)
    for k in ef:
        ef[k] = round(ef[k], 2)
    return r


def movimiento(m):
    """Un movimiento de nasini.separar_movimientos, con fechas AAAA-MM-DD."""
    iso = lambda f: dt.datetime.strptime(f, "%d/%m/%Y").date().isoformat() if f else ""
    return {"subcuenta": m.get("Subcuenta") or "", "moneda": m.get("Moneda") or "", "fecha": iso(m.get("Fecha conc.")),
            "liquidacion": iso(m.get("Fecha liq.")), "comprobante": m.get("Comprobante") or "", "tipo": m.get("Tipo") or "",
            "especie": m.get("Especie") or "", "cantidad": m.get("Cantidad"), "precio": m.get("Precio / tasa"),
            "bruto": m.get("Bruto"), "gastos": m.get("Gastos"), "neto": m.get("Neto"), "descripcion": m.get("Descripción") or ""}


def armar(posiciones, movimientos, fecha, fallas=None):
    """posiciones: {cuenta: texto del resumen}; movimientos: {cuenta: [movimientos]}; fecha: date de la corrida."""
    C = {"formato": FORMATO, "fecha": fecha.isoformat(), "generado": dt.datetime.now().isoformat(timespec="seconds"),
         "mep": None, "cuentas": {}, "movimientos": {}, "fallas": list(fallas or [])}
    for cta, texto in posiciones.items():
        try:
            r = cuenta(texto)
        except Exception as e:                                       # noqa: BLE001 — la cuenta va como falla
            C["fallas"].append(f"posiciones {cta}: no se pudo leer ({str(e)[:80]})")
            continue
        if r["fecha"] and dt.datetime.strptime(r["fecha"], "%d/%m/%Y").date() != fecha:
            r["control"]["ok"] = False
            r["control"]["motivo"] = f"el resumen es del {r['fecha']}"
        if not r["control"]["ok"]:
            c = r["control"]
            ar = lambda v: f"{v or 0:,.0f}".replace(",", ".")
            C["fallas"].append(f"posiciones {cta}: " + (c.get("motivo") or (
                f"lo leído ({ar(c['suma_leida'])}) no coincide con el Total general de Nasini ({ar(c['total_nasini'])})")))
        C["mep"] = C["mep"] or r["mep"]
        C["cuentas"][cta] = r
    for cta, movs in movimientos.items():
        C["movimientos"][cta] = [movimiento(m) for m in movs]
    cuerpo = json.dumps({k: v for k, v in C.items() if k != "generado"}, sort_keys=True, ensure_ascii=False)
    C["version"] = "nasini-" + C["fecha"] + "-" + hashlib.sha1(cuerpo.encode()).hexdigest()[:8]
    return C


if __name__ == "__main__":
    import argparse
    import pathlib
    import sys
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("archivos", nargs="+", help="posiciones_<cta>_*.txt y, opcional, movimientos_<cta>_*.txt")
    ap.add_argument("--fecha", required=True, help="AAAA-MM-DD")
    a = ap.parse_args()
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    pos, movs = {}, {}
    for f in map(pathlib.Path, a.archivos):
        cta = re.search(r"_(\d{5})_", f.name).group(1)
        txt = f.read_text(encoding="utf-8")
        if f.name.startswith("movimientos"):
            import nasini
            movs[cta] = nasini.separar_movimientos(txt)
        else:
            pos[cta] = txt
    C = armar(pos, movs, dt.date.fromisoformat(a.fecha))
    for cta, r in C["cuentas"].items():
        c = r["control"]
        print(f"{cta}: {len(r['especies'])} especies, {len(r['cheques'])} cheques, efectivo {r['efectivo']} · "
              f"control {'OK' if c['ok'] else 'NO COINCIDE'} (leído {c['suma_leida']:,.2f} / Nasini {c['total_nasini']})")
    for cta, ms in C["movimientos"].items():
        print(f"{cta}: {len(ms)} movimientos")
    print("\n".join(C["fallas"]) or "Sin fallas.")
