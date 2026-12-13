"""Arma los JSON del informe mensual a partir de la carpeta Nasini/mensual/AAAA-MM.

  python3 armar_mes.py --mes 2026-11 --datos DIR --resumen          -> concilia y muestra los datos para escribir textos
  python3 armar_mes.py --mes 2026-11 --datos DIR --textos textos.json --salida DIR_JSON

DIR tiene datos.json, posiciones_<cta>_<AAAAMMDD>.txt y movimientos_<cta>_<desde>-<hasta>.txt (los deja nasini.py mensual).
textos.json: un objeto por cuenta (titulo, cliente, resumen, porque, reco, etiquetas opcional) y "_comun"
con mercados {ar, us}, bench [[nombre, %]] y bench_nota.
"""
import argparse, collections, datetime as dt, glob, json, pathlib, sys
sys.path[:0] = [str(pathlib.Path(__file__).resolve().parent), str(pathlib.Path(__file__).resolve().parent.parent / "nasini-auto")]
import posiciones as P, conciliar as C, nasini

ap = argparse.ArgumentParser(); ap.add_argument("--mes", required=True); ap.add_argument("--datos", required=True)
ap.add_argument("--textos"); ap.add_argument("--salida"); ap.add_argument("--resumen", action="store_true")
A = ap.parse_args()
D = pathlib.Path(A.datos)
ini = dt.date(int(A.mes[:4]), int(A.mes[5:]), 1); fin = (ini + dt.timedelta(days=32)).replace(day=1); previo = ini - dt.timedelta(days=1)
datos = json.loads((D / "datos.json").read_text(encoding="utf-8"))
CUENTAS = [c for c in nasini.CUENTAS if (D / f"posiciones_{c}_{fin:%Y%m%d}.txt").exists()]
leer = lambda p: P.leer(pathlib.Path(p).read_text(encoding="utf-8"))
pos = {c: (leer(D / f"posiciones_{c}_{previo:%Y%m%d}.txt"), leer(D / f"posiciones_{c}_{fin:%Y%m%d}.txt")) for c in CUENTAS}
mep0 = next((p[0]["mep"] for p in pos.values() if p[0]["mep"]), None); mep1 = next((p[1]["mep"] for p in pos.values() if p[1]["mep"]), None)
M1 = mep1
conc = {}
for c in CUENTAS:
    mv = nasini.separar_movimientos(pathlib.Path(glob.glob(str(D / f"movimientos_{c}_*.txt"))[0]).read_text(encoding="utf-8"))
    dz = C.dietz_fila(datos, c, f"{ini:%d/%m/%Y}", f"{fin:%d/%m/%Y}")
    conc[c] = C.conciliar(c, *pos[c], mv, dz, ini, fin, (mep0, mep1))
if A.resumen:
    for c, r in conc.items():
        dz = C.dietz_fila(datos, c, f"{ini:%d/%m/%Y}", f"{fin:%d/%m/%Y}"); pf = pos[c][1]
        print(f"== {c} Dietz vi {dz['vi']/1e6:.2f} fondeo {dz['fondeo']/1e6:.2f} res {dz['res']/1e6:.2f} ({dz['pct']:.2f}%) vf {dz['vf']/1e6:.2f} | residuo {r['residuo']/1e6:.2f} | MEP {mep0}->{mep1}")
        print("   lineas", {k: round(v/1e6, 2) for k, v in r["lineas"].items()})
        din = collections.defaultdict(float)
        for x in pf["dinero"]: din[(x["moneda"], x["seccion"])] += x["valor"]
        print("   dinero fin (miles)", {k: round(v/1e3, 1) for k, v in din.items()})
        for tk, a in sorted(r["detalle"].items(), key=lambda kv: -abs(kv[1]["res"]))[:8]:
            print(f"   {tk} {a['clase']} res {a['res']/1e6:.2f} vi {a['vi']/1e6:.1f} vf {a['vf']/1e6:.1f} q {a['q0']:.0f}->{a['q1']:.0f} p {a['p0']}->{a['p1']} {a['nombre'][:30]}")
        print("   divs", {k: round(v/1e6, 2) for k, v in r["divs"].items()})
    sys.exit()
TXT = json.loads(pathlib.Path(A.textos).read_text(encoding="utf-8"))
MERC, BENCH, BNOTA = TXT["_comun"]["mercados"], TXT["_comun"]["bench"], TXT["_comun"]["bench_nota"]
S = pathlib.Path(A.salida); S.mkdir(parents=True, exist_ok=True)
MESES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"]
def mm(v): return f"{abs(v)/1e6:,.1f}".replace(",", "X").replace(".", ",").replace("X", ".")
ETIQ={"Dólar s/ retiros en USD":"Dólar del retiro USD","Caución en pesos":"Costo de la caución","Caución en dólares":"Caución en dólares","Futuros":"Futuros"}
for c,r in conc.items():
    if c not in TXT: continue
    t=TXT[c]; dz=C.dietz_fila(datos,c,f"{ini:%d/%m/%Y}",f"{fin:%d/%m/%Y}")
    pf=pos[c][1]; r=json.loads(json.dumps(r, default=str))
    comp=collections.defaultdict(float)
    for it in pf['items']:
        cl=C.clase_de(it['seccion']); comp["Dólares" if cl=="Dólares" else cl]+=P.valor_ars(it, pf['mep'] or M1)
    for x in pf['dinero']:
        if x['seccion']=='Dinero' and x['valor']>0: comp["Dólares" if x['moneda']!='ARS' else "Pesos"]+=x['valor']*(1 if x['moneda']=='ARS' else M1)
    deuda=-sum(x['valor']*(1 if x['moneda']=='ARS' else M1) for x in pf['dinero'] if x['valor']<0)
    activos=sum(v for v in comp.values() if v>0)
    composicion=[[k,round(v)] for k,v in sorted(comp.items(), key=lambda kv:-kv[1]) if v>0.01*activos]
    part=collections.OrderedDict()
    for k,v in r['lineas'].items():
        k=t.get('etiquetas',{}).get(k, ETIQ.get(k,k))
        part[k]=part.get(k,0)+v
    menores=sum(v for v in part.values() if abs(v)<5e4); part={k:v for k,v in part.items() if abs(v)>=5e4}
    aj=r['residuo']+menores
    extra=""
    if abs(aj)>=5e4:
        part["Ajuste de valuación"]=aj; extra="El ajuste de valuación es la diferencia entre los precios que usa Nasini para la rentabilidad y los del resumen de posiciones."
    j={"titulo":t['titulo'],"mes":f"{MESES[ini.month-1]} {ini.year}","cliente":t['cliente'],"cuenta":c,"datos_al":f"{fin:%d/%m/%Y}",
       "fecha_ini":f"{ini:%d/%m}","fecha_fin":f"{fin:%d/%m}","resumen":t['resumen'],
       "kpi":{"vi":dz['vi'],"fondeo":dz['fondeo'],"res":dz['res'],"pct":dz['pct'],"vf":dz['vf'],"usd_mep":f"≈ USD {dz['vf']/M1/1e3:,.0f} mil al MEP".replace(",",".")},
       "bench":[["Tu cartera",round(dz['pct'],2)]]+t.get('bench',BENCH),"bench_nota":t.get('bench_nota',BNOTA),"mercados":MERC,
       "composicion":composicion,
       "comp_nota":t.get('comp_nota',f"Activos por ${mm(activos)} M, comprados en parte con caución: la deuda es de ${mm(deuda)} M y se resta para llegar al patrimonio de ${mm(dz['vf'])} M."),
       "partidas":[[k,round(v)] for k,v in part.items()],
       "partidas_nota":"Cómo se forma el resultado del mes, conciliado con la rentabilidad de Nasini (Dietz modificado). "+extra,
       "porque":t['porque'],"reco":t['reco'],"fuentes":"Mercados: INDEC, BYMA y prensa financiera."}
    if any(it['ticker']=='ECHEQ' for it in pf['items']):
        ech=sorted([it for it in pf['items'] if it['ticker']=='ECHEQ'], key=lambda i:(i['vto'][6:],i['vto'][3:5],i['vto'][:2]))
        mes=collections.OrderedDict()
        for it in ech: k=it['vto'][3:]; mes[k]=mes.get(k,0)+it['valor']
        def vto(k):
            m, a = int(k[:2]), int(k[3:])
            return "vencido, en acreditación" if (a, m) <= (ini.year, ini.month) else f"vencen en {MESES[m-1].lower()} {a}"
        j["echeq"]=[[f"{sum(1 for i in ech if i['vto'][3:]==k)} cheque{'s' if sum(1 for i in ech if i['vto'][3:]==k)>1 else ''}",vto(k),round(v)] for k,v in mes.items()]
    print(c, round(r['residuo']/1e6,2), {k:round(v/1e6,2) for k,v in part.items()}, round(sum(part.values())/1e6,2), round(dz['res']/1e6,2))
    json.dump(j, open(S/f'{c}.json','w',encoding='utf-8'), ensure_ascii=False, indent=1)
