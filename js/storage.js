/**
 * storage.js - Faction data persistence and army export/import
 */

window.Storage = (() => {
  const FACTIONS_KEY = 'yaab_factions';

  function saveFactionData(factions) {
    try {
      localStorage.setItem(FACTIONS_KEY, JSON.stringify(factions));
    } catch (e) {
      console.error('Failed to save faction data:', e);
      alert('Storage quota exceeded. Try removing some faction data.');
    }
  }

  function loadFactionData() {
    try {
      const raw = localStorage.getItem(FACTIONS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function addFaction(factionData) {
    const factions = loadFactionData();
    const idx = factions.findIndex(f => f.factionName === factionData.factionName);
    if (idx >= 0) {
      factions[idx] = factionData;
    } else {
      factions.push(factionData);
    }
    saveFactionData(factions);
    return factions;
  }

  function removeFaction(factionName) {
    const factions = loadFactionData().filter(f => f.factionName !== factionName);
    saveFactionData(factions);
    return factions;
  }

  // ── Compact string export/import ──────────────────────────────────────
  // Format: `YAAB1:<base64url(deflate-raw(JSON))>`
  // The JSON is a compact v2 object that stores only selections:
  //   { v:2, n:name, f:factionName, c:chapter?, p:pointsLimit, d:detachment?,
  //     e:[[unitId, count, selectedPts?, [[enhName, enhPts], ...]?], ...],
  //     w:warlordIndex? }
  // The optional later tuple slots (attachments, wargear, custom name,
  // loadout, allegiance) and `fd` / `w` are written only when the army uses
  // them, so an army without them encodes byte-identically to older codes.
  // Unit data is rehydrated from the live faction catalogue at import time.
  // Raw JSON ({...) and pre-v2 YAAB1: codes (full serialized Army) are still
  // accepted by importArmyFromString for backward compatibility.
  const EXPORT_PREFIX = 'YAAB1:';

  function _bytesToBase64Url(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function _base64UrlToBytes(str) {
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const binary = atob(s);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function _deflate(str) {
    const stream = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function _inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }

  function _toCompact(army, { factionName, chapter, detachmentName, detachmentNames } = {}) {
    const data = {
      v: 2,
      n: army.name,
      p: army.pointsLimit,
    };
    if (factionName)    data.f = factionName;
    if (chapter)        data.c = chapter;
    // `d` holds the detachment selection. Multi-select: an array of names. To
    // keep single-detachment codes byte-identical to the pre-multi format (and
    // readable by older clients), a lone detachment is still stored as a string.
    const dNames = (Array.isArray(detachmentNames) && detachmentNames.length)
      ? detachmentNames
      : (Array.isArray(army.detachmentNames) && army.detachmentNames.length)
        ? army.detachmentNames
        : (detachmentName ? [detachmentName] : []);
    if (dNames.length === 1)      data.d = dNames[0];
    else if (dNames.length > 1)   data.d = dNames.slice();
    // `fd`: the declared Force Disposition id. Omitted when unset so codes for
    // armies without one stay byte-identical; old clients ignore the key.
    if (army.disposition)         data.fd = army.disposition;
    // Detect whether ANY entry carries an attachment. Armies without
    // attachments encode identically to pre-feature v2 — no 5th tuple
    // slot, no bloat. Armies with attachments emit `[entryId, parentId
    // |0]` as the 5th slot on every entry so the decoder can resolve
    // parent pointers from imported tuples.
    const hasAttachments = (army.entries || []).some(e => e && e.attachedToEntryId);
    // 6th slot: wargear-picker selections as [optionId, choiceIdx, count(, pts)]
    // triples. Only armies that actually carry wargear emit the slot (with
    // placeholders on the earlier slots), so pre-feature codes stay
    // byte-identical. Labels/items are re-derived from the unit's
    // wargearProfile on import.
    const hasWargear = (army.entries || []).some(e => e && e.wargear && e.wargear.length);
    // 7th slot: the user's custom name for this entry ("Brother-Captain
    // Gaius"). Same army-wide-flag pattern as attachments/wargear, so armies
    // without custom names encode byte-identically to pre-feature v2 codes.
    // Note this also forces the 5th slot ([entryId, parentId]) on, since a
    // named entry needs a stable identity across an export/import round-trip.
    // Old clients destructure only 6 slots and silently ignore the name.
    const hasCustomNames = (army.entries || []).some(e => e && e.customName);
    // 8th slot: the wargear INVENTORY (entry.loadout, docs/WARGEAR-RULES.md
    // §5) as [id, count(, name)] — the name only when it is not just the
    // kebab of the id. `null` = no loadout stored (= the defaults); `[]` is
    // a real, empty inventory. Same army-wide flag pattern, so armies with no
    // loadouts encode exactly as before; old clients destructure seven slots
    // and ignore it.
    const kebab = s => String(s || '').toLowerCase().replace(/[‘’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const hasLoadout = (army.entries || []).some(e => e && Array.isArray(e.loadout));
    // 9th slot: the entry's chosen allegiance option name (a Mark of Chaos,
    // docs/CONDITIONAL-KEYWORDS.md), `null` when none. Same army-wide flag
    // pattern: only an army with at least one pick writes it (and so every
    // earlier slot); old clients destructure eight slots and ignore it.
    const hasAllegiance = (army.entries || []).some(e => e && typeof e.allegiance === 'string' && e.allegiance);
    // `w`: the warlord as an INDEX into `e` (not an entryId, so it does not
    // force the 5th slot on). Omitted when the army has no warlord.
    const wIdx = army.warlordEntryId ? (army.entries || []).findIndex(e => e && e.entryId === army.warlordEntryId) : -1;
    if (wIdx >= 0) data.w = wIdx;
    data.e = (army.entries || []).map(entry => {
      const tuple = [entry.unitId, entry.count];
      const enhs = (entry.enhancements || []).map(e => [e.name, e.pts || 0]);
      const hasEnh = enhs.length > 0;
      const hasPts = entry.selectedPts != null;
      const wgs = (entry.wargear || []).filter(w => w && w.optionId && w.count > 0)
        .map(w => w.pts ? [w.optionId, w.choice, w.count, w.pts] : [w.optionId, w.choice, w.count]);
      const hasWg = wgs.length > 0;
      // Slots are positional; if attachments are present we have to
      // emit selectedPts + enhPairs as placeholders even when empty so
      // the 5th slot lands at index 4. Same domino when the wargear slot
      // (index 5) is in play.
      const later = hasLoadout || hasAllegiance;   // a slot after the name forces every earlier one
      if (hasAttachments || hasWargear || hasCustomNames || later || hasPts || hasEnh) tuple.push(hasPts ? entry.selectedPts : null);
      if (hasAttachments || hasWargear || hasCustomNames || later || hasEnh)           tuple.push(hasEnh ? enhs : null);
      if (hasAttachments || hasWargear || hasCustomNames || later) {
        tuple.push([entry.entryId || null, entry.attachedToEntryId || 0]);
      }
      if (hasWargear || hasCustomNames || later) tuple.push(hasWg ? wgs : null);
      if (hasCustomNames || later)               tuple.push(entry.customName || null);
      if (later) {
        tuple.push(Array.isArray(entry.loadout)
          ? entry.loadout.filter(x => x && x.count > 0)
              // [id, count, name|null, model] — model (§6) only on multi-type units.
              .map(x => (x.model ? [x.id, x.count, kebab(x.name) === x.id ? null : x.name, x.model]
                : (kebab(x.name) === x.id ? [x.id, x.count] : [x.id, x.count, x.name])))
          : null);
      }
      if (hasAllegiance) tuple.push((typeof entry.allegiance === 'string' && entry.allegiance) ? entry.allegiance : null);
      return tuple;
    });
    return data;
  }

  function _findUnit(factions, preferredNames, unitId) {
    // Prefer a declared faction (chapter, then parent); fall back to any
    // loaded faction (mirrors findUnit's linked-catalogue policy in app.js).
    for (const name of preferredNames) {
      if (!name) continue;
      const f = factions.find(f => f.factionName === name);
      if (!f) continue;
      const u = (f.units || []).find(u => u.id === unitId);
      if (u) return u;
    }
    for (const f of factions) {
      const u = (f.units || []).find(u => u.id === unitId);
      if (u) return u;
    }
    // A share code minted before the 40kdc cutover carries BattleScribe GUIDs
    // (#101). Same map entry-rehydrate.js uses for saved armies.
    const A = window.App;
    const slug = (A && typeof A.migrateUnitId === 'function') ? A.migrateUnitId(unitId) : null;
    if (slug && slug !== unitId) return _findUnit(factions, preferredNames, slug);
    return null;
  }

  function _fromCompact(data, { factions = [] } = {}) {
    const chapter     = data.c || '';
    // Every Space Marine chapter is now a top-level faction, and nothing reads
    // a separate chapter any more (applyImportedSelections ignores it). A code
    // from the sub-dropdown era carries `f` = Space Marines + `c` = the chapter;
    // taken as-is it opened as plain Space Marines in every mode, so a Blood
    // Angels list got the generic army rules (#119). Promote a loaded chapter.
    const factionName = (chapter && factions.some(f => f.factionName === chapter)) ? chapter : (data.f || '');
    const lookupOrder = [chapter, factionName];
    const displayFaction = chapter || factionName || '(unknown)';
    // Rebuild wargear-picker selections from compact [optionId, choiceIdx,
    // count(, pts)] triples against the unit's wargearProfile (labels/items
    // aren't encoded). Options that no longer exist upstream decode to a
    // bare selection with the optionId as label, so nothing is silently lost.
    const wargearFromTriples = (triples, unitData) => {
      if (!Array.isArray(triples)) return [];
      // Rule ids (current datasets) and 40kdc option ids (older codes) both
      // resolve through the picker's rulesOf(); a code whose option ids the
      // current dataset no longer has decodes to a bare row, which the
      // saved-entry migration (entry-rehydrate.js) then handles like any
      // other old row.
      const prof = unitData && unitData.wargearProfile;
      const W = window.App && window.App.WargearPicker;
      const opts = prof ? ((W && typeof W.rulesOf === 'function') ? W.rulesOf(prof) : (prof.options || [])) : [];
      return triples.map(t => {
        if (!Array.isArray(t)) return null;
        const [optionId, choice = null, count = 0, pts = 0] = t;
        if (!optionId || !count) return null;
        const opt = opts.find(o => o && o.id === optionId) || null;
        const grp = (opt && opt.choices && opt.choices[(choice == null ? 0 : choice)]) || null;
        const items = grp ? grp.map(x => x.name) : [];
        return {
          optionId,
          choice: choice == null ? null : choice,
          count,
          label: items.join(' + ') || String(optionId),
          items,
          pts: pts || (opt && opt.cost) || 0,
        };
      }).filter(Boolean);
    };
    // [id, count(, name)] pairs → entry.loadout; the name falls back to the
    // unit's default / rule item with that id, else the id itself.
    const loadoutFromPairs = (pairs, unitData) => {
      if (!Array.isArray(pairs)) return undefined;
      const prof = unitData && unitData.wargearProfile;
      const known = new Map();
      if (prof) {
        Object.values(prof.defaultsBySize || {}).forEach(list => (list || []).forEach(d => { if (d && d.id) known.set(d.id, d.name); }));
        (prof.rules || prof.options || []).forEach(r => (r && r.choices || []).forEach(g => (g || []).forEach(x => {
          if (x && x.id && !known.has(x.id)) known.set(x.id, x.name);
        })));
      }
      const list = pairs.filter(p => Array.isArray(p) && typeof p[0] === 'string' && p[0])
        .map(p => {
          const r = { id: p[0], count: p[1], name: (typeof p[2] === 'string' && p[2]) ? p[2] : (known.get(p[0]) || p[0]) };
          if (typeof p[3] === 'string' && p[3]) r.model = p[3];
          return r;
        });
      return Army.cleanLoadout(list) || [];
    };
    const entries = (data.e || []).map(tuple => {
      const [unitId, count = 1, selectedPts = null, enhPairs = null, attachPair = null, wgTriples = null, customName = null, loadoutPairs = null, allegiance = null] = tuple;
      const unitData = _findUnit(factions, lookupOrder, unitId);
      if (!unitData) {
        throw new Error(`Unit "${unitId}" from "${displayFaction}" is not loaded yet. Wait for background loading to finish, then try again.`);
      }
      const resolvedPts = (selectedPts == null) ? (unitData.points || 0) : selectedPts;
      let squadLabel = null;
      const squadOpt = (unitData.squadOptions || []).find(o => o.pts === resolvedPts);
      if (squadOpt && squadOpt.models) squadLabel = `${squadOpt.models} models`;
      const enhancements = Array.isArray(enhPairs)
        ? enhPairs.map(p => Array.isArray(p)
            ? { name: p[0], pts: p[1] || 0, description: '' }
            : { name: String(p), pts: 0, description: '' })
        : [];
      // attachPair is `[entryId, parentEntryId|0]` when present.
      let entryId = undefined, attachedToEntryId = null;
      if (Array.isArray(attachPair)) {
        if (typeof attachPair[0] === 'string' && attachPair[0]) entryId = attachPair[0];
        if (typeof attachPair[1] === 'string' && attachPair[1]) attachedToEntryId = attachPair[1];
      }
      return {
        unitId,
        unitName: unitData.name,
        unitData,
        count,
        selectedPts: resolvedPts,
        squadLabel,
        enhancements,
        wargear: wargearFromTriples(wgTriples, unitData),
        loadout: loadoutFromPairs(loadoutPairs, unitData),
        // This path builds `new Army({entries})` directly and bypasses
        // Army.fromJSON's whitelist, so clamp the untrusted name here too.
        customName: (typeof customName === 'string' && customName.trim())
          ? customName.trim().slice(0, 60)
          : undefined,
        allegiance: (typeof allegiance === 'string' && allegiance.trim())
          ? allegiance.trim().slice(0, 60)
          : undefined,
        entryId,
        attachedToEntryId,
      };
    });
    const detachmentNames = Array.isArray(data.d) ? data.d.filter(n => typeof n === 'string' && n)
      : (data.d ? [data.d] : []);
    const army = new Army({
      name: data.n || 'Imported Army',
      factionName,
      detachmentNames,
      disposition: (typeof data.fd === 'string' && data.fd) ? data.fd.slice(0, 60) : null,
      pointsLimit: data.p || 2000,
      entries,
    });
    // `w` is an index into `e`; the constructor has minted any missing entryId.
    if (Number.isInteger(data.w) && army.entries[data.w]) army.warlordEntryId = army.entries[data.w].entryId;
    return { army, chapter: data.c || null, detachment: detachmentNames };
  }

  async function exportArmyToString(army, opts = {}) {
    const json = JSON.stringify(_toCompact(army, opts));
    const bytes = await _deflate(json);
    return EXPORT_PREFIX + _bytesToBase64Url(bytes);
  }

  // A full serialized Army (legacy JSON paste, pre-v2 YAAB1 code) carries
  // the SOURCE army's id and timestamps. Kept as-is, importing one silently
  // replaced any local army with that id, a signed-in sync then reverted the
  // import (its old updatedAt loses last-write-wins), and an id owned by
  // another account answered 403 and blocked the sync queue. An import is a
  // new army: drop the id (the Army constructor mints one) and stamp now.
  // v2 codes never carried an id, so they need nothing.
  function _asNewArmy(data) {
    const copy = Object.assign({}, data);
    const now = new Date().toISOString();
    delete copy.id;
    copy.createdAt = now;
    copy.updatedAt = now;
    return copy;
  }

  async function importArmyFromString(input, opts = {}) {
    const raw = (input || '').trim();
    if (!raw) throw new Error('Empty input');

    // Legacy raw-JSON paste (old .json file exports).
    if (raw.startsWith('{')) {
      const data = JSON.parse(raw);
      if (!data.name || !Array.isArray(data.entries)) {
        throw new Error('Invalid army data');
      }
      const a = Army.fromJSON(_asNewArmy(data));
      return { army: a, chapter: a.chapter || null, detachment: a.detachmentNames || [] };
    }

    if (!raw.startsWith(EXPORT_PREFIX)) {
      throw new Error('Not a valid army code');
    }
    const payload = raw.slice(EXPORT_PREFIX.length).replace(/\s+/g, '');
    const bytes = _base64UrlToBytes(payload);
    const json = await _inflate(bytes);
    const data = JSON.parse(json);

    if (data && data.v === 2) {
      return _fromCompact(data, opts);
    }

    // Pre-v2 YAAB1 codes contained the full serialized Army.
    if (data && data.name && Array.isArray(data.entries)) {
      const a = Army.fromJSON(_asNewArmy(data));
      return { army: a, chapter: a.chapter || null, detachment: a.detachmentNames || [] };
    }
    throw new Error('Unknown army code format');
  }

  function exportArmyToText(army, { detachmentName, detachmentNames, dispositionName } = {}) {
    const lines = [];
    lines.push(`=== ${army.name} ===`);
    if (army.factionName) lines.push(`Faction: ${army.factionName}`);
    const dNames = (Array.isArray(detachmentNames) && detachmentNames.length)
      ? detachmentNames
      : (Array.isArray(army.detachmentNames) && army.detachmentNames.length)
        ? army.detachmentNames
        : (detachmentName ? [detachmentName] : []);
    if (dNames.length === 1)    lines.push(`Detachment: ${dNames[0]}`);
    else if (dNames.length > 1) lines.push(`Detachments: ${dNames.join(', ')}`);
    if (dispositionName)        lines.push(`Force Disposition: ${dispositionName}`);
    lines.push(`Points Limit: ${army.pointsLimit}`);
    lines.push('');

    const entries = Array.isArray(army.entries) ? army.entries : [];

    // Group attached children under their parent, mirroring the army-list
    // renderer (which nests entries by `attachedToEntryId` → parent `entryId`).
    // A leader attached to a unit is emitted indented one level under it, so
    // e.g. a Royal Warden reads as belonging to its Immortals squad.
    const validIds = new Set(entries.map(e => e && e.entryId).filter(Boolean));
    const childrenByParent = new Map(); // parentEntryId → entry[]
    entries.forEach(e => {
      if (!e || !e.attachedToEntryId || !validIds.has(e.attachedToEntryId)) return;
      const arr = childrenByParent.get(e.attachedToEntryId) || [];
      arr.push(e);
      childrenByParent.set(e.attachedToEntryId, arr);
    });

    const seen = new Set(); // cycle guard for malformed attachment chains
    function emit(entry, depth) {
      if (!entry) return;
      if (entry.entryId && seen.has(entry.entryId)) return;
      if (entry.entryId) seen.add(entry.entryId);
      const indent = '  '.repeat(depth);
      const pts    = entry.selectedPts !== undefined ? entry.selectedPts : (entry.unitData.points || 0);
      const enhPts = (entry.enhancements || []).reduce((s, e) => s + (e.pts || 0), 0);
      const total  = pts * entry.count + enhPts;
      const squad  = entry.squadLabel ? ` (${entry.squadLabel})` : '';
      // A custom name is emitted as a quoted nickname BEFORE the datasheet
      // name, never instead of it. The datasheet name has to survive so a
      // tournament organiser can identify the unit, and so any importer
      // reading this list back can still resolve it.
      const nameOut = entry.customName
        ? `"${entry.customName}" ${entry.unitName}`
        : entry.unitName;
      lines.push(`${indent}${entry.count}x ${nameOut}${squad} [${total} pts]`);
      (entry.enhancements || []).forEach(enh => {
        lines.push(`${indent}  + ${enh.name} [${enh.pts} pts]`);
      });
      (childrenByParent.get(entry.entryId) || []).forEach(child => emit(child, depth + 1));
    }

    entries.forEach(entry => {
      if (!entry) return;
      // Children are emitted under their parent above. An entry whose parent
      // is missing (e.g. the leader was deleted) falls through to root level
      // so it's never silently dropped from the export.
      if (entry.attachedToEntryId && validIds.has(entry.attachedToEntryId)) return;
      emit(entry, 0);
    });

    lines.push('');
    lines.push(`Total: ${army.getTotalPoints()} / ${army.pointsLimit} pts`);
    return lines.join('\n');
  }

  function exportArmyToCSV(army) {
    // The extra "Datasheet" column only appears when at least one entry is
    // named, so CSVs of ordinary armies stay byte-identical to before.
    const anyCustom = (army.entries || []).some(e => e && e.customName);
    const rows = [anyCustom
      ? ['Unit Name', 'Datasheet', 'Models', 'Points Each', 'Quantity', 'Total Points']
      : ['Unit Name', 'Models', 'Points Each', 'Quantity', 'Total Points']];
    army.entries.forEach(entry => {
      const pts = entry.selectedPts !== undefined ? entry.selectedPts : (entry.unitData.points || 0);
      const models = entry.squadLabel
        ? entry.squadLabel.replace(/[^\d]/g, '') || ''
        : (entry.unitData.squadOptions && entry.unitData.squadOptions[0] && entry.unitData.squadOptions[0].models != null
            ? entry.unitData.squadOptions[0].models
            : '');
      rows.push(anyCustom
        ? [entry.customName || entry.unitName, entry.unitName, models, pts, entry.count, pts * entry.count]
        : [entry.unitName, models, pts, entry.count, pts * entry.count]);
    });
    rows.push(anyCustom
      ? ['', '', '', '', 'Total', army.getTotalPoints()]
      : ['', '', '', 'Total', army.getTotalPoints()]);

    return rows.map(row =>
      row.map(cell => {
        const s = String(cell == null ? '' : cell);
        return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(',')
    ).join('\r\n');
  }

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return {
    saveFactionData,
    loadFactionData,
    addFaction,
    removeFaction,
    exportArmyToString,
    importArmyFromString,
    exportArmyToText,
    exportArmyToCSV,
    downloadFile
  };
})();
