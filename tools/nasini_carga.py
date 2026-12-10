#!/usr/bin/env python3
"""Arma la carga de un Resumen de Posiciones de Nasini para "Carteras en vivo".

Uso:
    python3 tools/nasini_carga.py --planilla carteras.xlsx [--fuente ID ...] resumen1.pdf resumen2.pdf ...

- Los PDF son los "resumen completo" (o "resumen de posiciones") que baja el portal de Nasini, uno por cuenta.
- La planilla es la exportación a .xlsx de "Carteras en vivo": se usa para saber qué especies tiene cargadas cada
  cuenta (las que ya no figuran en Nasini van en 0), el cliente y el divisor de cada especie.
- Reescribe la constante CARGA_NASINI de apps-script/CargaNasini.gs. Al publicarse en main, el disparador de precios
  la aplica sola en menos de 15 minutos (ver CargaNasini.gs).
- Imprime un resumen y un control de lo que cambia contra la planilla.
"""
import argparse, datetime as dt, hashlib, json, pathlib, re, subprocess, sys
import openpyxl

RAIZ = pathlib.Path(__file__).resolve().parent.parent
GS = RAIZ / 'apps-script' / 'CargaNasini.gs'
SAMT = r'([\d\.]+,\d+) ([AD])'
CLASES = {'Acciones': 'Acciones', 'Cedears': 'CEDEARs', 'Títulos Públicos': 'Bonos', 'Letras': 'Letras',
          'Obligaciones Negociables': 'ONs', 'Futuros': 'Futuros'}


def num(s, sign='A'):
    v = float(s.replace('.', '').replace(',', '.'))
    return v if sign == 'A' else -v


def pdf_texto(path):
    return subprocess.run(['pdftotext', '-layout', str(path), '-'], check=True, capture_output=True, text=True).stdout


def leer_resumen(txt):
    """Posiciones, efectivo, cauciones y cheques del Resumen de Posiciones (primera parte del PDF)."""
    pos_txt = re.split(r'\n\s*Flujo de fondos|Resumen de Movimientos', txt)[0]
    r = {'cuenta': re.search(r'cuenta \[(\d+)\]', pos_txt).group(1),
         'titular': re.search(r'cuenta \[\d+\] (.*?)\.?\s*\n', pos_txt).group(1).strip(),
         'fecha': re.search(r'Resumen de Posiciones al (\d\d/\d\d/\d{4})', pos_txt).group(1),
         'mep': None, 'especies': {}, 'cheques': {}, 'ars': 0.0, 'usd': 0.0, 'caucion_ars': 0.0, 'caucion_usd': 0.0}
    m = re.search(r'TC MEP\s+\(\d+/\d+\)\s+ARS\s+([\d\.]+,\d+)', pos_txt)
    if m:
        r['mep'] = num(m.group(1))
    moneda, clase, bloque = 'ARS', None, None
    lines = pos_txt.splitlines()
    for i, l in enumerate(lines):
        s = l.strip()
        if s.startswith('Posiciones con cotización en Dólares cable'):
            moneda = 'USDC'; continue
        if s.startswith('Posiciones con cotización en Dólares'):
            moneda = 'USD'; continue
        if 'Lugar' in s and 'Estado' in s:
            bloque = s.split()[0]
            mc = re.match(r'(Acciones|Cedears|Títulos Públicos|Letras|Obligaciones Negociables|Futuros|Moneda en ARS)', s)
            clase = mc.group(1) if mc else None
            continue
        mm = re.match(r'(ARS|USD|USDC)\s+Local/GRAL\s', s)
        if mm:
            imps = re.findall(SAMT, s)
            if not imps:
                continue
            v = num(*imps[-1])
            if mm.group(1) == 'ARS':
                r['ars'] += v
                if bloque == 'Cauciones':
                    r['caucion_ars'] += -v
            else:
                r['usd'] += v
                if bloque == 'Cauciones':
                    r['caucion_usd'] += -v
            continue
        mm = re.match(r'\[(\S+)\]\s*(.*)', s)
        if not mm:
            continue
        code, resto = mm.group(1), mm.group(2)
        signed = re.findall(SAMT, resto)
        if len(signed) < 3:
            continue
        total = num(*signed[2])
        if code == '07000':                       # dólar billete: va al efectivo en USD
            r['usd'] += total; continue
        if code.startswith('*'):                  # ECHEQ / pagaré en custodia
            extra = ' '.join(x.strip() for x in lines[i + 1:i + 4])
            libr = re.sub(r'\s+\S+/\S+$', '', re.match(r'(.*?)\s{2,}', resto).group(1).strip())
            libr2 = re.match(r'(.*?)\[', extra)
            if libr2 and libr2.group(1).strip() and not re.match(r'\d', libr2.group(1).strip()):
                libr = (libr + ' ' + libr2.group(1).strip()).strip()
            libr = re.sub(r'\bS\. ?A\.?$', 'S.A.', libr.title().replace('S.A', 'S.A'))
            nro = re.search(r'ECHEQ\s+(\d+)|(\d{5,}) Vto\.', resto + ' ' + extra)
            vto = re.search(r'Vto\. (\d\d/\d\d/\d{4})', extra)
            liq = re.search(r'Liq\. (\d\d/\d\d/\d{4})', extra)
            fac = re.findall(r'\(\d+/\d+\)\s+(0,\d+|1,0+)(?=\s|$)', resto) or \
                re.findall(r'(?<![\d\.])(0,\d{5,})(?=\s|$)', resto + ' ' + extra)
            r['cheques'][code[1:]] = {'librador': libr, 'numero': next((g for g in nro.groups() if g), '') if nro else '',
                                      'vto': vto.group(1) if vto else '', 'liq': liq.group(1) if liq else '',
                                      'nominal': total, 'factor': num(fac[0]) if fac else None}
            continue
        if code.startswith('DLR') or clase == 'Futuros':
            tk = code
        else:
            mt = re.match(r'(\S+) - ', resto)
            if not mt:
                continue
            tk = mt.group(1)
        nombre = re.match(r'\S+ - (.*?)\s{2,}', resto)
        nombre = nombre.group(1).strip() if nombre else tk
        sig = lines[i + 1].strip() if i + 1 < len(lines) else ''
        if sig and not sig.startswith('[') and not re.search(r'\d,\d\d [AD]', sig) and len(sig) < 60:
            nombre += ' ' + sig
        precio = re.search(r'\(\d+/\d+\)\s+([\d\.]+,\d+)', resto)
        e = r['especies'].setdefault(tk, {'cantidad': 0.0, 'moneda': 'USD' if moneda in ('USD', 'USDC') else 'ARS',
                                          'clase': CLASES.get(clase, 'Bonos'), 'nombre': nombre.title(),
                                          'precio': num(precio.group(1)) if precio else None})
        e['cantidad'] += total
    return r


def leer_planilla(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    p = {'pos': {}, 'tk': {}, 'cliente': {}, 'cheques': {}, 'efectivo': {}}
    for r in wb['Posiciones'].iter_rows(min_row=2, values_only=True):
        if not r[0] or not r[2]:
            continue
        cta = str(r[0]).replace('.0', '').strip()
        p['pos'][(cta, r[2])] = p['pos'].get((cta, r[2]), 0) + (r[9] or 0)
        p['tk'].setdefault(r[2], {'instrumento': r[3], 'clase': r[4], 'moneda': r[5], 'divisor': r[6] or 1})
        p['cliente'].setdefault(cta, r[1])
    for r in wb['Cheques'].iter_rows(min_row=2, values_only=True):
        if r[2]:
            p['cheques'].setdefault(str(r[0]).replace('.0', ''), set()).add(str(r[2]))
    for r in wb['Cuentas'].iter_rows(min_row=2, values_only=True):
        if r[0] and str(r[0]).replace('.0', '').isdigit():
            p['efectivo'][str(r[0]).replace('.0', '')] = (r[9] or 0, r[10] or 0)
    return p


def armar(planilla, pdfs, fuentes):
    pl = leer_planilla(planilla)
    res = [leer_resumen(pdf_texto(x)) for x in pdfs]
    fechas = sorted({x['fecha'] for x in res}, key=lambda f: dt.datetime.strptime(f, '%d/%m/%Y'))
    C = {'fecha': fechas[-1], 'mep': next((x['mep'] for x in res if x['mep']), None),
         'posiciones': [], 'nuevas': [], 'cuentas': {}, 'cheques': {}, 'cheques_nuevos': {}, 'fuentes': fuentes}
    informe = []
    for R in res:
        cta = R['cuenta']
        cliente = pl['cliente'].get(cta, R['titular'])
        if R['fecha'] != C['fecha']:
            informe.append(f'! {cta}: el resumen es del {R["fecha"]} y la carga queda al {C["fecha"]}')
        for tk, e in sorted(R['especies'].items()):
            C['posiciones'].append([cta, tk, round(e['cantidad'], 6), e['precio']])
            antes = pl['pos'].get((cta, tk))
            if antes is None:
                t = pl['tk'].get(tk, {})
                C['nuevas'].append([cta, cliente, tk, t.get('instrumento') or e['nombre'], t.get('clase') or e['clase'],
                                    t.get('moneda') or e['moneda'],
                                    t.get('divisor') or (100 if e['clase'] in ('Bonos', 'Letras', 'ONs') else 1), e['precio']])
                informe.append(f'+ {cta} {tk}: especie nueva, {e["cantidad"]:,.2f}')
            elif abs(antes - e['cantidad']) > 1e-6:
                informe.append(f'~ {cta} {tk}: planilla {antes:,.2f} → Nasini {e["cantidad"]:,.2f}')
        for (c, tk), q in sorted(pl['pos'].items()):
            if c == cta and tk not in R['especies']:
                C['posiciones'].append([cta, tk, 0, None])
                if abs(q) > 1e-6:
                    informe.append(f'- {cta} {tk}: ya no figura en Nasini (planilla {q:,.2f}) → 0')
        C['cuentas'][cta] = [round(R['ars'], 2), round(R['usd'], 2), round(R['caucion_ars'], 2), round(R['caucion_usd'], 2)]
        ef = pl['efectivo'].get(cta)
        if ef:
            informe.append(f'$ {cta}: efectivo ARS planilla {ef[0]:,.2f} → Nasini {R["ars"]:,.2f} (dif {R["ars"] - ef[0]:,.2f}); '
                           f'USD {ef[1]:,.2f} → {R["usd"]:,.2f} (dif {R["usd"] - ef[1]:,.2f})')
        C['cheques'][cta] = {k: [v['factor'], v['liq']] for k, v in R['cheques'].items()}
        ya = pl['cheques'].get(cta, set())
        for k, v in R['cheques'].items():
            if k not in ya:
                C['cheques_nuevos'].setdefault(cta, {})[k] = [cliente, v['librador'], v['numero'], v['vto'], v['liq'],
                                                               v['nominal'], v['factor']]
                informe.append(f'+ {cta} cheque {k} {v["librador"]} {v["nominal"]:,.2f} vto {v["vto"]}')
        for k in sorted(ya - set(R['cheques'])):
            informe.append(f'- {cta} cheque {k}: ya no está en custodia (se borra)')
    cuerpo = json.dumps({k: v for k, v in C.items() if k != 'fuentes'}, sort_keys=True)
    C['version'] = 'nasini-' + dt.datetime.strptime(C['fecha'], '%d/%m/%Y').strftime('%Y-%m-%d') + '-' + \
        hashlib.sha1(cuerpo.encode()).hexdigest()[:8]
    return C, informe


def escribir(C):
    gs = GS.read_text()
    orden = ['version', 'fecha', 'mep', 'fuentes', 'posiciones', 'nuevas', 'cuentas', 'cheques', 'cheques_nuevos']
    js = json.dumps({k: C[k] for k in orden}, ensure_ascii=False, separators=(',', ':'))
    nuevo, n = re.subn(r'const CARGA_NASINI = \n?\{.*?\};\n', lambda _: 'const CARGA_NASINI = \n' + js + ';\n', gs, count=1, flags=re.S)
    if n != 1:
        sys.exit('No encontré la constante CARGA_NASINI en ' + str(GS))
    GS.write_text(nuevo)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--planilla', required=True, help='exportación .xlsx de "Carteras en vivo"')
    ap.add_argument('--fuente', action='append', default=[], help='ID de Drive de cada PDF (para no procesarlo dos veces)')
    ap.add_argument('--no-escribir', action='store_true', help='solo mostrar el control')
    ap.add_argument('pdfs', nargs='+')
    a = ap.parse_args()
    C, informe = armar(a.planilla, a.pdfs, a.fuente)
    print(f'Carga {C["version"]} · resumen al {C["fecha"]} · MEP {C["mep"]} · cuentas {", ".join(C["cuentas"])}')
    print('\n'.join(informe) or 'Sin cambios contra la planilla.')
    if not a.no_escribir:
        escribir(C)
        print('CargaNasini.gs actualizado.')


if __name__ == '__main__':
    main()
