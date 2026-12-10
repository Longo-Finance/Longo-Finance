import sys, json, collections
sys.path[:0]=['/home/user/Longo-Finance/informes']; import posiciones as P, conciliar as C
S='/tmp/claude-0/s/967221307030/scratchpad/'
conc=json.load(open(S+'nov/conc.json')); datos=json.load(open(S+'nov/datos.json'))
M1=1657.79
def mm(v): return f"{abs(v)/1e6:,.1f}".replace(",", "X").replace(".", ",").replace("X", ".")
MERC={"ar":"El Merval cayó cerca de 7% en pesos (12,5% en dólares) y el riesgo país subió casi 200 puntos, hasta la zona de 925. Los bonos en dólares bajaron y el dólar MEP subió 5,4% (de $1.574 a $1.658). La inflación de octubre fue 2,2%, por encima de lo esperado (1,8%).",
      "us":"El S&P 500 cayó 3,1% y el Nasdaq 3,8%: su peor noviembre desde 2008. Pesó la corrección de las tecnológicas ligadas a la inteligencia artificial y los chips (el sector cayó casi 10%), con siete ruedas seguidas en baja a mitad de mes y un rebote desde el 23. El mercado empezó a descontar una suba de tasas de la Fed en diciembre."}
BENCH=[["Merval (en pesos)",-7.0],["S&P 500 vía CEDEAR*",2.1],["Dólar MEP",5.35],["Inflación (oct.)",2.2]]
BNOTA="* Estimado: S&P 500 −3,1% en dólares más la suba del MEP. La inflación de noviembre la publica el INDEC a mediados de diciembre; se muestra la de octubre."
ETIQ={"Dólar s/ retiros en USD":"Dólar del retiro USD","Caución en pesos":"Costo de la caución","Caución en dólares":"Caución en dólares","Futuros":"Futuros"}
TXT=json.load(open(S+'textos.json'))
for c,r in conc.items():
    t=TXT[c]; dz=C.dietz_fila(datos,c,"01/11/2026","01/12/2026")
    pf=P.leer(open(f'{S}nov/pos_{c}_fin.txt').read())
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
    j={"titulo":t['titulo'],"mes":"Noviembre 2026","cliente":t['cliente'],"cuenta":c,"datos_al":"01/12/2026",
       "fecha_ini":"01/11","fecha_fin":"01/12","resumen":t['resumen'],
       "kpi":{"vi":dz['vi'],"fondeo":dz['fondeo'],"res":dz['res'],"pct":dz['pct'],"vf":dz['vf'],"usd_mep":f"≈ USD {dz['vf']/M1/1e3:,.0f} mil al MEP".replace(",",".")},
       "bench":[["Tu cartera",round(dz['pct'],2)]]+t.get('bench',BENCH),"bench_nota":t.get('bench_nota',BNOTA),"mercados":MERC,
       "composicion":composicion,
       "comp_nota":t.get('comp_nota',f"Activos por ${mm(activos)} M, comprados en parte con caución: la deuda es de ${mm(deuda)} M y se resta para llegar al patrimonio de ${mm(dz['vf'])} M."),
       "partidas":[[k,round(v)] for k,v in part.items()],
       "partidas_nota":"Cómo se forma el resultado del mes, conciliado con la rentabilidad de Nasini (Dietz modificado). "+extra,
       "porque":t['porque'],"reco":t['reco'],"fuentes":"Mercados: INDEC, BYMA y prensa financiera."}
    if c=='11287':
        ech=sorted([it for it in pf['items'] if it['ticker']=='ECHEQ'], key=lambda i:(i['vto'][6:],i['vto'][3:5],i['vto'][:2]))
        mes=collections.OrderedDict()
        for it in ech: k=it['vto'][3:]; mes[k]=mes.get(k,0)+it['valor']
        nom={"11/2026":"nov. (en acreditación)","12/2026":"diciembre","01/2027":"enero","02/2027":"febrero","03/2027":"marzo","04/2027":"abril","05/2027":"mayo","06/2027":"junio"}
        j["echeq"]=[[f"{sum(1 for i in ech if i['vto'][3:]==k)} cheques",(f"vencen en {nom[k]} {k[3:]}" if k!="11/2026" else "vencido, en acreditación"),round(v)] for k,v in mes.items()]
    print(c, round(r['residuo']/1e6,2), {k:round(v/1e6,2) for k,v in part.items()}, round(sum(part.values())/1e6,2), round(dz['res']/1e6,2))
    json.dump(j, open(f'{S}inf/{c}.json','w'), ensure_ascii=False, indent=1)
