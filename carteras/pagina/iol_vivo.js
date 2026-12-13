// ── Precios en vivo de IOL durante la rueda (con la conexión IOL de quien mira la página) ──
const IOL={hora:null,n:0,corriendo:false};
function iolSimbolo(r){if(r.cash||r.isE||r.px==null||/Futuros|Moneda/.test(r.g))return null;if(r.sec==='ARS')return r.tk;if(r.sec==='USD')return /D$/.test(r.tk)?r.tk:r.tk+'D';return null}
function fechaPx(pxd){const m=/(\d+)\/(\d+)/.exec(pxd||'');if(!m)return '';const y=D.fecha.slice(6);return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')}
function enRueda(){const t=new Date(Date.now()-3*36e5),d=t.getUTCDay(),h=t.getUTCHours()*60+t.getUTCMinutes();return d>=1&&d<=5&&h>=630&&h<=1095}
async function iolActualizar(){
  if(IOL.corriendo)return;IOL.corriendo=true;
  try{
    let mcp=null;try{mcp=window.claude&&window.claude.use?await window.claude.use('mcp'):null}catch(e){}
    if(!mcp)return;
    const pedir=new Map();ORDER.forEach(a=>L[a].forEach(r=>{const s=iolSimbolo(r);if(s)pedir.set(s,r)}));
    const cot={};const lista=[...pedir.keys()];let i=0;
    const uno=async()=>{while(i<lista.length){const s=lista[i++];try{
        const res=await mcp.callTool('IOL Invertir Online','get_asset_quote',{symbol:s,market:'BCBA',term:'t1'});
        let q=res&&res.payload!==undefined?res.payload:res;if(typeof q==='string')q=JSON.parse(q);
        if(q&&q.trade&&q.unit_price>0)cot[s]=q}catch(e){if(e&&/consent|denied|authz|not_connected/i.test(String(e.code||e.message)))i=lista.length}}};
    await Promise.all([uno(),uno(),uno(),uno()]);
    let n=0,ult='';
    ORDER.forEach(a=>{const P=D.pos[a];for(const [sec,groups] of Object.entries(P.s))for(const grp of groups)for(const it of grp[2]){
      const r={sec,g:grp[0],tk:it[1],isE:!!it[0],cash:CASHG.has(grp[0]),px:it[7]};const s=iolSimbolo(r);const q=s&&cot[s];if(!q)continue;
      const ts=String(q.trade.timestamp||'');if(ts.slice(0,10)<=fechaPx(it[6]))continue;
      const bond=BONDG(grp[0]),uOld=bond?it[7]/100:it[7],u=q.unit_price,lot=q.units_per_lot||q.trade.units_per_lot||1;
      if(!(uOld>0)||u/uOld>2||u/uOld<.5)continue;
      const prev=q.trade.previous_close_lot_price&&q.trade.previous_close_lot_price.value/lot;
      const fx=sec==='ARS'?1:TC,dImp=it[5]*u-it[8];
      it[7]=bond?u*100:u;it[8]=it[5]*u;it[6]='(IOL '+ts.slice(11,16)+')';grp[1]+=dImp;
      P.tot[sec]=(P.tot[sec]||0)+dImp;if(sec!=='ARS'&&P.tot[sec+'_ARS']!=null)P.tot[sec+'_ARS']+=dImp*fx;
      P.tot.generalARS+=dImp*fx;P.tot.generalUSD+=dImp*fx/TC;
      if(prev>0)D.prev[it[1]]=prev;n++;if(ts>ult)ult=ts}});
    if(!n)return;
    IOL.n=n;IOL.hora=ult.slice(8,10)+'/'+ult.slice(5,7)+' '+ult.slice(11,16);
    ORDER.forEach(a=>{L[a]=lines(a);S[a]=acctStats(a)});
    const b=document.getElementById('b-date');b.textContent='Posiciones Nasini al '+D.fecha+' · precios IOL '+IOL.hora+' ('+n+' líneas) · var. vs cierre anterior';
    if(TAB==='resumen')renderResumen();else renderAcct(TAB.slice(1));
  }finally{IOL.corriendo=false}
}
setTimeout(iolActualizar,1500);
setInterval(()=>{if(enRueda())iolActualizar()},10*60*1000);
