"""Concilia el resultado del mes (Dietz de Nasini) con posiciones inicial/final y movimientos."""
import collections, datetime as dt, json, pathlib, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "nasini-auto"))
import posiciones as P

CLASE = {"Acciones": "Acciones AR", "Cedears": "CEDEARs", "ECHEQs en ARS": "Cheques (ECHEQ)",
         "Moneda en ARS": "Dólares", "Cupones": "Bonos y letras"}


def clase_de(sec):
    if sec in CLASE:
        return CLASE[sec]
    if "Títulos Públicos" in sec or "Obligaciones" in sec or "Letras" in sec:
        return "Bonos y letras"
    if "Fondos" in sec or "FCI" in sec:
        return "Fondos (FCI)"
    return sec


def num(t):
    return float(t.replace(".", "").replace(",", ".").replace("%", "").split()[0]) * (-1 if t.strip().endswith("D") else 1)


def dietz_fila(d, cuenta, desde, hasta):
    for f in d[cuenta]["dietz"]["filas"]:
        if f[0] == cuenta and f[2] == desde and f[3] == hasta:
            return {"vi": num(f[5]), "fondeo": num(f[6]), "vf": num(f[7]), "res": num(f[8]),
                    "pct": float(f[9].replace("%", "").replace(",", "."))}
    raise KeyError(cuenta)


def conciliar(cuenta, pos_ini, pos_fin, movs, dz, ini, fin, mep_def=(None, None)):
    """pos_*: resultado de posiciones.leer; movs: lista de nasini.separar_movimientos; ini/fin: date."""
    m0, m1 = pos_ini["mep"] or mep_def[0], pos_fin["mep"] or mep_def[1]
    en_mes = [m for m in movs if m["Fecha conc."] and ini < dt.datetime.strptime(m["Fecha conc."], "%d/%m/%Y").date() <= fin]
    lineas = collections.OrderedDict()
    det = {}                                    # resultado por ticker
    activos = collections.defaultdict(lambda: {"vi": 0.0, "vf": 0.0, "clase": "", "flujo": 0.0, "q0": 0, "q1": 0, "p0": None, "p1": None})
    for tag, pos, mep in (("vi", pos_ini, m0), ("vf", pos_fin, m1)):
        for it in pos["items"]:
            a = activos[it["ticker"]]
            a[tag] += P.valor_ars(it, mep)
            a["clase"] = clase_de(it["seccion"])
            a["q0" if tag == "vi" else "q1"] += it["cantidad"]
            a["p0" if tag == "vi" else "p1"] = it["precio"]
            a["nombre"] = it["nombre"]
    codigo_a_ticker = {it["codigo"]: it["ticker"] for p in (pos_ini, pos_fin) for it in p["items"]}
    comis = 0.0
    fut = 0.0
    divs = collections.defaultdict(float)
    otros_gastos = 0.0
    fondeo_mov = 0.0
    caucion = collections.defaultdict(float)
    usdl_tc = None
    ars_div = sum(m["Neto"] for m in en_mes if m["Tipo"] == "Divisas" and m["Moneda"] == "ARS")
    usdl_div = sum(m["Neto"] for m in en_mes if m["Tipo"] == "Divisas" and m["Moneda"] == "USDL")
    if usdl_div:
        usdl_tc = abs(ars_div / usdl_div)
    ventas, compras = [], []
    for m in en_mes:
        t, neto, mon = m["Tipo"], m["Neto"] or 0.0, m["Moneda"]
        fx = 1 if mon == "ARS" else (usdl_tc or m1) if mon == "USDL" else m1
        esp = m["Especie"] or (re.search(r"\[([^\]]+)\]", m["Descripción"] or "") or [None, None])[1]
        esp = codigo_a_ticker.get(esp, esp)
        if esp and esp.startswith("*MAV"):
            esp = "ECHEQ"
        bruto = m["Bruto"] if m["Bruto"] is not None else neto
        if "s/CL" in (m["Descripción"] or "") and "ECHEQ" in activos:
            activos["ECHEQ"]["flujo"] += bruto       # cobro de ECHEQ (neto de la retención de ganancias)
            otros_gastos += neto - bruto
        elif t in ("Compra", "Venta") and esp and not esp.startswith(("DLR", "WTI", "ORO", "RFX")):
            a = activos[esp]
            if not a["clase"]:
                a["clase"] = "Bonos y letras"
                a["nombre"] = esp
            a["flujo"] += bruto * fx
            comis += (neto - bruto) * fx
            (ventas if t == "Venta" else compras).append(m)
        elif t in ("Renta", "Renta / amortización") and esp in activos:
            activos[esp]["flujo"] += neto * fx       # cupón o amortización: parte del resultado del bono
        elif t in ("Compra", "Venta") or t.startswith("Futuros"):
            fut += neto * fx                   # futuros: aranceles en ARS y diferencias diarias en USDL
        elif t in ("Dividendo", "Renta", "Renta / amortización"):
            divs[esp] += neto * fx
        elif t.startswith("Caución"):
            caucion[mon] += neto
        elif t in ("Transferencia", "Retiro", "Aporte"):
            fondeo_mov += neto * fx
        elif t in ("Divisas", "Márgenes MtR", "Garantías"):
            pass                               # pases entre monedas/subcuentas: no son resultado
        else:
            otros_gastos += neto * fx
    # resultado por clase
    por_clase = collections.defaultdict(float)
    for tk, a in activos.items():
        r = a["vf"] - a["vi"] + a["flujo"]
        if a["clase"] == "Dólares":
            continue
        por_clase[a["clase"]] += r
        det[tk] = {"clase": a["clase"], "res": r, "vi": a["vi"], "vf": a["vf"], "q0": a["q0"], "q1": a["q1"],
                   "p0": a["p0"], "p1": a["p1"], "nombre": a.get("nombre", "")}
    for c in ("Acciones AR", "CEDEARs", "Bonos y letras", "Cheques (ECHEQ)", "Fondos (FCI)"):
        if c in por_clase:
            lineas[c] = por_clase[c]
    if divs:
        lineas["Dividendos y rentas"] = sum(divs.values())
    if abs(fut) > 1:
        lineas["Futuros"] = fut
    # caución: Nasini registra apertura y cierre con la misma fecha de concertación y valúa la deuda
    # al monto de cierre, así que el costo del mes es la suma de los flujos concertados en el mes
    def saldo(pos, mon, sec):
        return sum(d["valor"] for d in pos["dinero"] if d["moneda"] == mon and d["seccion"] == sec)
    c_ars = caucion["ARS"]
    if abs(c_ars) > 1:
        lineas["Caución en pesos"] = c_ars
    c_usd = caucion["USD"]
    if abs(c_usd) > 0.01:
        lineas["Caución en dólares"] = c_usd * m1
    # dólar: efecto de la suba del MEP sobre saldos en USD al inicio (dinero + caución + 'Moneda')
    usd_ini = sum(d["valor"] for d in pos_ini["dinero"] if d["moneda"] in ("USD", "USDC"))
    usd_ini += sum(it["cantidad"] for it in pos_ini["items"] if clase_de(it["seccion"]) == "Dólares")
    if abs(usd_ini) > 1 and m0 and m1:
        nombre = "Dólar s/ deuda en USD" if usd_ini < 0 else "Suba del dólar"
        lineas[nombre] = usd_ini * (m1 - m0)
    # Nasini valúa los retiros/aportes en USD al tipo de cambio del día; la diferencia contra el MEP de cierre
    # es parte del efecto dólar del mes
    dif_fondeo = fondeo_mov - dz["fondeo"]
    if abs(dif_fondeo) > 1:
        clave = next((k for k in lineas if k.startswith(("Dólar", "Suba del dólar"))), "Dólar s/ retiros en USD")
        lineas[clave] = lineas.get(clave, 0.0) + dif_fondeo
    if abs(comis) > 1:
        lineas["Comisiones"] = comis
    if abs(otros_gastos) > 1:
        lineas["Gastos y retenciones"] = otros_gastos
    suma = sum(lineas.values())
    return {"lineas": lineas, "residuo": dz["res"] - suma, "suma": suma, "detalle": det, "divs": dict(divs),
            "mep0": m0, "mep1": m1, "fondeo_mov": fondeo_mov, "ventas": ventas, "compras": compras,
            "dif_val_ini": dz["vi"] - (pos_ini["total_ars"] or 0), "dif_val_fin": dz["vf"] - (pos_fin["total_ars"] or 0),
            "caucion_saldo_fin": saldo(pos_fin, "ARS", "Cauciones") + saldo(pos_fin, "USD", "Cauciones") * m1}
