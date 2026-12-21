// upgrade-enhancements.mjs — "<UNIT> unit only" upgrade enhancements are
// offered to the units they name, not to Characters. The dataset prints the
// target in bold ("**TOMB BLADES** unit only.") and some list alternatives with
// slashes ("RANGERS/SHROUD RUNNERS"); App.upgradeTarget (app/detachment-picker.js)
// parses both. Checks Necron Skyshroud Spearhead on Tomb Blades (enabled), an
// Overlord (disabled), and that two Tomb Blades units may both take the upgrade
// and each adds its points.
//
//   set -a; . ~/sites/base/yaab-fixture.env; set +a
//   BROWSE_ENV="FIXTURE_USER FIXTURE_PASS" ~/sites/base/browser/browse.sh run \
//     ~/sites/sites/yetanotherarmybuilder/app/scripts/verify/upgrade-enhancements.mjs <outdir>
//
// WRITES: the army it builds autosaves to the fixture account; every army id
// this run created is deleted at the end and the deletion confirmed.
import { OUT, SITE, launch, newPage, wire, makeChecker, boot } from './_lib.mjs';

const THEME = process.env.THEME || 'grimdark';
const VIEW = process.env.VIEW === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const C = makeChecker();
const { check } = C;

const browser = await launch();
const { ctx, page } = await newPage(browser, { theme: THEME, reducedMotion: 'reduce', viewport: VIEW });
const errors = wire(page);
// New army over a dirty army raises a confirm(): accept it.
page.on('dialog', d => d.accept().catch(() => {}));
const shot = async (n) => {
  await page.screenshot({ path: `${OUT}/up-${n}.png`, fullPage: false }).catch(() => {});
  const sec = await page.$('#detail-enhancements-section');
  if (sec) await sec.screenshot({ path: `${OUT}/up-${n}-enh.png` }).catch(() => {});
};
const armyIds = async () => {
  const r = await ctx.request.get(SITE + '/api/armies').catch(() => null);
  return r && r.ok() ? (await r.json()).map(a => a.id) : null;
};
const pts = () => page.evaluate(() => parseInt((document.getElementById('points-current') || {}).textContent || '0', 10) || 0);

check('boot', await boot(page));
const before = new Set((await armyIds()) || []);
// Start a fresh army so nothing lands on an army the fixture already has.
await page.evaluate(() => { const b = document.getElementById('btn-new-army'); if (b) b.click(); });
await page.waitForTimeout(2000);
check('New army is empty', (await pts()) === 0);

await page.evaluate(() => {
  const s = document.getElementById('army-faction-select');
  const v = Array.from(s.options).map(o => o.value).find(x => /necrons/i.test(x));
  s.value = v; s.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(3500);
const picked = await page.evaluate(() => {
  const cb = document.querySelector('#detachments-body input.detachment-row-cb[data-name="Skyshroud Spearhead"]');
  if (!cb) return false;
  if (!cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
  return true;
});
check('Skyshroud Spearhead detachment selectable', picked);
await page.waitForTimeout(2000);

async function openUnit(name) {
  // Set the search by script: on a phone the Units pane (and its input) is
  // hidden behind a tab, and clicking the card by script works either way.
  await page.evaluate((n) => {
    const i = document.getElementById('search-input');
    i.value = n; i.dispatchEvent(new Event('input', { bubbles: true }));
  }, name);
  await page.waitForTimeout(1200);
  const ok = await page.evaluate((n) => {
    const card = Array.from(document.querySelectorAll('#unit-grid .unit-card'))
      .find(c => ((c.querySelector('.unit-card-name') || c).textContent || '').replace(/[^a-z ]/gi, '').trim().toLowerCase() === n.toLowerCase());
    if (!card) return false; card.click(); return true;
  }, name);
  await page.waitForTimeout(1500);
  return ok;
}
const enhState = () => page.evaluate(() => Array.from(document.querySelectorAll('.enhancement-cb'))
  .map(cb => ({ name: cb.value, disabled: cb.disabled || cb.closest('label').classList.contains('enhancement-ineligible'),
    title: (cb.closest('label') || {}).title || '' })));

// Overlord: a Character, but neither upgrade names it.
check('Overlord card found', await openUnit('Overlord'));
let s = await enhState();
check('Overlord: Recursive Reanimation disabled', s.some(e => /Recursive/.test(e.name) && e.disabled), JSON.stringify(s));
check('Overlord: Deepening Madness disabled', s.some(e => /Deepening/.test(e.name) && e.disabled));
await shot('overlord');

// Tomb Blades: not a Character; Recursive Reanimation is TOMB BLADES unit only.
check('Tomb Blades card found', await openUnit('Tomb Blades'));
s = await enhState();
check('Tomb Blades: Recursive Reanimation enabled', s.some(e => /Recursive/.test(e.name) && !e.disabled), JSON.stringify(s));
check('Tomb Blades: Deepening Madness disabled (not DESTROYER CULT)', s.some(e => /Deepening/.test(e.name) && e.disabled));
await shot('tomb-blades-browse');

// Add two Tomb Blades units; tick the upgrade on each.
const addAndTick = async () => {
  await page.evaluate(() => { const b = document.querySelector('#btn-detail-add, #btn-add-to-army'); if (b) b.click(); });
  await page.waitForTimeout(1800);
  const p0 = await pts();
  const r = await page.evaluate(() => {
    const cb = Array.from(document.querySelectorAll('.enhancement-cb')).find(c => /Recursive/.test(c.value));
    if (!cb || cb.disabled) return { ok: false, why: cb ? 'disabled' : 'missing' };
    cb.click(); return { ok: true, pts: parseInt(cb.getAttribute('data-enh-pts') || '0', 10) };
  });
  await page.waitForTimeout(1500);
  return { ...r, p0, p1: await pts() };
};
const a = await addAndTick();
check('1st Tomb Blades takes Recursive Reanimation (+5)', a.ok && a.p1 === a.p0 + 5, JSON.stringify(a));
await shot('tomb-blades-ticked');
await openUnit('Tomb Blades');
const b = await addAndTick();
check('2nd Tomb Blades also takes it (upgrade, not once per army)', b.ok && b.p1 === b.p0 + 5, JSON.stringify(b));
const entries = await page.evaluate(() => document.querySelectorAll('#army-entry-list li.army-entry').length);
check('army has two entries', entries === 2, entries);
await shot('army');

check('no page errors', errors.length === 0, errors.join(' | '));

// Cleanup: delete every army this run created and confirm.
await page.waitForTimeout(3000);
const created = ((await armyIds()) || []).filter(id => !before.has(id));
for (const id of created) await ctx.request.delete(`${SITE}/api/armies/${id}`).catch(() => {});
const left = ((await armyIds()) || []).filter(id => created.includes(id));
check('cleanup: created armies deleted', left.length === 0, `created ${created.length}, left ${left.length}`);

await browser.close();
process.exit(C.summary() ? 1 : 0);
