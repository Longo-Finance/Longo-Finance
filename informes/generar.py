#!/usr/bin/env python3
"""Genera el informe mensual de cartera (PDF A4 de 2 páginas) a partir de un JSON por cuenta.

Uso:  python3 generar.py datos/2026-11/11200.json [otro.json ...] --salida carpeta/
El JSON tiene: mes, cliente, cuenta, datos_al, fecha_ini, fecha_fin, resumen, kpi{vi,fondeo,res,pct,vf,usd_mep},
bench[[nombre, %]], bench_nota, mercados{ar, us}, composicion[[nombre, $]], comp_nota,
partidas[[nombre, $]], porque[[▲|▼, título, texto]], reco, echeq (opcional) [[detalle, vto, $]].
"""
import argparse, html, json, math, pathlib, sys

AQUI = pathlib.Path(__file__).resolve().parent
COLORES = ["#2a9d8f", "#264f8f", "#d4a03a", "#8d5fa8", "#c0563f", "#7a8b99", "#4caf7a"]


def M(v, signo=False, dec=1):
    """$ en millones: 'U+2212$ 58,8 M'."""
    s = "−" if v < 0 else ("+" if signo and v > 0 else "")
    a = abs(v) / 1e6
    txt = f"{a:,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{s}$ {txt} M"


def P(v, signo=True, dec=2):
    s = "−" if v < 0 else ("+" if signo and v > 0 else "")
    return f"{s}{abs(v):.{dec}f}%".replace(".", ",")


def e(t):
    return html.escape(str(t))


def barras_bench(bench):
    mx = max(abs(v) for _, v in bench) or 1
    filas = []
    for i, (n, v) in enumerate(bench):
        w = abs(v) / mx * 48
        color = ("#b8312f" if i == 0 else "#e0928f") if v < 0 else ("#2a9d8f" if i == 0 else "#8cc5a8")
        izq = 50 - w if v < 0 else 50
        filas.append(f'<div class="bf"><div class="bn{" b0" if i == 0 else ""}">{e(n)}</div>'
                     f'<div class="bt"><div class="bb" style="left:{izq:.1f}%;width:{max(w,0.6):.1f}%;background:{color}"></div>'
                     f'<div class="b0l"></div></div><div class="bv {"neg" if v < 0 else "pos"}">{P(v, dec=1)}</div></div>')
    return "\n".join(filas)


def dona(comp):
    tot = sum(v for _, v in comp if v > 0) or 1
    r, c = 52, 2 * math.pi * 52
    off, arcos = 0, []
    for i, (_, v) in enumerate(comp):
        if v <= 0:
            continue
        largo = v / tot * c
        arcos.append(f'<circle r="{r}" cx="70" cy="70" fill="none" stroke="{COLORES[i % 7]}" stroke-width="22" '
                     f'stroke-dasharray="{largo:.2f} {c - largo:.2f}" stroke-dashoffset="{-off:.2f}" transform="rotate(-90 70 70)"/>')
        off += largo
    return (f'<svg viewBox="0 0 140 140" class="dona">{"".join(arcos)}'
            f'<text x="70" y="64" text-anchor="middle" class="dt1">TOTAL</text>'
            f'<text x="70" y="82" text-anchor="middle" class="dt2">{e(M(tot, dec=0))}</text></svg>')


def partidas_html(partidas):
    mx = max(abs(v) for _, v in partidas) or 1
    out = []
    for n, v in partidas:
        w = abs(v) / mx * 46
        izq = 50 - w if v < 0 else 50
        out.append(f'<div class="pf"><div class="pn">{e(n)}</div><div class="pt"><div class="pb {"neg" if v < 0 else "pos"}" '
                   f'style="left:{izq:.1f}%;width:{max(w,0.8):.1f}%"></div><div class="p0"></div></div>'
                   f'<div class="pv {"neg" if v < 0 else "pos"}">{M(v, signo=True)}</div></div>')
    return "\n".join(out)


def armar_html(d):
    k = d["kpi"]
    css = (AQUI / "estilo.css").read_text(encoding="utf-8")
    comp_tot = sum(v for _, v in d["composicion"] if v > 0) or 1
    leyenda = "".join(f'<div class="lg"><span class="sw" style="background:{COLORES[i % 7]}"></span><div><b>{e(n)}</b>'
                      f'<small>{e(M(v, dec=0))}</small></div><span class="lp">{v / comp_tot * 100:.0f}%</span></div>'
                      for i, (n, v) in enumerate(d["composicion"]) if v > 0)
    porque = "".join(f'<div class="pq"><div class="pqt"><span class="{"up" if a == "▲" else "dn"}">{a}</span> {e(t)}</div>'
                     f'<p>{e(x)}</p></div>' for a, t, x in d["porque"])
    fondeo = k["fondeo"]
    if abs(fondeo) < 5e4:
        f_val, f_sub = "—", "sin movimientos"
    else:
        f_val = M(fondeo, signo=True)
        f_sub = "aportes netos" if fondeo > 0 else "retiros netos"
    echeq = ""
    if d.get("echeq"):
        filas = "".join(f"<tr><td>{e(a)}</td><td>{e(b)}</td><td class='r'>{e(M(c))}</td></tr>" for a, b, c in d["echeq"])
        echeq = f'<h3>ECHEQ A COBRAR</h3><table class="eq">{filas}</table>'
    sign_cls = "neg" if k["res"] < 0 else "pos"
    return f"""<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>{e(d['titulo'])}</title>
<style>{css}</style></head><body>
<section class="hoja h1">
 <header class="tapa">
  <div class="marca"><span class="logo">◖◗</span> Julian Longoni</div>
  <div class="sup">INFORME MENSUAL DE CARTERA</div>
  <h1>{e(d['mes'])}</h1>
  <div class="meta"><div><span>PREPARADO PARA</span><b>{e(d['cliente'])}</b></div>
   <div><span>CUENTA N°</span><b>{e(d['cuenta'])}</b></div><div><span>DATOS AL</span><b>{e(d['datos_al'])}</b></div></div>
  <svg class="onda" viewBox="0 0 600 30" preserveAspectRatio="none"><path d="M0 20 Q150 0 300 18 T600 14" fill="none" stroke="#2a9d8f" stroke-width="1.4" opacity=".7"/></svg>
 </header>
 <div class="cuerpo">
  <h3>EL MES EN POCAS PALABRAS</h3>
  <p class="resumen">{e(d['resumen'])}</p>
  <div class="kpis">
   <div><span>VALOR AL {e(d['fecha_ini'])}</span><b>{e(M(k['vi'], dec=0))}</b><small>patrimonio inicial</small></div>
   <div><span>APORTES Y RETIROS</span><b>{e(f_val)}</b><small>{e(f_sub)}</small></div>
   <div><span>RESULTADO DEL PERÍODO</span><b class="{sign_cls}">{e(M(k['res'], signo=True))}</b><small class="{sign_cls}">{e(P(k['pct']))} (rentabilidad)</small></div>
   <div><span>VALOR AL {e(d['fecha_fin'])}</span><b>{e(M(k['vf'], dec=0))}</b><small>{e(k.get('usd_mep', ''))}</small></div>
  </div>
  <h3>CONTRA QUÉ COMPARAMOS</h3>
  <div class="bench">{barras_bench(d['bench'])}</div>
  <p class="nota">{e(d['bench_nota'])}</p>
  <h3>QUÉ PASÓ EN LOS MERCADOS</h3>
 <div class="dos"><div><h4>Argentina</h4><p>{e(d['mercados']['ar'])}</p></div><div><h4>Estados Unidos</h4><p>{e(d['mercados']['us'])}</p></div></div>
 </div>
</section>
<section class="hoja h2">
 <div class="dos">
  <div><h3>CÓMO ESTÁ COMPUESTA</h3><div class="comp">{dona(d['composicion'])}<div class="ley">{leyenda}</div></div>
   <p class="nota">{e(d['comp_nota'])}</p></div>
  <div><h3>DE DÓNDE SALIÓ EL RESULTADO</h3><p class="nota top">{e(d.get('partidas_nota', ''))}</p>
   <div class="part">{partidas_html(d['partidas'])}</div></div>
 </div>
 <h3>POR QUÉ VARIÓ TU CARTERA</h3>
 <div class="porque">{porque}</div>
 {echeq}
 <div class="reco"><h3>NUESTRA RECOMENDACIÓN</h3><p>{e(d['reco'])}</p></div>
 <footer><b>Julian Longoni</b> · Agente Productor CNV · Matrícula N° 2936. Este informe es de carácter informativo y no constituye
 una recomendación de compra o venta ni una oferta de valores. Rendimientos pasados no garantizan resultados futuros.
 Tenencias, precios y rentabilidad: Nasini S.A. {e(d.get('fuentes', ''))}</footer>
</section></body></html>"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("jsons", nargs="+")
    ap.add_argument("--salida", default=".")
    ap.add_argument("--escala", type=float, default=1.0)
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    salida = pathlib.Path(a.salida)
    salida.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        kw = {}
        exe = pathlib.Path("/opt/pw-browsers/chromium-1243/chrome-linux64/chrome")
        if exe.exists():
            kw["executable_path"] = str(exe)
        b = p.chromium.launch(**kw)
        for j in a.jsons:
            d = json.loads(pathlib.Path(j).read_text(encoding="utf-8"))
            htm = salida / (d["titulo"] + ".html")
            htm.write_text(armar_html(d), encoding="utf-8")
            pg = b.new_page()
            pg.goto(htm.as_uri())
            pdf = salida / (d["titulo"] + ".pdf")
            pg.pdf(path=str(pdf), format="A4", print_background=True, scale=a.escala,
                   margin={"top": "0", "bottom": "0", "left": "0", "right": "0"})
            pg.close()
            try:
                from pypdf import PdfReader, PdfWriter
                r = PdfReader(str(pdf)); w = PdfWriter()
                for pgx in r.pages:
                    w.add_page(pgx)
                w.add_metadata({"/Title": d["titulo"], "/Author": "Julian Longoni"})
                with open(pdf, "wb") as f:
                    w.write(f)
                print(pdf.name, "páginas:", len(r.pages))
            except Exception as ex:
                print(pdf.name, "(sin metadata:", ex, ")")
        b.close()


if __name__ == "__main__":
    main()
