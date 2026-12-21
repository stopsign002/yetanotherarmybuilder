// weapons-and-load.mjs — #149: datasheets whose gdc weapon arrays are empty
// (40kdc Legends rows) still render their `weapons`; #151: Load army opened
// while the boot cloud pull is in flight lists the cloud armies (the GET
// /armies reply is held 4 s so the 2 s race loses and the re-render path runs).
// READ-ONLY: every non-GET /api call is aborted, so nothing is pushed.
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run scripts/verify/weapons-and-load.mjs /tmp/wl
import { OUT, SITE, launch, newPage, boot, until } from './_lib.mjs';
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const b = await launch(); const errs = [];
const readOnly = (ctx) => ctx.route('**/api/**', r => (r.request().method() === 'GET' || /\/auth\/login$/.test(r.request().url()) ? r.continue() : r.abort()));

const CASES = [['Adeptus Astartes - Space Marines', ['Tactical Squad', 'Devastator Squad', 'Suppressor Squad', 'Uriel Ventris', 'Pedro Kantor', 'Lieutenant in Reiver Armour', 'Death Company Marines with Bolt Rifles']],
               ['Adeptus Custodes', ['Custodian Guard', 'Sagittarum Custodians', 'Agamatus Custodians', 'Venatari Custodians', 'Aquilon Custodians', 'Custodian Guard with Adrasite and Pyrithite Spears']]];
for (const [w, theme] of [[1440, 'grimdark'], [390, 'brutalist']]) {
  const tag = `${w}/${theme}`;
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await ctx.addInitScript(() => { try { localStorage.setItem('yaab_show_legends', '1'); } catch (_) {} });
  await ctx.route(/\/api\/(armies|state)/, r => r.abort());
  page.on('pageerror', e => errs.push(String(e)));
  ok(await boot(page), `${tag} booted`);
  for (const [fac, names] of CASES) {
    const picked = await page.evaluate((re) => { const s = document.getElementById('army-faction-select'); const o = [...s.options].find(o => new RegExp('^\\W*(' + re + ')\\W*$', 'i').test(o.textContent.trim())); if (!o) return [...s.options].map(o => o.textContent.trim()).join(' / '); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; }, fac);
    if (picked !== true) { ok(false, `${tag} no faction option ${fac}: ${picked}`); continue; }
    await page.waitForTimeout(1500);
    await until(page, () => (window.App.state.allUnits || []).length > 0, { timeout: 30000 });
    const res = await page.evaluate((names) => names.map(n => {
      const us = (window.App.state.allUnits || []).filter(u => u.name === n);
      return [n, us.length, us.map(u => { const r = window.UI.ds.unitWeapons(u); return r.ranged.length + r.melee.length; }), us.map(u => (u.weapons || []).length)];
    }), names);
    for (const [n, cnt, rows, raw] of res) ok(cnt > 0 && rows.every((x, i) => x > 0 || raw[i] === 0), `${tag} ${n}: ${cnt} sheet(s), weapon rows ${JSON.stringify(rows)} (weapons ${JSON.stringify(raw)})`);
    const empty = await page.evaluate(() => (window.App.state.allUnits || []).filter(u => (u.weapons || []).length && (() => { const r = window.UI.ds.unitWeapons(u); return !r.ranged.length && !r.melee.length; })()).map(u => u.name));
    ok(empty.length === 0, `${tag} ${fac}: no unit with weapons renders none (${empty.join(', ')})`);
  }
  // Rendered: open Custodian Guard (the Legends one: no gdc rows) in the detail panel.
  if (w <= 500) { await page.click('button[data-panel="units"]'); await page.waitForTimeout(400); }
  await page.evaluate(() => { const s = document.getElementById('search-input'); s.value = 'Custodian Guard'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(800);
  const cards = page.locator('#unit-grid .unit-card');
  const n = await cards.count();
  let shown = 0;
  for (let i = 0; i < n; i++) {
    await cards.nth(i).click(); await page.waitForTimeout(700);
    const sec = page.locator('.detail-weapons-section:visible').first();
    if (await sec.count()) { shown++; if (i === n - 1 || shown === 1) await page.screenshot({ path: `${OUT}/detail-${w}-${theme}-${i}.png`, fullPage: false }); }
    if (w <= 500) { await page.click('button[data-panel="units"]').catch(() => {}); await page.waitForTimeout(400); }
  }
  ok(n > 0 && shown === n, `${tag} every Custodian Guard card's datasheet shows a weapons section (${shown}/${n})`);
  await ctx.close();
}

// #151: fresh profile, boot pull held, Load army opened mid-pull.
for (const [w, theme] of [[390, 'grimdark'], [1440, 'brutalist']]) {
  const tag = `load ${w}/${theme}`;
  const { ctx, page } = await newPage(b, { viewport: { width: w, height: w > 500 ? 900 : 844 }, theme });
  await readOnly(ctx);
  let held = 0;
  await ctx.route(/\/api\/armies$/, async r => { if (r.request().method() === 'GET' && held++ === 0) await new Promise(x => setTimeout(x, 4000)); return r.continue(); });
  page.on('pageerror', e => errs.push(String(e)));
  ok(await boot(page, { settle: 0 }), `${tag} booted`);
  const cloud = await page.evaluate(async () => (await (await fetch('/api/armies', { credentials: 'include' })).json()).length);
  const pulling = await page.evaluate(() => window.App.Sync.status().pulling);
  await page.evaluate(() => document.getElementById('btn-load-army').click());
  await page.waitForSelector('#modal-load:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(300);
  const first = await page.locator('#saved-army-list .saved-army-item').count();
  await page.waitForSelector('#saved-army-list .saved-army-item', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const after = await page.locator('#saved-army-list .saved-army-item').count();
  await page.screenshot({ path: `${OUT}/load-${w}-${theme}.png` });
  ok(cloud > 0, `${tag} fixture has ${cloud} cloud armies`);
  ok(after >= cloud, `${tag} open Load list shows the cloud armies (pull in flight at click: ${pulling}; ${first} at open, ${after} after the pull)`);
  ok(!(await page.locator('#saved-army-list .saved-army-empty').count()), `${tag} no "No saved armies found" once the pull lands`);
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join(' | ').slice(0, 300)}`);
console.log(fails ? `FAILURES: ${fails}` : 'ALL OK');
await b.close();
