// ability-tags.mjs — Knight Paladin's datasheet shows "Paladin’s Duty (Bondsman)" (docs/DATASET.md §1 ability tags),
// at both widths and in both themes. READ-ONLY: cloud sync aborted.
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   CANDIDATE=<id> BROWSE_ENV="CANDIDATE FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/ability-tags.mjs /tmp/at
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const CAND = process.env.CANDIDATE ? 'https://yaab.thewheeliebois.com/?data=candidate:' + process.env.CANDIDATE : 'https://yaab.thewheeliebois.com/';
const ok = (c, m) => console.log((c ? '  ok   ' : '  FAIL ') + m);
const b = await launch(); const errs = [];
for (const [w, theme] of [[1440, 'dark'], [390, 'light'], [1440, 'light'], [390, 'dark']]) {
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page, { url: CAND });
  await page.evaluate(() => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => /Imperial Knights/i.test(o.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await until(page, () => document.querySelectorAll('#unit-grid .unit-card').length > 0, { timeout: 30000 });
  await page.evaluate(() => { const s = document.getElementById('search-input'); s.value = 'Knight Paladin'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(700);
  const hit = await page.evaluate(() => { const c = [...document.querySelectorAll('#unit-grid .unit-card')].find(c => /knight paladin/i.test(c.textContent)); if (c) c.click(); return !!c; });
  ok(hit, `${w}/${theme} Knight Paladin card found`);
  await page.waitForTimeout(1200);
  const txt = await page.evaluate(() => document.body.innerText);
  ok(/Paladin[’']s Duty \(Bondsman\)/.test(txt), `${w}/${theme} datasheet shows "Paladin’s Duty (Bondsman)"`);
  await page.evaluate(() => { const el = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && /Paladin[’']s Duty \(Bondsman\)/.test(e.textContent)); if (el) el.scrollIntoView({ block: 'center' }); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/paladin-${w}-${theme}.png` });
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
