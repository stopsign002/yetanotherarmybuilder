// waha-legends.mjs — Waha lists Legends datasheets with the Legends toggle OFF, marked with the amber "L"
// (docs/WAHA-MODE.md invariant 5): card corner, reader tag, recent-list row. Both widths, every theme. READ-ONLY.
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/waha-legends.mjs /tmp/wl
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const ok = (c, m) => console.log((c ? '  ok   ' : '  FAIL ') + m);
const b = await launch(); const errs = [];
for (const [w, theme] of [[1440, 'grimdark'], [390, 'brutalist'], [1440, 'brutalist'], [390, 'brutalist-dark']]) {
  const tag = `${w}/${theme}`;
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.addInitScript(() => { try { localStorage.setItem('yaab_show_legends', '0'); localStorage.removeItem('yaab_waha_recent'); } catch (_) {} });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page);
  // enter Waha the way a person does: topbar button on desktop, tab bar on phone
  const enter = w > 500 ? '#btn-waha-mode' : 'button[data-mode="waha"]:not(.topbar-mode-tab)';
  await page.waitForSelector(enter, { state: 'visible', timeout: 20000 }); await page.click(enter);
  await page.waitForSelector('#waha-q', { state: 'visible', timeout: 30000 });
  await until(page, () => !/Loading the data/.test(document.querySelector('.waha-results')?.textContent || ''), { timeout: 60000 });
  await page.fill('#waha-q', 'Atrapos'); await page.waitForTimeout(900);
  const card = await page.evaluate(() => { const c = [...document.querySelectorAll('#waha-mode .waha-unit-card')].find(c => /Cerastus Knight Atrapos/.test(c.textContent) && !/Chaos/.test(c.textContent));
    return c ? { legends: c.classList.contains('unit-card-legends'), after: getComputedStyle(c, '::after').content } : null; });
  ok(card, `${tag} Cerastus Knight Atrapos listed with the Legends toggle off`);
  ok(card && card.legends && card.after === '"L"', `${tag} card corner shows "L" (${card && card.after})`);
  await page.screenshot({ path: `${OUT}/waha-search-${w}-${theme}.png` });
  await page.evaluate(() => [...document.querySelectorAll('#waha-mode .waha-unit-card')].find(c => /Cerastus Knight Atrapos/.test(c.textContent) && !/Chaos/.test(c.textContent)).click());
  await page.waitForSelector('#waha-mode .waha-reader .detail-name', { state: 'visible', timeout: 15000 });
  const t = await page.evaluate(() => (document.querySelector('#waha-mode .waha-reader .detail-legends-tag') || {}).textContent || '');
  ok(/LEGENDS/.test(t), `${tag} reader shows the Legends tag ("${t}")`);
  await page.screenshot({ path: `${OUT}/waha-reader-${w}-${theme}.png` });
  // recent list: back out to the directory (query cleared)
  if (w <= 500) await page.click('#waha-mode .waha-back');
  await page.fill('#waha-q', ''); await page.waitForTimeout(700);
  const row = await page.evaluate(() => { const r = [...document.querySelectorAll('#waha-mode .waha-row')].find(r => /Atrapos/.test(r.textContent)); return r ? !!r.querySelector('.waha-legends-l') : null; });
  ok(row === true, `${tag} recent-list row carries the L (${row})`);
  await page.screenshot({ path: `${OUT}/waha-recent-${w}-${theme}.png` });
  // non-Legends unit gets no L
  await page.fill('#waha-q', 'Knight Paladin'); await page.waitForTimeout(900);
  const pal = await page.evaluate(() => { const c = [...document.querySelectorAll('#waha-mode .waha-unit-card')].find(c => /Knight Paladin/.test(c.textContent)); return c ? c.classList.contains('unit-card-legends') : null; });
  ok(pal === false, `${tag} Knight Paladin (not Legends) has no L`);
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
