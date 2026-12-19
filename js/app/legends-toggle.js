// app/legends-toggle.js — opt-in visibility toggle for [Legends] units.
// Two visible switches share the one yaab_show_legends pref: the "Legends"
// checkbox chip in the Units pane's filter bar (below) and the Settings
// drawer's "Show Legends units" row. The 'L' toolbar action is registered
// but never mounted (index.js allow-lists the top-bar shelf); the drawer
// calls its onClick.
(function () {
  const App = window.App = window.App || {};
  if (!App.hooks) return;

  const LS_KEY = 'yaab_show_legends';
  const BTN_ID = 'yaab-btn-legends';

  let showLegends = App.store.getRaw(LS_KEY) === '1';

  // Roster filter: hide Legends unless the toggle is on.
  App.hooks.rosterFilters.push(function (unit) {
    return showLegends || !unit || !unit.isLegends;
  });

  // Card-class contributor: adds LEGENDS corner badge via CSS ::after.
  App.hooks.cardClassContributors.push(function (unit) {
    return (unit && unit.isLegends) ? 'unit-card-legends' : null;
  });

  function updateButton() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    btn.classList.toggle('is-on', !!showLegends);
    btn.setAttribute('aria-pressed', showLegends ? 'true' : 'false');
    btn.title = showLegends
      ? 'Legends units: VISIBLE (click to hide)'
      : 'Show/hide Legends units';
  }

  function toggle() {
    showLegends = !showLegends;
    App.store.setRaw(LS_KEY, showLegends ? '1' : '0');
    updateButton();
    syncChip();
    if (typeof App.renderUnitRosterWithContext === 'function') {
      App.renderUnitRosterWithContext();
    }
  }

  // Toolbar icon: 'L' glyph with amber-glow active state when enabled.
  App.hooks.armyToolbarActions.push({
    id: BTN_ID,
    region: 'icon',
    label: 'L',
    ariaLabel: 'Legends toggle',
    title: 'Show/hide Legends units',
    onClick: toggle,
  });

  // Detail-panel indicator: watch #unit-detail-panel and inject a "LEGENDS —
  // casual play" tag next to .detail-name when the selected unit is Legends.
  function applyDetailTag() {
    const panel = document.getElementById('unit-detail-panel');
    if (!panel) return;
    const nameEl = panel.querySelector('.detail-name');
    const existing = panel.querySelector('.detail-legends-tag');
    const sel = App.state && App.state.selectedUnit;
    const isLeg = !!(sel && sel.isLegends && nameEl);
    if (!isLeg) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const tag = document.createElement('span');
    tag.className = 'detail-legends-tag';
    tag.textContent = 'LEGENDS — casual play';
    nameEl.insertAdjacentElement('afterend', tag);
  }

  function startDetailObserver() {
    const panel = document.getElementById('unit-detail-panel');
    if (!panel) return;
    const obs = new MutationObserver(function () { applyDetailTag(); });
    obs.observe(panel, { childList: true, subtree: true });
    applyDetailTag();
  }

  // ----- Units-pane chip ------------------------------------------------
  // A checkbox chip (fits-budget.js is the precedent). It is the persistent
  // pref, not a filter: the bar's × leaves it alone (its clearer only puts
  // back the .active class × strips) and it never counts as an active filter.
  function syncChip() {
    const label = document.querySelector('#roster-filter-chips .legends-chip');
    if (!label) return;
    const input = label.querySelector('input');
    if (input) input.checked = !!showLegends;
    label.classList.toggle('active', !!showLegends);
    label.title = showLegends ? 'Legends units shown (untick to hide)' : 'Show Legends units';
  }

  function injectChip(bar) {
    if (!bar || bar.querySelector('.legends-chip')) { syncChip(); return; }
    const label = document.createElement('label');
    label.className = 'filter-chip filter-chip-check legends-chip';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', 'Show Legends units');
    input.addEventListener('change', () => { if (input.checked !== showLegends) toggle(); });
    label.appendChild(input);
    label.appendChild(document.createTextNode('Legends'));
    const clearBtn = bar.querySelector('.filter-chips-clear');
    if (clearBtn) bar.insertBefore(label, clearBtn); else bar.appendChild(label);
    syncChip();
  }

  // roster.js builds the bar on first render, after bootstrap.
  let chipObserver = null;
  function installChipObserver() {
    if (chipObserver) { chipObserver.disconnect(); chipObserver = null; }
    const existing = document.getElementById('roster-filter-chips');
    if (existing) { injectChip(existing); return; }
    const center = document.getElementById('panel-center') || document.body;
    chipObserver = new MutationObserver(() => {
      const bar = document.getElementById('roster-filter-chips');
      if (!bar) return;
      injectChip(bar);
      chipObserver.disconnect(); chipObserver = null;
    });
    chipObserver.observe(center, { childList: true, subtree: true });
  }

  if (!Array.isArray(App.hooks.chipClearers)) App.hooks.chipClearers = [];
  if (!Array.isArray(App.hooks.modeChange))   App.hooks.modeChange   = [];
  App.hooks.chipClearers.push(syncChip);
  App.hooks.modeChange.push(function () {
    const bar = document.getElementById('roster-filter-chips');
    if (bar) injectChip(bar);
  });

  App.hooks.bootstrap.push(function () {
    updateButton();
    startDetailObserver();
    installChipObserver();
  });
})();
