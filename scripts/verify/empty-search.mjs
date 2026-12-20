// empty-search.mjs — the Units pane's empty state (yaab#147): a search matching nothing says "No units match",
// not the boot placeholder "Loading faction data…"; clearing the search brings the cards back. Both widths, two
// themes. READ-ONLY (search box only).
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/empty-search.mjs /tmp/es
import { OUT, launch, newPage, boot, until } from './_lib.mjs';
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) process.exitCode = 1; };
const b = await launch(); const errs = [];
const search = (page, v) => page.evaluate(v => { const s = document.getElementById('search-input'); s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const emptyState = page => page.evaluate(() => { const e = document.getElementById('roster-empty'); return { shown: !!e && getComputedStyle(e).display !== 'none', text: e ? e.innerText.trim() : '', cards: document.querySelectorAll('#unit-grid .unit-card').length }; });
for (const [w, theme] of [[1440, 'grimdark'], [390, 'brutalist'], [1440, 'brutalist-dark'], [390, 'grimdark']]) {
  const tag = `${w}/${theme}`;
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  await boot(page);
  await page.evaluate(() => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => /Imperial Knights/i.test(o.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await until(page, () => document.querySelectorAll('#unit-grid .unit-card').length > 0, { timeout: 30000 });
  if (w <= 500) { await page.click('button[data-panel="units"]'); await page.waitForTimeout(500); }
  await search(page, 'zzqxnomatch'); await page.waitForTimeout(700);
  let s = await emptyState(page);
  ok(s.shown && s.cards === 0, `${tag} empty state shown with no cards (${s.cards})`);
  ok(/No units match/.test(s.text) && /zzqxnomatch/.test(s.text), `${tag} says No units match + names the search (${JSON.stringify(s.text)})`);
  ok(!/Loading/.test(s.text), `${tag} no "Loading" text`);
  await page.screenshot({ path: `${OUT}/empty-${w}-${theme}.png` });
  await search(page, ''); await page.waitForTimeout(700);
  s = await emptyState(page);
  ok(!s.shown && s.cards > 0, `${tag} clearing the search brings cards back (${s.cards})`);
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
await b.close();
