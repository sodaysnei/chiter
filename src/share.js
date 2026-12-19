import { esc, dayInfo, dayItems, dayText, whenPublic, groupItems, groupTitle, headcount, guestText, mapHref, navHref, routeHref } from '../public/lib.js';

// 分享頁完全不靠 JavaScript，LINE、WhatsApp、IG 的內建瀏覽器都能直接看
const shell = (head, main) => `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#faf8f2"><link rel="icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/style.css">${head}</head><body class="share"><main>${main}<footer><a href="/">用 chiter 排自己的行程</a></footer></main></body></html>`;

export function sharePage({ doc, day, show, token, ver, origin, fresh }) {
  const { meta } = doc, d = dayInfo(meta.start, day), items = dayItems(doc, day);
  const title = `${d.md}（${d.wd}）${meta.title}`;
  const desc = items.length ? dayText(items).slice(0, 150) : '這天還沒有安排';
  const img = fresh ? `${origin}/s/${token}/card.jpg?v=${ver}` : `${origin}/icons/og.png`;
  const groups = groupItems(items), apart = groups.some(g => g.items.length > 1);
  const route = apart ? '' : routeHref(items, meta.area); // 分頭行動時沒有一條大家共用的路線
  const og = { 'og:type': 'website', 'og:site_name': 'chiter', 'og:title': title, 'og:description': desc, 'og:url': `${origin}/s/${token}`, 'og:image': img, 'og:image:width': 1200, 'og:image:height': 630 };
  const head = `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta name="twitter:card" content="summary_large_image">` + Object.entries(og).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('');
  const stop = i => `<li class="s-${i.slot || 'na'}"><time>${esc(whenPublic(i))}${i.time && i.end ? `<small>至 ${esc(i.end)}</small>` : ''}</time><div><h2>${esc(i.name)}</h2>${i.place ? `<p>${esc(i.place)}</p>` : ''}${headcount(i) ? `<p>${headcount(i)} 人${show & 2 ? '：' + esc(guestText(i)) : '出席'}</p>` : ''}${show & 1 && i.note ? `<p class="note">${esc(i.note)}</p>` : ''}<nav><a href="${esc(mapHref(i, meta.area))}">看地圖</a><a href="${esc(navHref(i, meta.area))}">導航過去</a></nav></div></li>`;
  const list = groups.map(g => (g.items.length > 1 ? `<li class="split"><h3>${esc(groupTitle(g))}</h3><ol>${g.items.map(stop).join('')}</ol></li>` : stop(g.items[0]))).join('');
  return shell(head, `<header><p>第 ${day + 1} 天${meta.area ? '，' + esc(meta.area) : ''}</p><h1>${esc(meta.title)}</h1><strong>${d.md}<small>週${d.wd}</small></strong></header>
${items.length ? `<ol class="stops">${list}</ol>` : '<p class="empty">這天還沒有安排行程。</p>'}
${route ? `<a class="btn primary wide" href="${esc(route)}">在 Google 地圖看整天路線</a>` : ''}
${fresh && items.length ? `<details class="save"><summary>存成圖片</summary><p>長按圖片就能儲存或轉傳。</p><img src="/s/${token}/day.jpg?v=${ver}" alt="${esc(title)} 行程圖"></details>` : ''}`);
}
export const gonePage = () => shell('<title>找不到行程 | chiter</title>', '<header><h1>這份行程已停止分享</h1></header><p class="empty">請向分享的人要一次新的連結。</p>');
