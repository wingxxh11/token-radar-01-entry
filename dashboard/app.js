// Token Radar dashboard v5. Reads window.RADAR (data.js, written by main.ts from the same board
// board.json carries): the ranked pre-token board, the nested-validated calibration, and a detail
// view per protocol with its waterfall, TVL-quartile conformal 50%/80% bands and a farm plan whose
// tier expected values state their realism assumptions (10% community allocation, launch scenario
// weight, farmed-capital share, break-even allocation per tier). No network: the page recomputes
// each implied value from the published intercepts, exponent and tilts, so code and board can be
// checked against each other on screen.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchlistOnly: false, minImplied: 0, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }
  function fmtBand(row) { return fmtUsd(row.implied_low_usd) + ' - ' + fmtUsd(row.implied_high_usd); }
  function fmtBand50(row) { return fmtUsd(row.implied_p50_low_usd) + ' - ' + fmtUsd(row.implied_p50_high_usd); }
  function fmtEv(v) {
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    var sign = v < 0 ? '-' : '';
    var a = Math.abs(v);
    if (a < 100) return sign + '$' + a.toFixed(2);
    return sign + fmtUsd(a);
  }
  function fmtBe(t) { return (t.breakeven_allocation_pct > 100 ? '>100' : t.breakeven_allocation_pct) + '%'; }
  function coreTier(row) {
    for (var i = 0; i < row.farm_totals.tiers.length; i++) if (row.farm_totals.tiers[i].name === 'Core') return row.farm_totals.tiers[i];
    return row.farm_totals.tiers[0];
  }
  function tierNamed(row, name) {
    for (var i = 0; i < row.farm_totals.tiers.length; i++) if (row.farm_totals.tiers[i].name === name) return row.farm_totals.tiers[i];
    return coreTier(row);
  }
  // The farm verdict on a top-signal card: ranking is by implied value, farming pays by tier EV
  // at the stated 10% allocation; a negative verdict names the allocation that would make it pay.
  function verdictOf(row) {
    var core = coreTier(row);
    var committed = tierNamed(row, 'Committed');
    if (core.expected_value_usd > 0) return { text: 'Farmable at Core (10% allocation)', cls: 'ok' };
    if (committed.expected_value_usd > 0) return { text: 'Committed tier only at 10% allocation', cls: 'mid' };
    return { text: 'EV negative at 10% — pays at ' + fmtBe(core) + ' alloc', cls: 'neg' };
  }
  function quartileOf(row) {
    var cuts = DATA.calibration.conformal.cuts;
    return row.tvl_usd <= cuts[0] ? 0 : row.tvl_usd <= cuts[1] ? 1 : row.tvl_usd <= cuts[2] ? 2 : 3;
  }

  // The model, recomputed in the page from the published intercept, exponent and tilts: the detail
  // view shows it beside the board number, so a reader can verify the arithmetic.
  function impliedOf(row) {
    var m = DATA.model;
    var fam = null;
    for (var i = 0; i < DATA.calibration.families.length; i++) if (DATA.calibration.families[i].family === row.family) fam = DATA.calibration.families[i];
    var intercept = fam ? fam.intercept_usd : DATA.calibration.global_intercept_usd;
    var power = intercept * Math.exp(DATA.calibration.size_exponent * (Math.log(row.tvl_usd) - Math.log(m.reference_tvl)));
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + m.growth_weight * Math.tanh(growth / m.growth_scale);
    var age = row.age_days === null || row.age_days === undefined ? DATA.calibration.median_age_days : row.age_days;
    var ageMult = m.age_center + m.age_span * (1 - Math.exp(-Math.max(0, age) / m.age_tau_days));
    return Math.max(1, Math.round(power * growthMult * ageMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlistOnly = true;
    if (params.get('tab') === 'live' || params.get('tab') === 'method') state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    var min = Number(params.get('min'));
    if (isFinite(min) && min > 0) state.minImplied = min;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('watchlist', '1');
    if (state.minImplied > 0) params.set('min', String(state.minImplied));
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (r.implied_value_usd < state.minImplied) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, r.family, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'confidence') { av = a.confidence; bv = b.confidence; }
      else if (key === 'efficiency') { av = a.farm_efficiency; bv = b.farm_efficiency; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function radarMark() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '28');
    svg.setAttribute('height', '28');
    svg.setAttribute('viewBox', '0 0 34 34');
    svg.setAttribute('aria-hidden', 'true');
    [15, 10, 5].forEach(function (r) {
      var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', '17'); c.setAttribute('cy', '17'); c.setAttribute('r', String(r));
      c.setAttribute('fill', 'none'); c.setAttribute('stroke', '#2dd4bf'); c.setAttribute('stroke-opacity', '0.55'); c.setAttribute('stroke-width', '1.4');
      svg.appendChild(c);
    });
    var sweep = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    sweep.setAttribute('d', 'M17 17 L29 8 A15 15 0 0 1 31 19 Z');
    sweep.setAttribute('fill', '#2dd4bf'); sweep.setAttribute('fill-opacity', '0.35');
    svg.appendChild(sweep);
    var dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', '17'); dot.setAttribute('cy', '17'); dot.setAttribute('r', '2.4'); dot.setAttribute('fill', '#2dd4bf');
    svg.appendChild(dot);
    return svg;
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, radarMark(), el('span', { class: 'brand-name', html: 'Token <span>Radar</span>' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version }),
        el('span', { text: 'floor ' + fmtUsd(DATA.floor_usd) })
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    var bt = DATA.calibration.backtest[0];
    var flat = DATA.calibration.backtest.filter(function (b) { return b.method.indexOf('Flat') === 0; })[0];
    var intro = el('p');
    intro.appendChild(document.createTextNode('Implied value is '));
    intro.appendChild(el('b', { text: 'priced the way the market prices live tokens, then tested on them without peeking' }));
    intro.appendChild(document.createTextNode(': leave-one-out on ' + DATA.calibration.live_samples + ' live protocols it lands within 3x of the market cap ' + bt.within_3x_pct + '% of the time (flat 0.25x TVL: ' + flat.within_3x_pct + '%), model choice nested-validated. Strongest signal: '));
    intro.appendChild(el('b', { text: top ? top.name : '' }));
    intro.appendChild(document.createTextNode(' at ' + (top ? fmtUsd(top.implied_value_usd) : '') + ', 80% band ' + (top ? fmtBand(top) : '') + '. Open any row for its waterfall, bands and farm plan.'));
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.board_size + ' protocols with no token on record, ranked by what a token would be worth' }),
        intro
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'stat' }, el('span', { text: 'Ranked' }), el('b', { text: String(DATA.board_size) }), el('small', { text: DATA.early_size + ' early' })),
        el('div', { class: 'stat' }, el('span', { text: 'Backtest error' }), el('b', { text: bt.median_abs_log_error + ' log' }), el('small', { text: 'flat ' + flat.median_abs_log_error + ' · nested-validated' })),
        el('div', { class: 'stat' }, el('span', { text: '80% coverage' }), el('b', { text: DATA.calibration.conformal.coverage80_pct + '%' }), el('small', { text: 'quartile bands held-out · ' + bt.within_3x_pct + '% within 3x' }))
      )
    );
  }

  function hero() {
    var top5 = DATA.rows.slice(0, 5);
    return el('section', { class: 'hero', 'aria-label': 'Top five signals' },
      el('div', { class: 'hero-head' },
        el('h2', { text: 'Top signals' }),
        el('span', { class: 'sub', text: 'Cards are ranked by implied value (the board order); the verdict says whether farming pays at a stated 10% community allocation, and what allocation would make it pay.' })
      ),
      el('div', { class: 'hero-grid' }, top5.map(function (r) {
        var core = coreTier(r);
        var committed = tierNamed(r, 'Committed');
        var verdict = verdictOf(r);
        return el('button', { class: 'signal', type: 'button', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'signal-top' },
            el('span', { class: 'signal-rank', text: '#' + r.rank + (r.on_watchlist ? ' · watchlist' : ' · early') }),
            el('span', { class: 'signal-value num', text: fmtUsd(r.implied_value_usd) })
          ),
          el('span', { class: 'signal-name', text: r.name }),
          el('span', { class: 'signal-band num', text: '80% band ' + fmtBand(r) }),
          el('span', { class: 'verdict ' + verdict.cls, text: verdict.text }),
          el('span', { class: 'signal-meta', text: 'Core EV ' + fmtEv(core.expected_value_usd) + ' · Committed EV ' + fmtEv(committed.expected_value_usd) })
        );
      }))
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var maxImplied = DATA.rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 0);
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search protocols', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var watchBox = el('input', { type: 'checkbox', id: 'watchlist-only' });
    watchBox.checked = state.watchlistOnly;
    watchBox.addEventListener('change', function () { state.watchlistOnly = watchBox.checked; writeHash(); render(); });
    var slider = el('input', { type: 'range', id: 'min-implied', min: '0', max: String(maxImplied), step: '1000000', value: String(state.minImplied), 'aria-label': 'Minimum implied value' });
    var sliderOut = el('span', { class: 'sub', text: state.minImplied > 0 ? 'at least ' + fmtUsd(state.minImplied) : 'any value' });
    slider.addEventListener('input', function () { state.minImplied = Number(slider.value); sliderOut.textContent = state.minImplied > 0 ? 'at least ' + fmtUsd(state.minImplied) : 'any value'; writeHash(); render(); });
    var sortSelect = el('select', { id: 'sort', 'aria-label': 'Sort the board' },
      [['implied', 'Implied value'], ['efficiency', 'Farm efficiency'], ['confidence', 'Confidence'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Age']].map(function (o) {
        return el('option', { value: o[0], text: o[1], selected: o[0] === state.sort ? 'selected' : null });
      })
    );
    sortSelect.addEventListener('change', function () { state.sort = sortSelect.value; state.dir = -1; writeHash(); render(); });
    function tabButton(tab, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === tab ? 'true' : 'false', text: label, onclick: function () { state.tab = tab; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('label', { for: 'sort', text: 'Sort by' }), sortSelect),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'Watchlist' }), el('label', { class: 'check', for: 'watchlist-only' }, watchBox, 'Watchlist only')),
      el('div', { class: 'field' }, el('label', { for: 'min-implied', text: 'Implied value' }), el('span', { class: 'slider-row' }, slider, sliderOut)),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'View' }), el('div', { class: 'tabs' }, tabButton('pre-token', 'Board'), tabButton('live', 'Live tokens'), tabButton('method', 'Method'))),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? filteredRows().length + ' of ' + DATA.board_size + ' rows' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : 'backtest and calibration' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function confidenceDot(c) {
    var cls = c >= 80 ? 'conf high' : c >= 65 ? 'conf mid' : 'conf low';
    return el('span', { class: cls, title: 'Confidence ' + c + ' of 100: family sample size, family backtest error and record completeness' }, el('i', { 'aria-hidden': 'true' }), el('span', { class: 'num', text: ' ' + c }));
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search, widen the value slider, or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; state.minImplied = 0; writeHash(); render(); } })
      ));
    }
    var max = DATA.rows[0] ? DATA.rows[0].implied_value_usd : 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank' + (r.rank <= 10 ? ' top' : ''), text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: r.family + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', null, r.on_watchlist ? el('span', { class: 'badge', text: 'watchlist' }) : el('span', { class: 'badge early', text: 'early' })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, confidenceDot(r.confidence)),
        el('td', null, el('span', { class: 'num', text: fmtUsd(r.farm_totals.capital_usd) + ' · ' + r.farm_totals.hold_days + 'd' }),
          el('div', { class: 'bandline num', text: 'EV ' + fmtEv(coreTier(r).expected_value_usd) + ' · elig ' + Math.round(coreTier(r).eligibility_probability * 100) + '% · pays at ' + fmtBe(coreTier(r)) + ' alloc' })),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        ), el('div', { class: 'bandline num', text: '80% ' + fmtBand(r) }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols ranked by backtested implied value, each with its TVL-quartile 80% band and Core-tier farm EV at a stated 10% allocation. Select a row for its waterfall, bands, signals and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            el('th', { scope: 'col', text: 'Set' }),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('confidence', 'Confidence'),
            sortHeader('efficiency', 'Farm cost'),
            sortHeader('implied', 'Implied value')
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      var within = Math.abs(r.loo_error_pct) <= 100;
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'status live', text: 'trades' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: r.family + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(r.ratio) }),
        el('td', { class: 'num', text: fmtUsd(r.loo_predicted_usd) }),
        el('td', { class: 'num ' + (within ? 'pos' : 'neg'), text: (r.loo_error_pct > 0 ? '+' : '') + r.loo_error_pct + '%' })
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'These protocols already trade, so their market cap is a fact, not a model. The last two columns price each with a model fitted without it (leave-one-out). Legacy versions whose TVL migrated to a successor are where TVL pricing breaks; the error column shows it instead of hiding it.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Status' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'TVL' }),
            el('th', { scope: 'col', text: 'Market cap' }),
            el('th', { scope: 'col', text: 'Mcap / TVL' }),
            el('th', { scope: 'col', text: 'Model, held out' }),
            el('th', { scope: 'col', text: 'Error' })
          )),
          tbody
        )
      )
    );
  }

  function methodView() {
    var c = DATA.calibration;
    var m = DATA.model;
    var r = c.research;
    var conf = c.conformal;
    function trow(cells, cls) {
      return el('tr', cls ? { class: cls } : null, cells.map(function (cell) {
        return el('td', cell[1] ? { class: 'num', text: cell[0] } : { text: cell[0] });
      }));
    }
    function theadRow(labels) {
      return el('thead', null, el('tr', null, labels.map(function (l) { return el('th', { scope: 'col', text: l }); })));
    }
    function tbodyOf(rows) { return el('tbody', null, rows); }
    var btBody = tbodyOf(c.backtest.map(function (row, i) {
      return trow([[row.method], [String(row.median_abs_log_error), 1], [row.within_2x_pct + '%', 1], [row.within_3x_pct + '%', 1], [String(row.mean_abs_log_error), 1], [String(row.rmse), 1]], i === 0 ? 'bt-best' : '');
    }));
    var famBody = tbodyOf(c.families.map(function (f) {
      return trow([[f.family], [String(f.live_samples), 1], [fmtUsd(f.intercept_usd), 1], [fmtMult(f.multiple_at_reference), 1], [fmtMult(f.ratio_p25) + ' - ' + fmtMult(f.ratio_p75), 1], [String(f.loo_median_abs_log_error), 1], [f.loo_within_3x_pct + '%', 1], [(f.loo_bias > 0 ? '+' : '') + f.loo_bias, 1]]);
    }));
    var qBody = tbodyOf(c.quartiles.map(function (q) {
      return trow([[q.label], [fmtUsd(q.tvl_low_usd) + ' - ' + fmtUsd(q.tvl_high_usd), 1], [String(q.live_samples), 1], [String(q.median_abs_log_error), 1], [q.within_3x_pct + '%', 1]]);
    }));
    var qbRows = conf.quartiles.map(function (q) {
      return trow([[q.label], [fmtUsd(q.tvl_low_usd) + ' - ' + fmtUsd(q.tvl_high_usd), 1], [String(q.live_samples), 1], [String(q.q50), 1], [String(q.q80), 1], [q.nested_cov80_global_pct + '% → ' + q.nested_cov80_quartile_pct + '%', 1], [q.nested_cov50_global_pct + '% → ' + q.nested_cov50_quartile_pct + '%', 1], ['x' + q.nested_span80_global + ' → x' + q.nested_span80_quartile, 1]]);
    });
    qbRows.push(trow([['All live tokens'], ['global q ' + conf.q50 + ' / ' + conf.q80, 1], [String(conf.residuals), 1], [String(conf.q50), 1], [String(conf.q80), 1], [conf.global_coverage80_pct + '% → ' + conf.coverage80_pct + '%', 1], [conf.global_coverage50_pct + '% → ' + conf.coverage50_pct + '%', 1], ['x' + conf.global_span80_median + ' → x' + conf.quartile_span80_median, 1]], 'bt-best'));
    var qbBody = tbodyOf(qbRows);
    var rejBody = tbodyOf(r.rejected.map(function (x) {
      return trow([[x.method], [String(x.median_abs_log_error), 1], [x.within_3x_pct + '%', 1]]);
    }));
    return el('div', { class: 'method' },
      el('section', { class: 'card wide' },
        el('h2', { text: 'How implied value is computed' }),
        el('div', { class: 'formula', html: 'implied = round( <b>family_intercept x (tvl / ' + fmtUsd(m.reference_tvl) + ')^' + c.size_exponent.toFixed(4) + '</b> x growth_tilt x age_tilt )<br>family_intercept = exp( w x IQM(family residuals) + (1 - w) x IQM(global residuals) ), &nbsp;w = n / (n + ' + m.shrink_k + ')<br>growth_tilt = 1 + ' + m.growth_weight + ' x tanh(clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / ' + m.growth_scale + ') &nbsp;·&nbsp; age_tilt = ' + m.age_center + ' + ' + m.age_span + ' x (1 - exp(-age_days / ' + m.age_tau_days + '))' }),
        el('p', { class: 'sub', text: 'The estimator is a size-adjusted power law, because market-cap-to-TVL falls as TVL grows: a $3B protocol is not priced like thirty $100M ones. The exponent (' + c.size_exponent.toFixed(4) + ') is a robust Huber fit clamped to [' + m.exponent_min + ', ' + m.exponent_max + ']; a wider clamp degraded the largest quartile and was rejected. Each family intercept is the interquartile mean of its log residuals - the mean of the middle half - shrunk toward the global interquartile mean by sample size: with 8 to 22 live tokens per family, a plain median lets one or two extremes move a family price. Growth and age are bounded tilts (TVL moves with prices too, so a one-week spike is damped); an unlisted age uses the snapshot median, ' + Math.round(c.median_age_days) + ' days. The peer-multiple base in the detail view is a contrast only: the blend weight was fixed at 1.0 by the nested procedure.' }),
        el('p', { class: 'sub', text: 'Why a fixed configuration? v2 selected its blend weight on the folds it reported, which flatters the result: nested re-selection puts v2 at ' + r.v2_nested_median_abs_log_error + ' median log error, not the ' + c.backtest[2].median_abs_log_error + ' it reported. This radar ships one configuration chosen by the nested procedure, unchanged since v3; v4 changed only the uncertainty bands and v5 only the farm economics. The table reports both measurements.' })
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'Backtest on ' + c.live_samples + ' live tokens' }),
        el('div', { class: 'table-wrap flat' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Median absolute log error is the typical miss in log space (0.69 is a 2x miss); lower is better. Row 1: shipped configuration, leave-one-out. Row 2: the selection procedure, nested. Row 3: v2, same folds. The Live tokens tab shows row 1 per protocol.' }),
            theadRow(['Method', 'Median |log error|', 'Within 2x', 'Within 3x', 'Mean |log err|', 'RMSE']),
            btBody
          )
        ),
        el('p', { class: 'sub', text: 'The shipped estimator improves on v2 on every metric on the same folds (median ' + c.backtest[0].median_abs_log_error + ' vs ' + c.backtest[2].median_abs_log_error + ', within-3x ' + c.backtest[0].within_3x_pct + '% vs ' + c.backtest[2].within_3x_pct + '%). Read the paired comparison honestly: the median per-token improvement is ' + r.paired_median_improvement + ' log units, bootstrap 95% interval [' + r.paired_ci_low + ', ' + r.paired_ci_high + '], ' + r.paired_wins + ' wins against ' + r.paired_losses + ' losses - consistent, not decisive. v5 keeps this estimator exactly and spends its change on farm realism: a stated allocation share, launch scenario weight and break-even allocation per tier.' })
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'Farm economics: stated realism, not hidden optimism' }),
        el('div', { class: 'formula', html: 'tier EV = <b>implied x 10% allocation x (capital / farmed capital) x launch weight x eligibility</b> - gas drag - slippage<br>farmed capital = 10% of TVL assumed actively farming &nbsp;·&nbsp; break-even allocation = costs / (implied x capital share x launch weight x eligibility)' }),
        el('p', { class: 'sub', text: 'An EV that priced a position share of the whole implied value would assume 100% of a launch reaches farmers and that every protocol launches; it would flatter every plan by an order of magnitude. v5 states the assumptions instead: a 10% community allocation (large distributions have used 5-15% of supply), a launch scenario weight rising with age and size - a scenario dial, not a forecast - and a farmed-capital denominator, because a position share is of farmed capital, not TVL: thinner farming raises the share, a crowded points farm dilutes it. Each tier prints the allocation it needs to break even, so the decision number survives disagreement with the 10% assumption. Eligibility (age, chains, momentum) prices whether a genuinely farmed wallet survives sybil filtering; gas and slippage are stated per chain and position size in every detail view.' })
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'Uncertainty: TVL-quartile conformal bands' }),
        el('div', { class: 'formula', html: 'band(level) = implied x exp( ± q<sub>quartile</sub>(level) ), &nbsp;q = the ceil((n + 1) x level)-th smallest |log(pred / actual)| over that TVL quartile leave-one-out residuals<br>quartile cuts (live-token TVL quartiles): <b>' + conf.cuts.map(function (x) { return fmtUsd(x); }).join(' · ') + '</b> &nbsp;·&nbsp; global reference q50 = ' + conf.q50 + ', q80 = ' + conf.q80 }),
        el('div', { class: 'table-wrap flat' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Nested coverage by TVL quartile: global band → shipped quartile band. Each token is judged by a band built from other tokens residuals only. The global band under-covers small protocols and over-covers Q3; quartile bands hold every quartile near nominal at a ' + Math.round((conf.quartile_span80_median / conf.global_span80_median - 1) * 100) + '% wider median 80% span (50% span x' + conf.global_span50_median + ' → x' + conf.quartile_span50_median + ').' }),
            theadRow(['Quartile', 'TVL range', 'Live n', 'q50', 'q80', '80% coverage', '50% coverage', 'Median 80% span']),
            qbBody
          )
        ),
        el('p', { class: 'sub', text: 'Bands come from the model own held-out residuals, inheriting its real miss rate. Q1 pays for its 80% with a wide span (x' + conf.quartiles[0].span80 + '): small protocols carry a fat tail of large misses, and the band prints that instead of hiding it behind the global width. Per-family Mondrian bands stay rejected (' + r.mondrian_coverage_pct + '% at wider spans; 8 to 22 residuals cannot pin a quantile); TVL quartiles hold about 30 each. Bands state uncertainty only - they never move the rank.' })
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'Family calibration' }),
        el('div', { class: 'table-wrap flat' },
          el('table', null,
            el('caption', { class: 'sub', text: 'The intercept is the implied value at the ' + fmtUsd(m.reference_tvl) + ' reference size before tilts. Bias is the median signed log error: positive means the model tends to overprice that family.' }),
            theadRow(['Family', 'Live n', 'Intercept @ ref', 'Multiple', 'Ratio IQR', 'LOO med err', 'Within 3x', 'Bias']),
            famBody
          )
        ),
        el('p', { class: 'sub', text: 'Credit and Other protocols price hardest (median errors ' + c.families.filter(function (f) { return f.family === 'Credit'; })[0].loo_median_abs_log_error + ' and ' + c.families.filter(function (f) { return f.family === 'Other protocols'; })[0].loo_median_abs_log_error + '): lending caps swing with rate and collateral cycles the snapshot does not carry, and Other is a residual bucket. RWA and stable wrappers price tightest (' + c.families.filter(function (f) { return f.family === 'RWA & stable'; })[0].loo_median_abs_log_error + '), so their rows earn higher confidence at the same evidence.' })
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'Accuracy by size, and the watchlist caveat' }),
        el('div', { class: 'table-wrap flat' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Leave-one-out error by TVL quartile of the live set. The watchlist median TVL is about $153M (Q4): read watchlist rows with their quartile band, not the point estimate. The estimator gains over v2 concentrate in Q1-Q2.' }),
            theadRow(['Quartile', 'TVL range', 'Live n', 'Median |log error|', 'Within 3x']),
            qBody
          )
        )
      ),
      el('section', { class: 'card wide' },
        el('h2', { text: 'What was tried and rejected' }),
        el('div', { class: 'table-wrap flat' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Fourteen candidates, one nested procedure; these lost. With ' + c.live_samples + ' live tokens in 8 families, flexible models spend capacity on family noise: features carry little signal beyond size plus family, and intercept aggregation is where the remaining signal lives. Selecting on reported folds inflated edges by about 0.14 median log units, which is why the nested row is the one to trust.' }),
            theadRow(['Candidate (nested)', 'Median |log error|', 'Within 3x']),
            rejBody
          )
        ),
        el('p', { class: 'sub', text: 'Limits: the snapshot carries no fees, revenue, unlocks or holder data, so pricing is TVL-based with stated uncertainty. Implied value is a launch market-cap equivalent, not an FDV (detail views state the FDV range at a 15-30% float). TVL is DefiLlama accounting - committed capital, not revenue - and no token on record is not proof none exists. Farm EV states its realism assumptions instead of hiding them: a 10% community allocation, an age/size launch scenario weight, and a break-even allocation per tier.' })
      )
    );
  }

  function categoryChart() {
    var totals = new Map();
    DATA.rows.forEach(function (r) {
      totals.set(r.family, (totals.get(r.family) || 0) + r.implied_value_usd);
    });
    var entries = Array.from(totals.entries()).sort(function (a, b) { return b[1] - a[1]; });
    var max = entries.length ? entries[0][1] : 1;
    return el('section', { class: 'card' },
      el('h2', { text: 'Where the implied value sits' }),
      el('p', { class: 'sub', text: 'Total implied value by pricing family. A family can lead on one giant or on many mid-sized protocols; the board separates them row by row.' }),
      el('div', { class: 'chart' }, entries.map(function (e) {
        return el('div', { class: 'chart-row' },
          el('span', { text: e[0] }),
          el('span', { class: 'track', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((e[1] / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(e[1]) })
        );
      }))
    );
  }

  function efficiencyCard() {
    var best = DATA.rows.slice().sort(function (a, b) { return b.farm_efficiency - a.farm_efficiency; }).slice(0, 5);
    return el('section', { class: 'card' },
      el('h2', { text: 'Best expected value per farm-week' }),
      el('p', { class: 'sub', text: 'Core-tier expected value per dollar-week at the stated 10% allocation: the position share of farmed capital, scaled by launch weight and eligibility, less gas drag and slippage. Small, early protocols win: the same points cost less where competition is thin. Sort by Farm efficiency for all ' + DATA.board_size + '.' }),
      el('div', { class: 'movers' }, best.map(function (r) {
        return el('button', { class: 'mover', type: 'button', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'rank top', text: '#' + r.rank }),
          el('span', { class: 'mover-name', text: r.name }),
          el('span', { class: 'num', text: 'EV ' + fmtEv(coreTier(r).expected_value_usd) }),
          el('span', { class: 'num pos', text: 'eff ' + r.farm_efficiency })
        );
      })),
      el('p', { class: 'sub', text: 'Reading the board: watchlist rows (amber) clear the house floor of ' + fmtUsd(DATA.floor_usd) + ' TVL; early rows (teal) sit below it or outside the house rule, priced by the same model. Farm rows whose band low end still pays for the weeks and whose EV survives gas at an allocation you believe.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function waterRow(label, value, maxValue, suffix) {
    var width = Math.max(2, Math.round((Math.abs(value) / maxValue) * 100));
    return el('div', { class: 'water-row' },
      el('span', { text: label }),
      el('span', { class: 'track', 'aria-hidden': 'true' }, el('i', { style: 'width:' + width + '%' })),
      el('span', { class: 'num', text: suffix })
    );
  }

  function tiltRow(label, mult) {
    var width = Math.max(2, Math.min(100, Math.round(50 + (mult - 1) * 250)));
    return el('div', { class: 'water-row' },
      el('span', { text: label }),
      el('span', { class: 'track tilt', 'aria-hidden': 'true' }, el('i', { class: mult < 1 ? 'down' : '', style: 'width:' + width + '%' })),
      el('span', { class: 'num', text: fmtMult(mult) })
    );
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row);
    var agrees = recomputed === row.implied_value_usd;
    var totals = row.farm_totals;
    var scenario = [0.05, 0.1, 0.15].map(function (share) {
      var pool = row.implied_value_usd * share;
      var perThousand = pool / Math.max(1, row.tvl_usd) * 1000;
      return el('div', null,
        el('span', { text: 'If ' + Math.round(share * 100) + '% of supply went to farmers' }),
        el('b', { class: 'num', text: fmtUsd(pool) + ' pool, ~' + fmtUsd(perThousand) + ' per $1k farmed' })
      );
    });
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · percentile ' + row.percentile + ' · farm efficiency ' + row.farm_efficiency }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: row.family + ' (' + (row.category || 'Other') + ') on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + (row.on_watchlist ? ' · on the watchlist' : ' · early radar row') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    var maxBase = Math.max(row.base_power_usd, row.base_linear_usd, row.implied_value_usd);
    var core = coreTier(row);
    var loLog = Math.log(Math.max(1, row.implied_low_usd));
    var hiLog = Math.log(Math.max(2, row.implied_high_usd));
    function bandPos(v) { return Math.max(0, Math.min(100, ((Math.log(Math.max(1, v)) - loLog) / (hiLog - loLog)) * 100)); }
    var bandBar = el('div', { class: 'bandbar', 'aria-hidden': 'true' },
      el('i', { class: 'bandbar-50', style: 'left:' + bandPos(row.implied_p50_low_usd).toFixed(1) + '%;width:' + Math.max(1, bandPos(row.implied_p50_high_usd) - bandPos(row.implied_p50_low_usd)).toFixed(1) + '%' }),
      el('i', { class: 'bandbar-point', style: 'left:' + bandPos(row.implied_value_usd).toFixed(1) + '%' })
    );
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value, step by step' }),
      el('div', { class: 'water' },
        waterRow('Family power-law base', row.base_power_usd, maxBase, fmtUsd(row.base_power_usd)),
        waterRow('Peer-multiple base (contrast)', row.base_linear_usd, maxBase, fmtUsd(row.base_linear_usd)),
        tiltRow('Growth tilt', row.growth_multiplier),
        tiltRow('Age tilt', row.age_multiplier)
      ),
      el('div', null,
        bandBar,
        el('div', { class: 'bandbar-labels' },
          el('span', { class: 'num', text: fmtUsd(row.implied_low_usd) }),
          el('span', { text: '80% band · inner: 50% band · marker: implied ' + fmtUsd(row.implied_value_usd) }),
          el('span', { class: 'num', text: fmtUsd(row.implied_high_usd) })
        )
      ),
      el('div', { class: 'kv' }, [
        ['TVL', fmtUsd(row.tvl_usd)],
        ['7d growth', fmtPct(row.change_7d), row.change_7d !== null && row.change_7d < 0 ? 'neg' : 'pos'],
        ['Age, no token', fmtAge(row.age_days)],
        ['Multiple', fmtMult(row.effective_multiple)],
        ['Implied value', fmtUsd(row.implied_value_usd)],
        ['Recomputed here', fmtUsd(recomputed)],
        ['80% band ' + DATA.calibration.conformal.quartiles[quartileOf(row)].label, fmtBand(row)],
        ['50% band ' + DATA.calibration.conformal.quartiles[quartileOf(row)].label, fmtBand50(row)],
        ['FDV', fmtUsd(row.fdv_low_usd) + ' - ' + fmtUsd(row.fdv_high_usd)],
        ['Eligibility', Math.round(core.eligibility_probability * 100) + '%'],
        ['Launch weight', Math.round(core.launch_probability * 100) + '%'],
        ['Core EV / $1k-wk', fmtEv(core.ev_per_dollar_week * 1000)],
        ['Confidence', row.confidence + ' / 100'],
        ['Evidence', row.evidence + ' / 100']
      ].map(function (kv) {
        return el('div', null, el('span', { text: kv[0] }), el('b', { class: 'num' + (kv[2] ? ' ' + kv[2] : ''), text: kv[1] }));
      })),
      el('p', { class: 'sub', text: agrees ? 'Recomputed here from the published ' + row.family + ' intercept, exponent and tilts, landing on the board.json number. Bands use the ' + DATA.calibration.conformal.quartiles[quartileOf(row)].label + ' TVL-quartile quantiles (q50 ' + DATA.calibration.conformal.quartiles[quartileOf(row)].q50 + ', q80 ' + DATA.calibration.conformal.quartiles[quartileOf(row)].q80 + '), which covered ' + DATA.calibration.conformal.quartiles[quartileOf(row)].nested_cov80_quartile_pct + '% of that quartile live tokens at the 80% level, nested (Method tab). FDV assumes a 15-30% float.' : 'The recomputation differs from the board, which would mean stale data; treat the board number as the claim.' })
    ));
    var signalsSection = el('section', { class: 'detail-section' },
      el('h3', { text: 'Eligibility signals' }),
      el('ul', { class: 'signals' }, row.signals.map(function (s) { return el('li', { text: s }); }))
    );
    var scenarioSection = el('section', { class: 'detail-section' },
      el('h3', { text: 'What farming could be worth' }),
      el('div', { class: 'scenario' }, scenario),
      el('p', { class: 'sub', text: 'The middle row is the 10% allocation the tier EVs use, before launch weight and eligibility. Real allocations weight capital x days and sustained activity, and no launch is promised: treat the 5% row as the stress case and the break-even line in the farm plan as the decision number.' })
    );
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('div', { class: 'tiers' }, totals.tiers.map(function (t) {
        return el('div', { class: 'tier' + (t.name === 'Core' ? ' core' : '') },
          el('span', { text: t.name }),
          el('b', { class: 'num', text: fmtUsd(t.capital_usd) }),
          el('small', { text: 'gas drag ' + fmtEv(t.gas_drag_usd) + ' · slippage ' + t.slippage_pct + '% · ' + t.weekly_minutes + ' min/week' }),
          el('small', { class: 'tier-ev', text: 'eligibility ' + Math.round(t.eligibility_probability * 100) + '% · launch weight ' + Math.round(t.launch_probability * 100) + '% · EV ' + fmtEv(t.expected_value_usd) + ' (' + fmtEv(t.ev_per_dollar_week * 1000) + '/$1k-wk) · breaks even at ' + fmtBe(t) + ' allocation' })
        );
      })),
      el('p', { class: 'sub', text: 'EV = implied value x 10% allocation x (capital / farmed capital) x launch weight x eligibility, less gas drag and slippage. Both 10%s are stated assumptions: large distributions have used 5-15% of supply, and farmed capital is taken as 10% of TVL actively farming. Each tier shows the allocation it needs to break even, so re-price at your own numbers. Launch weight rises with age and size and is a scenario dial, not a forecast. Your share is of farmed capital, not TVL: thinner farming raises your share, a crowded points farm dilutes it. Gas by chain (Ethereum $12 + $4/wk, L2 $2 + $0.50, Solana $1 + $0.20); slippage 2.5 x sqrt(capital / TVL) capped 0.2-8%.' }),
      el('div', { class: 'totals' },
        el('span', { class: 'chip', html: 'hold <b>' + totals.hold_days + ' days</b>' }),
        el('span', { class: 'chip', html: 'gas about <b>' + fmtUsd(totals.gas_usd) + '</b>' }),
        el('span', { class: 'chip', html: 'farm efficiency <b>' + row.farm_efficiency + ' / 100</b>' })
      ),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('div', null, el('b', { text: action }), el('div', { class: 'chips' }, el('span', { class: 'chip', text: tail }))));
      })),
      el('p', { class: 'sub', text: 'One genuine wallet, activity spread over weeks, distinct product surfaces: that is what survives sybil filtering. Keep a farm log of wallet, dates and transactions, and never pay a fee to claim an airdrop.' })
    ));
    dialog.appendChild(signalsSection);
    dialog.appendChild(scenarioSection);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Source: ' + DATA.source + '. Every figure on this page derives from that sealed snapshot; nothing is fetched at runtime.' }),
      el('p', { text: 'No token on record in DefiLlama index is not proof none exists. Implied values are estimates, not prices; farming carries contract and market risk - size positions so a total loss is survivable.' })
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre-token') shell.appendChild(hero());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') {
      shell.appendChild(boardTable());
      shell.appendChild(el('div', { class: 'grid2' }, categoryChart(), efficiencyCard()));
    } else if (state.tab === 'live') {
      shell.appendChild(liveTable());
    } else {
      shell.appendChild(methodView());
    }
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
    if (e.key === '/' && !dialog.open) {
      var target = e.target;
      var typing = target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');
      if (!typing) {
        var search = document.getElementById('q');
        if (search) { e.preventDefault(); search.focus(); }
      }
    }
  });
})();
