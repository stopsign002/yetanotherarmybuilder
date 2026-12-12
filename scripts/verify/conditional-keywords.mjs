// conditional-keywords.mjs — App.effectiveKeywords + Army JSON + YAAB1 round-trips (docs/CONDITIONAL-KEYWORDS.md).
// Compares the current js/army.js + js/storage.js with an older copy, so old codes decode the same and
// armies without the new fields re-encode byte-identically. Usage (from the app tree):
//   H=$(mktemp -d); git show <old-ref>:js/army.js > $H/army-old.js; git show <old-ref>:js/storage.js > $H/storage-old.js
//   docker run --rm -v $PWD:/w -v $H:/h -v <dataset dir>:/ds -e W=/w -e H=/h -e DS=/ds node:22-slim node /w/scripts/verify/conditional-keywords.mjs
// Node harness: App.effectiveKeywords + Army JSON + YAAB1 round-trips. Run in node:22.
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
const W = process.env.W, H = process.env.H, DS = process.env.DS;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
function ctx(armyFile, storageFile) {
  const c = vm.createContext({ App: { hooks: { bootstrap: [], armyChange: [], selectionChange: [] }, state: {} }, UI: {}, console, Blob, Response, CompressionStream, DecompressionStream, TextDecoder, btoa, atob, Uint8Array, URL, document: {} });
  c.window = c;
  vm.runInContext(readFileSync(armyFile, 'utf8'), c, { filename: armyFile });
  vm.runInContext(readFileSync(storageFile, 'utf8'), c, { filename: storageFile });
  vm.runInContext(readFileSync(W + '/js/app/effective-keywords.js', 'utf8'), c, { filename: 'effective-keywords.js' });
  return { c, Army: c.window.Army, Storage: c.window.Storage, App: c.window.App };
}
// dataset
const factions = [];
for (const f of readdirSync(DS)) { if (!f.endsWith('.json') || f === 'manifest.json' || f === 'report.json' || f.startsWith('_')) continue; const j = JSON.parse(readFileSync(DS + '/' + f, 'utf8')); if (j.units) factions.push(j); }
const fac = (n) => factions.find((f) => f._factionId === n);
const unit = (fid, name) => fac(fid).units.find((u) => u.name === name && !u._allyOf);
const deepFreeze = (o) => { Object.freeze(o); Object.values(o).forEach((v) => v && typeof v === 'object' && !Object.isFrozen(v) && deepFreeze(v)); return o; };

const N = ctx(W + '/js/army.js', W + '/js/storage.js');
const { Army, App } = N;
const has = (e, a, k) => App.effectiveKeywords(e, a).some((x) => x.toLowerCase() === k.toLowerCase());

// ── effectiveKeywords ─────────────────────────────────────────────────────
const csm = fac('chaos-space-marines');
const lord = unit('chaos-space-marines', 'Chaos Lord'); const lordJson = JSON.stringify(lord); deepFreeze(lord);
let a = new Army({ factionName: csm.factionName, detachmentNames: ['Pactbound Zealots'] });
let e = a.addUnit(lord, 1, lord.squadOptions[0]);
ok(!has(e, a, 'Khorne'), 'no mark → no Khorne');
ok(App.allegianceWarnings(a).some((w) => /Choose a Mark of Chaos/.test(w)), 'unpicked mark warns');
a.setAllegiance(0, 'Khorne');
ok(has(e, a, 'Khorne') && !has(e, a, 'Nurgle'), 'Khorne pick → Khorne keyword');
ok(!App.allegianceWarnings(a).length, 'picked mark → no warning');
a.setDetachments(['Shadow Legion']);
ok(!has(e, a, 'Khorne'), 'mark group inactive outside Pactbound Zealots');
ok(!App.allegianceWarnings(a).length, 'inactive group does not warn');
ok(JSON.stringify(lord) === lordJson, 'unitData never mutated');
const r1 = App.effectiveKeywords(e, a); r1.push('X'); ok(!App.effectiveKeywords(e, a).includes('X'), 'returns a new array (cache not exposed)');
// detachment Battleline
const am = fac('astra-militarum');
const scions = unit('astra-militarum', 'Tempestus Scions'); const cmd = unit('astra-militarum', 'Militarum Tempestus Command Squad');
a = new Army({ factionName: am.factionName, detachmentNames: ['Bridgehead Strike'] });
const es = a.addUnit(scions, 1, scions.squadOptions[0]); const ec = a.addUnit(cmd, 1, cmd.squadOptions[0]);
const printedBL = (scions.keywords || []).some((k) => /battleline/i.test(k));
ok(!printedBL && !has(es, a, 'Battleline'), 'Scions not Battleline without warlord');
a.setWarlord(ec.entryId);
ok(has(es, a, 'Battleline'), 'Scions Battleline with Command Squad warlord in Bridgehead Strike');
a.setDetachments([]); ok(!has(es, a, 'Battleline'), 'warlord row needs its detachment too');
a.setDetachments(['Bridgehead Strike']); a.removeEntry(1); ok(!a.warlordEntryId && !has(es, a, 'Battleline'), 'removing the warlord entry clears it');
// Knights Battleline by detachment (pure detachment row)
const ik = fac('imperial-knights'); const hel = unit('imperial-knights', 'Armiger Helverin');
a = new Army({ factionName: ik.factionName });
const eh = a.addUnit(hel, 1, hel.squadOptions[0]);
ok(!has(eh, a, 'Battleline'), 'Helverin not Battleline by default');
a.setDetachments(['Spearhead-at-Arms']); ok(has(eh, a, 'Battleline'), 'Helverin Battleline in Spearhead-at-Arms');
ok(has(hel, a, 'Battleline'), 'bare unit (roster) follows the detachment');
// Steel Hammer CHARACTER pick
const shUnits = factions.flatMap((f) => f.units.filter((u) => !u._allyOf && u.allegiance && u.allegiance.group === 'Steel Hammer Keywords').map((u) => [f, u]));
if (shUnits.length) {
  const [f, u] = shUnits[0]; a = new Army({ factionName: f.factionName, detachmentNames: ['Steel Hammer'] });
  const x = a.addUnit(u, 1, u.squadOptions[0]);
  ok(!has(x, a, 'Character'), 'Steel Hammer: no pick → no Character');
  a.setAllegiance(0, 'Character'); ok(has(x, a, 'Character'), 'Steel Hammer Character pick → Character (' + u.name + ')');
} else ok(false, 'no Steel Hammer unit found');
// Houndpack Lance exactly 3
const hp = fac('chaos-knights'); const dogs = hp.units.filter((u) => !u._allyOf && u.allegiance && u.allegiance.group === 'Houndpack Lance Keyword');
a = new Army({ factionName: hp.factionName, detachmentNames: ['Houndpack Lance'] });
dogs.slice(0, 2).forEach((u, i) => { a.addUnit(u, 1, u.squadOptions[0]); a.setAllegiance(i, 'Character'); });
ok(App.allegianceWarnings(a).some((w) => /exactly 3/.test(w)), 'Houndpack Lance with 2 picks warns exactly 3');
// Dark Angels static
const da = factions.find((f) => /Dark Angels$/.test(f.factionName));
const capT = (da && da.units.find((u) => u.name === 'Captain in Terminator Armour')) || unit('adeptus-astartes', 'Captain in Terminator Armour');
a = new Army({ factionName: da ? da.factionName : 'Imperium - Adeptus Astartes - Dark Angels' });
const ed = a.addUnit(capT, 1, capT.squadOptions[0]); ok(has(ed, a, 'Deathwing'), 'DEATHWING on Captain in Terminator Armour in a Dark Angels army');
a = new Army({ factionName: 'Imperium - Adeptus Astartes - Ultramarines' }); const eu = a.addUnit(capT, 1, capT.squadOptions[0]); ok(!has(eu, a, 'Deathwing'), 'no DEATHWING outside Dark Angels');
// stacking key
a = new Army({ factionName: csm.factionName, detachmentNames: ['Pactbound Zealots'] });
const cult = unit('chaos-space-marines', 'Legionaries');
a.addUnit(cult, 1, cult.squadOptions[0], [], [], { allegiance: 'Khorne' }); a.addUnit(cult, 1, cult.squadOptions[0], [], [], { allegiance: 'Nurgle' }); a.addUnit(cult, 1, cult.squadOptions[0], [], [], { allegiance: 'Khorne' });
ok(a.entries.length === 2 && a.entries[0].count === 2, 'addUnit stacks by allegiance');

// ── Army.toJSON / fromJSON (old army.js vs new) ───────────────────────────
const O = ctx(H + '/army-old.js', H + '/storage-old.js');
const oldArmy = new O.Army({ name: 'T', factionName: csm.factionName, detachmentNames: ['Pactbound Zealots'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' });
oldArmy.addUnit(lord, 1, lord.squadOptions[0], [], [], { customName: 'Bob' }); oldArmy.addUnit(cult, 3, cult.squadOptions[0]);
oldArmy.updatedAt = '2026-01-02T00:00:00.000Z';
const savedOld = JSON.stringify(oldArmy.toJSON());
const viaNew = JSON.stringify(Army.fromJSON(JSON.parse(savedOld)).toJSON());
const viaOld = JSON.stringify(O.Army.fromJSON(JSON.parse(savedOld)).toJSON());
{ const d = (x, y) => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return i === x.length && i === y.length ? 'same' : x.slice(i - 80, i + 120) + '  ||  ' + y.slice(i - 80, i + 120); };
  console.log('saved vs viaOld:', d(savedOld, viaOld)); console.log('viaOld vs viaNew:', d(viaOld, viaNew)); }
ok(viaNew === viaOld, 'saved army without new fields: fromJSON→toJSON byte-identical to the old army.js');
ok(JSON.stringify(Army.fromJSON(JSON.parse(viaNew)).toJSON()) === viaNew, 'loaded army re-saves byte-identically');
const withNew = Army.fromJSON(JSON.parse(savedOld)); withNew.setAllegiance(0, 'Khorne'); withNew.setWarlord(withNew.entries[0].entryId);
const rt = Army.fromJSON(JSON.parse(JSON.stringify(withNew.toJSON())));
ok(rt.entries[0].allegiance === 'Khorne' && rt.warlordEntryId === withNew.entries[0].entryId, 'allegiance + warlord survive toJSON/fromJSON');
ok(Army.fromJSON({ ...JSON.parse(savedOld), warlordEntryId: 'nope' }).warlordEntryId === undefined, 'unknown warlordEntryId dropped');

// ── YAAB1 ────────────────────────────────────────────────────────────────
const NS = N.Storage, OS = O.Storage;
const fl = [csm];
async function main() {
  // 1. armies without new fields encode byte-identically (several shapes)
  const shapes = [];
  const s1 = new Army({ name: 'S1', factionName: csm.factionName, detachmentNames: ['Pactbound Zealots'] }); s1.addUnit(lord, 1, lord.squadOptions[0]); s1.addUnit(cult, 2, cult.squadOptions[0]); shapes.push(s1);
  const s2 = new Army({ name: 'S2', factionName: csm.factionName }); s2.addUnit(lord, 1, lord.squadOptions[0], [], [], { customName: 'Named' }); s2.addUnit(cult, 1, cult.squadOptions[0]); s2.entries[1].attachedToEntryId = s2.entries[0].entryId; shapes.push(s2);
  const s3 = new Army({ name: 'S3', factionName: csm.factionName }); s3.addUnit(cult, 1, cult.squadOptions[0]); s3.setLoadout(0, [{ id: 'x', name: 'X', count: 1 }]); shapes.push(s3);
  for (const s of shapes) {
    const n = await NS.exportArmyToString(s); const o = await OS.exportArmyToString(s);
    ok(n === o, 'YAAB1 byte-identical for ' + s.name);
    // old code decodes identically with old and new decoder
    const dn = await NS.importArmyFromString(o, { factions: fl }); const dO = await OS.importArmyFromString(o, { factions: fl });
    const strip = (x) => JSON.stringify(x.army.toJSON(), (k, v) => (k === 'id' || k === 'createdAt' || k === 'updatedAt' || (k === 'entryId' && !s.entries.some(z => z.attachedToEntryId))) ? undefined : (k === 'unitData' ? v.id : v));
    ok(strip(dn) === strip(dO), 'old code decodes identically (' + s.name + ')');
    // re-encode of the decoded army = the original code
    ok(await NS.exportArmyToString(dn.army) === o, 're-encode of decoded old code is byte-identical (' + s.name + ')');
  }
  // 2. new fields round-trip
  const s4 = new Army({ name: 'S4', factionName: csm.factionName, detachmentNames: ['Pactbound Zealots'] });
  s4.addUnit(cult, 1, cult.squadOptions[0]); s4.addUnit(lord, 1, lord.squadOptions[0]); s4.setAllegiance(1, 'Tzeentch'); s4.setWarlord(s4.entries[1].entryId);
  const c4 = await NS.exportArmyToString(s4); const d4 = (await NS.importArmyFromString(c4, { factions: fl })).army;
  ok(d4.entries[1].allegiance === 'Tzeentch' && !d4.entries[0].allegiance && d4.warlordEntryId === d4.entries[1].entryId, 'YAAB1 carries allegiance (9th slot) and warlord (w)');
  ok(has(d4.entries[1], d4, 'Tzeentch'), 'decoded allegiance applies');
  const o4 = (await OS.importArmyFromString(c4, { factions: fl })).army;
  ok(o4.entries.length === 2 && o4.entries[1].unitId === lord.id, 'old decoder reads a new code (ignores slot 9 / w)');
  const s5 = new Army({ name: 'S5', factionName: csm.factionName }); s5.addUnit(lord, 1, lord.squadOptions[0]); s5.setWarlord(s5.entries[0].entryId);
  const c5 = await NS.exportArmyToString(s5); const d5 = (await NS.importArmyFromString(c5, { factions: fl })).army;
  ok(d5.warlordEntryId === d5.entries[0].entryId, 'warlord alone round-trips (no 5th slot forced)');
  console.log(`harness: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
