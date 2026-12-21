#!/usr/bin/env python3
"""Sincroniza la cuenta de Mercado Pago con el tablero "Finanzas Personales".

Uso (lo corre la tarea programada diaria):

    python3 mercadopago/mp_sync.py plan --tx TX_FILE --cfg CFG_FILE --out PLAN.json

TX_FILE y CFG_FILE son los volcados de las colecciones `tx` y `cfg` del tablero
(una línea JSON por documento, con id, data y version; se tolera texto antes de
cada objeto). El script no escribe en el tablero: deja en PLAN.json las
escrituras a hacer (documentos completos con su ifVersion), y quien lo corre
las aplica con db_write.

Credenciales: el token de Mercado Pago lo agrega el proxy del entorno a cada
pedido a api.mercadopago.com. Este script nunca lo lee ni lo imprime.

Qué hace:
  1. Pide a Mercado Pago el reporte de movimientos (release report) desde el
     día siguiente al último sincronizado hasta ayer, y la búsqueda de pagos
     del mismo período para conocer el tipo y la contraparte de cada uno.
  2. Descarta los movimientos internos (pases entre la cuenta y las reservas).
  3. Descarta lo que ya está en el tablero: por id de Mercado Pago o, si se
     cargó a mano, por mismo monto, sentido y fecha (±2 días).
  4. Lo que tiene una regla conocida (contraparte ya clasificada) entra directo
     a los movimientos. Lo demás va a la bandeja "Por revisar" del tablero.
"""
import argparse
import csv
import datetime as dt
import io
import json
import subprocess
import sys
import time
import urllib.parse

API = "https://api.mercadopago.com"
ART = dt.timezone(dt.timedelta(hours=-3))
REND_MAX = 5000  # créditos de inversión menores a esto se toman como rendimientos


# ---------------------------------------------------------------- HTTP
def _curl(args):
    r = subprocess.run(["curl", "-sS", "--max-time", "60", "-w", "\n%{http_code}"] + args,
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError("curl falló: " + r.stderr.strip()[:300])
    body, _, code = r.stdout.rpartition("\n")
    return int(code), body


def get(path):
    code, body = _curl([API + path])
    if code != 200:
        raise RuntimeError(f"GET {path.split('?')[0]} -> HTTP {code}: {body[:300]}")
    return body


def post(path, payload):
    code, body = _curl(["-X", "POST", "-H", "Content-Type: application/json",
                        "-d", json.dumps(payload), API + path])
    if code not in (200, 201, 202):
        raise RuntimeError(f"POST {path} -> HTTP {code}: {body[:300]}")
    return json.loads(body)


# ---------------------------------------------------------------- Mercado Pago
def me():
    return json.loads(get("/users/me"))["id"]


def payments(since, until):
    """Pagos (como cobrador o pagador) creados entre since y until (fechas ART)."""
    out, off = [], 0
    b = f"{since}T00:00:00.000-03:00"
    e = f"{until}T23:59:59.999-03:00"
    while True:
        q = urllib.parse.urlencode({
            "limit": 100, "offset": off, "sort": "date_created", "criteria": "asc",
            "range": "date_created", "begin_date": b, "end_date": e})
        d = json.loads(get("/v1/payments/search?" + q))
        res = d.get("results", [])
        out += res
        off += 100
        if not res or off >= d.get("paging", {}).get("total", 0) or off >= 10000:
            return out


def _utc(s):
    return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(dt.timezone.utc)


def _report_for(b, e):
    """Busca un reporte ya generado que cubra [b, e]; el más angosto y más nuevo."""
    best = None
    for x in json.loads(get("/v1/account/release_report/list")):
        fn = x.get("file_name")
        st = str(x.get("status", "enabled")).lower()
        if not fn or st not in ("enabled", "processed", "ready", ""):
            continue
        try:
            xb, xe = _utc(x["begin_date"]), _utc(x["end_date"])
        except (KeyError, ValueError):
            continue
        if xb <= b and xe >= e:
            k = (xe - xb, -_utc(x.get("date_created", x["begin_date"])).timestamp())
            if best is None or k < best[0]:
                best = (k, fn, xb, xe)
    return best


def release_report(since, until, wait_min=50):
    """Filas del reporte de movimientos de dinero disponible del período.

    Usa un reporte ya generado si alguno cubre el período (Mercado Pago no
    vuelve a generar uno igual). Si no hay, lo pide y espera hasta wait_min
    minutos: a veces Mercado Pago tarda cerca de una hora en generarlo.
    """
    b = dt.datetime.fromisoformat(since + "T00:00:00-03:00").astimezone(dt.timezone.utc)
    e = dt.datetime.fromisoformat(until + "T23:59:59-03:00").astimezone(dt.timezone.utc)
    rep = _report_for(b, e)
    if not rep:
        post("/v1/account/release_report", {"begin_date": b.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                             "end_date": e.strftime("%Y-%m-%dT%H:%M:%SZ")})
        print(f"Reporte pedido a Mercado Pago ({since} a {until}); esperando hasta "
              f"{wait_min} minutos...", file=sys.stderr, flush=True)
        t_end = time.time() + wait_min * 60
        while not rep and time.time() < t_end:
            time.sleep(30)
            rep = _report_for(b, e)
    if not rep:
        raise SystemExit(f"PENDIENTE: Mercado Pago todavía no generó el reporte del {since} al "
                         f"{until}. Ya quedó pedido: volvé a correr el plan más tarde y lo va a "
                         "usar sin pedir otro. El tablero no se tocó.")
    _, fn, xb, xe = rep
    body = get("/v1/account/release_report/" + urllib.parse.quote(fn))
    rows = list(csv.DictReader(io.StringIO(body), delimiter=";"))
    if xb < b or xe > e:  # el reporte cubre más días: quedarse con los del período
        def inside(r):
            try:
                return b <= _utc(r.get("DATE", "")) <= e
            except ValueError:
                return False
        rows = [r for r in rows if inside(r)]
    return rows


_nick_cache = {}


def nickname(uid):
    if not uid:
        return ""
    if uid not in _nick_cache:
        try:
            _nick_cache[uid] = json.loads(get(f"/users/{uid}")).get("nickname") or ""
        except Exception:
            _nick_cache[uid] = ""
    return _nick_cache[uid]


def num(s):
    try:
        return float(s or 0)
    except ValueError:
        return 0.0


def movements(since, until, wait_min=50):
    """Movimientos reales de la cuenta (sin pases a reservas), uno por operación."""
    my = me()
    rows = release_report(since, until, wait_min)
    P = {str(p["id"]): p for p in payments(since, until)}
    seen, out = set(), []
    for r in rows:
        desc = r.get("DESCRIPTION", "")
        if desc not in ("payment", "payout", "asset_management"):
            continue
        cr, db = num(r.get("NET_CREDIT_AMOUNT")), num(r.get("NET_DEBIT_AMOUNT"))
        if not cr and not db:
            continue
        sid = r.get("SOURCE_ID", "")
        p = P.get(sid)
        kind = p["operation_type"] if p else desc
        if kind == "partition_transfer":
            continue
        d_in = cr > 0
        mpid = f"{sid}:{'in' if d_in else 'out'}"
        if mpid in seen:
            continue
        seen.add(mpid)
        when = dt.datetime.fromisoformat(r["DATE"]).astimezone(ART).date().isoformat()
        key, hint = None, ""
        if kind == "asset_management":
            hint = "Rendimientos Mercado Pago"
        elif kind == "payout":
            hint = "Transferencia a cuenta bancaria"
        elif p:
            pdesc = (p.get("description") or "").strip()
            if d_in:
                em = ((p.get("payer") or {}).get("email") or "").lower()
                if kind == "account_fund" or str((p.get("payer") or {}).get("id")) == str(my):
                    hint = "Ingreso por transferencia bancaria"
                elif kind == "investment":
                    hint = "Rescate de inversión / venta"
                else:
                    key = "p:" + em if em else None
                    hint = "Transferencia de " + (em.split("@")[0] if em else "desconocido")
            else:
                cid = (p.get("collector") or {}).get("id")
                key = f"c:{cid}" if cid else None
                nick = nickname(cid)
                if kind == "regular_payment":
                    shop = pdesc[12:] if pdesc.lower().startswith("producto de ") else pdesc
                    hint = "Pago QR " + (shop if shop and "seleccionado" not in shop else nick)
                elif kind == "investment":
                    hint = "Compra / inversión desde Mercado Pago"
                else:
                    hint = "Transferencia a " + (nick or "otra cuenta de Mercado Pago")
        out.append({"mpid": mpid, "date": when, "amt": round(cr or db, 2),
                    "dir": "in" if d_in else "out", "kind": kind, "key": key, "hint": hint})
    out.sort(key=lambda m: (m["date"], m["mpid"]))
    return out


# ---------------------------------------------------------------- tablero
def load_dump(path):
    docs = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            i = line.find("{")
            if i < 0:
                continue
            try:
                o = json.loads(line[i:])
            except ValueError:
                continue
            if "id" in o and "data" in o:
                docs[o["id"]] = o
    return docs


def classify(m, reglas):
    """Devuelve (cat, tipo, desc) si entra solo, o None si va a revisión."""
    if m["kind"] == "asset_management" or (m["kind"] == "investment" and m["dir"] == "in"
                                           and m["amt"] < REND_MAX):
        return ("otras", "ing", "Rendimientos Mercado Pago")
    rule = reglas.get(m["key"]) if m["key"] else None
    if rule and rule.get("cat"):
        cat = rule["cat"]
        if cat == "ignorar":
            return ("ignorar", None, None)
        tipo = rule.get("tipo") or ("ing" if m["dir"] == "in" else "gas")
        return (cat, tipo, rule.get("desc") or m["hint"])
    return None


def plan(tx_path, cfg_path, out_path, until=None, wait_min=50):
    tx = load_dump(tx_path)
    cfg = load_dump(cfg_path)
    mpdoc = cfg.get("mp")
    if not mpdoc:
        raise SystemExit("Falta cfg/mp en el tablero: no se sabe desde cuándo sincronizar.")
    st = mpdoc["data"]
    until = until or (dt.datetime.now(ART).date() - dt.timedelta(days=1)).isoformat()
    since = (dt.date.fromisoformat(st["ultimo"]) + dt.timedelta(days=1)).isoformat()
    result = {"since": since, "until": until, "ops": [], "nuevos": [], "bandeja": [],
              "duplicados": 0}
    if since > until:
        result["msg"] = "Nada que sincronizar: ya está al día."
        json.dump(result, open(out_path, "w"), ensure_ascii=False, indent=1)
        print(result["msg"])
        return

    movs = movements(since, until, wait_min)
    vistos = set(st.get("vistos", []))
    reglas = st.get("reglas", {})
    bandeja = list(st.get("bandeja", []))
    en_bandeja = {b["mpid"] for b in bandeja}

    # filas del tablero pagadas con MP, para no duplicar lo cargado a mano
    manual = []
    for mes, o in tx.items():
        for a in o["data"].get("items", []):
            if a[5] == "MP" and not (len(a) > 8 and a[8]):
                manual.append({"date": a[1], "amt": abs(float(a[6])), "in": a[4] == "ing",
                               "used": False})

    def is_manual_dup(m):
        md = dt.date.fromisoformat(m["date"])
        for e in manual:
            if e["used"] or e["in"] != (m["dir"] == "in") or abs(e["amt"] - m["amt"]) >= 1:
                continue
            if abs((dt.date.fromisoformat(e["date"]) - md).days) <= 2:
                e["used"] = True
                return True
        return False

    new_by_month = {}
    for m in movs:
        if m["mpid"] in vistos or m["mpid"] in en_bandeja:
            continue
        vistos.add(m["mpid"])
        if is_manual_dup(m):
            result["duplicados"] += 1
            continue
        c = classify(m, reglas)
        if c is None:
            bandeja.append(m)
            result["bandeja"].append(m)
            continue
        cat, tipo, desc = c
        if cat == "ignorar":
            continue
        # un ingreso que se clasifica como gasto (p. ej. un amigo que devuelve su
        # parte del asado) resta del gasto; una salida clasificada como ingreso, igual
        sign = 1 if (m["dir"] == "in") == (tipo == "ing") else -1
        new_by_month.setdefault(m["date"][:7], []).append(
            [None, m["date"], desc, cat, tipo, "MP", round(sign * m["amt"], 2), "", m["mpid"]])

    for mes, rows in sorted(new_by_month.items()):
        o = tx.get(mes)
        items = list(o["data"].get("items", [])) if o else []
        n = 0
        for a in items:
            try:
                n = max(n, int(str(a[0]).split("-")[-1].lstrip("n") or 0))
            except ValueError:
                pass
        for r in rows:
            n += 1
            r[0] = f"{mes[5:]}-{n:03d}"
            items.append(r)
            result["nuevos"].append(r)
        op = {"op": "set", "path": f"tx/{mes}", "data": {"items": items}}
        if o:
            op["ifVersion"] = o["version"]
        result["ops"].append(op)

    # se guardan los ids de los últimos 120 días para no repetir
    corte = (dt.date.fromisoformat(until) - dt.timedelta(days=120)).isoformat()
    fechas = {m["mpid"]: m["date"] for m in movs}
    keep = sorted(v for v in vistos if fechas.get(v, until) >= corte or v not in fechas)
    keep = keep[-3000:]
    new_st = dict(st)
    new_st.update({"ultimo": until, "vistos": keep, "bandeja": bandeja,
                   "sincronizado": dt.datetime.now(ART).isoformat(timespec="minutes")})
    result["ops"].append({"op": "set", "path": "cfg/mp", "data": new_st,
                          "ifVersion": mpdoc["version"]})
    json.dump(result, open(out_path, "w"), ensure_ascii=False, indent=1)
    print(f"Período {since} a {until}: {len(movs)} movimientos de Mercado Pago, "
          f"{len(result['nuevos'])} cargados solos, {len(result['bandeja'])} a revisar, "
          f"{result['duplicados']} ya estaban en el tablero. Plan en {out_path}")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("--tx", required=True)
    p.add_argument("--cfg", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--until", help="último día a incluir (por defecto, ayer)")
    p.add_argument("--wait", type=int, default=50,
                   help="minutos máximos de espera del reporte de Mercado Pago (por defecto 50)")
    m = sub.add_parser("movs", help="solo lista los movimientos de un período")
    m.add_argument("since")
    m.add_argument("until")
    a = ap.parse_args()
    if a.cmd == "plan":
        plan(a.tx, a.cfg, a.out, a.until, a.wait)
    else:
        json.dump(movements(a.since, a.until), sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
