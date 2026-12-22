#!/usr/bin/env python3
"""Informe trimestral o anual de cartera (PDF A4) con benchmark contra los principales indicadores.

  python3 periodo.py --datos "Nasini automático/periodos/2026-T4" [--salida DIR] [--textos textos.json] [--cuentas 11200,11710]

--datos tiene el datos.json que deja `nasini.py periodo` (Dietz en pesos y en dólares, mes a mes y total, por cuenta)
y las posiciones finales (posiciones_<cta>_<AAAAMMDD>.txt). Los indicadores se bajan de fuentes oficiales y públicas:
INDEC (inflación), BCRA (tasa de depósitos a 30 días), Banco Nación y BYMA (dólar oficial y MEP) vía ArgentinaDatos,
JP Morgan (riesgo país) y BYMA vía Rava (Merval y CEDEAR del S&P 500).

textos.json (opcional, en la carpeta de datos o con --textos): por cuenta {"cliente", "resumen", "reco"} y en "_comun"
{"contexto": texto del período}. Lo que falta se escribe solo con los números. El anual agrega la página de
perspectivas del año siguiente (perspectivas_AAAA.json, junto a este archivo).
Los PDF se llaman "Informe 4º trimestre 2026 - <cliente> (cta N).pdf" / "Informe anual 2026 - …": así el portal de
clientes los reconoce y se los muestra a cada cuenta.
"""
import argparse, collections, datetime as dt, html, json, math, os, pathlib, re, sys, urllib.request

AQUI = pathlib.Path(__file__).resolve().parent
sys.path[:0] = [str(AQUI), str(AQUI.parent / "nasini-auto"), str(AQUI.parent)]
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
ORD = {1: "1er", 2: "2º", 3: "3er", 4: "4º"}
AZUL, VERDE, ORO, GRIS, ROJO = "#13283f", "#2a9d8f", "#d4a03a", "#9aa8b5", "#b8312f"
e = lambda t: html.escape(str(t))
# En el robot de GitHub el registro es visible para quien vea el repositorio: no se escriben nombres ni rentabilidades.
RESERVADO = bool(os.environ.get("GITHUB_ACTIONS"))
def log(*a):
    if not RESERVADO:
        print(*a)


# ---------------------------------------------------------------- formato
def num_ar(v, d=1):
    return f"{v:,.{d}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def M(v, signo=False, dec=1):
    s = "−" if v < 0 else ("+" if signo and v > 0 else "")
    return f"{s}$ {num_ar(abs(v) / 1e6, dec)} M"


def P(v, signo=True, dec=1):
    if v is None:
        return "—"
    s = "−" if v < 0 else ("+" if signo and v > 0 else "")
    return f"{s}{num_ar(abs(v), dec)}%"


def num(s):
    """'336.343.147,68 A' -> 336343147.68 ; 'D' = débito (negativo en resultado)."""
    s = str(s).strip()
    neg = s.endswith(" D") and not s.startswith("-")
    v = float(re.sub(r"[^\d,\-]", "", s).replace(",", ".") or 0)
    return -v if neg else v


def pct(s):
    try:
        return float(str(s).replace("%", "").replace(",", "."))
    except ValueError:
        return None


def fecha(s):
    return dt.datetime.strptime(s, "%d/%m/%Y").date()


# ---------------------------------------------------------------- datos de mercado
def bajar(url, txt=False):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=40) as r:
        b = r.read().decode("utf-8-sig")
    return b if txt else json.loads(b)


def serie_rava(t):
    """Cierre diario de BYMA (Rava, descarga de históricos): [(fecha, cierre)]."""
    out = []
    for l in bajar("https://www.rava.com/perfil/descarga-historicos/" + t, txt=True).splitlines()[1:]:
        c = l.split(",")
        i = next((k for k, v in enumerate(c) if re.fullmatch(r"\d{4}-\d\d-\d\d", v)), -1)
        if i > 0 and float(c[i - 1] or 0) > 0:
            out.append((dt.date.fromisoformat(c[i]), float(c[i - 1])))
    return ajustar_ratio(out)


def ajustar_ratio(s):
    """Los CEDEARs cambian de ratio y las acciones hacen splits: un salto de más de 40% en un día se toma como cambio
    de ratio y se reexpresa la historia anterior, para que el gráfico y la variación del período no lo cuenten."""
    out = list(s)
    for i in range(len(out) - 1, 0, -1):
        r = out[i][1] / out[i - 1][1]
        if r > 1.6 or r < 1 / 1.6:
            out[:i] = [(f, v * r) for f, v in out[:i]]
    return out


def al(serie, d):
    """Último valor de la serie con fecha <= d."""
    v = None
    for f, x in serie:
        if f > d:
            break
        v = x
    return v


def var(serie, ini, fin):
    a, b = al(serie, ini), al(serie, fin)
    return (b / a - 1) * 100 if a and b else None


def mercado(ini, fin, cache):
    """Indicadores del período. ini = primer día, fin = día siguiente al cierre. Se guarda en cache (macro.json)."""
    if cache.exists():
        m = json.loads(cache.read_text(encoding="utf-8"))
        if m.get("_rango") == [ini.isoformat(), fin.isoformat()] and m.get("_bajado", "") >= (dt.date.today() - dt.timedelta(days=3)).isoformat():
            return {k: ([(dt.date.fromisoformat(f), v) for f, v in s] if isinstance(s, list) and k[0] != "_" else s) for k, s in m.items()}
    AD = "https://api.argentinadatos.com/v1/"
    S = {}
    def cot(casa):
        return sorted((dt.date.fromisoformat(x["fecha"]), x["venta"]) for x in bajar(AD + "cotizaciones/dolares/" + casa) if x.get("venta"))
    pasos = {"inflacion": lambda: sorted((dt.date.fromisoformat(x["fecha"]), x["valor"]) for x in bajar(AD + "finanzas/indices/inflacion")),
             "plazo_fijo": lambda: sorted((dt.date.fromisoformat(x["fecha"]), x["valor"] * 100) for x in bajar(AD + "finanzas/tasas/depositos30Dias")),
             "oficial": lambda: cot("oficial"), "mep": lambda: cot("bolsa"),
             "riesgo": lambda: sorted((dt.date.fromisoformat(x["fecha"]), x["valor"]) for x in bajar(AD + "finanzas/indices/riesgo-pais")),
             "merval": lambda: serie_rava("MERVAL"), "spy": lambda: serie_rava("SPY")}
    for k, f in pasos.items():
        try:
            S[k] = f()
        except Exception as ex:
            print(f"  aviso: no se pudo bajar {k}: {ex}")
            S[k] = []
    desde = ini - dt.timedelta(days=400)
    S = {k: [(f, v) for f, v in s if f >= desde] for k, s in S.items()}
    S["_rango"], S["_bajado"] = [ini.isoformat(), fin.isoformat()], dt.date.today().isoformat()
    cache.write_text(json.dumps({k: ([(f.isoformat(), v) for f, v in s] if isinstance(s, list) and k[0] != "_" else s) for k, s in S.items()}), encoding="utf-8")
    return S


def indicadores(S, ini, fin):
    """Variación de cada indicador en el período (en %) y notas de cobertura."""
    cierre = fin - dt.timedelta(days=1)
    base = ini - dt.timedelta(days=1)
    meses = []
    d = ini
    while d < fin:
        meses.append((d.year, d.month))
        d = (d + dt.timedelta(days=32)).replace(day=1)
    infl_m = {(f.year, f.month): v for f, v in S["inflacion"]}
    pub = [m for m in meses if m in infl_m]
    infl = (math.prod(1 + infl_m[m] / 100 for m in pub) - 1) * 100 if pub else None
    # Plazo fijo: la TNA de depósitos a 30 días de cada día, capitalizada a diario.
    pf, tasa, d = 1.0, None, ini
    tasas = dict(S["plazo_fijo"])
    previas = [v for f, v in S["plazo_fijo"] if f < ini]
    tasa = previas[-1] if previas else None
    while d < fin:
        tasa = tasas.get(d, tasa)
        if tasa:
            pf *= 1 + tasa / 100 / 365
        d += dt.timedelta(days=1)
    mep = var(S["mep"], base, cierre)
    usd = lambda r: (1 + r / 100) / (1 + mep / 100) * 100 - 100 if r is not None and mep is not None else None
    I = {"infl": infl, "infl_meses": pub, "meses": meses, "pf": (pf - 1) * 100 if tasa else None, "oficial": var(S["oficial"], base, cierre), "mep": mep,
         "merval": var(S["merval"], base, cierre), "spy": var(S["spy"], base, cierre), "riesgo": (al(S["riesgo"], base), al(S["riesgo"], cierre)),
         "tna_ini": al(S["plazo_fijo"], base), "tna_fin": al(S["plazo_fijo"], cierre), "mep_ini": al(S["mep"], base), "mep_fin": al(S["mep"], cierre),
         "of_ini": al(S["oficial"], base), "of_fin": al(S["oficial"], cierre)}
    I["merval_usd"], I["spy_usd"], I["pf_usd"] = usd(I["merval"]), usd(I["spy"]), usd(I["pf"])
    I["infl_m"] = infl_m
    return I


# ---------------------------------------------------------------- cuentas
def dietz_filas(tabla):
    if not tabla or not tabla.get("filas"):
        return []
    out = []
    for f in tabla["filas"]:
        out.append({"cta": f[0], "nombre": f[1], "desde": fecha(f[2]), "hasta": fecha(f[3]), "dias": int(f[4]), "vi": num(f[5]),
                    "fondeo": num(f[6]), "vf": num(f[7]), "res": num(f[8]), "pct": pct(f[9])})
    return out


def cuenta(c, d, ini, fin):
    filas = dietz_filas(d.get("dietz"))
    total = next((f for f in filas if f["desde"] == ini and f["hasta"] == fin), None) or (max(filas, key=lambda f: f["dias"]) if filas else None)
    if not total:
        return None
    meses = [f for f in filas if f is not total and f["desde"].day == 1 and f["dias"] > 1]
    fu = dietz_filas(d.get("dietz_usd"))
    tu = next((f for f in fu if f["desde"] == total["desde"] and f["hasta"] == total["hasta"]), None)
    return {"cta": c, "total": total, "meses": meses, "usd": tu, "nombre": total["nombre"]}


def nombre_lindo(den):
    den = re.split(r"\s+i/o\s+", den, flags=re.I)[0].strip()
    if "," in den:
        ap, no = [x.strip() for x in den.split(",", 1)]
        den = f"{no} {ap}"
    chicas = {"de", "del", "la", "las", "los", "y", "e"}
    return " ".join((w.lower() if i and w.lower() in chicas else w.capitalize()) if w.isupper() or w.islower() else w for i, w in enumerate(den.split()))


def composicion(datos_dir, c, fin):
    """Composición al cierre desde la posición valuada de Nasini (si está)."""
    txt = datos_dir / f"posiciones_{c}_{fin:%Y%m%d}.txt"
    if not txt.exists():
        return []
    try:
        import posiciones as PZ, conciliar as C
    except Exception:
        return []
    pf = PZ.leer(txt.read_text(encoding="utf-8"))
    mep = pf.get("mep") or 0
    comp = collections.defaultdict(float)
    for it in pf["items"]:
        cl = C.clase_de(it["seccion"])
        comp["Dólares" if cl == "Dólares" else cl] += PZ.valor_ars(it, mep)
    for x in pf["dinero"]:
        if x["seccion"] == "Dinero" and x["valor"] > 0:
            comp["Pesos" if x["moneda"] == "ARS" else "Dólares"] += x["valor"] * (1 if x["moneda"] == "ARS" else mep)
    tot = sum(v for v in comp.values() if v > 0) or 1
    return [[k, round(v)] for k, v in sorted(comp.items(), key=lambda kv: -kv[1]) if v > 0.01 * tot]


# ---------------------------------------------------------------- gráficos (SVG)
def barras(grupos, ancho=520, alto=150):
    """Barras agrupadas por mes: grupos = [(etiqueta, [(serie, valor, color)])]."""
    vals = [v for _, s in grupos for _, v, _ in s if v is not None] or [0]
    hi, lo = max(max(vals), 0), min(min(vals), 0)
    pad = (hi - lo) * 0.15 or 1
    hi, lo = hi + pad, lo - (pad if lo < 0 else 0)
    iz, ab, ar = 30, 18, 8
    Y = lambda v: ar + (alto - ar - ab) * (hi - v) / (hi - lo)
    g = []
    for k in range(5):
        v = lo + (hi - lo) * k / 4
        g.append(f'<line x1="{iz}" x2="{ancho}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="#e4e9ee"/><text x="{iz - 4}" y="{Y(v) + 3:.1f}" text-anchor="end" class="ax">{num_ar(v, 1)}%</text>')
    g.append(f'<line x1="{iz}" x2="{ancho}" y1="{Y(0):.1f}" y2="{Y(0):.1f}" stroke="#9aa8b5"/>')
    n = len(grupos)
    ga = (ancho - iz) / max(n, 1)
    for i, (et, serie) in enumerate(grupos):
        bw = min(ga * 0.7 / max(len(serie), 1), 26)
        x0 = iz + ga * i + (ga - bw * len(serie)) / 2
        for j, (_, v, col) in enumerate(serie):
            if v is None:
                continue
            y1, y2 = sorted((Y(v), Y(0)))
            g.append(f'<rect x="{x0 + j * bw + 1:.1f}" y="{y1:.1f}" width="{bw - 2:.1f}" height="{max(y2 - y1, .6):.1f}" fill="{col}" rx="1"/>')
            g.append(f'<text x="{x0 + j * bw + bw / 2:.1f}" y="{(y1 - 2.5) if v >= 0 else (y2 + 7.5):.1f}" text-anchor="middle" class="vl">{num_ar(v, 1)}</text>')
        g.append(f'<text x="{iz + ga * i + ga / 2:.1f}" y="{alto - 4}" text-anchor="middle" class="ax">{e(et)}</text>')
    return f'<svg viewBox="0 0 {ancho} {alto}" class="graf">{"".join(g)}</svg>'


def lineas(series, ancho=250, alto=105, base100=False, sufijo="", dec=0, marca=None):
    """series = [(nombre, color, [(fecha, valor)])]. marca = (desde, hasta) sombrea el período del informe."""
    series = [(n, c, s) for n, c, s in series if len(s) > 1]
    if not series:
        return '<div class="sinDatos">Sin datos</div>'
    if base100:
        series = [(n, c, [(f, v / s[0][1] * 100) for f, v in s]) for n, c, s in series]
    f0 = min(s[0][0] for _, _, s in series); f1 = max(s[-1][0] for _, _, s in series)
    vs = [v for _, _, s in series for _, v in s]
    lo, hi = min(vs), max(vs)
    pad = (hi - lo) * 0.1 or abs(hi) * 0.05 or 1
    lo, hi = lo - pad, hi + pad
    iz, de, ar, ab = 2, 34, 6, 14
    X = lambda f: iz + (ancho - iz - de) * ((f - f0).days / max((f1 - f0).days, 1))
    Y = lambda v: ar + (alto - ar - ab) * (hi - v) / (hi - lo)
    g = []
    if marca:
        a, b = max(marca[0], f0), min(marca[1], f1)
        if b > a:
            g.append(f'<rect x="{X(a):.1f}" y="{ar}" width="{X(b) - X(a):.1f}" height="{alto - ar - ab}" fill="#eef6f4"/>')
    for k in range(4):
        v = lo + (hi - lo) * k / 3
        g.append(f'<line x1="{iz}" x2="{ancho - de}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="#e4e9ee"/><text x="{ancho - de + 3}" y="{Y(v) + 3:.1f}" class="ax">{num_ar(v, dec)}{sufijo}</text>')
    for f in (f0, f0 + (f1 - f0) / 2, f1):
        g.append(f'<text x="{X(f):.1f}" y="{alto - 3}" text-anchor="{"start" if f == f0 else "end" if f == f1 else "middle"}" class="ax">{MESES[f.month - 1][:3]} {f:%y}</text>')
    for n, c, s in series:
        pts = " ".join(f"{X(f):.1f},{Y(v):.1f}" for f, v in s)
        g.append(f'<polyline points="{pts}" fill="none" stroke="{c}" stroke-width="1.4" stroke-linejoin="round"/>')
    return f'<svg viewBox="0 0 {ancho} {alto}" class="graf">{"".join(g)}</svg>'


def bench_html(items):
    vals = [abs(v) for _, v, _ in items if v is not None]
    mx = max(vals) if vals else 1
    out = []
    for n, v, propia in items:
        if v is None:
            out.append(f'<div class="bf"><div class="bn">{e(n)}</div><div class="bt"><div class="b0l"></div></div><div class="bv">s/d</div></div>')
            continue
        w = abs(v) / mx * 48
        col = (ROJO if propia else "#e0928f") if v < 0 else (VERDE if propia else "#8cc5a8")
        izq = 50 - w if v < 0 else 50
        out.append(f'<div class="bf"><div class="bn{" b0" if propia else ""}">{e(n)}</div><div class="bt"><div class="bb" style="left:{izq:.1f}%;width:{max(w, .6):.1f}%;background:{col}"></div>'
                   f'<div class="b0l"></div></div><div class="bv {"neg" if v < 0 else "pos"}">{P(v)}</div></div>')
    return "".join(out)


# ---------------------------------------------------------------- textos automáticos
def resumen_auto(cta, I, nom_per, tu):
    t = cta["total"]
    r, infl = t["pct"], I["infl"]
    partes = [f"En el {nom_per} su cartera tuvo una rentabilidad de {P(r)} en pesos"]
    if tu and tu["pct"] is not None:
        partes[0] += f" y de {P(tu['pct'])} medida en dólares"
    partes[0] += "."
    if infl is not None:
        real = ((1 + r / 100) / (1 + infl / 100) - 1) * 100
        partes.append(f"Contra una inflación de {P(infl, False)}" + (" (hasta el último dato publicado)" if len(I["infl_meses"]) < len(I["meses"]) else "") +
                      f", el rendimiento real fue de {P(real)}: la cartera {'le ganó a' if real >= 0 else 'quedó por debajo de'} la suba de precios.")
    if I["mep"] is not None:
        partes.append(f"En el mismo lapso el dólar MEP varió {P(I['mep'])} y un plazo fijo a 30 días habría rendido {P(I['pf'])}.")
    if abs(t["fondeo"]) >= 5e4:
        partes.append(f"Hubo {'aportes' if t['fondeo'] > 0 else 'retiros'} netos por {M(abs(t['fondeo']))}, que no se cuentan como resultado.")
    return " ".join(partes)


def contexto_auto(I, nom_per):
    r0, r1 = I["riesgo"]
    p = []
    if I["infl"] is not None:
        ult = I["infl_meses"][-1] if I["infl_meses"] else None
        p.append(f"La inflación acumulada del {nom_per} fue de {P(I['infl'], False)}" + (f", con {num_ar(I['infl_m'][ult], 1)}% en {MESES[ult[1] - 1]}" if ult else "") + ".")
    if I["of_ini"] and I["of_fin"]:
        p.append(f"El dólar oficial pasó de $ {num_ar(I['of_ini'], 0)} a $ {num_ar(I['of_fin'], 0)} ({P(I['oficial'])}) y el MEP de $ {num_ar(I['mep_ini'], 0)} a $ {num_ar(I['mep_fin'], 0)} ({P(I['mep'])}).")
    if I["tna_ini"] and I["tna_fin"]:
        p.append(f"La tasa de los depósitos a 30 días se movió de {num_ar(I['tna_ini'], 1)}% a {num_ar(I['tna_fin'], 1)}% anual.")
    if r0 and r1:
        p.append(f"El riesgo país {'bajó' if r1 < r0 else 'subió'} de {num_ar(r0, 0)} a {num_ar(r1, 0)} puntos básicos.")
    if I["merval_usd"] is not None and I["spy_usd"] is not None:
        p.append(f"En dólares, el Merval rindió {P(I['merval_usd'])} y el S&P 500 {P(I['spy_usd'])}.")
    return " ".join(p)


# ---------------------------------------------------------------- HTML
CSS_EXTRA = """
.graf { width: 100%; height: auto; display: block }
.ax { font-size: 6.5px; fill: #6b7c8c } .vl { font-size: 6px; fill: #1d2b36 }
.ley2 { display: flex; gap: 5mm; font-size: 7pt; color: #6b7c8c; margin-top: 1mm } .ley2 i { display: inline-block; width: 3mm; height: 2mm; margin-right: 1.5mm; border-radius: 1px; vertical-align: 0 }
.grilla { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm 7mm }
.mini h4 { font-size: 8pt; margin-bottom: .5mm } .mini small { display: block; font-size: 6.3pt; color: #6b7c8c; margin-bottom: 1mm }
.mini .dato { font-family: "DejaVu Sans Mono", monospace; font-size: 8pt; float: right }
.tabla { width: 100%; border-collapse: collapse; font-size: 7.6pt } .tabla th { text-align: right; font-size: 6pt; letter-spacing: 1px; color: #6b7c8c; font-weight: 600; padding: 1mm; border-bottom: 1px solid #d5dde4 }
.tabla td { text-align: right; padding: 1.2mm 1mm; border-bottom: 1px solid #eef1f4; font-family: "DejaVu Sans Mono", monospace } .tabla td:first-child, .tabla th:first-child { text-align: left; font-family: inherit }
.dosb { display: flex; gap: 8mm } .dosb > div { flex: 1 }
.real { display: inline-block; padding: 1mm 3mm; border-radius: 10px; font-weight: 700; font-size: 8pt; margin-top: 2mm }
.real.pos { background: #e3f3ef } .real.neg { background: #f8e3e2 }
.persp p { text-align: justify; margin-bottom: 2mm } .persp .eje { border-top: 1px solid #d5dde4; padding-top: 2mm }
.persp .eje b { display: block; font-size: 8.8pt; margin-bottom: .8mm; color: #13283f }
.linea { display: flex; gap: 2mm; margin: 2mm 0 } .linea div { flex: 1; border-top: 3px solid #2a9d8f; padding-top: 1.5mm; font-size: 7pt } .linea b { display: block; font-size: 7.6pt }
.sinDatos { color: #6b7c8c; font-size: 7pt; padding: 6mm 0; text-align: center }
"""


def pie(fuentes):
    return ("<footer><b>Julian Longoni</b> · Agente Productor CNV · Matrícula N° 2936. Este informe es de carácter informativo y no constituye "
            "una recomendación de compra o venta ni una oferta de valores. Rendimientos pasados no garantizan resultados futuros. "
            f"Rentabilidad (Dietz modificado) y tenencias: Nasini S.A. Indicadores: {e(fuentes)}</footer>")


FUENTES = ("INDEC (IPC), BCRA (tasa de depósitos a 30 días), Banco Nación (dólar oficial), BYMA (dólar MEP, Merval y CEDEAR SPY) "
           "y JP Morgan (riesgo país), vía ArgentinaDatos y Rava Bursátil.")


def armar(cta, I, S, ini, fin, nom_per, titulo_per, txt, comun, persp, comp):
    import generar as G
    css = (AQUI / "estilo.css").read_text(encoding="utf-8") + CSS_EXTRA
    t, tu = cta["total"], cta["usd"]
    cierre = fin - dt.timedelta(days=1)
    cliente = txt.get("cliente") or nombre_lindo(cta["nombre"])
    r_usd = tu["pct"] if tu and tu["pct"] is not None else ((1 + t["pct"] / 100) / (1 + I["mep"] / 100) * 100 - 100 if I["mep"] is not None else None)
    real = ((1 + t["pct"] / 100) / (1 + I["infl"] / 100) - 1) * 100 if I["infl"] is not None else None
    falta_ipc = len(I["infl_meses"]) < len(I["meses"])
    en_pesos = [["Su cartera", t["pct"], True], ["Inflación (INDEC)" + ("*" if falta_ipc else ""), I["infl"], False], ["Plazo fijo 30 días", I["pf"], False],
                ["Dólar oficial", I["oficial"], False], ["Dólar MEP", I["mep"], False], ["Merval", I["merval"], False]]
    en_dol = [["Su cartera" + ("" if tu else " (est.)"), r_usd, True], ["Plazo fijo 30 días", I["pf_usd"], False], ["Merval", I["merval_usd"], False],
              ["S&P 500 (CEDEAR SPY)", I["spy_usd"], False]]
    f_val, f_sub = ("—", "sin movimientos") if abs(t["fondeo"]) < 5e4 else (M(t["fondeo"], signo=True), "aportes netos" if t["fondeo"] > 0 else "retiros netos")
    sc = "neg" if t["res"] < 0 else "pos"
    mep_fin = I["mep_fin"]
    resumen = txt.get("resumen") or resumen_auto(cta, I, nom_per, tu)
    h1 = f"""<section class="hoja">
 <header class="tapa"><div class="marca"><span class="logo">◖◗</span> Julian Longoni</div>
  <div class="sup">{e(titulo_per.upper())}</div><h1>{e(nom_per[0].upper() + nom_per[1:])}</h1>
  <div class="meta"><div><span>PREPARADO PARA</span><b>{e(cliente)}</b></div><div><span>CUENTA N°</span><b>{e(cta['cta'])}</b></div>
  <div><span>PERÍODO</span><b>{ini:%d/%m/%Y} al {cierre:%d/%m/%Y}</b></div></div>
  <svg class="onda" viewBox="0 0 600 30" preserveAspectRatio="none"><path d="M0 20 Q150 0 300 18 T600 14" fill="none" stroke="#2a9d8f" stroke-width="1.4" opacity=".7"/></svg></header>
 <div class="cuerpo">
  <h3>EL PERÍODO EN POCAS PALABRAS</h3><p class="resumen">{e(resumen)}</p>
  <div class="kpis">
   <div><span>VALOR AL {ini:%d/%m}</span><b>{e(M(t['vi'], dec=0))}</b><small>patrimonio inicial</small></div>
   <div><span>APORTES Y RETIROS</span><b>{e(f_val)}</b><small>{e(f_sub)}</small></div>
   <div><span>RESULTADO</span><b class="{sc}">{e(M(t['res'], signo=True))}</b><small class="{sc}">{e(P(t['pct'], dec=2))} en pesos</small></div>
   <div><span>VALOR AL {cierre:%d/%m}</span><b>{e(M(t['vf'], dec=0))}</b><small>{"≈ USD " + num_ar(t['vf'] / mep_fin / 1e3, 0) + " mil al MEP" if mep_fin else ""}</small></div>
  </div>
  {f'<span class="real {"pos" if real >= 0 else "neg"}">Rendimiento real (descontada la inflación): {P(real, dec=2)}</span>' if real is not None else ''}
  {f'<span class="real {"pos" if r_usd >= 0 else "neg"}" style="margin-left:2mm">En dólares MEP: {P(r_usd, dec=2)}</span>' if r_usd is not None else ''}
  <h3>CONTRA QUÉ COMPARAMOS</h3>
  <div class="dosb"><div><h4>En pesos</h4><div class="bench">{bench_html(en_pesos)}</div></div>
   <div><h4>En dólares MEP</h4><div class="bench">{bench_html(en_dol)}</div></div></div>
  <p class="nota">Variaciones punta a punta del período. La rentabilidad de la cartera es la de Nasini (Dietz modificado: descuenta aportes y retiros). Plazo fijo: tasa de depósitos a 30 días del BCRA capitalizada.
  {"En dólares, la cartera es la rentabilidad de Nasini con moneda de análisis USD." if tu else "En dólares, la cartera se estima con la variación del dólar MEP."}
  {"* Inflación hasta " + MESES[I['infl_meses'][-1][1] - 1] + " (último dato publicado por el INDEC)." if falta_ipc and I['infl_meses'] else ""}</p>
 </div>{pie(FUENTES)}</section>"""

    # Página 2: mes a mes y composición
    grupos = []
    for f in cta["meses"]:
        k = (f["desde"].year, f["desde"].month)
        grupos.append((MESES[k[1] - 1][:3].capitalize(), [("Cartera", f["pct"], VERDE), ("Inflación", I["infl_m"].get(k), GRIS)]))
    filas = "".join(f"<tr><td>{MESES[f['desde'].month - 1].capitalize()} {f['desde'].year}</td><td>{M(f['vi'], dec=1)}</td><td>{'—' if abs(f['fondeo']) < 5e4 else M(f['fondeo'], True)}</td>"
                    f"<td class=\"{'neg' if f['res'] < 0 else 'pos'}\">{M(f['res'], True)}</td><td class=\"{'neg' if f['pct'] < 0 else 'pos'}\">{P(f['pct'], dec=2)}</td>"
                    f"<td>{P(I['infl_m'].get((f['desde'].year, f['desde'].month)), False)}</td></tr>" for f in cta["meses"])
    comp_html = ""
    if comp:
        tot = sum(v for _, v in comp) or 1
        ley = "".join(f'<div class="lg"><span class="sw" style="background:{G.COLORES[i % 7]}"></span><div><b>{e(n)}</b><small>{e(M(v, dec=0))}</small></div>'
                      f'<span class="lp">{v / tot * 100:.0f}%</span></div>' for i, (n, v) in enumerate(comp))
        comp_html = f'<h3>CÓMO TERMINÓ COMPUESTA</h3><div class="comp">{G.dona(comp)}<div class="ley">{ley}</div></div><p class="nota">Activos valuados por Nasini al {cierre:%d/%m/%Y}, antes de restar la caución tomada.</p>'
    evo = [(f["desde"], f["vi"]) for f in cta["meses"]] + ([(cta["meses"][-1]["hasta"], cta["meses"][-1]["vf"])] if cta["meses"] else [])
    h2 = f"""<section class="hoja h2">
 <h3>MES A MES</h3>
 {barras(grupos) if grupos else '<div class="sinDatos">Sin detalle mensual</div>'}
 <div class="ley2"><span><i style="background:{VERDE}"></i>Su cartera</span><span><i style="background:{GRIS}"></i>Inflación del mes (INDEC)</span></div>
 <table class="tabla" style="margin-top:4mm"><thead><tr><th>MES</th><th>VALOR INICIAL</th><th>APORTES / RETIROS</th><th>RESULTADO</th><th>RENTABILIDAD</th><th>INFLACIÓN</th></tr></thead>
 <tbody>{filas}<tr><td><b>Período</b></td><td>{M(t['vi'], dec=1)}</td><td>{'—' if abs(t['fondeo']) < 5e4 else M(t['fondeo'], True)}</td><td class="{sc}"><b>{M(t['res'], True)}</b></td>
 <td class="{sc}"><b>{P(t['pct'], dec=2)}</b></td><td><b>{P(I['infl'], False)}</b></td></tr></tbody></table>
 <div class="dosb" style="margin-top:2mm"><div><h3>EVOLUCIÓN DEL PATRIMONIO</h3>{lineas([("Patrimonio", AZUL, [(f, v / 1e6) for f, v in evo])], ancho=250, alto=120, sufijo=" M", dec=1)}
  <p class="nota">Valor de la cuenta al inicio de cada mes y al cierre, en millones de pesos. Incluye aportes y retiros.</p></div>
  <div>{comp_html}</div></div>
 {pie(FUENTES)}</section>"""

    # Página 3: indicadores
    marca = (ini, cierre)
    contexto = comun.get("contexto") or contexto_auto(I, nom_per)
    desde12 = cierre - dt.timedelta(days=365)
    rec = lambda s: [(f, v) for f, v in s if f >= desde12]
    infl12 = sorted((dt.date(y, m, 1), v) for (y, m), v in I["infl_m"].items() if dt.date(y, m, 1) >= desde12.replace(day=1))
    infl_bar = barras([(MESES[f.month - 1][:3].capitalize(), [("i", v, VERDE if ini <= f < fin else GRIS)]) for f, v in infl12], ancho=250, alto=105) if infl12 else '<div class="sinDatos">Sin datos</div>'
    tabla_ind = [("Inflación (INDEC)", "—", "—", P(I["infl"], False)), ("Dólar oficial (BNA)", f"$ {num_ar(I['of_ini'], 0)}" if I["of_ini"] else "—", f"$ {num_ar(I['of_fin'], 0)}" if I["of_fin"] else "—", P(I["oficial"])),
                 ("Dólar MEP", f"$ {num_ar(I['mep_ini'], 0)}" if I["mep_ini"] else "—", f"$ {num_ar(I['mep_fin'], 0)}" if I["mep_fin"] else "—", P(I["mep"])),
                 ("Tasa depósitos 30 días (TNA)", f"{num_ar(I['tna_ini'], 1)}%" if I["tna_ini"] else "—", f"{num_ar(I['tna_fin'], 1)}%" if I["tna_fin"] else "—", f"rindió {P(I['pf'])}"),
                 ("Riesgo país (pb)", num_ar(I["riesgo"][0], 0) if I["riesgo"][0] else "—", num_ar(I["riesgo"][1], 0) if I["riesgo"][1] else "—",
                  (f"{I['riesgo'][1] - I['riesgo'][0]:+,.0f} pb".replace(",", ".") if all(I["riesgo"]) else "—")),
                 ("Merval (en pesos)", num_ar(al(S["merval"], ini - dt.timedelta(days=1)) or 0, 0), num_ar(al(S["merval"], cierre) or 0, 0), P(I["merval"])),
                 ("Merval en dólares MEP", "", "", P(I["merval_usd"])), ("S&P 500 en dólares (CEDEAR SPY)", "", "", P(I["spy_usd"]))]
    h3 = f"""<section class="hoja h2">
 <h3>CÓMO SE MOVIERON LOS INDICADORES</h3><p class="resumen" style="font-size:9.5pt">{e(contexto)}</p>
 <table class="tabla" style="margin-top:3mm"><thead><tr><th>INDICADOR</th><th>INICIO</th><th>CIERRE</th><th>VARIACIÓN</th></tr></thead><tbody>
 {"".join(f"<tr><td>{e(a)}</td><td>{e(b)}</td><td>{e(c)}</td><td>{e(d)}</td></tr>" for a, b, c, d in tabla_ind)}</tbody></table>
 <h3>ÚLTIMOS 12 MESES <span style="font-weight:400;letter-spacing:0;color:#6b7c8c">· sombreado: el período del informe</span></h3>
 <div class="grilla">
  <div class="mini"><h4>Inflación mensual</h4><small>IPC nacional, INDEC · % mensual</small>{infl_bar}</div>
  <div class="mini"><h4>Dólar oficial y MEP</h4><small>$ por dólar · <span style="color:{AZUL}">■</span> oficial (BNA) <span style="color:{ORO}">■</span> MEP (BYMA)</small>{lineas([("Oficial", AZUL, rec(S["oficial"])), ("MEP", ORO, rec(S["mep"]))], marca=marca)}</div>
  <div class="mini"><h4>Tasa de los depósitos a 30 días</h4><small>BCRA · TNA %</small>{lineas([("TNA", VERDE, rec(S["plazo_fijo"]))], sufijo="%", dec=1, marca=marca)}</div>
  <div class="mini"><h4>Riesgo país</h4><small>EMBI Argentina, JP Morgan · puntos básicos</small>{lineas([("Riesgo", ROJO, rec(S["riesgo"]))], marca=marca)}</div>
  <div class="mini"><h4>Merval en dólares MEP</h4><small>BYMA · base 100 hace un año</small>{lineas([("Merval", AZUL, dividir(rec(S["merval"]), S["mep"]))], base100=True, marca=marca)}</div>
  <div class="mini"><h4>S&amp;P 500 en dólares MEP</h4><small>CEDEAR SPY en BYMA · base 100 hace un año</small>{lineas([("SPY", VERDE, dividir(rec(S["spy"]), S["mep"]))], base100=True, marca=marca)}</div>
 </div>
 {pie(FUENTES)}</section>"""
    paginas = [h1, h2, h3]
    if persp:
        paginas.append(pagina_perspectivas(persp, comp, cta, txt))
    elif txt.get("reco"):
        paginas[-1] = paginas[-1].replace("<footer>", f'<div class="reco"><h3>NUESTRA RECOMENDACIÓN</h3><p>{e(txt["reco"])}</p></div><footer>', 1)
    return f'<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>{e(txt.get("_titulo", ""))}</title><style>{css}</style></head><body>{"".join(paginas)}</body></html>'


def dividir(serie, mep):
    out, m = [], dict(mep)
    ult = None
    for f, v in serie:
        ult = m.get(f, ult) or al(mep, f)
        if ult:
            out.append((f, v / ult))
    return out


def pagina_perspectivas(p, comp, cta, txt):
    ejes = "".join(f'<div class="eje"><b>{e(a)}</b><p>{e(b)}</p></div>' for a, b in p.get("ejes", []))
    hitos = "".join(f"<div><b>{e(a)}</b>{e(b)}</div>" for a, b in p.get("calendario", []))
    tot = sum(v for _, v in comp) or 0
    pesos = {n: v / tot * 100 for n, v in comp} if tot else {}
    aplic = []
    for clave, texto in p.get("aplicado", {}).items():
        peso = sum(v for n, v in pesos.items() if clave.lower() in n.lower())
        if peso >= 5:
            aplic.append(f"<li><b>{e(clave)} ({peso:.0f}% de su cartera):</b> {e(texto)}</li>")
    reco = txt.get("reco") or p.get("reco_general", "")
    return f"""<section class="hoja h2 persp">
 <h3>PERSPECTIVAS {e(p.get('anio', ''))}</h3>
 <p class="resumen" style="font-size:10pt">{e(p.get('sintesis', ''))}</p>
 <div class="porque" style="margin-top:3mm">{ejes}</div>
 {f'<h3>CALENDARIO A SEGUIR</h3><div class="linea">{hitos}</div>' if hitos else ''}
 {f'<h3>QUÉ SIGNIFICA PARA SU CARTERA</h3><ul style="padding-left:4mm">{"".join(aplic)}</ul>' if aplic else ''}
 {f'<div class="reco"><h3>NUESTRA RECOMENDACIÓN</h3><p>{e(reco)}</p></div>' if reco else ''}
 <p class="nota">{e(p.get('nota', ''))}</p>
 {pie(p.get('fuentes', FUENTES))}</section>"""


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--datos", required=True)
    ap.add_argument("--salida")
    ap.add_argument("--textos")
    ap.add_argument("--cuentas")
    ap.add_argument("--solo-html", action="store_true")
    a = ap.parse_args()
    D = pathlib.Path(a.datos)
    S_dir = pathlib.Path(a.salida) if a.salida else D
    S_dir.mkdir(parents=True, exist_ok=True)
    datos = json.loads((D / "datos.json").read_text(encoding="utf-8"))
    per = datos.get("_periodo") or {}
    ini, fin = dt.date.fromisoformat(per["desde"]), dt.date.fromisoformat(per["hasta"])
    nombre = per.get("nombre", "")
    m = re.fullmatch(r"(\d{4})-T([1-4])", nombre)
    if m:
        nom_per, titulo_per, rot = f"{ORD[int(m.group(2))]} trimestre {m.group(1)}", "Informe trimestral de cartera", f"Informe {ORD[int(m.group(2))]} trimestre {m.group(1)}"
    elif re.fullmatch(r"\d{4}", nombre):
        nom_per, titulo_per, rot = f"año {nombre}", "Informe anual de cartera", f"Informe anual {nombre}"
    else:
        nom_per, titulo_per, rot = f"período {ini:%d/%m/%Y} al {fin - dt.timedelta(days=1):%d/%m/%Y}", "Informe de cartera", f"Informe {nombre or ini.isoformat()}"
    tx_path = pathlib.Path(a.textos) if a.textos else D / "textos.json"
    TX = json.loads(tx_path.read_text(encoding="utf-8")) if tx_path.exists() else {}
    persp = None
    if re.fullmatch(r"\d{4}", nombre):
        pp = AQUI / f"perspectivas_{int(nombre) + 1}.json"
        persp = json.loads(pp.read_text(encoding="utf-8")) if pp.exists() else None
    S = mercado(ini, fin, S_dir / "macro.json")
    I = indicadores(S, ini, fin)
    pedidas = set(a.cuentas.split(",")) if a.cuentas else None
    htmls = []
    for c, d in datos.items():
        if c.startswith("_") or (pedidas and c not in pedidas):
            continue
        cta = cuenta(c, d, ini, fin)
        if not cta:
            log(c, "sin rentabilidad: se omite")
            continue
        txt = dict(TX.get(c, {}))
        cliente = txt.get("cliente") or nombre_lindo(cta["nombre"])
        txt["_titulo"] = f"{rot} - {cliente} (cta {c})"
        h = armar(cta, I, S, ini, fin, nom_per, titulo_per, txt, TX.get("_comun", {}), persp, composicion(D, c, fin))
        p = S_dir / (txt["_titulo"] + ".html")
        p.write_text(h, encoding="utf-8")
        htmls.append((p, txt["_titulo"]))
        log(c, f"{cta['total']['pct']:+.2f}%", "USD" if cta["usd"] else "(USD estimado)", "->", p.name)
    if a.solo_html or not htmls:
        return
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for p, titulo in htmls:
            pg = b.new_page()
            pg.goto(p.as_uri())
            pdf = p.with_suffix(".pdf")
            pg.pdf(path=str(pdf), format="A4", print_background=True, margin={"top": "0", "bottom": "0", "left": "0", "right": "0"})
            pg.close()
            try:
                from pypdf import PdfReader, PdfWriter
                r = PdfReader(str(pdf)); w = PdfWriter()
                for x in r.pages:
                    w.add_page(x)
                w.add_metadata({"/Title": titulo, "/Author": "Julian Longoni"})
                with open(pdf, "wb") as f:
                    w.write(f)
            except Exception:
                pass
            p.unlink()
            log("PDF:", pdf.name)
        b.close()
    print(f"Informes armados: {len(htmls)}")


if __name__ == "__main__":
    main()
