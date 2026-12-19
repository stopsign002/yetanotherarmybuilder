// legends-chip.mjs — the Units pane's "Legends" checkbox chip (docs/UI.md "Checkbox chips"): ticking it shows the
// Cerastus Knights, × leaves it ticked, the pref survives a reload. Both widths, every theme. READ-ONLY (local pref only).
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/legends-chip.mjs /tmp/lc
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const ok = (c, m) => console.log((c ? '  ok   ' : '  FAIL ') + m);
const b = await launch(); const errs = [];
const cerastus = page => page.evaluate(() => [...document.querySelectorAll('#unit-grid .unit-card')].filter(c => /Cerastus/.test(c.textContent)).length);
async function units(page, w) { if (w <= 500) { await page.click('button[data-panel="units"]'); await page.waitForTimeout(500); } }
for (const [w, theme] of [[1440, 'grimdark'], [390, 'brutalist'], [1440, 'brutalist-dark'], [390, 'grimdark']]) {
  const tag = `${w}/${theme}`;
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('lc-seeded')) { localStorage.setItem('yaab_show_legends', '0'); sessionStorage.setItem('lc-seeded', '1'); } } catch (_) {} });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page);
  await page.evaluate(() => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => /Imperial Knights/i.test(o.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await until(page, () => document.querySelectorAll('#unit-grid .unit-card').length > 0, { timeout: 30000 });
  await units(page, w);
  await page.waitForSelector('#roster-filter-chips .legends-chip', { state: 'visible', timeout: 10000 });
  await page.evaluate(() => { const s = document.getElementById('search-input'); s.value = 'Cerastus'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(700);
  ok(await cerastus(page) === 0, `${tag} Legends off: no Cerastus cards`);
  await page.screenshot({ path: `${OUT}/chip-off-${w}-${theme}.png` });
  await page.click('#roster-filter-chips .legends-chip'); await page.waitForTimeout(700);
  const n = await cerastus(page);
  ok(n === 4, `${tag} ticking Legends shows the 4 Cerastus Knights (${n})`);
  ok(await page.evaluate(() => localStorage.getItem('yaab_show_legends')) === '1', `${tag} pref saved`);
  await page.screenshot({ path: `${OUT}/chip-on-${w}-${theme}.png` });
  // × clears filters but not the Legends switch
  await page.click('#roster-filter-chips .filter-chip[data-role], #roster-filter-chips .filter-chip:not(.legends-chip):not(.filter-chip-check)').catch(() => {});
  await page.waitForTimeout(400);
  const clr = await page.$('#roster-filter-chips .filter-chips-clear');
  if (clr && await clr.isVisible()) { await clr.click(); await page.waitForTimeout(600); }
  const after = await page.evaluate(() => { const l = document.querySelector('#roster-filter-chips .legends-chip'); return { checked: l.querySelector('input').checked, active: l.classList.contains('active') }; });
  ok(after.checked && after.active && await cerastus(page) === 4, `${tag} × leaves Legends ticked (${JSON.stringify(after)})`);
  if (w === 1440 && theme === 'grimdark') {
    await page.reload(); await boot(page, { url: page.url() }).catch(() => {});
    await page.waitForSelector('#roster-filter-chips .legends-chip', { timeout: 30000 }).catch(() => {});
    ok(await page.evaluate(() => { const i = document.querySelector('#roster-filter-chips .legends-chip input'); return i && i.checked; }), `${tag} still ticked after reload`);
    await page.click('#roster-filter-chips .legends-chip'); await page.waitForTimeout(400);
    ok(await page.evaluate(() => localStorage.getItem('yaab_show_legends')) === '0', `${tag} unticking saves off`);
  }
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
