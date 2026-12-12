// ui/army-role.js — the allegiance picker and Warlord toggle for an open army entry, plus their badges on the army list (docs/CONDITIONAL-KEYWORDS.md).
//
// The picker shows on an entry whose unit has an ACTIVE allegiance group
// (`unit.allegiance`; a group with a `detachment` exists only while that
// detachment is selected): one toggle button per option, pressing the pressed
// one clears it. Never defaulted (owner, 2026-12-12); an unpicked mandatory
// group is a validation warning (App.allegianceWarnings). The Warlord toggle
// shows on an entry whose EFFECTIVE keywords include CHARACTER; the army has
// one warlord (`army.warlordEntryId`), so pressing it on another entry moves it.
//
// Hook-first: a MutationObserver on #unit-detail-panel mounts the widget in
// the Details pane's add box after each detail render (custom-names.js does
// the same), and one on #army-entry-list adds the badges after each list
// render. Both write through Army.setAllegiance / Army.setWarlord, save, and
// re-render the list and the open detail so keyword chips, enhancement
// eligibility and the composition banner follow.
(function () {
  const App = window.App = window.App || {};
  if (!App.hooks) return;
  const UI = window.UI = window.UI || {};

  function openContext() {
    const s = App.state || {};
    const army = s.currentArmy;
    if (!army || s.selectedArmyEntryIndex == null || s.selectedUnit) return null;
    const entry = army.entries[s.selectedArmyEntryIndex];
    return entry ? { army, entry, index: s.selectedArmyEntryIndex } : null;
  }

  function isCharacter(entry, army) {
    return typeof App.hasEffectiveKeyword === 'function' && App.hasEffectiveKeyword(entry, 'Character', army);
  }

  function signature(ctx) {
    const st = App.entryAllegiance ? App.entryAllegiance(ctx.entry, ctx.army) : null;
    return [ctx.entry.entryId, ctx.entry.allegiance || '', ctx.army.warlordEntryId || '',
      st && st.active ? 'a' : '', isCharacter(ctx.entry, ctx.army) ? 'c' : ''].join('|');
  }

  function commit(ctx) {
    const s = App.state || {};
    if (s.armyManager && typeof s.armyManager.saveArmy === 'function') s.armyManager.saveArmy(ctx.army);
    if (UI.renderArmyList) UI.renderArmyList(ctx.army);
    const idx = ctx.army.entries.indexOf(ctx.entry);
    if (idx >= 0 && UI.renderUnitDetail) {
      const enh = typeof App.getActiveEnhancements === 'function' ? App.getActiveEnhancements() : [];
      UI.renderUnitDetail(ctx.entry.unitData, enh, ctx.entry.enhancements || []);
    }
  }

  function buildWidget(ctx) {
    const esc = UI.escapeHtml;
    const st = App.entryAllegiance ? App.entryAllegiance(ctx.entry, ctx.army) : null;
    const showAl = !!(st && st.active);
    const showWl = isCharacter(ctx.entry, ctx.army);
    if (!showAl && !showWl) return null;

    const wrap = document.createElement('div');
    wrap.className = 'army-role-widget';
    wrap.dataset.sig = signature(ctx);
    let html = '';
    if (showAl) {
      const al = st.al;
      const hints = [];
      if (al.mandatory) hints.push('Required.');
      if (al.min != null && al.max != null && al.min === al.max) hints.push('Exactly ' + al.min + ' units in the army.');
      else {
        if (al.min != null) hints.push('At least ' + al.min + ' units in the army.');
        if (al.max != null) hints.push('Up to ' + al.max + ' units in the army.');
      }
      if (al.options.some(o => o.wargear)) hints.push('Each choice equips its weapon.');
      html += '<div class="army-role-title">' + esc(al.group) + '</div>' +
        (hints.length ? '<div class="army-role-hint">' + esc(hints.join(' ')) + '</div>' : '') +
        '<div class="army-role-options" role="group" aria-label="' + esc(al.group) + '">' +
        al.options.map(o => {
          const on = st.option === o.name;
          const title = o.wargear ? 'Equips ' + o.wargear : (on ? 'Click again to clear' : '');
          return '<button type="button" class="btn btn-sm ' + (on ? 'btn-accent' : 'btn-outline') + ' army-role-opt"' +
            ' data-allegiance="' + esc(o.name) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
            (title ? ' title="' + esc(title) + '"' : '') + '>' + esc(o.name) + '</button>';
        }).join('') +
        '</div>';
    }
    if (showWl) {
      const on = App.isWarlord(ctx.entry, ctx.army);
      html += '<div class="army-role-title">Warlord</div>' +
        '<div class="army-role-options">' +
        '<button type="button" class="btn btn-sm ' + (on ? 'btn-accent' : 'btn-outline') + ' army-role-warlord"' +
        ' aria-pressed="' + (on ? 'true' : 'false') + '">' + (on ? 'Warlord' : 'Make Warlord') + '</button>' +
        '</div>';
    }
    wrap.innerHTML = html;

    wrap.addEventListener('click', (ev) => {
      const opt = ev.target.closest('.army-role-opt');
      const wl = ev.target.closest('.army-role-warlord');
      if (!opt && !wl) return;
      const idx = ctx.army.entries.indexOf(ctx.entry);
      if (idx < 0) return;
      if (opt) {
        const name = opt.dataset.allegiance;
        ctx.army.setAllegiance(idx, ctx.entry.allegiance === name ? '' : name);
      } else {
        ctx.army.setWarlord(App.isWarlord(ctx.entry, ctx.army) ? null : ctx.entry.entryId);
      }
      commit(ctx);
    });
    return wrap;
  }

  function injectDetailWidget(force) {
    const panel = document.getElementById('unit-detail-panel');
    if (!panel) return;
    const content = panel.querySelector('.unit-detail-content');
    const stale = panel.querySelector('.army-role-widget');
    const ctx = openContext();
    const host = content && content.getAttribute('data-detail-kind') === 'unit' ? content.querySelector('.detail-add-section') : null;
    if (!ctx || !host) { if (stale) stale.remove(); return; }
    if (stale && !force && stale.dataset.sig === signature(ctx) && host.contains(stale)) return;
    if (stale) stale.remove();
    const widget = buildWidget(ctx);
    if (widget) host.appendChild(widget);
  }

  // Badges on the army list: "Warlord" and the picked allegiance (only while
  // its group is active), in the entry's badge row.
  function decorateList() {
    const army = App.state && App.state.currentArmy;
    const list = document.getElementById('army-entry-list');
    if (!army || !list) return;
    const esc = UI.escapeHtml;
    list.querySelectorAll('li.army-entry[data-entry-id]').forEach((li) => {
      const entry = army.findByEntryId(li.dataset.entryId);
      li.querySelectorAll('.army-role-badge').forEach(b => b.remove());
      if (!entry) return;
      const badges = [];
      if (App.isWarlord(entry, army)) badges.push('<span class="army-enh-badge army-role-badge army-role-badge-warlord" title="Warlord">Warlord</span>');
      const st = App.entryAllegiance ? App.entryAllegiance(entry, army) : null;
      if (st && st.active && st.option) badges.push('<span class="army-enh-badge army-role-badge" title="' + esc(st.al.group) + '">' + esc(st.option) + '</span>');
      if (!badges.length) return;
      let row = li.querySelector('.army-enh-badges');
      if (!row) {
        row = document.createElement('div');
        row.className = 'army-enh-badges';
        const stats = li.querySelector('.army-entry-stats');
        const body = li.querySelector('.army-entry-body') || li;
        body.insertBefore(row, stats && stats.parentNode === body ? stats : null);
      }
      row.insertAdjacentHTML('afterbegin', badges.join(''));
    });
  }

  let detailObs = null, listObs = null;
  function install() {
    const panel = document.getElementById('unit-detail-panel');
    if (panel && !detailObs) {
      detailObs = new MutationObserver((recs) => {
        if (recs.some(r => r.type === 'childList' && r.addedNodes && r.addedNodes.length)) injectDetailWidget();
      });
      // subtree:false — the widget lands inside .detail-add-section, so its own
      // insert cannot retrigger this.
      detailObs.observe(panel, { childList: true, subtree: false });
    }
    const list = document.getElementById('army-entry-list');
    if (list && !listObs) {
      listObs = new MutationObserver((recs) => {
        if (recs.some(r => r.type === 'childList' && r.addedNodes && Array.from(r.addedNodes).some(n => n.nodeType === 1 && n.matches && n.matches('li.army-entry')))) decorateList();
      });
      // childList of the list only: the badges go inside an <li>, never retrigger.
      listObs.observe(list, { childList: true, subtree: false });
    }
    injectDetailWidget();
    decorateList();
  }

  // The roster's keyword chips and the open detail read effective keywords,
  // which follow the detachments; re-render the roster once per detachment
  // change while a chip is filtering (renderUnitRosterWithContext fires
  // selectionChange again, but the signature is unchanged by then).
  let lastDets = null;
  function onSelectionChange() {
    const army = App.state && App.state.currentArmy;
    const dets = army && Array.isArray(army.detachmentNames) ? army.detachmentNames.join('\u0001') : '';
    if (lastDets !== null && dets !== lastDets) {
      lastDets = dets;
      const chips = document.querySelectorAll('#roster-filter-chips .filter-chip.active, #roster-filter-chips .filter-chip.excluded');
      if (chips.length && typeof App.renderUnitRosterWithContext === 'function') App.renderUnitRosterWithContext();
      decorateList();
    }
    lastDets = dets;
    injectDetailWidget();
  }

  App.hooks.bootstrap.push(install);
  App.hooks.selectionChange.push(onSelectionChange);
  App.hooks.armyChange.push(function (_army, kind) {
    if (kind === 'render') return;   // fires before the list is rebuilt; the observer handles it
    injectDetailWidget();
    decorateList();
  });
})();
