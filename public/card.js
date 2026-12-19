// 把一天的行程畫成圖片：card 給訊息預覽（1200x630），long 給存圖
import { dayInfo, dayItems, whenPublic as when, groupItems, headcount, guestText } from './lib.js';
const FONT = '"PingFang TC","PingFang HK","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif';
const INK = '#252520', SOFT = '#6c695f', RED = '#bb452e', BG = '#faf8f2', LINE = '#ddd8ca';
const TINT = { am: '#d99a2b', pm: '#4d8065', eve: '#51608f', '': '#8b877b' };

function wrap(c, text, width, max) {
  const out = []; let line = '';
  for (const ch of text) {
    if (line && c.measureText(line + ch).width > width) {
      if (out.length === max - 1) { while (line && c.measureText(line + '…').width > width) line = line.slice(0, -1); return [...out, line + '…']; }
      out.push(line); line = ch.trim();
    } else line += ch;
  }
  return line ? [...out, line] : out;
}
const ordered = (doc, day) => groupItems(dayItems(doc, day)).flatMap(g => g.items.map(i => ({ ...i, apart: g.items.length > 1 })));
const facts = i => [i.time && i.end ? `至 ${i.end}` : '', i.apart ? '分頭行動' : '', headcount(i) ? `${headcount(i)} 人` : ''].filter(Boolean).join('，');
const make = (w, h) => { const el = document.createElement('canvas'); el.width = w; el.height = h; const c = el.getContext('2d'); c.fillStyle = BG; c.fillRect(0, 0, w, h); c.textBaseline = 'alphabetic'; return [el, c]; };
const blob = el => new Promise((ok, no) => el.toBlob(b => (b ? ok(b) : no(new Error('這個瀏覽器無法產生圖片'))), 'image/jpeg', 0.86));

export async function drawCard(doc, day) {
  const [el, c] = make(1200, 630), d = dayInfo(doc.meta.start, day), items = ordered(doc, day);
  c.fillStyle = RED; c.fillRect(0, 0, 372, 630);
  c.fillStyle = '#fff'; c.font = `700 104px ${FONT}`; c.fillText(d.md, 48, 158);
  c.font = `500 36px ${FONT}`; c.fillText(`週${d.wd}，第 ${day + 1} 天`, 52, 216);
  c.font = `700 42px ${FONT}`; const t = wrap(c, doc.meta.title, 280, 3); t.forEach((l, i) => c.fillText(l, 52, 572 - (t.length - 1 - i) * 54));
  const max = items.length > 5 ? 4 : 5, show = items.slice(0, max), gap = 104, rows = show.length + (items.length > max ? 0.6 : 0);
  let y = Math.max(92, 315 - (rows * gap) / 2 + 66);
  if (!items.length) { c.fillStyle = SOFT; c.font = `500 40px ${FONT}`; c.fillText('這天還沒有安排', 430, 330); }
  for (const i of show) {
    c.fillStyle = TINT[i.slot]; c.font = `700 34px ${FONT}`; c.fillText(when(i), 424, y);
    c.fillStyle = INK; c.font = `700 42px ${FONT}`; c.fillText(wrap(c, i.name, 600, 1)[0], 546, y);
    const sub = [facts(i), i.place].filter(Boolean).join('，');
    if (sub) { c.fillStyle = SOFT; c.font = `400 27px ${FONT}`; c.fillText(wrap(c, sub, 600, 1)[0], 546, y + 39); }
    y += gap;
  }
  if (items.length > max) { c.fillStyle = SOFT; c.font = `500 32px ${FONT}`; c.fillText(`還有 ${items.length - max} 個行程`, 546, y - 12); }
  return blob(el);
}
export async function drawLong(doc, day, show) {
  const d = dayInfo(doc.meta.start, day), all = ordered(doc, day), items = all.slice(0, 30), [, m] = make(8, 8), W = 1080;
  const rows = items.map(i => {
    m.font = `700 46px ${FONT}`; const name = wrap(m, i.name, 770, 3);
    m.font = `400 32px ${FONT}`; const who = show & 2 && i.guests.length ? `${facts(i)}：${guestText(i)}` : facts(i);
    const sub = [...(who ? wrap(m, who, 770, 3) : []), ...(i.place ? wrap(m, i.place, 770, 2) : []), ...(show & 1 && i.note ? i.note.split('\n').slice(0, 5).flatMap(l => wrap(m, l, 770, 2)) : [])];
    return { i, name, sub, h: name.length * 58 + sub.length * 44 + 54 };
  });
  m.font = `700 64px ${FONT}`; const title = wrap(m, doc.meta.title, 940, 2), top = 250 + title.length * 78;
  const H = top + Math.max(140, rows.reduce((a, r) => a + r.h, 0)) + (all.length > 30 ? 60 : 0) + 110, [el, c] = make(W, H);
  c.fillStyle = RED; c.fillRect(0, 0, W, 18);
  c.font = `700 92px ${FONT}`; c.fillText(d.md, 70, 148);
  const w = c.measureText(d.md).width; c.fillStyle = SOFT; c.font = `500 36px ${FONT}`; c.fillText(`週${d.wd}，第 ${day + 1} 天`, 94 + w, 146);
  c.fillStyle = INK; c.font = `700 64px ${FONT}`; title.forEach((l, i) => c.fillText(l, 70, 250 + i * 78));
  let y = top;
  if (!rows.length) { c.fillStyle = SOFT; c.font = `500 38px ${FONT}`; c.fillText('這天還沒有安排', 70, y + 50); }
  for (const r of rows) {
    c.fillStyle = LINE; c.fillRect(70, y - 22, 940, 2);
    c.fillStyle = TINT[r.i.slot]; c.font = `700 38px ${FONT}`; c.fillText(when(r.i), 70, y + 44);
    c.fillStyle = INK; c.font = `700 46px ${FONT}`; r.name.forEach((l, k) => c.fillText(l, 240, y + 44 + k * 58));
    c.fillStyle = SOFT; c.font = `400 32px ${FONT}`; r.sub.forEach((l, k) => c.fillText(l, 240, y + 44 + (r.name.length - 1) * 58 + 48 + k * 44));
    y += r.h;
  }
  c.fillStyle = SOFT; c.font = `500 30px ${FONT}`;
  if (all.length > 30) c.fillText(`還有 ${all.length - 30} 個行程`, 240, y + 30);
  c.fillText(location.host, 70, H - 48);
  return blob(el);
}
