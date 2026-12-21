// ui/detail.js — right-panel unit detail, rule detail, and Led-By index cache.
(function () {
  const UI = window.UI = window.UI || {};

  // "Led By" lookup is delegated to `App.Attachments.candidateLeadersFor`
  // (js/app/attachments.js). That module owns the reverse-index — both
  // GDC-structured `gdcLeadBy` reads AND the prose-scan fallback — so
  // the detail panel and drag-to-attach share a single source of truth.
  function getLedByFor(unit) {
    if (!unit || !window.App || !App.Attachments) return [];
    return App.Attachments.candidateLeadersFor(unit);
  }

  // Lazy global map of weapon keyword → rule text, harvested from every
  // BSData-parsed weapon's _keywordDefs across all loaded factions. Used to
  // attach tooltips to GDC-rendered weapon rows (GDC ships keyword names but
  // not their rule text). Rebuilt when factionsVersion advances.
  let _weaponKwGlossary = null;
  let _weaponKwGlossaryVersion = -1;

  function buildWeaponKwGlossary() {
    const map = new Map();
    const factions = (window.App && App.state && App.state.factions) || [];
    factions.forEach(f => {
      (f.units || []).forEach(u => {
        (u.weapons || []).forEach(w => {
          const defs = w && w._keywordDefs;
          if (!defs) return;
          for (const k in defs) {
            if (!Object.prototype.hasOwnProperty.call(defs, k)) continue;
            // Normalize hyphens→spaces so a source that writes "Twin-linked"
            // matches one that writes "Twin Linked".
            const lk = k.trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
            if (!lk || map.has(lk)) continue;
            const v = defs[k];
            if (typeof v === 'string' && v) map.set(lk, v);
          }
        });
      });
    });
    return map;
  }

  function ensureWeaponKwGlossary() {
    const state = window.App && App.state;
    const v = (state && state.factionsVersion) || 0;
    if (_weaponKwGlossary === null || _weaponKwGlossaryVersion !== v) {
      _weaponKwGlossary = buildWeaponKwGlossary();
      _weaponKwGlossaryVersion = v;
    }
    return _weaponKwGlossary;
  }

  // Resolve a (potentially parameterized) keyword to its rule text. Mirrors
  // parser/weapons.js findWeaponKeywordDesc: try exact, then strip a trailing
  // " N" or " N+" (so "Sustained Hits 1" → "Sustained Hits", "Anti-Infantry 4+"
  // → "Anti-Infantry"), then look for a glossary key that ends with "-" the
  // keyword starts with (e.g. "anti-" matching "anti-infantry").
  function lookupWeaponKwDef(rawKeyword) {
    const map = ensureWeaponKwGlossary();
    if (!map || map.size === 0) return undefined;
    const lower = String(rawKeyword || '').trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
    if (!lower) return undefined;
    let d = map.get(lower);
    if (d !== undefined) return d;
    const stripped = lower.replace(/\s+\d+\+?$/, '').trim();
    if (stripped !== lower) {
      d = map.get(stripped);
      if (d !== undefined) return d;
    }
    for (const [name, desc] of map) {
      if (name.endsWith('-') && lower.startsWith(name)) return desc;
    }
    return undefined;
  }

  // Convert GDC's pre-bucketed weapon shape (meleeWeapons[]/rangedWeapons[],
  // each with profiles[]) into the flat row shape the existing weapon-table
  // renderer consumes (one row per profile, fields named Range/A/BS|WS/S/AP/D/
  // Keywords) that UI.ds.weaponRows consumes. GDC pre-disambiguates same-name dual-profile weapons (e.g.
  // "Plasmic lance – Melee" / "Plasmic lance – Ranged") and structurally
  // separates ranged vs melee, so this avoids the BSData heuristic-bucketing
  // that loses one of two same-named profiles on units like the Plasmancer.
  function gdcProfilesToRows(weapons, type) {
    if (!Array.isArray(weapons)) return [];
    const out = [];
    weapons.forEach(w => {
      if (!w || w.active === false || !Array.isArray(w.profiles)) return;
      w.profiles.forEach(p => {
        if (!p || p.active === false) return;
        const row = {
          name: p.name || w.name || '',
          Range: p.range != null && p.range !== '' ? p.range : (type === 'melee' ? 'Melee' : '—'),
          A: p.attacks,
          S: p.strength,
          AP: p.ap,
          D: p.damage,
        };
        // GDC merges BS/WS into a single `skill` field; route to the correct
        // column based on the bucket the weapon came from.
        if (type === 'ranged') row.BS = p.skill;
        else                   row.WS = p.skill;
        if (Array.isArray(p.keywords) && p.keywords.length > 0) {
          row.Keywords = p.keywords.join(', ');
          // Attach per-keyword rule text from the BSData-harvested glossary so
          // the tooltip path (UI.ds.weaponRows reads w._keywordDefs) lights up
          // for GDC-rendered rows too.
          const defs = {};
          p.keywords.forEach(k => {
            const def = lookupWeaponKwDef(k);
            if (def) defs[k] = def;
          });
          if (Object.keys(defs).length > 0) row._keywordDefs = defs;
        }
        out.push(row);
      });
    });
    return out;
  }

  // ── Shared data shaping (UI.ds) ──────────────────────────────────────────
  // Pure helpers both datasheet renderers (this file and cards-mode.js) use;
  // the markup around them differs and stays local to each. They live here
  // because unitWeapons needs the weapon-keyword glossary above.
  const ds = UI.ds = UI.ds || {};

  // { ranged, melee } flat weapon rows. Prefers GDC weapons — pre-bucketed,
  // multi-profile weapons explicitly modelled, same-name dual-mode weapons
  // (Plasmancer's Plasmic lance) pre-disambiguated — and falls back to the
  // _typeName/Range heuristic for units with no GDC rows. Legends rows built
  // from 40kdc carry EMPTY gdc arrays beside a full `weapons` list, so an empty
  // pair counts as "no GDC rows", not as "no weapons".
  ds.unitWeapons = function (unit) {
    const gdcR = Array.isArray(unit.gdcRangedWeapons) ? unit.gdcRangedWeapons : [];
    const gdcM = Array.isArray(unit.gdcMeleeWeapons) ? unit.gdcMeleeWeapons : [];
    if (gdcR.length > 0 || gdcM.length > 0) {
      return {
        ranged: gdcProfilesToRows(gdcR, 'ranged'),
        melee:  gdcProfilesToRows(gdcM, 'melee'),
      };
    }
    const weapons = unit.weapons || [];
    return {
      ranged: weapons.filter(w => {
        const tn = (w._typeName || '').toLowerCase();
        return tn.includes('ranged') || (!tn.includes('melee') && w.Range !== 'Melee');
      }),
      melee: weapons.filter(w => {
        const tn = (w._typeName || '').toLowerCase();
        return tn.includes('melee') || w.Range === 'Melee';
      }),
    };
  };

  // GDC encodes "X can be replaced with one of the following: ◦ A ◦ B …" by
  // separating the heading from each option with a ◦.
  ds.wargearLine = function (line) {
    const parts = String(line).split(/\s*◦\s*/);
    return {
      head: (parts[0] || '').replace(/:\s*$/, '').trim(),
      subs: parts.slice(1).map(x => x.trim()).filter(Boolean),
    };
  };

  // "5 models" / "5–10 models" from squadOptions' model counts; null when none.
  ds.compositionLabel = function (squadOptions) {
    const n = [...new Set((Array.isArray(squadOptions) ? squadOptions : [])
      .map(o => o.models).filter(m => m != null))].sort((a, b) => a - b);
    if (n.length === 0) return null;
    return n.length === 1 ? `${n[0]} model${n[0] !== 1 ? 's' : ''}` : `${n[0]}–${n[n.length - 1]} models`;
  };

  // Model-count label for a BSData "model" wargear option ('' when unbounded).
  ds.modelCountLabel = function (opt) {
    const lo = opt.modelMin, hi = opt.modelMax;
    const pl = (n) => `${n} model${n !== 1 ? 's' : ''}`;
    if (lo != null && hi != null) {
      if (lo === hi) return pl(lo);
      return lo === 0 ? `up to ${pl(hi)}` : `${lo}–${hi} models`;
    }
    if (hi != null) return `up to ${pl(hi)}`;
    if (lo != null) return `${lo}+ models`;
    return '';
  };

  // English ordinal: 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th".
  function ordSuffix(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  // Explicit-tier note for 11e per-army-ordinal ("scaling") pricing.
  // unit.ordinal = { fromCount, surcharge }; surcharge is flat per copy.
  function ordinalNoteHtml(unit) {
    const o = unit && unit.ordinal;
    if (!o || !o.surcharge) return '';
    const esc = UI.escapeHtml;
    const sq = (unit.squadOptions && unit.squadOptions.length) ? unit.squadOptions : [{ models: null, pts: unit.points || 0 }];
    const multi = sq.length > 1;
    const fmt = (add) => sq.map(s => {
      const c = (s.pts || 0) + add;
      return multi && s.models ? `${c} (${s.models})` : `${c}`;
    }).join(' / ');
    const lower = o.fromCount <= 2 ? '1st' : `1st–${ordSuffix(o.fromCount - 1)}`;
    const upper = `${ordSuffix(o.fromCount)}+`;
    return `<div class="detail-ordinal" title="Munitorum per-army pricing: each copy of this datasheet from your ${esc(ordSuffix(o.fromCount))} in the army costs ${esc(String(o.surcharge))} more.">
      <div class="ordinal-row"><span class="ordinal-band">${esc(lower)} in army</span><span class="ordinal-cost">${esc(fmt(0))} pts</span></div>
      <div class="ordinal-row ordinal-up"><span class="ordinal-band">${esc(upper)} in army</span><span class="ordinal-cost">${esc(fmt(o.surcharge))} pts</span></div>
    </div>`;
  }

  // Every keyword (and datasheet name) any loaded unit carries, upper-cased.
  // Lets the enhancement gate tell "this unit lacks RAVENWING" from "nothing
  // anywhere is called DNU". Rebuilt only when the unit set changes.
  let _kwVersion = -1, _kwSet = null;
  UI._knownUnitKeywords = function () {
    const st = App.state;
    if (!st || !Array.isArray(st.allUnits) || !st.allUnits.length) return null;
    const ver = st.factionsVersion || 0;
    if (_kwSet && _kwVersion === ver) return _kwSet;
    const set = new Set();
    st.allUnits.forEach((u) => {
      if (!u) return;
      if (u.name) set.add(String(u.name).toUpperCase());
      (u.keywords || []).forEach(k => set.add(String(k).toUpperCase()));
      Object.values(u.chapterKeywords || {}).forEach(l => (l || []).forEach(k => set.add(String(k).toUpperCase())));
      (u.conditionalKeywords || []).forEach(c => { if (c && c.keyword) set.add(String(c.keyword).toUpperCase()); });
    });
    _kwSet = set; _kwVersion = ver;
    return set;
  };

  // Resolve the render target (opts.host, else the Details pane), hide the
  // pane's empty state and drop the previous render. null when no target.
  function takePanel(opts) {
    const panel = opts.host || document.getElementById('unit-detail-panel');
    if (!panel) return null;
    const empty = opts.host ? null : document.getElementById('unit-detail-empty');
    if (empty) empty.style.display = 'none';
    const existing = panel.querySelector('.unit-detail-content');
    if (existing) existing.remove();
    return panel;
  }

  // Right-aligned value + caption stack (points / CP) in a rule-family banner.
  function ptsStack(value, caption) {
    const esc = UI.escapeHtml;
    return `<div class="detail-header-actions detail-banner-actions">
      <div class="detail-pts-stack">
        <div class="detail-pts detail-banner-pts detail-pts-value">${esc(String(value))}</div>
        <div class="detail-pts-caption">${esc(caption)}</div>
      </div>
    </div>`;
  }

  // opts (all optional):
  //   host     — element to render into instead of #unit-detail-panel. Lets
  //              other surfaces (Play mode) show the same datasheet without
  //              stealing the build-mode Details pane.
  //   gameView — game-day rendering: drop the builder chrome (Add to Army,
  //              squad-size stepper, wargear picker, enhancement checkboxes,
  //              hook action buttons) and render selectedEnhancements as a
  //              read-only section instead.
  UI.renderUnitDetail = function (unit, detachmentEnhancements = [], selectedEnhancements = [], opts = {}) {
    const esc = UI.escapeHtml;
    const panel = takePanel(opts);
    if (!panel) return;
    const gameView = !!opts.gameView;
    // browseView (Waha mode): a read-only datasheet with the banner and every
    // price, but none of the list-building chrome — no Add to Army / squad
    // stepper, no detailActions buttons, no wargear picker, no enhancement
    // eligibility / taken-by logic (the only code here that reads the army).
    const browseView = !!opts.browseView;

    const stats        = unit.stats        || {};
    const abilities    = unit.abilities    || [];
    const wargearOpts  = unit.wargearOptions || [];
    const squadOptions = unit.squadOptions || (unit.points ? [{ pts: unit.points, models: null }] : []);
    // An army entry open in the pane (clicked in the Army list) → the add box
    // becomes "Update Unit" and starts on that entry's squad size.
    const _st = (window.App && App.state) || {};
    const openEntry = (!gameView && !browseView && _st.selectedArmyEntryIndex != null && _st.currentArmy
      && _st.currentArmy.entries[_st.selectedArmyEntryIndex]
      && _st.currentArmy.entries[_st.selectedArmyEntryIndex].unitData === unit)
      ? _st.currentArmy.entries[_st.selectedArmyEntryIndex] : null;
    // The unit's EFFECTIVE keywords (js/app/effective-keywords.js): printed +
    // the army chapter's `chapterKeywords` + grants from the army's
    // detachments, the open entry's allegiance and the warlord. Waha's
    // browse view has no army: printed keywords only.
    const keywords = (!browseView && typeof App.effectiveKeywords === 'function')
      ? App.effectiveKeywords(openEntry || opts.entry || unit, _st.currentArmy || null)
      : (unit.keywords || []);
    let startSizeIdx = 0;
    if (openEntry) {
      const i = squadOptions.findIndex(o => o && o.pts === openEntry.selectedPts);
      if (i >= 0) startSizeIdx = i;
    }


    let html = `<div class="unit-detail-content unit-detail-datasheet" data-detail-kind="unit">`;

    const ptsOpts = unit.pointsOptions || (unit.points ? [unit.points] : []);
    const subtitleParts = [];
    if (unit._factionName) subtitleParts.push(`<span class="detail-faction">${esc(unit._factionName)}</span>`);
    // Chapter badge (dc-adapter.js `chapterBadge`) — only set for units on the
    // SM parent roster ("Imperium - Adeptus Astartes - Space Marines") whose
    // datasheet is really chapter-locked (Venerable Dreadnought = Space
    // Wolves, Logan Grimnar, Death Company, …). The KEYWORDS chips already
    // carry the chapter keyword, but this makes it visible at a glance next
    // to the faction name instead of buried in the keyword row. Same
    // `.detail-faction` badge styling (accent-token driven) so every theme is
    // covered for free. No leading separator glyph in the pill itself — the
    // long SM faction name wraps this to its own line at most widths, which
    // would leave a stray "· " floating alone inside the badge;
    // `detail-chapter-badge` just nudges spacing instead.
    if (unit.chapterBadge) {
      subtitleParts.push(`<span class="detail-faction detail-chapter-badge">${esc(unit.chapterBadge)}</span>`);
    }
    // Allied unit (Daemonic Pact, Imperial Agents, …) — see js/app/allies.js.
    // The tooltip carries the rule's points limits, warlord/enhancement
    // restrictions and GW's authored notes.
    if (unit._allyOf && window.App && typeof App.allyTagText === 'function') {
      subtitleParts.push(`<span class="detail-ally-tag" title="${esc(App.allyTagTitle(unit))}">` +
        `${esc(App.allyTagText(unit))}</span>`);
    }
    // Type label only when it says something ("unit" is every datasheet —
    // pure noise next to the faction tag).
    if (unit.type && String(unit.type).toLowerCase() !== 'unit') {
      subtitleParts.push(`<span class="detail-type">${esc(unit.type)}</span>`);
    }

    // Render unit-flavor blurb when unit.description is empty and a matching
    // App.UNIT_FLAVOR entry exists (case-insensitive substring match on name).
    let flavorHtml = '';
    if (!unit.description && window.App && App.UNIT_FLAVOR) {
      const lcName = String(unit.name || '').toLowerCase();
      let flavor = null;
      for (const key in App.UNIT_FLAVOR) {
        if (lcName.indexOf(key) !== -1) { flavor = App.UNIT_FLAVOR[key]; break; }
      }
      if (flavor) {
        flavorHtml = `<div class="detail-flavor">${esc(flavor)}</div>`;
      }
    }

    // Points render as a right-aligned stack (big value + "POINTS" caption).
    // Multi-tier costs (e.g. "75 / 150") keep the first tier prominent and
    // dim the rest.
    // gameView drops every price: points are list-building information and
    // the space is better spent on rules text at the table.
    const ptsStackHtml = (!gameView && ptsOpts.length > 0)
      ? `<div class="detail-pts-stack">
          <div class="detail-pts detail-banner-pts detail-pts-value">${ptsOpts.map((p, i) =>
            i === 0 ? esc(String(p)) : `<span class="detail-pts-sub">${esc(String(p))}</span>`
          ).join(' / ')}</div>
          <div class="detail-pts-caption">points</div>
        </div>`
      : '';

    // Two-row banner: the name/flavor column shares row 1 with the points/
    // actions stack; the meta row + ordinal-pricing box sit BELOW on a
    // full-width row (inside the old flex column they were squeezed to the
    // left half of the card for the banner's whole height).
    // gameView skips the banner entirely — the unit is already named by the
    // play-mode switcher chip, so the sheet opens straight at the stat strip.
    if (!gameView) html += `
      <div class="detail-header detail-banner">
        <div class="detail-banner-row">
        <div class="detail-header-main">
          <div class="detail-name">${esc(unit.name)}</div>
          <div class="detail-name-underline"></div>
        </div>
        <div class="detail-header-actions detail-banner-actions">
          ${ptsStackHtml}
          ${((gameView || browseView) ? [] : (window.App && App.hooks && App.hooks.detailActions || [])).map(a =>
            `<button class="detail-action-btn" data-action-id="${esc(a.id)}" title="${esc(a.title || '')}">${a.html || esc(a.label || '')}</button>`
          ).join('')}
          <button class="btn-google-search"${opts.host ? '' : ' id="btn-google-images"'} data-unit="${esc(unit.name)}" title="Search Google Images">
            <svg width="18" height="18" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
          </button>
        </div>
        </div>
        <div class="detail-banner-full">
          ${flavorHtml}
          <div class="detail-meta detail-banner-subtitle">
            ${subtitleParts.join('')}
          </div>
          ${gameView ? '' : ordinalNoteHtml(unit)}
        </div>
      </div>
    `;

    // Squad size renders as a wargear-picker-style stepper: starts at the
    // smallest tier, +/− walk the available sizes. A hidden input keeps the
    // #detail-squad-select id/value contract (index into squadOptions) for
    // events.js and the wargear picker, which also listens for its 'change'.
    const hasSquadChoice = squadOptions.length > 1;
    const sizeLabel = (opt) => opt
      ? (opt.models ? `${opt.models} models — ${opt.pts} pts` : `${opt.pts} pts`)
      : '—';
    if (!gameView && !browseView) html += `
      <div class="detail-add-section">
        <div class="detail-add-row">
          ${hasSquadChoice ? `
            <span class="wgp-stepper detail-size-stepper">
              <button type="button" class="wgp-btn" id="detail-size-minus" aria-label="Smaller squad">&minus;</button>
              <span class="detail-size-label" id="detail-size-label">${esc(sizeLabel(squadOptions[startSizeIdx]))}</span>
              <button type="button" class="wgp-btn" id="detail-size-plus" aria-label="Larger squad">+</button>
            </span>
            <input type="hidden" id="detail-squad-select" value="${startSizeIdx}" />
          ` : `<span class="detail-pts-label">${squadOptions[0] ? squadOptions[0].pts + ' pts' : '—'}</span>`}
          <button class="btn btn-accent detail-add-btn" id="btn-detail-add"${openEntry ? ' data-update="1" title="Apply the squad size above to this unit in your army"' : ''}>${openEntry ? 'Update Unit' : 'Add to Army'}</button>
        </div>
      </div>
    `;

    // Game-day: chosen enhancements go at the very top, before the stat
    // strip even loads — they're the thing people forget at the table, so
    // they need to be unmissable rather than buried after abilities.
    if (gameView && (selectedEnhancements || []).length > 0) {
      html += `<div class="detail-section detail-enhancements-game">
        <div class="detail-section-title">Enhancements</div>`;
      selectedEnhancements.forEach(e => {
        html += `<div class="detail-ability">
          <span class="detail-ability-name">${esc(e.name)}</span>
          <span class="detail-ability-desc">${UI.mdRich(e.description || '—')}</span>
        </div>`;
      });
      html += `</div>`;
    }

    // Multi-statline units (Marneus Calgar + Victrix Honour Guard, Terminator
    // Assault Squad TH/SS vs LC) render one stat row per modelStats profile;
    // the single `stats` dict is the fallback.
    html += UI.ds.statsTable(unit.modelStats, { stats, invulnSave: unit.invulnSave, invulnNote: unit.invulnNote });

    const { ranged, melee } = UI.ds.unitWeapons(unit);
    if (ranged.length > 0 || melee.length > 0) {
      html += `<div class="detail-section detail-weapons-section">
        ${UI.ds.weaponRows(ranged, { type: 'ranged' })}
        ${UI.ds.weaponRows(melee, { type: 'melee' })}
      </div>`;
    }

    // Wargear — official datasheet wording + the point-costing option picker,
    // in ONE section directly under the weapon tables (wargearSection() is a
    // hoisted helper defined further down; the picker is filled by
    // wargear-picker.js at mount time).
    html += wargearSection();

    html += UI.ds.abilityList(abilities, { kind: 'core' });
    html += UI.ds.abilityList(abilities, { kind: 'faction' });

    if (unit.transportCapacity) {
      html += `<div class="detail-section detail-transport-section">
        <div class="detail-section-title">Transport</div>
        <div class="detail-ability-desc">${esc(unit.transportCapacity)}</div>
      </div>`;
    }

    // Forward "Can lead" list. 40kdc's generic "leader" ability was dropped in
    // the adapter (its text was a single shared, wrong entry — see
    // dc-adapter.js), so the authoritative source is now the GDC overlay
    // (App.Attachments.candidateTargetsFor → unit.gdcLeadBy). We still merge any
    // genuine "can be attached to" ability prose (the `leader` bucket) as a backup.
    const canLead = [];
    const seenLead = new Set();
    const pushLead = (nm) => {
      const t = (nm || '').trim();
      const k = t.toLowerCase();
      if (t && !seenLead.has(k)) { seenLead.add(k); canLead.push(t); }
    };
    if (App.Attachments && typeof App.Attachments.candidateTargetsFor === 'function') {
      App.Attachments.candidateTargetsFor(unit).forEach(t => pushLead(t && t.name));
    }
    UI.ds.splitAbilities(abilities).leader.forEach(ab => {
      ab.description.replace(/^.*?can be attached to.*?:/i, '')
        .split(/[■\n●•]+/).forEach(pushLead);
    });
    html += UI.ds.abilityList(abilities, { kind: 'regular' });
    // One section per choose-from-N typeName group (PRIMARCH, WRATHFUL
    // PRESENCE, TRIARCH ABILITIES); the parent ability above carries the
    // specific "select one/two" wording.
    html += UI.ds.abilityList(abilities, { kind: 'sub' });

    // Build the combined Wargear section (called right after the weapon tables
    // above). ONE section: the official datasheet wording, then a mount for the
    // point-costing option picker that wargear-picker.js fills. Hoisted so the
    // call site can sit under the weapons block.
    function wargearSection() {
      const compLabel = UI.ds.compositionLabel(squadOptions);
      const modelTypeOpts = wargearOpts.filter(o => o.type === 'model');
      const choiceOpts    = wargearOpts.filter(o => o.type !== 'model');

      // ── GDC-driven wargear/composition (preferred when present) ──
      // game-datacards-eu ships pre-formatted wargear option strings + a default
      // loadout line + canonical composition lines. Coverage is faction-dependent
      // (Imperial Knights, Titans aren't in GDC) so we fall back to profile/BSData.
      const gdcWargear     = Array.isArray(unit.gdcWargear) ? unit.gdcWargear : null;
      const gdcLoadoutText = (typeof unit.gdcLoadout === 'string') ? unit.gdcLoadout : '';
      const gdcComposition = Array.isArray(unit.gdcComposition) ? unit.gdcComposition : null;
      const useGdc = !!(gdcWargear || gdcLoadoutText || gdcComposition);

      // Official prose is built as INNER html (no section wrapper/title) so the
      // interactive picker + wargear abilities share the single section below.
      let wg = '';
      if (useGdc) {
        if (gdcComposition && gdcComposition.length > 0) {
          wg += `<div class="wl-composition">${gdcComposition.map(UI.mdBold).join(' · ')}</div>`;
        }
        if (gdcLoadoutText) {
          wg += `<div class="wl-defaults">
            <span class="wl-defaults-label">Default:</span>
            <span class="wl-defaults-weapons">${UI.mdBold(gdcLoadoutText)}</span>
          </div>`;
        }
        if (gdcWargear && gdcWargear.length > 0) {
          gdcWargear.forEach(line => {
            const { head, subs } = UI.ds.wargearLine(line);
            wg += `<div class="wl-choice-group">`;
            if (head) wg += `<div class="wl-choice-group-title">${esc(head)}</div>`;
            if (subs.length > 0) {
              wg += `<ul class="wl-choice-list">`;
              subs.forEach(s => { wg += `<li>${esc(s)}</li>`; });
              wg += `</ul>`;
            }
            wg += `</div>`;
          });
        }
      } else if (unit.wargearProfile) {
        // Profile unit with NO GDC prose (coverage gap — e.g. Imperial Knights,
        // Titans): render the structured profile as plain text so it's not blank.
        const wp = unit.wargearProfile;
        const bySize = wp.defaultsBySize || null;
        if (bySize) {
          const sizes = Object.keys(bySize).map(Number).sort((a, b) => a - b);
          sizes.forEach(sz => {
            const items = (bySize[sz] || []).filter(d => d.count > 0)
              .map(d => `${d.count}× ${d.name}`).join(', ');
            if (!items) return;
            const label = sizes.length > 1 ? `${sz} models` : 'Default';
            wg += `<div class="wl-defaults">
              <span class="wl-defaults-label">${esc(label)}:</span>
              <span class="wl-defaults-weapons">${esc(items)}</span>
            </div>`;
          });
        }
        (wp.options || []).forEach(opt => {
          const subs = (opt.choices || []).map(grp => grp.map(x => x.name).join(' + ')).filter(Boolean);
          if (!subs.length) return;
          const repl = (opt.replaces || []).map(x => x.name).join(', ');
          wg += `<div class="wl-choice-group">
            <div class="wl-choice-group-title">${esc(repl ? repl + ' can be replaced with:' : 'Options:')}</div>
            <ul class="wl-choice-list">`;
          subs.forEach(s => { wg += `<li>${esc(s)}</li>`; });
          wg += `</ul></div>`;
        });
      } else if (compLabel || wargearOpts.length > 0) {
        if (compLabel) wg += `<div class="wl-composition">${esc(compLabel)}</div>`;
        modelTypeOpts.forEach(opt => {
          const countStr = UI.ds.modelCountLabel(opt);
          wg += `<div class="wl-model-block"><div class="wl-model-header">
            <span class="wl-model-name">${esc(opt.modelName)}</span>`;
          if (countStr) wg += `<span class="wl-model-count">${esc(countStr)}</span>`;
          wg += `</div>`;
          if (opt.defaultWeapons && opt.defaultWeapons.length > 0) {
            wg += `<div class="wl-defaults">
              <span class="wl-defaults-label">Default:</span>
              <span class="wl-defaults-weapons">${opt.defaultWeapons.map(esc).join(' · ')}</span>
            </div>`;
          }
          (opt.subOptions || []).forEach(sub => {
            const subCtx = sub.max === 1 ? ' — choose one' : sub.max > 1 ? ` — choose up to ${sub.max}` : '';
            wg += `<div class="wl-suboption">
              <div class="wl-suboption-title">${esc(sub.name)}${subCtx}</div>
              <ul class="wl-choice-list">`;
            (sub.choices || []).forEach(c => {
              wg += `<li>${esc(typeof c === 'object' ? c.name : c)}</li>`;
            });
            wg += `</ul></div>`;
          });
          wg += `</div>`;
        });
        choiceOpts.forEach(opt => {
          const name    = typeof opt === 'object' ? (opt.name || '') : opt;
          const choices = typeof opt === 'object' && opt.choices ? opt.choices : [];
          const maxSpan = typeof opt === 'object' && opt.max != null
            ? ` <span class="wl-max">(max ${opt.max})</span>` : '';
          wg += `<div class="wl-choice-group">
            <div class="wl-choice-group-title">${esc(name)}${maxSpan}</div>`;
          if (choices.length > 0) {
            wg += `<ul class="wl-choice-list">`;
            choices.forEach(c => { wg += `<li>${esc(typeof c === 'object' ? c.name : c)}</li>`; });
            wg += `</ul>`;
          }
          wg += `</div>`;
        });
      }

      // Wargear Abilities (effects conferred by wargear the unit can take —
      // storm shields, grav-chutes, etc.) now live INSIDE this section too.
      let waHtml = '';
      (unit.wargearAbilities || []).forEach(wa => {
        waHtml += `<div class="detail-ability detail-ability-wargear">
          <span class="detail-ability-name">${esc(wa.name)}</span>
          <span class="detail-ability-desc">${UI.mdRich(wa.description || '—')}</span>
        </div>`;
      });

      // Nothing to render at all → no section.
      if (!wg && !unit.wargearProfile && !waHtml) return '';
      // ONE "Wargear" section, styled with the muted-bronze band the Wargear
      // Abilities section used to carry (detail-section-title-wargear): official
      // prose, then the point-costing option picker, then the wargear abilities.
      let out = `<div class="detail-section detail-wargear-abilities-section">
        <div class="detail-section-title detail-section-title-wargear">Wargear</div>`;
      out += wg;
      if (unit.wargearProfile && !gameView && !browseView) out += `<div id="detail-wargear-picker"></div>`;
      out += waHtml;
      out += `</div>`;
      return out;
    }

    // "Leader"/"Support" + "Led By" — both attachment sections sit just above
    // Keywords so the ability sections stay contiguous under the Wargear
    // section. (canLead is computed earlier, near the leader-ability parsing.)
    //
    // The section is labelled by attachmentRole, which 40kdc populates from the
    // GW app dump's datasheet_bodyguard_group (authoritative). 11e splits
    // attaching characters into LEADER and SUPPORT; both get a "can attach to"
    // list, but a Support model does not lead its unit, so titling its section
    // "Leader / Can lead" was simply wrong. Covers all 37 Support units — the
    // overlay hack this replaces injected a fake "Support" core ability and
    // reached only 33.
    const isSupport = unit.attachmentRole === 'support';
    if (isSupport || unit.attachmentRole === 'leader' || canLead.length > 0) {
      const title = isSupport ? 'Support' : 'Leader';
      html += `<div class="detail-section">
        <div class="detail-section-title detail-section-title-leader">${title}</div>`;
      if (canLead.length > 0) {
        html += `<div class="detail-leader-units">
          <span class="detail-ability-name">${isSupport ? 'Can be attached to:' : 'Can lead:'}</span>
          <div class="detail-leader-list">
            ${canLead.map(u => `<span class="leader-unit-tag"${browseView ? ` data-waha-unit="${esc(u)}"` : ''}>${esc(u)}</span>`).join('')}
          </div>
        </div>`;
      } else {
        html += `<div class="detail-ability detail-leader-empty">
          <span class="detail-ability-desc">${isSupport
            ? 'This model has Support and can be attached to a unit.'
            : 'This model is a Leader and can be attached to a Bodyguard unit.'}</span>
        </div>`;
      }
      html += `</div>`;
    }

    // Reverse direction, split by the attacher's role for the same reason the
    // forward section is: a SUPPORT model attaches to this unit but does not
    // lead it, so listing Crypteks and Apothecaries under "Led By" states a
    // rule that isn't true. `role` comes from App.Attachments (40kdc's
    // attachment_role); prose-index hits have none and read as leaders.
    const attachers = getLedByFor(unit);
    const ledBy   = attachers.filter(l => l.role !== 'support');
    const support = attachers.filter(l => l.role === 'support');
    if (ledBy.length > 0) {
      html += `<div class="detail-section detail-ledby-section">
        <div class="detail-section-title detail-section-title-ledbby">Led By</div>
        <div class="detail-ledby-list">
          ${ledBy.map(l => `<span class="ledby-tag"${browseView ? ` data-waha-unit="${esc(l.name)}"` : ''}>${esc(l.name)}</span>`).join('')}
        </div>
      </div>`;
    }
    if (support.length > 0) {
      html += `<div class="detail-section detail-ledby-section">
        <div class="detail-section-title detail-section-title-ledbby">Support Attached</div>
        <div class="detail-ledby-list">
          ${support.map(l => `<span class="ledby-tag"${browseView ? ` data-waha-unit="${esc(l.name)}"` : ''}>${esc(l.name)}</span>`).join('')}
        </div>
      </div>`;
    }

    html += UI.ds.keywordChips(keywords);

    // Character enhancements require the Character keyword AND the unit
    // must NOT be an Epic Hero (named special characters can't take
    // enhancements per core rules). 11e ALSO has unit-scoped "upgrade
    // enhancements" whose prose opens "<UNIT NAME> unit only." — those are
    // taken by the named unit itself (no Character requirement), so
    // eligibility is decided PER enhancement, not once per unit.
    const kws = keywords;
    const isCharacter = kws.some(k => String(k).toLowerCase() === 'character');
    const isEpicHero  = kws.some(k => String(k).toLowerCase() === 'epic hero');
    // Allied units: most allied rules say "cannot take Enhancements"
    // (dc-adapter stamps `_allyNoEnhancements` when every rule granting the
    // unit says so). Fall back to the host faction's alliedRules for a unit
    // object built before that flag existed.
    const allyNoEnh = !!(unit._allyOf && (unit._allyNoEnhancements != null
      ? unit._allyNoEnhancements
      : (() => {
          const host = ((App.state && App.state.factions) || []).find(f => f.factionName === unit._allyOf);
          const ids = unit._allyRuleIds || [];
          const rules = ((host && host.alliedRules) || []).filter(r => ids.indexOf(r.id) !== -1);
          return rules.length > 0 && rules.every(r => r.cannotTakeEnhancements);
        })()));
    const canTakeEnhancement = isCharacter && !isEpicHero && !allyNoEnh;
    // "<TARGET> unit only" clause → the upgrade's target (null = regular
    // character enhancement). TARGET is uppercase in the prose. The clause is
    // usually first, but some 11e enhancements open with a sentence of flavour
    // text before it ("…their more valuable soldiery. IMMORTALS unit only.
    // This unit's ranged attacks have [RAPID FIRE 1].") — so accept it at the
    // start of the description OR at any sentence boundary, otherwise those
    // read as character-only enhancements (e.g. Necron "Tools of Dominion").
    // The parser (which also strips the dataset's `**bold**` markers) is
    // App.upgradeTarget in app/detachment-picker.js.
    const upgradeTarget = (enh) => App.upgradeTarget(enh);
    // Match target against the unit's name/keywords. Targets can be a plain
    // unit name ("WOLF GUARD TERMINATORS") or a KEYWORD CONJUNCTION
    // ("ADEPTUS CUSTODES WALKER" = keywords Adeptus Custodes + Walker), so we
    // check the target can be fully segmented into phrases the unit carries.
    const unitHay = new Set([String(unit.name || '').toUpperCase()]
      .concat(kws.map(k => String(k).toUpperCase())));
    const segments = (target) => {
      const words = target.split(/\s+/).filter(Boolean);
      const memo = new Array(words.length + 1).fill(null);
      memo[words.length] = true;
      const ok = (i) => {
        if (memo[i] != null) return memo[i];
        for (let j = words.length; j > i; j--) {
          if (unitHay.has(words.slice(i, j).join(' ')) && ok(j)) return (memo[i] = true);
        }
        return (memo[i] = false);
      };
      return ok(0);
    };
    // Alternatives: "A OR B", or slash-separated "A/B". A shared leading
    // qualifier distributes over the slash ("RAVENWING FLY/MOUNTED" = RAVENWING
    // FLY or RAVENWING MOUNTED), but a slash part can also be a whole unit name
    // ("GHOSTKEEL BATTLESUIT/PATHFINDER TEAM"), so both readings are tried.
    const alternatives = (target) => {
      const out = [];
      target.split(/\s+OR\s+/).forEach((alt) => {
        const parts = alt.split('/').map(p => p.trim()).filter(Boolean);
        const lead = parts.length > 1 ? parts[0].split(/\s+/).slice(0, -1).join(' ') : '';
        parts.forEach((p, i) => {
          out.push(p);
          if (i > 0 && lead) out.push(lead + ' ' + p);
        });
      });
      return out;
    };
    const targetMatches = (target) => alternatives(target).some(t => segments(t));
    // "<KEYWORD> model only" (#102): a character enhancement that only some
    // characters may take — Lord of the Ravenwing is RAVENWING model only, so a
    // plain Captain in a Dark Angels list must not be offered it. The list
    // comes as DATA first (`enh.keywords`: 40kdc keyword_restrictions, or GW's
    // own list via the GDC overlay), falling back to the prose clause. Every
    // listed keyword must be on the unit. The army's chapter counts as one of
    // the unit's keywords: a generic Adeptus Astartes unit in a Space Wolves
    // list IS a SPACE WOLVES model, and that chapter tag is on the army, not
    // the datasheet. A keyword no unit in the whole dataset carries ("DNU",
    // a detachment name) is ignored rather than allowed to block everyone.
    // Keywords a shared datasheet gains in one chapter's army only
    // (`unit.chapterKeywords`: a Captain in Terminator Armour is DEATHWING in
    // a Dark Angels army) are already in `kws` (App.effectiveKeywords).
    const st0 = App.state || {};
    [st0.selectedChapter, st0.factionFilter].forEach((f) => {
      if (!f || f === 'all') return;
      unitHay.add(UI.factionShort(String(f)).toUpperCase());
    });
    const knownKeywords = UI._knownUnitKeywords ? UI._knownUnitKeywords() : null;
    const restrictionKeywords = (enh) => {
      if (Array.isArray(enh && enh.keywords) && enh.keywords.length) {
        return enh.keywords.map(k => String(k).toUpperCase().trim()).filter(Boolean);
      }
      // Prose fallback. Upstream prints the keyword either upper-case
      // ("DEATHWING model only.") or title-case ("Ravenwing model only."), at
      // the start or after a sentence; a qualifier may sit between "model"
      // and "only" ("…model with the Deep Strike ability only").
      const text = String(enh && enh.description || '').replace(/\*\*/g, '').trim();
      const m = /(?:^|[.!?][)"'’]?\s+)((?:[A-Z][\w'’\-]*\s+)*?[A-Z][\w'’\-]*)\s+models?\b(?:\s*(?:\([^)]*\)|with|equipped|that)[^.]*?)?\s+only\b/
        .exec(text);
      return m ? [m[1].toUpperCase().trim()] : [];
    };
    const keywordNote = (kws) => kws.join(' ') + ' model only';
    const keywordsMissing = (enh) => {
      const kws = restrictionKeywords(enh);
      const missing = kws.filter((k) => {
        if (unitHay.has(k) || segments(k)) return false;
        // Unknown to every unit → not a real keyword gate; don't block.
        if (knownKeywords && !knownKeywords.has(k) && !k.split(/\s+/).every(w => knownKeywords.has(w))) return false;
        return true;
      });
      return missing.length ? kws : null;
    };
    const enhEligibility = (enh) => {
      if (allyNoEnh) return { eligible: false, note: 'Allied unit — cannot take enhancements', upgrade: false };
      const target = upgradeTarget(enh);
      if (target) {
        const miss = keywordsMissing(enh);
        if (miss) return { eligible: false, note: keywordNote(miss), upgrade: true };
        return { eligible: targetMatches(target), note: target + ' unit only', upgrade: true };
      }
      if (canTakeEnhancement) {
        const miss = keywordsMissing(enh);
        if (miss) return { eligible: false, note: keywordNote(miss), upgrade: false };
      }
      return {
        eligible: canTakeEnhancement,
        note: isEpicHero ? 'Epic Hero — cannot take enhancements' : 'Character-only',
        upgrade: false,
      };
    };
    const anyEligible = canTakeEnhancement
      || (detachmentEnhancements || []).some(e => enhEligibility(e).eligible);
    // Show the section when the unit can take enhancements, or when a
    // detachment with enhancements is loaded — that way users always see
    // where the feature lives, with a contextual hint when they haven't
    // selected a detachment yet. Epic Heroes with no detachment loaded
    // get nothing (the "pick a detachment" hint would be misleading).
    if (!gameView && !browseView && (anyEligible || (detachmentEnhancements && detachmentEnhancements.length > 0))) {
      const selectedNames = new Set((selectedEnhancements || []).map(e => e.name));
      html += `<div class="detail-section" id="detail-enhancements-section">
        <div class="detail-section-title">Enhancements</div>`;

      if (!detachmentEnhancements || detachmentEnhancements.length === 0) {
        html += `<div class="detail-enhancements-empty">
          Pick a detachment with enhancements (top-left) to apply one to this character.
        </div></div>`;
      } else {
        // Army limits: one enhancement per unit (picking another swaps it), and
        // a non-upgrade enhancement only once per army. Only meaningful when an
        // army entry is open — the roster view has nothing to apply it to.
        const st = App.state || {};
        const entryIdx = (st.selectedArmyEntryIndex != null && st.currentArmy &&
          st.currentArmy.entries[st.selectedArmyEntryIndex] &&
          st.currentArmy.entries[st.selectedArmyEntryIndex].unitData === unit) ? st.selectedArmyEntryIndex : null;
        html += `<div class="detail-enhancements-rule">One enhancement per unit. Each can be taken once per army, except Upgrades.</div>`;
        html += `<div class="detail-enhancements-list">`;
        detachmentEnhancements.forEach(enh => {
          const isChecked = selectedNames.has(enh.name);
          const checked = isChecked ? ' checked' : '';
          let elig = enhEligibility(enh);
          const takenBy = (!isChecked && typeof App.enhancementTakenBy === 'function')
            ? App.enhancementTakenBy(enh, entryIdx) : null;
          if (elig.eligible && takenBy) {
            elig = Object.assign({}, elig, { eligible: false,
              note: 'Already taken by ' + (takenBy.customName || takenBy.unitName || 'another unit') });
          }
          const ineligClass = elig.eligible ? '' : ' enhancement-ineligible';
          const upgradeTag = (elig.upgrade && !/\bupgrade\b/i.test(enh.name || '')) ? `<span class="enh-cb-upgrade-tag">Upgrade</span>` : '';
          html += `<label class="enhancement-cb-item${ineligClass}"${!elig.eligible ? ` title="${esc(elig.note)}"` : ''}>
            <input type="checkbox" class="enhancement-cb" value="${esc(enh.name)}"${checked}
              data-enh-pts="${enh.pts || 0}" data-enh-name="${esc(enh.name)}" data-enh-desc="${UI.mdPlain(enh.description || '')}"/>
            <span class="enh-cb-body">
              <span class="enh-cb-header">
                <span class="enh-cb-name">${esc(enh.name)}${upgradeTag}</span>
                <span class="enh-cb-pts">${enh.pts ? enh.pts + ' pts' : ''}</span>
              </span>
              <span class="enh-cb-desc">${UI.mdBold(enh.description || '')}</span>
              ${!elig.eligible ? `<span class="enh-cb-ineligible-note">${esc(elig.note)}</span>` : ''}
            </span>
          </label>`;
        });
        html += `</div></div>`;
      }
    }

    // Waha: the chosen detachment's enhancements as a plain read-only list —
    // name, points, text. No checkboxes, no eligibility, no taken-by state.
    if (browseView && detachmentEnhancements && detachmentEnhancements.length > 0) {
      html += `<div class="detail-section detail-enhancements-browse">
        <div class="detail-section-title">Enhancements</div>`;
      detachmentEnhancements.forEach(enh => {
        html += `<div class="detail-ability detail-enhancement-browse-item">
          <span class="detail-ability-name">${esc(enh.name)}${enh.pts ? ` <span class="enh-cb-pts">${esc(String(enh.pts))} pts</span>` : ''}</span>
          <span class="detail-ability-desc">${UI.mdRich(enh.description || '—')}</span>
        </div>`;
      });
      html += `</div>`;
    }

    html += `</div>`;
    panel.insertAdjacentHTML('beforeend', html);

    // Squad-size stepper: walk squadOptions, mirror the index into the hidden
    // #detail-squad-select and fire 'change' so existing consumers (add
    // handler, wargear picker limits) react as if a <select> changed.
    const sizeHidden = panel.querySelector('#detail-squad-select');
    if (sizeHidden && sizeHidden.type === 'hidden') {
      const label = panel.querySelector('#detail-size-label');
      const minus = panel.querySelector('#detail-size-minus');
      const plus  = panel.querySelector('#detail-size-plus');
      const opts  = unit.squadOptions || [];
      const setIdx = (i) => {
        const idx = Math.max(0, Math.min(opts.length - 1, i));
        if (String(idx) === sizeHidden.value) return;
        sizeHidden.value = String(idx);
        if (label) label.textContent = sizeLabel(opts[idx]);
        sizeHidden.dispatchEvent(new Event('change'));
      };
      if (minus) minus.addEventListener('click', () => setIdx(parseInt(sizeHidden.value, 10) - 1));
      if (plus)  plus.addEventListener('click', () => setIdx(parseInt(sizeHidden.value, 10) + 1));
    }

    // Fill the wargear picker (points-only mode; no-op when the unit has no
    // priced options).
    if (unit.wargearProfile && !gameView && !browseView && window.App && App.WargearPicker) {
      try { App.WargearPicker.mount(unit, panel); } catch (_) {}
    }

    // Scoped to the render target — hosted renders (Play mode) keep one
    // datasheet per host, so getElementById would always hit the first copy.
    const googleBtn = panel.querySelector('.btn-google-search');
    if (googleBtn) googleBtn.addEventListener('click', e => {
      const name = e.currentTarget.dataset.unit;
      window.open('https://www.google.com/search?q=' + encodeURIComponent('warhammer 40k ' + name + ' miniature') + '&tbm=isch', 'yaab_img');
    });

    // Wire hook-registered detail action buttons.
    const actions = (window.App && App.hooks && App.hooks.detailActions) || [];
    panel.querySelectorAll('.detail-action-btn').forEach(btn => {
      const id = btn.dataset.actionId;
      const action = actions.find(a => a.id === id);
      if (action && typeof action.onClick === 'function') {
        btn.addEventListener('click', () => action.onClick(unit));
      }
    });
  };

  // Stratagem descriptions follow GW's "WHEN: … TARGET: … EFFECT: …
  // [RESTRICTIONS: …]" datacard convention. Splitting on the uppercase
  // label tokens lets us render each clause as its own labelled block,
  // matching how the official datasheets read.
  function splitStratagemSections(text) {
    if (!text) return [];
    // Match label tokens that look like the GW labels: 2+ uppercase
    // letters (with optional internal spaces / ampersand) followed by a
    // colon and a space. Keeps captures so we can pair labels with the
    // text that follows them.
    const re = /\b([A-Z][A-Z &]{1,})\s*:\s/g;
    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({ label: m[1].trim(), start: m.index, contentStart: m.index + m[0].length });
    }
    if (matches.length === 0) return [{ label: '', text: text.trim() }];
    const out = [];
    // Anything before the first label is a preface (rare — included
    // verbatim above the labelled blocks).
    if (matches[0].start > 0) {
      const pre = text.slice(0, matches[0].start).trim();
      if (pre) out.push({ label: '', text: pre });
    }
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const next = matches[i + 1];
      const body = text.slice(cur.contentStart, next ? next.start : text.length).trim()
        .replace(/\s*\.\s*$/, ''); // trim trailing dot — re-added by CSS layout, not needed inline
      out.push({ label: cur.label, text: body });
    }
    return out;
  }

  // Render a stratagem's WHEN/TARGET/EFFECT/RESTRICTIONS clauses as a
  // .strat-sections block (styled into a fixed 58px label grid by
  // detail-redesign.css). Shared by the single-stratagem view and each
  // stratagem card in the detachment view.
  function stratSectionsHtml(text, esc) {
    const sections = splitStratagemSections(text || '');
    if (!sections.length) return `<p class="strat-section-empty">No description available.</p>`;
    return '<div class="strat-sections">' + sections.map(s => {
      if (!s.label) return `<p class="strat-section-text strat-section-preface">${UI.mdBold(s.text)}</p>`;
      const rest = /^restrict/i.test(s.label) ? ' strat-section-label-restrict' : '';
      return `<div class="strat-section">
        <div class="strat-section-label${rest}">${esc(s.label)}</div>
        <div class="strat-section-text">${UI.mdRich(s.text)}</div>
      </div>`;
    }).join('') + '</div>';
  }

  // opts mirrors renderUnitDetail: `host` renders into a supplied element
  // (Play mode shows every stratagem/rule/enhancement with this exact
  // markup), `gameView` drops the list-building chrome (enhancement point
  // cost — a stratagem's CP stays, that's a game resource). `data.kindLabel`
  // optionally overrides the eyebrow (e.g. "Detachment Rule").
  UI.renderRuleDetail = function (data, opts = {}) {
    const esc = UI.escapeHtml;
    const panel = takePanel(opts);
    if (!panel) return;
    const gameView = !!opts.gameView;

    const isEnhancement = data.type === 'enhancement';
    const isStratagem   = data.type === 'stratagem';

    let body;
    if (isStratagem) {
      body = stratSectionsHtml(data.description, esc);
    } else {
      body = `<p style="font-size:13px;line-height:1.6;color:var(--text-muted)">${UI.mdRich(data.description || 'No description available.')}</p>`;
    }

    let kindLabel = 'Army Rule';
    if (isEnhancement) kindLabel = 'Enhancement';
    else if (isStratagem) kindLabel = 'Stratagem';
    if (data.kindLabel) kindLabel = String(data.kindLabel);

    let sectionTitle = 'Rule';
    if (isEnhancement) sectionTitle = 'Enhancement';
    else if (isStratagem) sectionTitle = 'Stratagem';
    // Stratagem clauses get the gold band; enhancements/army rules stay neutral.
    const titleClass = isStratagem ? ' detail-section-title-strat' : '';

    // Points / CP as a right-aligned stack with caption, matching unit header.
    let headerActions = '';
    if (isEnhancement && data.pts && !gameView) headerActions = ptsStack(data.pts, 'pts');
    else if (isStratagem && data.cp != null) headerActions = ptsStack(data.cp, 'CP');

    // The phase used to trail the kind label on one line ("STRATAGEM · Shooting"),
    // so it carried a leading middot. The kind label is now an eyebrow above the
    // name and the phase owns its own row, so the separator would dangle.
    let subtitleExtra = '';
    const phaseText = isStratagem ? UI.stratPhaseLabel(data) : '';
    if (phaseText) {
      subtitleExtra = `<span class="detail-rule-phase">${esc(phaseText)}</span>`;
    }
    // Gold underline for the detachment/stratagem family; neutral for army rules.
    const underlineClass = (isStratagem || isEnhancement) ? ' detail-name-underline-gold' : '';

    panel.insertAdjacentHTML('beforeend', `
      <div class="unit-detail-content unit-detail-rule" data-detail-kind="rule">
        <div class="detail-header detail-banner detail-banner-rule">
          <div class="detail-banner-row">
            <div class="detail-header-main">
              <div class="detail-rule-kind detail-eyebrow">${kindLabel}</div>
              <div class="detail-name">${esc(data.name)}</div>
              <div class="detail-name-underline${underlineClass}"></div>
            </div>
            ${headerActions}
          </div>
          ${subtitleExtra
            ? `<div class="detail-banner-full"><div class="detail-meta detail-banner-subtitle">${subtitleExtra}</div></div>`
            : ''}
        </div>
        <div class="detail-section">
          <div class="detail-section-title${titleClass}">${sectionTitle}</div>
          ${body}
        </div>
      </div>
    `);
  };

  // Render a whole detachment (rules + enhancements + stratagems) into the
  // Details pane so a player can read through their options before committing.
  // Driven by clicking a row in the Detachments picker (js/app/detachment-picker.js).
  // opts.host (Waha mode) renders into a supplied element instead of the
  // Details pane and leaves #unit-detail-empty alone — same as renderRuleDetail.
  UI.renderDetachmentDetail = function (det, opts = {}) {
    const esc = UI.escapeHtml;
    if (!det) return;
    const panel = takePanel(opts || {});
    if (!panel) return;

    const mdBold = UI.mdBold;   // shared: js/ui/helpers.js
    const rules = det.rules || [];
    const enhancements = det.enhancements || [];
    // Reconciled display strats (gdcStratagems) + any BSData strats, deduped.
    const seen = new Set(), strats = [];
    [(det.stratagems || []), (det.gdcStratagems || [])].forEach(arr => arr.forEach(s => {
      if (!s || !s.name) return;
      const k = s.name.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      strats.push(s);
    }));

    // Points as the same right-aligned value+caption stack the stratagem and
    // enhancement headers use, so the whole rule family reads alike. "pts"
    // matches the wording in the detachment picker rows.
    const ptsBadge = (det.points != null) ? ptsStack(det.points, det.points === 1 ? 'pt' : 'pts') : '';

    // 11e Force Disposition(s), from 40kdc via dc-adapter. Full-width row under
    // the name — a matched-play list must have one, so it's a thing players pick
    // a detachment *for*, not a footnote.
    const dispositions = det.dispositions || [];
    const dispoRow = dispositions.length
      ? `<div class="detail-meta detail-dispositions">${dispositions.map(d =>
          `<span class="detail-disposition"${d.text ? ` title="${esc(d.text)}"` : ''}>${esc(d.name)}</span>`
        ).join('')}</div>`
      : '';

    // Banner layout mirrors the unit datasheet header: a .detail-banner-row flex
    // row (name + points) over a full-width row. The wrapper is REQUIRED —
    // .detail-header.detail-banner is display:block (css/detail-pane.css),
    // so without it the points stack drops below the name instead of aligning
    // right. "Detachment" rides above the name as an eyebrow, which gives the
    // block a kind → name → dispositions hierarchy instead of three stacked
    // rows of same-size text.
    let html = `<div class="unit-detail-content unit-detail-rule" data-detail-kind="detachment">
      <div class="detail-header detail-banner detail-banner-rule">
        <div class="detail-banner-row">
          <div class="detail-header-main">
            <div class="detail-rule-kind detail-eyebrow">Detachment</div>
            <div class="detail-name">${esc(det.name)}</div>
            <div class="detail-name-underline detail-name-underline-gold"></div>
          </div>
          ${ptsBadge}
        </div>
        ${dispoRow ? `<div class="detail-banner-full">${dispoRow}</div>` : ''}
      </div>`;

    if (rules.length) {
      html += `<div class="detail-section"><div class="detail-section-title">Detachment Rule${rules.length > 1 ? 's' : ''}</div>`;
      rules.forEach(r => {
        html += `<div class="detail-detachment-block detail-detachment-card">${
          r.name && r.name !== det.name ? `<div class="detail-detachment-subname">${esc(r.name)}</div>` : ''
        }<p class="detail-detachment-text">${UI.mdRich(r.description || '')}</p></div>`;
      });
      html += `</div>`;
    }

    if (enhancements.length) {
      html += `<div class="detail-section"><div class="detail-section-title">Enhancements</div>`;
      enhancements.forEach(e => {
        html += `<div class="detail-detachment-card enh-card">
          <div class="enh-card-head">
            <span class="enh-card-name">${esc(e.name)}</span>
            ${e.pts ? `<span class="enh-card-pts">+${esc(String(e.pts))} pts</span>` : ''}
          </div>
          <p class="detail-detachment-text">${UI.mdRich(e.description || '')}</p>
        </div>`;
      });
      html += `</div>`;
    }

    if (strats.length) {
      html += `<div class="detail-section"><div class="detail-section-title detail-section-title-strat">Stratagems</div>`;
      strats.forEach(s => {
        const badges = [];
        UI.stratPhases(s).forEach(p => badges.push(`<span class="strat-phase-badge">${esc(p)}</span>`));
        if (s.cp != null) badges.push(`<span class="cp-badge strat-cp-badge">${esc(String(s.cp))} CP</span>`);
        html += `<div class="detail-detachment-card strat-card">
          <div class="strat-card-head">
            <span class="strat-card-name">${esc(s.name)}</span>
            ${badges.join('')}
          </div>
          ${stratSectionsHtml(s.description, esc)}
        </div>`;
      });
      html += `</div>`;
    }

    if (!rules.length && !enhancements.length && !strats.length) {
      html += `<div class="detail-section"><p class="strat-section-empty">No rules text available yet.</p></div>`;
    }
    html += `</div>`;
    panel.insertAdjacentHTML('beforeend', html);
  };

  UI.clearUnitDetail = function () {
    const panel = document.getElementById('unit-detail-panel');
    const existing = panel.querySelector('.unit-detail-content');
    if (existing) existing.remove();
    const empty = document.getElementById('unit-detail-empty');
    if (empty) empty.style.display = '';
  };
})();
