// Aggiorna crm/mercati.json: notizie di mercato (RSS pubblici) + indici principali.
// Gira su GitHub Actions; nessun dato cliente coinvolto.
import fs from 'node:fs';

const FEEDS = [
  ['ANSA Economia', 'https://www.ansa.it/sito/notizie/economia/economia_rss.xml'],
  ['Il Sole 24 Ore Finanza', 'https://www.ilsole24ore.com/rss/finanza.xml'],
  ['Il Sole 24 Ore Mercati', 'https://www.ilsole24ore.com/rss/finanza--borsa.xml'],
  ['Google News Mercati', 'https://news.google.com/rss/search?q=Borsa+OR+Piazza+Affari+OR+BCE+OR+Fed+OR+spread+OR+BTP+when:1d&hl=it&gl=IT&ceid=IT:it'],
  ['Google News Risparmio', 'https://news.google.com/rss/search?q=risparmiatori+OR+tassi+depositi+OR+inflazione+Italia+when:1d&hl=it&gl=IT&ceid=IT:it'],
];

// parole chiave -> peso e categorie del portafoglio toccate (stessi nomi del CRM)
const TEMI = [
  [/\bbce\b|lagarde|tassi d.interesse|taglio dei tassi|rialzo dei tassi/i, 5, ['Liquidità / Monetario', 'Obbligazionario governativo', 'Obbligazionario corporate']],
  [/\bfed\b|powell|federal reserve/i, 4, ['Azionario USA', 'Obbligazionario governativo']],
  [/spread|btp|titoli di stato|bund/i, 4, ['Obbligazionario governativo']],
  [/inflazione|prezzi al consumo|\bistat\b/i, 3, ['Obbligazionario governativo', 'Liquidità / Monetario']],
  [/piazza affari|ftse mib|borsa di milano/i, 3, ['Azionario Italia']],
  [/wall street|nasdaq|s&p ?500|dow jones/i, 3, ['Azionario USA', 'Azionario globale']],
  [/europa|euro ?stoxx|dax|cac 40/i, 2, ['Azionario Europa']],
  [/\boro\b|petrolio|materie prime|brent/i, 2, ['Materie prime / Oro']],
  [/nvidia|intelligenza artificiale|\bai\b|chip|semiconduttor|tech/i, 2, ['Azionario settoriale / tech']],
  [/cina|emergenti|india|brasile/i, 2, ['Azionario emergenti', 'Obbligazionario emergenti']],
  [/high yield|default|rating|downgrade|upgrade/i, 2, ['Obbligazionario high yield', 'Obbligazionario corporate']],
  [/crollo|tonfo|crolla|record|vola|sell-off|panico|recessione/i, 3, []],
  [/dazi|guerra|geopolit|sanzioni/i, 2, ['Azionario globale']],
  [/conti deposito|risparmiatori|mutui|pensioni|tfr|fisco|manovra|tasse/i, 2, ['Liquidità / Monetario']],
];

const INDICI = [
  ['FTSE MIB', '^fmib'], ['Euro Stoxx 50', '^stoxx50e'], ['DAX', '^dax'], ['S&P 500', '^spx'],
  ['Nasdaq 100', '^ndx'], ['Oro', 'xauusd'], ['EUR/USD', 'eurusd'], ['Brent', 'cb.f'],
];

const strip = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i')); return m ? strip(m[1]) : ''; };

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (CRM Matteo news bot)' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.text();
}

export function analizza(titolo, desc) {
  const t = titolo + ' ' + desc; let score = 0; const cat = new Set(); const temi = [];
  for (const [re, w, cs] of TEMI) if (re.test(t)) { score += w; cs.forEach(c => cat.add(c)); temi.push(re.source.split('|')[0].replace(/\\b/g, '')); }
  return { score, categorie: [...cat], temi };
}

export function parseFeed(xml, fonte) {
  return [...xml.matchAll(/<item[\s\S]*?<\/item>/gi)].map(m => {
    const it = m[0]; let titolo = tag(it, 'title'); let src = fonte;
    const gs = tag(it, 'source'); if (gs) { src = gs; titolo = titolo.replace(new RegExp('\\s+-\\s+' + gs.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), ''); }
    const desc = tag(it, 'description').slice(0, 280);
    const d = new Date(tag(it, 'pubDate') || Date.now());
    return { titolo, desc: desc === titolo ? '' : desc, link: tag(it, 'link'), fonte: src, data: isNaN(d) ? new Date().toISOString() : d.toISOString(), ...analizza(titolo, desc) };
  }).filter(n => n.titolo);
}

async function indici() {
  const out = [];
  for (const [nome, s] of INDICI) {
    try {
      const csv = await get(`https://stooq.com/q/l/?s=${encodeURIComponent(s)}&f=sd2t2ohlcp&h&e=csv`);
      const [, row] = csv.trim().split(/\r?\n/); const c = row.split(',');
      const close = parseFloat(c[6]), prev = parseFloat(c[7]);
      if (!isNaN(close)) out.push({ nome, valore: close, var: !isNaN(prev) && prev ? (close - prev) / prev * 100 : null, data: c[1] + ' ' + c[2] });
    } catch (e) { console.warn('indice', nome, e.message); }
  }
  return out;
}

async function main() {
  let news = [];
  for (const [fonte, url] of FEEDS) {
    try { news.push(...parseFeed(await get(url), fonte)); } catch (e) { console.warn('feed', fonte, e.message); }
  }
  const limite = Date.now() - 48 * 3600e3, visti = new Set();
  news = news.filter(n => new Date(n.data).getTime() > limite && n.score > 0)
    .filter(n => { const k = n.titolo.toLowerCase().replace(/[^a-zà-ù0-9]/g, '').slice(0, 60); if (visti.has(k)) return false; visti.add(k); return true; })
    .sort((a, b) => b.score - a.score || b.data.localeCompare(a.data)).slice(0, 40)
    .sort((a, b) => b.data.localeCompare(a.data));
  const ind = await indici();
  if (!news.length && !ind.length) { console.log('Nessun dato: file invariato'); return; }
  fs.writeFileSync('crm/mercati.json', JSON.stringify({ aggiornato: new Date().toISOString(), indici: ind, notizie: news }, null, 1));
  console.log('Notizie', news.length, 'Indici', ind.length);
}
if (process.argv[1] && process.argv[1].endsWith('crm-mercati.mjs')) main();
