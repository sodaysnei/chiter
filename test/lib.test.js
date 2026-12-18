import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/lib.js';
import { resolveMap } from '../src/worker.js';
const base = () => ({ meta: L.cleanMeta({ title: '台北', start: '2026-12-25', days: 4, cur: 'TWD' }), people: ['A', 'B', 'C'], items: [] });
const put = (id, set, x = {}) => ({ t: 'put', id, create: true, set, ...x });

test('日期', () => { assert.deepEqual(L.dayInfo('2026-12-31', 1), { iso: '2027-01-01', md: '1/1', wd: '五' }); assert.equal(L.dayCount('2026-12-25', '2026-12-28'), 4); });
test('貼上 Google 地圖分享文字', () => {
  const [p] = L.parsePaste('鼎泰豐 信義店\n台北市大安區信義路二段194號\nhttps://maps.app.goo.gl/abc?g_st=il');
  assert.equal(p.name, '鼎泰豐 信義店'); assert.equal(p.place, '台北市大安區信義路二段194號'); assert.ok(p.short && p.map);
  assert.deepEqual(L.parsePaste('A店 https://maps.app.goo.gl/a\nB店 https://maps.app.goo.gl/b').map(x => x.name), ['A店', 'B店']);
  assert.deepEqual(L.parsePaste('太平山\n• 中環街市').map(x => x.name), ['太平山', '中環街市']);
  assert.equal(L.parsePaste('訂位 https://inline.app/x')[0].map, false);
});
test('地圖網址', () => {
  const p = L.parseMapUrl('https://www.google.com.hk/maps/place/%E9%8F%9E%E8%A8%98%E9%85%92%E5%AE%B6/@22.28,114.15,17z/data=!3m1!4b1!8m2!3d22.2816!4d114.1553');
  assert.deepEqual(p, { name: '鏞記酒家', place: '', lat: 22.2816, lng: 114.1553 });
  assert.deepEqual(L.splitPlace('106台北市大安區信義路二段194號鼎泰豐 信義店'), { name: '鼎泰豐 信義店', place: '106台北市大安區信義路二段194號' });
  assert.equal(L.parseMapUrl('https://maps.google.com/?q=25.03,121.56').lat, 25.03);
  assert.equal(L.parseMapUrl('https://evil.com/maps/place/x'), null);
  assert.equal(L.isGoogle('google.com.evil.com'), false); assert.equal(L.isGoogle('evilgoogle.com'), false);
});
test('短網址只跟 Google 轉址', async () => {
  const calls = []; const get = map => async u => { calls.push(u); return new Response(null, { status: 302, headers: map[u] ? { location: map[u] } : {} }); };
  assert.equal((await resolveMap('https://maps.app.goo.gl/a', get({ 'https://maps.app.goo.gl/a': 'https://consent.google.com/ml?continue=' + encodeURIComponent('https://www.google.com/maps/place/ABC/@1.5,2.5,17z') }))).name, 'ABC');
  assert.equal(await resolveMap('https://maps.app.goo.gl/b', get({ 'https://maps.app.goo.gl/b': 'http://169.254.169.254/' })), null);
  assert.ok(!calls.some(c => c.includes('169.254')));
});
test('同時編輯不同欄位都保留', () => {
  let d = L.applyOps(base(), [put('aaaaaaaa', { name: '午餐', day: 0, slot: 'pm' })]);
  d = L.applyOps(d, [{ t: 'put', id: 'aaaaaaaa', set: { time: '12:30' } }]); d = L.applyOps(d, [{ t: 'put', id: 'aaaaaaaa', set: { note: '訂位' } }]);
  assert.equal(d.items[0].time + d.items[0].note, '12:30訂位');
  assert.throws(() => L.applyOps(d, [{ t: 'put', id: 'bbbbbbbb', set: { note: 'x' } }]), /已經刪除/);
});
test('縮短天數移到想去、時間排序、清掉危險網址', () => {
  let d = L.applyOps(base(), [put('aaaaaaaa', { name: 'x', day: 3, url: 'javascript:alert(1)' })]);
  assert.equal(d.items[0].url, ''); d = L.applyOps(d, [{ t: 'meta', set: { days: 2 } }]); assert.equal(d.items[0].day, -1);
  const items = [{ id: '1', day: 0, slot: 'eve', time: '19:00' }, { id: '2', day: 0, slot: 'eve', time: '01:00' }];
  assert.equal(L.beforeId(items, { id: '3', day: 0, slot: 'eve', time: '22:00' }), '2');
});
test('分帳總和不差一毛，港幣台幣可分開或合併', () => {
  assert.deepEqual(L.split([{ name: 'A', count: 1 }, { name: 'B', count: 2 }], 100).map(x => x.amount), [34, 66]);
  const g = ['A', 'B', 'C'].map(name => ({ name, count: 1 }));
  let d = L.applyOps(base(), [put('aaaaaaaa', { name: 'x', day: 0, guests: g }), { t: 'bill', id: 'aaaaaaaa', bill: { id: 'bill0001', payer: 'A', amount: 300, cur: 'TWD' } }, { t: 'bill', id: 'aaaaaaaa', bill: { id: 'bill0002', payer: 'B', amount: 100.1, cur: 'HKD' } }]);
  let s = L.settle(d); assert.deepEqual(s.map(x => x.cur), ['TWD', 'HKD']); for (const x of s) assert.equal([...x.bal.values()].reduce((a, b) => a + b), 0);
  d = L.applyOps(d, [{ t: 'meta', set: { rates: { HKD: 4 } } }]); s = L.settle(d); assert.equal(s.length, 1); assert.equal(s[0].total, 700);
  assert.throws(() => L.applyOps(d, [{ t: 'delP', name: 'A' }]), /已登記/);
  assert.deepEqual(L.applyOps(d, [{ t: 'meta', set: { cur: 'HKD' } }]).meta.rates, {});
});
