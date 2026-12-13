"""Lee el 'Resumen de Posiciones' de Nasini (texto del PDF) y devuelve las tenencias valuadas."""
import re

HDR = re.compile(r"^(C\.U\.I\.T\.|I\.V\.A\.|ING\. BRUTOS|NASINI SA|Rosario,|Tel:|E-mail:|Web:|Resumen de cuenta$|"
                 r"Resumen de Posiciones al|Resumen emitido|el \d\d/\d\d/\d{4}, cotizaciones|Fecha:$|\[\d+\] .*Cuenta: |"
                 r"Los precios y|Conforme las|Las posiciones en USD|anterior de las especies)")
SECCION = re.compile(r"^(.*?)\s+Estado Total Precio Importe")
MONEDA_BLOQUE = re.compile(r"^Posiciones con cotización en (.*?) \((\w+)\)(?:\s+TC MEP \(\d+/\d+\) ARS ([\d.,]+))?")
ITEM = re.compile(r"\[(\w+)\]\s+(\S+)(?:\s+-)?\s+(.*?)\s+(\S+/\S+)\s+(Disponible|Garantía|Bloqueado|\S+)\s+"
                  r"([\d.,]+) ([AD])\s+([\d.,]+) ([AD])\s+\((\d+/\d+)\)\s+([\d.,]+)\s+([\d.,]+) ([AD])")
DINERO = re.compile(r"^(ARS|USD|USDC|USDL|USDB)\s+(\S+/\S+)\s+(\S+)\s+([\d.,]+) ([AD])\s+([\d.,]+) ([AD])\s+\((\d+/\d+)\)\s+"
                    r"([\d.,]+)\s+([\d.,]+) ([AD])")


def n(t, s="A"):
    v = float(t.replace(".", "").replace(",", "."))
    return v if s == "A" else -v


def leer(texto):
    lineas = [" ".join(l.split()) for l in texto.splitlines()]
    lineas = [l for l in lineas if l and not HDR.match(l)]
    res = {"items": [], "dinero": [], "mep": None, "total_ars": None}
    moneda, seccion, buf = "ARS", "", ""

    def volcar():
        nonlocal buf
        for m in ITEM.finditer(buf):
            precio, valor = n(m.group(11)), n(m.group(12), m.group(13))
            res["items"].append({"moneda": moneda, "seccion": seccion, "codigo": m.group(1), "ticker": m.group(2),
                                 "nombre": m.group(3), "lugar": m.group(4), "cantidad": n(m.group(8), m.group(9)),
                                 "precio": precio, "valor": valor,
                                 "vto": (re.search(r"Vto\. (\d\d/\d\d/\d{4})", m.group(3)) or [None, None])[1]})
        buf = ""

    for l in lineas:
        mb = MONEDA_BLOQUE.match(l)
        if mb:
            volcar(); moneda = mb.group(2)
            if mb.group(3):
                res["mep"] = n(mb.group(3))
            continue
        ms = SECCION.match(l)
        if ms:
            volcar(); seccion = ms.group(1).strip()
            continue
        md = DINERO.match(l)
        if md:
            volcar()
            res["dinero"].append({"moneda": md.group(1), "seccion": seccion, "lugar": md.group(2),
                                  "valor": n(md.group(10), md.group(11))})
            continue
        mt = re.match(r"^ARS ([\d.,]+) ([AD])\s*Total general", l)
        if mt:
            res["total_ars"] = n(mt.group(1), mt.group(2))
        if "[" in l or buf:
            buf += " " + l
            if re.search(r"\([\d/]+\)\s+[\d.,]+\s+[\d.,]+ [AD]", l):
                volcar()
    volcar()
    return res


def valor_ars(item, mep):
    return item["valor"] * (mep if item["moneda"] in ("USD", "USDC", "USDL") and mep else 1)
