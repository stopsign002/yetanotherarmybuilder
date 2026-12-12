// conditional-keywords-ui.mjs — browser check of docs/CONDITIONAL-KEYWORDS.md "Done means": DEATHWING chip + Deathwing
// Assault (Dark Angels), unpicked Mark of Chaos warns, Khorne pick (chip, enhancement, badge), detachment Battleline
// (Imperial Knights Spearhead-at-Arms), Tempestus Scions Battleline via the Warlord toggle. READ-ONLY: cloud sync aborted.
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   [CANDIDATE=<id>] BROWSE_ENV="CANDIDATE FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/conditional-keywords-ui.mjs /tmp/ck
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const CAND = process.env.CANDIDATE ? 'https://yaab.thewheeliebois.com/?data=candidate:' + process.env.CANDIDATE : 'https://yaab.thewheeliebois.com/';
const ok = (c, m) => console.log((c ? '  ok   ' : '  FAIL ') + m);
const b = await launch(); const errs = [];
async function start(url, { w = 1440, theme = 'dark' } = {}) {
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page, { url }); return { ctx, page };
}
async function faction(page, name, det) {
  await page.evaluate(src => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => new RegExp('^' + src + '$', 'i').test(o.textContent.trim()) || new RegExp(src, 'i').test(o.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, name);
  await until(page, () => document.querySelectorAll('.detachment-row-cb').length > 0, { timeout: 30000 });
  if (det) { await page.click(`.detachment-row-cb[data-name="${det}"]`); await page.waitForTimeout(500); }
}
async function add(page, unitName, n = 1) {
  for (let i = 0; i < n; i++) {
    await page.evaluate(t => { const s = document.getElementById('search-input'); s.value = t; s.dispatchEvent(new Event('input', { bubbles: true })); }, unitName);
    await page.waitForTimeout(700);
    const hit = await page.evaluate(n => { const c = [...document.querySelectorAll('#unit-grid .unit-card')].find(c => (c.querySelector('.unit-card-name') || c).textContent.replace(/^[^A-Za-z]+/, '').trim().toLowerCase() === n.toLowerCase()); if (c) c.click(); return !!c; }, unitName);
    if (!hit) { console.log('  (unit not found: ' + unitName + ')'); return; }
    await page.waitForSelector('#btn-detail-add, #btn-add-to-army', { timeout: 10000 });
    await page.click('#btn-detail-add, #btn-add-to-army'); await page.waitForTimeout(700);
  }
}
const warnings = page => page.$$eval('.validation-banner-list li', l => l.map(x => x.textContent)).catch(() => []);
async function openEntry(page, name) { await page.evaluate(n => { const e = [...document.querySelectorAll('.army-entry')].find(e => e.textContent.toLowerCase().includes(n.toLowerCase())); e.click(); }, name); await page.waitForTimeout(800); }
const chips = page => page.evaluate(() => { const s = [...document.querySelectorAll('#unit-detail-panel .detail-section')].find(s => /keywords/i.test((s.querySelector('.detail-section-title') || {}).textContent || '')); return s ? s.textContent.toUpperCase() : ''; });
const enh = (page, n) => page.evaluate(n => { const i = [...document.querySelectorAll('#detail-enhancements-section .enhancement-cb-item')].find(e => e.querySelector('.enhancement-cb').value === n); return i ? { inel: i.classList.contains('enhancement-ineligible'), note: i.title } : null; }, n);

// 0. live (current data, new front end)
{ const { ctx, page } = await start('https://yaab.thewheeliebois.com/'); await faction(page, 'Dark Angels', 'Wrath of the Rock'); await add(page, 'Captain in Terminator Armour'); await openEntry(page, 'Captain in Terminator');
  const e = await enh(page, 'Deathwing Assault'); ok(e && !e.inel, 'LIVE data + new code: Deathwing Assault still eligible'); await ctx.close(); }
// 1. DA chip on candidate
{ const { ctx, page } = await start(CAND); await faction(page, 'Dark Angels', 'Wrath of the Rock'); await add(page, 'Captain in Terminator Armour'); await openEntry(page, 'Captain in Terminator');
  ok((await chips(page)).includes('DEATHWING'), '1 DA Captain in Terminator Armour shows a DEATHWING chip');
  const e = await enh(page, 'Deathwing Assault'); ok(e && !e.inel, '1 Deathwing Assault eligible'); await ctx.close(); }
// 2+3. CSM mark
for (const [w, theme] of [[1440, 'dark'], [390, 'light']]) {
  const { ctx, page } = await start(CAND, { w, theme }); await faction(page, 'Chaos Space Marines', 'Pactbound Zealots'); await add(page, 'Chaos Lord');
  const w1 = await warnings(page); if (w === 1440) ok(w1.some(x => /Mark of Chaos/i.test(x)), `2 unpicked mark warns: ${JSON.stringify(w1)}`);
  await openEntry(page, 'Chaos Lord'); await page.waitForSelector('#unit-detail-panel .army-role-opt', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/mark-picker-${w}-${theme}.png` });
  await page.click('#unit-detail-panel .army-role-opt[data-allegiance="Khorne"]'); await page.waitForTimeout(800);
  if (w === 1440) {
    ok((await chips(page)).includes('KHORNE'), '3 Khorne picked -> KHORNE chip');
    const t = await enh(page, 'Talisman of Burning Blood'); ok(t && !t.inel, `3 Talisman of Burning Blood eligible ${JSON.stringify(t)}`);
    const w2 = await warnings(page); ok(!w2.some(x => /Mark of Chaos/i.test(x)), '3 warning gone after picking');
    ok(await page.evaluate(() => [...document.querySelectorAll('.army-role-badge')].some(b => /khorne/i.test(b.textContent))), '3 Khorne badge on the entry');
  }
  await page.screenshot({ path: `${OUT}/mark-khorne-${w}-${theme}.png` }); await ctx.close();
}
// 4. Imperial Knights Battleline by detachment
{ const { ctx, page } = await start(CAND); await faction(page, 'Imperial Knights'); await add(page, 'Armiger Helverin', 4);
  const a = await warnings(page); await page.click('.detachment-row-cb[data-name="Spearhead-at-Arms"]'); await page.waitForTimeout(800); const bb = await warnings(page);
  ok(a.some(x => /Rule of Three/i.test(x)) && !bb.some(x => /Rule of Three/i.test(x)), `4 Rule of Three: before=${a.filter(x=>/Three/.test(x)).length} after=${bb.filter(x=>/Three/.test(x)).length}`);
  await ctx.close(); }
// 5. Tempestus warlord
{ const { ctx, page } = await start(CAND); await faction(page, 'Astra Militarum', 'Bridgehead Strike'); await add(page, 'Tempestus Scions', 4); await add(page, 'Militarum Tempestus Command Squad');
  const a = await warnings(page); await openEntry(page, 'Command Squad'); await page.waitForSelector('#unit-detail-panel .army-role-warlord', { timeout: 10000 });
  await page.click('#unit-detail-panel .army-role-warlord'); await page.waitForTimeout(800); const bb = await warnings(page);
  await page.screenshot({ path: `${OUT}/warlord.png` });
  await page.click('#unit-detail-panel .army-role-warlord'); await page.waitForTimeout(800); const c = await warnings(page);
  const r3 = l => l.some(x => /Rule of Three.*Tempestus Scions/i.test(x));
  ok(r3(a) && !r3(bb) && r3(c), `5 Scions Battleline only while the Command Squad is warlord (${r3(a)}/${r3(bb)}/${r3(c)})`); await ctx.close(); }
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
