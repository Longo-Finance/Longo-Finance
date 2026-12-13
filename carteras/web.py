"""Datos de la web "Longo Finance — Carteras" a partir de los resúmenes de Nasini (sin la planilla de Excel).

  python3 carteras/web.py --hoy DIR_HOY --anterior DIR_ANT --costos costos.json --catalogo carteras/catalogo.json \
      [--movimientos DIR_MOV] --salida data.js --costos-salida costos_nuevo.json

DIR_HOY / DIR_ANT: carpetas con posiciones_<cta>_<AAAAMMDD>.txt (las deja nasini.py diario en Drive Nasini/posiciones).
costos.json: {"fecha": "...", "cost": {cta: {ticker: [precio_prom, moneda]}}} (las cantidades previas salen del resumen anterior).
Escribe data.js (window.D_DATA = {...}) y los costos actualizados con las compras del día.
"""
import argparse, datetime as dt, glob, json, pathlib, re, sys

CUENTAS = ["11200", "11750", "11287", "11587", "11710", "11054"]
NUM = r"[\d.]+,\d+"
ITEM = re.compile(
    r"^(?:\[(?P<code>[^\]]+)\]\s*)?(?P<desc>.*?)\s*(?P<lugar>\S+/\S+)\s+(?P<estado>Disponible|Garantía|Bloqueado|\S+)\s+"
    rf"(?P<liq>{NUM}) [AD]\s+(?P<tot>{NUM}) (?P<ts>[AD])\s+(?:\((?P<pxd>\d+/\d+)\)\s+)?(?P<px>{NUM}|[\d.]+|S/C)\s+"
    rf"(?P<imp>{NUM}) (?P<is>[AD])")
GRUPO = re.compile(r"^(?P<g>.+?) Estado Total Precio Importe")
SECC = re.compile(r"^Posiciones con cotización en .*\((?P<m>ARS|USD|USDC|USDL)\)(?:.*ARS (?P<tc>[\d.,]+))?")


def n(t):
    return float(t.replace(".", "").replace(",", "."))


def leer(texto):
    """Resumen de Posiciones (texto) -> {"s": {moneda: [[grupo, total, [items]]]}, "tot": {...}, "tc": x, "fecha": "dd/mm/aaaa"}."""
    s, tot, tcs = {}, {}, {}
    sec = grupo = None
    buf = []
    fecha = (re.search(r"Resumen de Posiciones al (\d\d/\d\d/\d{4})", texto) or [None, None])[1]
    for linea in texto.splitlines():
        linea = linea.strip()
        m = SECC.match(linea)
        if m:
            sec, grupo, buf = m["m"], None, []
            s.setdefault(sec, [])
            if m["tc"]:
                tcs[sec] = n(m["tc"])
            continue
        m = re.match(r"^Total (?:Pesos ARS|Dólares USD|Dólares cable USDC|Dólares Garantía ROFEX USDL|Dólares \S+ USDL) (" + NUM + r") ([AD])", linea)
        if m and sec:
            tot[sec] = n(m[1]) * (-1 if m[2] == "D" else 1)
            continue
        m = re.match(r"^(ARS|USD) (" + NUM + r") ([AD])Total general", linea)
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
        code, desc = m["code"] or "", m["desc"].strip()
        sg = lambda v, d: n(v) * (-1 if d == "D" else 1)
        qty, imp = sg(m["tot"], m["ts"]), sg(m["imp"], m["is"])
        px = None if m["px"] == "S/C" else n(m["px"]) if "," in m["px"] else float(m["px"].replace(".", ""))
        pxd = f"({m['pxd']})" if m["pxd"] else None
        est = {"Disponible": "D", "Garantía": "G"}.get(m["estado"], m["estado"][:1])
        if code.startswith("*"):                      # ECHEQ
            emisor = desc.split(" [")[0].strip()
            vto = (re.search(r"Vto\. (\d\d/\d\d/\d{4})", desc) or [None, ""])[1]
            liq = (re.search(r"Liq\. (\d\d/\d\d/\d{4})", desc) or [None, ""])[1]
            it = [code, "", emisor, m["lugar"], est, qty, pxd, px, imp, vto, liq]
        elif not code:                                 # dinero / caución
            it = ["", "", desc, m["lugar"], est, qty, pxd, px, imp]
        else:
            if " - " in desc:
                tk, nombre = desc.split(" - ", 1)
            else:
                tk, nombre = (code if not desc else desc.split()[0]), desc
            it = ["", tk.strip(), nombre.strip(), m["lugar"], est, qty, pxd, px, imp]
        g = s[sec][-1]
        g[2].append(it)
        g[1] += imp
    tc = tcs.get("USD") or tcs.get("USDC")
    for k, v in list(tot.items()):
        if k in ("USD", "USDC", "USDL") and tc:
            tot[k + "_ARS"] = v * (tcs.get(k) or tc)
    tot.setdefault("ARS", 0.0)
    s = {k: [g for g in v if g[2]] for k, v in s.items()}
    return {"s": {k: v for k, v in s.items() if v}, "tot": tot, "tc": tc, "tcs": tcs, "fecha": fecha}


def es_bono(g):
    return bool(re.search(r"Títulos|Obligaciones|Letras", g))


def unidad(g, it):
    """Precio por unidad como lo usa la web: bonos por 1 VN (precio/100)."""
    if it[0] or it[7] is None or g in ("Cauciones", "Dinero", "Moneda en ARS"):
        return None
    return it[7] / 100 if es_bono(g) else it[7]


def clase(g):
    if g == "Acciones":
        return "Acciones"
    if g == "Cedears":
        return "CEDEARs"
    if g == "Futuros":
        return "Futuros"
    return "Bonos" if es_bono(g) else None


def archivo(carpeta, cta):
    fs = sorted(glob.glob(str(pathlib.Path(carpeta) / f"posiciones_{cta}_*.txt")))
    return fs[-1] if fs else None


def compras_del_dia(dir_mov, cta, fecha):
    """Compras y ventas concertadas en 'fecha' (dd/mm/aaaa) según los movimientos del día."""
    if not dir_mov:
        return []
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "nasini-auto"))
    import nasini
    ops = []
    for f in sorted(glob.glob(str(pathlib.Path(dir_mov) / f"movimientos_{cta}_*.txt")))[-1:]:
        for m in nasini.separar_movimientos(pathlib.Path(f).read_text(encoding="utf-8")):
            if m["Tipo"] in ("Compra", "Venta") and m["Fecha conc."] == fecha:
                esp = m["Especie"] or (re.search(r"\[([^\]]+)\]", m["Descripción"] or "") or [None, ""])[1]
                ops.append({"cta": cta, "tk": esp, "tipo": m["Tipo"], "q": m["Cantidad"] or 0, "px": m["Precio / tasa"] or 0,
                            "neto": m["Neto"] or 0, "bruto": m["Bruto"], "bol": m["Comprobante"], "fecha": m["Fecha conc."],
                            "liq": m["Fecha liq."] or "", "mon": m["Moneda"]})
    return ops


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hoy", required=True); ap.add_argument("--anterior", required=True)
    ap.add_argument("--costos", required=True); ap.add_argument("--catalogo", required=True)
    ap.add_argument("--movimientos"); ap.add_argument("--salida", required=True); ap.add_argument("--costos-salida", required=True)
    A = ap.parse_args()
    costos = json.loads(pathlib.Path(A.costos).read_text(encoding="utf-8"))
    cat = json.loads(pathlib.Path(A.catalogo).read_text(encoding="utf-8"))
    cost, qty_prev = costos.get("cost", {}), {}
    pos, prev, ops, avisos = {}, {}, [], []
    fecha = fecha_ant = None
    tc = None
    for cta in CUENTAS:
        fh, fa = archivo(A.hoy, cta), archivo(A.anterior, cta)
        if not fh:
            avisos.append(f"{cta}: no está el resumen de posiciones de hoy")
            continue
        p = leer(pathlib.Path(fh).read_text(encoding="utf-8"))
        fecha = fecha or p["fecha"]
        tc = tc or p["tc"]
        if fa:
            pa = leer(pathlib.Path(fa).read_text(encoding="utf-8"))
            fecha_ant = fecha_ant or pa["fecha"]
            qa = qty_prev.setdefault(cta, {})
            for grupos in pa["s"].values():
                for g, _, its in grupos:
                    for it in its:
                        k = it[0].lstrip("*") if it[0] else it[1]
                        if k:
                            qa[k] = qa.get(k, 0) + it[5]
                        u = unidad(g, it)
                        if u and it[1]:
                            prev.setdefault(it[1], u)
        pos[cta] = p
    tc = tc or 0
    for cta, p in pos.items():
        p["tc"] = {"fecha": fecha[:5] if fecha else "", "val": p["tc"] or tc}
        p["totNasini"] = dict(p["tot"])
        if "USDL" in p["tcs"]:
            p["tcUSDL"] = {"fecha": fecha[:5], "val": p["tcs"]["USDL"]}
        p.pop("tcs"); p.pop("fecha")
    # costos: se actualizan con las compras del día (precio promedio ponderado)
    qty_hoy = {}
    for cta, p in pos.items():
        q = qty_hoy.setdefault(cta, {})
        for grupos in p["s"].values():
            for g, _, its in grupos:
                for it in its:
                    k = it[0].lstrip("*") if it[0] else it[1]
                    if k:
                        q[k] = q.get(k, 0) + it[5]
                    c = clase(g)
                    if it[1] and c and it[1] not in cat["cls"]:
                        cat["cls"][it[1]] = c
                    if it[1] and it[1] not in cat["info"]:
                        cat["info"][it[1]] = {"sec": None, "vto": "", "nm": it[2]}
    for cta in pos:
        for o in compras_del_dia(A.movimientos, cta, fecha):
            ops.append({k: o[k] for k in ("cta", "tk", "tipo", "q", "px", "neto", "bol", "fecha", "liq")})
            if o["tipo"] != "Compra" or not o["q"]:
                continue
            k = o["tk"].lstrip("*")
            unit = abs(o["bruto"] if o["bruto"] is not None else o["neto"]) / o["q"]
            mon = "USD" if o["mon"] in ("USD", "USDC") else "ARS"
            q0 = (qty_prev.get(cta) or {}).get(k, 0)
            c0 = (cost.get(cta) or {}).get(k)
            if c0 and q0 > 0:
                unit = (c0[0] * q0 + unit * o["q"]) / (q0 + o["q"])
            cost.setdefault(cta, {})[k] = [unit, mon]
            qty_prev.setdefault(cta, {})[k] = q0 + o["q"]
    D = {"fecha": fecha, "fechaAnt": fecha_ant, "tc": tc, "tcFecha": fecha[:5] if fecha else "",
         "nota": f"Resumen de Posiciones Nasini al {fecha}; variación del día contra el resumen del {fecha_ant}. "
                 "Costos: precio promedio de compra, actualizado con las compras de Nasini." + (" " + "; ".join(avisos) if avisos else ""),
         "pos": pos, "cost": cost, "cls": cat["cls"], "info": cat["info"], "prev": prev, "ops": ops}
    pathlib.Path(A.salida).write_text("window.D_DATA = " + json.dumps(D, ensure_ascii=False) + ";\n", encoding="utf-8")
    pathlib.Path(A.costos_salida).write_text(json.dumps({"fecha": fecha, "cost": cost, "qty": qty_hoy}, ensure_ascii=False, indent=1), encoding="utf-8")
    pathlib.Path(A.catalogo).write_text(json.dumps(cat, ensure_ascii=False, indent=1), encoding="utf-8")
    for cta, p in pos.items():
        t = p["tot"]
        print(cta, "general ARS", round(t.get("generalARS", 0)), "| suma ítems", round(sum(g[1] * (1 if m == "ARS" else (p["tc"]["val"] or 0)) for m, gs in p["s"].items() for g in gs)))
    for a in avisos:
        print("AVISO", a)
    print(resumen_cierre(D))


def resumen_cierre(D):
    """Texto corto para el aviso del cierre: movimientos, patrimonio, aforo, ECHEQs y variaciones fuertes."""
    tc, L = D["tc"], ["RESUMEN"]
    hoy = dt.datetime.strptime(D["fecha"], "%d/%m/%Y").date()
    por_cta = {}
    for o in D["ops"]:
        por_cta.setdefault(o["cta"], []).append(f'{o["tipo"]} {o["tk"]} {abs(o["q"]):,.0f}'.replace(",", "."))
    for cta in D["pos"]:
        L.append(f"{cta}: " + ("; ".join(por_cta[cta]) if cta in por_cta else "sin operaciones de títulos"))
    tot = sum(p["tot"].get("generalARS", 0) for p in D["pos"].values())
    L.append(f"Patrimonio total ARS {tot/1e6:,.1f} M (US$ {tot/tc/1e3:,.0f} K)".replace(",", "X").replace(".", ",").replace("X", "."))
    for cta in ("11287", "11587"):
        p = D["pos"].get(cta)
        if not p:
            continue
        cau = bonos = 0.0
        for mon, gs in p["s"].items():
            fx = 1 if mon == "ARS" else tc
            for g, gt, its in gs:
                if g == "Cauciones" and mon == "ARS":
                    cau -= gt
                elif re.search("Títulos|Obligaciones", g):
                    bonos += gt * fx
        if bonos:
            pct = cau / bonos * 100
            lado = "ALERTA: sobre 90%" if pct > 90 else "bajo 80% (margen sin usar)" if pct < 80 else "en rango 80-90%"
            L.append(f"Aforo {cta}: {pct:.1f}% {lado}")
    vencen = []
    for cta, p in D["pos"].items():
        for gs in p["s"].values():
            for g, gt, its in gs:
                for it in its:
                    if it[0].startswith("*") and len(it) > 9 and it[9]:
                        v = dt.datetime.strptime(it[9], "%d/%m/%Y").date()
                        if 0 <= (v - hoy).days <= 7:
                            vencen.append(f"{cta} {it[2].split()[0]} vto {it[9][:5]} ${it[5]/1e6:.1f} M")
    L.append("ECHEQs que vencen en 7 días: " + ("; ".join(vencen) if vencen else "ninguno"))
    return "\n".join(L)


if __name__ == "__main__":
    main()
