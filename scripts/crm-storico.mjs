// Storico mensile dei prodotti seguiti dal CRM (per i calcoli di rischio). Nessun dato cliente.
// Legge crm/isin.json e i simboli gia' trovati in crm/prezzi.json. Scrive crm/storico.json.
import fs from 'node:fs';
const UA={'User-Agent':'Mozilla/5.0 (compatible; CRM-storico/1.0)','Accept':'application/json'};
const isins=[...new Set(JSON.parse(fs.readFileSync('crm/isin.json','utf8')).map(s=>String(s).trim().toUpperCase()))];
let pz={simboli:{}};try{pz=JSON.parse(fs.readFileSync('crm/prezzi.json','utf8'))}catch{}
let old={serie:{}};try{old=JSON.parse(fs.readFileSync('crm/storico.json','utf8'))}catch{}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function j(u){for(let i=0;i<3;i++){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(20000)});if(r.ok)return await r.json();if(r.status===404)return null}catch{}await sleep(800*(i+1))}return null}
const serie={};let ok=0;const ko=[];
for(const i of isins){const s=pz.simboli?.[i]?.s;if(!s){ko.push(i);continue}
  const d=await j(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=max&interval=1mo`);
  const r=d?.chart?.result?.[0];const ts=r?.timestamp||[],cl=r?.indicators?.quote?.[0]?.close||[];
  const pts=ts.map((t,k)=>[new Date(t*1000).toISOString().slice(0,7),cl[k]]).filter(x=>x[1]!=null&&x[1]>0);
  if(pts.length>=24){serie[i]={s,v:r.meta?.currency||'',d:pts.map(x=>[x[0],+x[1].toFixed(4)])};ok++}
  else{if(old.serie?.[i])serie[i]=old.serie[i];ko.push(i)}
  await sleep(300)}
fs.writeFileSync('crm/storico.json',JSON.stringify({aggiornato:new Date().toISOString(),frequenza:'mensile',fonte:'Yahoo Finance (NAV/prezzi)',serie}));
console.log(`storico: ${ok} ISIN su ${isins.length}; senza storico: ${ko.join(' ')}`);
