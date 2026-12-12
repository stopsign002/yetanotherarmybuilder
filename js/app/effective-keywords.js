// app/effective-keywords.js — the ONE way to get an army entry's keywords: printed + chapter + choice-dependent grants (docs/CONDITIONAL-KEYWORDS.md).
//
// GW grants some keywords only under a condition (the dataset's
// `unit.chapterKeywords` and `unit.conditionalKeywords`, DATASET.md §1):
//   - in one chapter's army (DEATHWING on a Captain in Terminator Armour in a
//     Dark Angels army): `chapterKeywords[<faction keyword>]`;
//   - while the army has a detachment selected (Battleline in Spearhead-at-Arms,
//     Shadow Legion, Deathwatch Non-Character, …);
//   - for the allegiance the entry picked (a Mark of Chaos, a Daemonic
//     Allegiance, a detachment's CHARACTER pick): `entry.allegiance`;
//   - when the army's warlord is a given datasheet (`army.warlordEntryId`).
//
// App.effectiveKeywords(entry, army) returns a NEW array every call (callers may
// mutate it) and never touches `entry.unitData`, which is the shared dataset
// object. The result is cached per entry, keyed on everything it depends on.
// Every entry-level keyword reader goes through it: validation.js, kotc.js,
// detail.js (chips + enhancement eligibility), cards-mode.js, tts-export.js and
// the roster's keyword chips (roster.js, via a pseudo-entry `{ unitData }`).
(function () {
  const App = window.App = window.App || {};

  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  const kwStr = (k) => (typeof k === 'string' ? k : (k && (k.name || k.keyword)) || '');
  const factionShort = (name) => {
    const s = String(name || '');
    return s.includes(' - ') ? s.split(' - ').pop().trim() : s.trim();
  };

  // The army's selected detachment names. The army is canonical; with no army
  // (a bare roster render before one exists) the picker's state is.
  function detachmentNames(army) {
    if (army && Array.isArray(army.detachmentNames)) return army.detachmentNames.filter(Boolean);
    const s = App.state || {};
    return (s.selectedDetachments || []).map((d) => d && d.name).filter(Boolean);
  }

  // Faction keywords the army plays as, for `chapterKeywords`. The current
  // army also counts the roster's chapter / faction filter (what detail.js read
  // before this module existed).
  function factionKeys(army) {
    const out = [];
    const add = (f) => { if (f && f !== 'all') { const k = factionShort(f); if (k && !out.includes(k)) out.push(k); } };
    if (army) add(army.factionName);
    const s = App.state || {};
    if (!army || army === s.currentArmy) { add(s.selectedChapter); add(s.factionFilter); }
    return out;
  }

  function warlordEntry(army) {
    const id = army && army.warlordEntryId;
    if (!id) return null;
    return (army.entries || []).find((e) => e && e.entryId === id) || null;
  }
  function warlordDatasheet(army) {
    const e = warlordEntry(army);
    return e ? (e.unitName || (e.unitData && e.unitData.name) || null) : null;
  }

  function groupActive(al, dets) {
    return !!al && (!al.detachment || dets.some((d) => norm(d) === norm(al.detachment)));
  }

  // The entry's allegiance state: { al (the unit's group), active, option
  // (the picked option's name, or null) }, or null when the unit has no group.
  // A pick whose group is inactive (its detachment is not selected) is kept on
  // the entry but not applied. A stored name that is not an option is ignored.
  App.entryAllegiance = function (entry, army) {
    const unit = entry && entry.unitData;
    const al = unit && unit.allegiance;
    if (!al || !Array.isArray(al.options) || !al.options.length) return null;
    const dets = detachmentNames(army || (App.state && App.state.currentArmy));
    const picked = entry.allegiance ? al.options.find((o) => o && norm(o.name) === norm(entry.allegiance)) : null;
    return { al, active: groupActive(al, dets), option: picked ? picked.name : null };
  };

  const cache = new WeakMap();

  function compute(unit, entry, army) {
    const out = []; const seen = new Set();
    const push = (k) => { const s = kwStr(k); const n = norm(s); if (s && !seen.has(n)) { seen.add(n); out.push(s); } };
    (unit.keywords || []).forEach(push);
    const ck = unit.chapterKeywords || {};
    factionKeys(army).forEach((f) => (ck[f] || []).forEach(push));
    const rows = Array.isArray(unit.conditionalKeywords) ? unit.conditionalKeywords : [];
    if (rows.length) {
      const dets = detachmentNames(army).map(norm);
      const st = entry ? App.entryAllegiance(entry, army) : null;
      const alleg = st && st.active && st.option ? norm(st.option) : null;
      const wl = norm(warlordDatasheet(army));
      rows.forEach((r) => {
        if (!r || !r.keyword) return;
        if (r.detachment && !dets.includes(norm(r.detachment))) return;
        if (r.allegiance && norm(r.allegiance) !== alleg) return;
        if (r.warlord && norm(r.warlord) !== wl) return;
        push(r.keyword);
      });
    }
    return out;
  }

  // entryOrUnit: an army entry ({ unitData, allegiance, … }) or a bare unit
  // (roster cards, a datasheet with no entry open). army defaults to the
  // current army.
  App.effectiveKeywords = function (entryOrUnit, army) {
    if (!entryOrUnit || typeof entryOrUnit !== 'object') return [];
    const isEntry = 'unitData' in entryOrUnit;
    const unit = isEntry ? entryOrUnit.unitData : entryOrUnit;
    if (!unit || typeof unit !== 'object') return [];
    if (army === undefined) army = (App.state && App.state.currentArmy) || null;
    const sig = [
      isEntry ? (entryOrUnit.allegiance || '') : '',
      detachmentNames(army).join('\u0001'),
      factionKeys(army).join('\u0001'),
      warlordDatasheet(army) || '',
    ].join('\u0002');
    const hit = cache.get(entryOrUnit);
    if (hit && hit.unit === unit && hit.army === army && hit.sig === sig) return hit.kws.slice();
    const kws = compute(unit, isEntry ? entryOrUnit : null, army);
    cache.set(entryOrUnit, { unit, army, sig, kws });
    return kws.slice();
  };

  App.hasEffectiveKeyword = function (entryOrUnit, keyword, army) {
    const n = norm(keyword);
    return App.effectiveKeywords(entryOrUnit, army).some((k) => norm(k) === n);
  };

  App.isWarlord = function (entry, army) {
    army = army || (App.state && App.state.currentArmy);
    return !!(entry && army && army.warlordEntryId && entry.entryId === army.warlordEntryId);
  };

  // Advisory warnings (validation.js shows them in the composition banner):
  // an entry whose unit has an active mandatory group and no pick ("Choose a
  // Mark of Chaos for …"; never defaulted, owner 2026-12-12), and a group's
  // roster limits (GW's min/max on how many units take an option of it,
  // counted in copies).
  App.allegianceWarnings = function (army) {
    const out = [];
    const entries = (army && army.entries) || [];
    const groups = new Map();
    entries.forEach((e) => {
      const st = App.entryAllegiance(e, army);
      if (!st || !st.active) return;
      const who = e.customName || e.unitName || (e.unitData && e.unitData.name) || 'A unit';
      if (st.al.mandatory && !st.option) out.push('Choose a ' + st.al.group + ' for "' + who + '".');
      const key = st.al.group + '\u0001' + (st.al.detachment || '');
      const g = groups.get(key) || { al: st.al, n: 0 };
      if (st.option) g.n += Number.isFinite(e.count) ? e.count : 1;
      groups.set(key, g);
    });
    groups.forEach(({ al, n }) => {
      const where = al.detachment ? ' (' + al.detachment + ')' : '';
      if (al.min != null && al.max != null && al.min === al.max && n !== al.min) {
        out.push(al.group + where + ': exactly ' + al.min + ' units must take it (' + n + ' do).');
        return;
      }
      if (al.min != null && n < al.min) out.push(al.group + where + ': at least ' + al.min + ' units must take it (' + n + ' do).');
      if (al.max != null && n > al.max) out.push(al.group + where + ': at most ' + al.max + ' units may take it (' + n + ' do).');
    });
    return out;
  };
})();
