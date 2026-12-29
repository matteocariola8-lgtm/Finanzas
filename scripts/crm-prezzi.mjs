// Prezzi/NAV dei prodotti seguiti dal CRM. Nessun dato cliente: solo elenco pubblico di ISIN (crm/isin.json).
// Scrive crm/prezzi.json. I fondi hanno un NAV giornaliero; ETF/azioni/titoli quotati hanno prezzo di borsa.
import fs from 'node:fs';
const UA={'User-Agent':'Mozilla/5.0 (compatible; CRM-prezzi/1.0)','Accept':'application/json'};
const OUT='crm/prezzi.json';
const isins=[...new Set(JSON.parse(fs.readFileSync('crm/isin.json','utf8')).map(s=>String(s).trim().toUpperCase()).filter(s=>/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(s)))];
let old={prezzi:{},simboli:{}};try{old=JSON.parse(fs.readFileSync(OUT,'utf8'));old.simboli=old.simboli||{}}catch{}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function j(u){for(let i=0;i<3;i++){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(15000)});if(r.ok)return await r.json();if(r.status===404)return null}catch{}await sleep(800*(i+1))}return null}
async function simbolo(isin){
  const c=old.simboli[isin];const oggi=new Date().toISOString().slice(0,10);
  if(c&&c.s)return c.s;if(c&&c.nd===oggi)return null;           // non riprovare più volte al giorno
  const d=await j(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=6&newsCount=0&listsCount=0`);
  const q=(d?.quotes||[]).filter(x=>x.symbol&&['MUTUALFUND','ETF','EQUITY','BOND','ETC'].includes(x.quoteType));
  const pick=q.find(x=>x.quoteType==='MUTUALFUND')||q[0];
  old.simboli[isin]=pick?{s:pick.symbol,n:pick.longname||pick.shortname||'',t:pick.quoteType}:{nd:oggi};
  return pick?.symbol||null}
async function prezzo(isin){
  const s=await simbolo(isin);if(!s)return null;
  const d=await j(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1mo&interval=1d`);
  const r=d?.chart?.result?.[0];if(!r)return null;
  const ts=r.timestamp||[],cl=(r.indicators?.quote?.[0]?.close||[]);
  const pts=ts.map((t,i)=>[t,cl[i]]).filter(x=>x[1]!=null);if(!pts.length)return null;
  const [t,p]=pts[pts.length-1];const prev=pts.length>1?pts[pts.length-2][1]:null;
  const m=pts.length>=21?pts[pts.length-21][1]:pts[0][1];
  return {p:+p.toFixed(4),prev:prev?+prev.toFixed(4):null,var1:prev?+((p/prev-1)*100).toFixed(2):null,var1m:m?+((p/m-1)*100).toFixed(2):null,
    data:new Date(t*1000).toISOString().slice(0,10),valuta:r.meta?.currency||'',simbolo:s,nome:old.simboli[isin]?.n||'',tipo:old.simboli[isin]?.t||''}}
const out={};let ok=0,ko=[];
for(const i of isins){const x=await prezzo(i);if(x){out[i]=x;ok++}else{if(old.prezzi?.[i])out[i]={...old.prezzi[i],vecchio:true};ko.push(i)}await sleep(250)}
const res={aggiornato:new Date().toISOString(),totale:isins.length,trovati:ok,senza_prezzo:ko,simboli:old.simboli,prezzi:out};
fs.writeFileSync(OUT,JSON.stringify(res));
console.log(`ISIN ${isins.length}, con prezzo ${ok}, senza ${ko.length}`);if(ko.length)console.log('Senza prezzo:',ko.join(' '));
