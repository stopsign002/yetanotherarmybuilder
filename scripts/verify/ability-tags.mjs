// ability-tags.mjs — Knight Paladin's datasheet shows "Paladin’s Duty (Bondsman)" and the Drukhari Archon's
// "Hatred Eternal (Pain)" (docs/DATASET.md §1 ability tags),
// at both widths and in both themes. READ-ONLY: cloud sync aborted.
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   CANDIDATE=<id> BROWSE_ENV="CANDIDATE FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/ability-tags.mjs /tmp/at
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const CAND = process.env.CANDIDATE ? 'https://yaab.thewheeliebois.com/?data=candidate:' + process.env.CANDIDATE : 'https://yaab.thewheeliebois.com/';
const CASES = [
  ['Imperial Knights', 'Knight Paladin', /Paladin[’']s Duty \(Bondsman\)/, 'paladin'],
  ['Drukhari', 'Archon', /Hatred Eternal \(Pain\)/, 'archon'],
];
const ok = (c, m) => console.log((c ? '  ok   ' : '  FAIL ') + m);
const b = await launch(); const errs = [];
for (const [w, theme] of [[1440, 'dark'], [390, 'light'], [1440, 'light'], [390, 'dark']]) {
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page, { url: CAND });
  for (const [fac, unit, tag, shot] of CASES) {
    await page.evaluate((fac) => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => new RegExp(fac, 'i').test(o.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, fac);
    await until(page, () => document.querySelectorAll('#unit-grid .unit-card').length > 0, { timeout: 30000 });
    await page.evaluate((unit) => { const s = document.getElementById('search-input'); s.value = unit; s.dispatchEvent(new Event('input', { bubbles: true })); }, unit);
    await page.waitForTimeout(700);
    const hit = await page.evaluate((unit) => { const cs = [...document.querySelectorAll('#unit-grid .unit-card')]; const c = cs.find(c => new RegExp('^\\s*' + unit + '(?![\\w ]*of)', 'i').test(c.textContent)) || cs.find(c => new RegExp(unit, 'i').test(c.textContent)); if (c) c.click(); return !!c; }, unit);
    ok(hit, `${w}/${theme} ${unit} card found`);
    await page.waitForTimeout(1200);
    const txt = await page.evaluate(() => document.body.innerText);
    ok(tag.test(txt), `${w}/${theme} datasheet shows ${tag.source}`);
    await page.evaluate((src) => { const re = new RegExp(src); const el = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && re.test(e.textContent)); if (el) el.scrollIntoView({ block: 'center' }); }, tag.source);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${shot}-${w}-${theme}.png` });
  }
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
