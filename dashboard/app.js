(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows, live = R.live, cal = R.calibration, model = R.model;
  var root = document.getElementById('board');

  // ------------------------------------------------------------- formatting
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function compact(v) {
    var a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e12) return s + '$' + trim(a / 1e12) + 'T';
    if (a >= 1e9) return s + '$' + trim(a / 1e9) + 'B';
    if (a >= 1e6) return s + '$' + trim(a / 1e6) + 'M';
    if (a >= 1e3) return s + '$' + trim(a / 1e3) + 'K';
    return s + '$' + Math.round(a);
  }
  function trim(x) { return x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10); }
  function full(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
  function evFmt(v) {
    var a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a < 100) return s + '$' + a.toFixed(2);
    if (a < 10000) return s + '$' + Math.round(a).toLocaleString('en-US');
    return compact(v);
  }
  function pct1(v) { return (Math.round(v * 10) / 10) + '%'; }
  function ageFmt(days) {
    if (days == null) return '—';
    if (days >= 730) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function changeFmt(v) {
    if (v == null) return '—';
    var s = v > 0 ? '+' : '';
    return s + (Math.round(v * 10) / 10) + '%';
  }
  function core(row) { return row.farm_totals.tiers[1]; }
  function committed(row) { return row.farm_totals.tiers[2]; }
  function paysAt(tier) {
    return tier.breakeven_allocation_pct > 100 ? '>100' : String(tier.breakeven_allocation_pct);
  }
  function verdict(row) {
    var c = core(row), m = committed(row);
    if (c.expected_value_usd > 0) return { text: 'Farmable at Core (10% allocation)', cls: 'good' };
    if (m.expected_value_usd > 0) return { text: 'Committed tier only at 10% allocation', cls: 'mid' };
    return { text: 'EV negative at 10% — pays at ' + paysAt(c) + '% alloc', cls: 'bad' };
  }
  function quartileLabel(tvl) {
    var cuts = cal.conformal.cuts;
    if (tvl <= cuts[0]) return 'Q1 (smallest live TVLs)';
    if (tvl <= cuts[1]) return 'Q2';
    if (tvl <= cuts[2]) return 'Q3';
    return 'Q4 (largest live TVLs)';
  }

  // ------------------------------------------------------------------- state
  var params = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  var maxImplied = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 0);
  var state = {
    q: params.get('q') || '',
    p: params.get('p') || '',
    category: params.get('category') || '',
    chain: params.get('chain') || '',
    watchlist: params.get('watchlist') === '1',
    tab: params.get('tab') || 'board',
    sort: params.get('sort') || 'implied',
    dir: -1,
    min: Math.min(maxImplied, Math.max(0, Number(params.get('min')) || 0)),
  };
  if (['board', 'live', 'method'].indexOf(state.tab) === -1) state.tab = 'board';
  var SORTS = {
    implied: function (r) { return r.implied_value_usd; },
    efficiency: function (r) { return r.farm_efficiency; },
    confidence: function (r) { return r.confidence; },
    tvl: function (r) { return r.tvl_usd; },
    growth: function (r) { return r.change_7d == null ? -Infinity : r.change_7d; },
    age: function (r) { return r.age_days == null ? -1 : r.age_days; },
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    farm: function (r) { return core(r).expected_value_usd; },
    odds: function (r) { return r.launch_odds; },
    ev: function (r) { return r.expected_value_usd; },
  };
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.p) p.set('p', state.p);
    if (state.category) p.set('category', state.category);
    if (state.chain) p.set('chain', state.chain);
    if (state.watchlist) p.set('watchlist', '1');
    if (state.tab !== 'board') p.set('tab', state.tab);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.min > 0) p.set('min', String(Math.round(state.min)));
    var h = p.toString();
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }

  // -------------------------------------------------------------- static top
  var shipped = cal.backtest[0], flat = cal.backtest[3], top = rows[0];
  var watchCovered = rows.filter(function (r) { return r.on_watchlist; }).length;
  var topVerdict = verdict(top);
  var categories = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();
  var chains = Array.from(new Set(rows.flatMap(function (r) { return r.chains; }))).sort();

  root.innerHTML =
    '<header class="brand"><h1><span class="mark">◉</span> Token Radar v7</h1>' +
    '<span class="meta">snapshot ' + esc(R.as_of) + ' · ' + esc(R.source) + ' · floor ' + compact(R.floor_usd) + ' · model ' + esc(R.model_version) + '</span></header>' +
    '<div class="lede"><h2>' + R.board_size + ' tokenless protocols, ranked by what a token launch could be worth — and how likely one is.</h2>' +
    '<p>Each implied value comes from a power law fitted on ' + cal.live_samples + ' live tokens, with conformal uncertainty bands per TVL quartile. ' +
    'Held out one token at a time, the median log error is <strong>' + shipped.median_abs_log_error.toFixed(4) + '</strong> (' + shipped.within_3x_pct + '% within 3x) versus <strong>' + flat.median_abs_log_error.toFixed(4) + '</strong> for a flat 0.25x TVL multiple. ' +
    'Launch odds are fitted the same honest way: a logistic model on the snapshot’s own record (129 of 758 protocols already trade) scores <strong>AUC ' + cal.odds.nested_auc.toFixed(3) + '</strong> and Brier <strong>' + cal.odds.nested_brier.toFixed(4) + '</strong> held out, against ' + cal.odds.base_brier.toFixed(4) + ' for guessing the base rate — expected value (implied × odds) is the farm-priority order, and the Method tab shows the calibration.</p>' +
    '<p>Strongest signal: <strong>' + esc(top.name) + '</strong> at <strong>' + compact(top.implied_value_usd) + '</strong> implied, ' + pct1(top.launch_odds * 100) + ' launch odds, ' + compact(top.expected_value_usd) + ' expected — ' + esc(topVerdict.text) + '.</p></div>' +
    '<div class="stats">' +
    stat('Watchlist covered', watchCovered + '/' + R.watchlist_size, 'curated tokenless set') +
    stat('Ranked + early', R.board_size + ' · ' + R.early_size, 'board rows · below-floor early rows') +
    stat('Backtest error', shipped.median_abs_log_error.toFixed(4), 'median |log err|, leave-one-out') +
    stat('80% coverage', cal.conformal.coverage80_global_pct + '%', 'nested conformal, global bands') +
    '</div>' +
    '<div id="view-board">' +
    '<h2 class="section-title">Top signals</h2><div class="hero" id="hero"></div>' +
    controlsHtml() +
    '<div class="tablewrap"><table id="board-table"><thead></thead><tbody></tbody></table><div class="empty" id="empty" hidden></div></div>' +
    '<div class="cards" id="below"></div>' +
    '</div>' +
    '<div id="view-live" hidden>' + liveHtml() + '</div>' +
    '<div id="view-method" hidden>' + methodHtml() + '</div>' +
    '<footer><p>Source: ' + esc(R.source) + ' · snapshot as of ' + esc(R.as_of) + ' · board floor ' + full(R.floor_usd) + ' TVL · ' + cal.live_samples + ' live tokens calibrate the model.</p>' +
    '<p>Risk note: implied values are scenario estimates, not prices. Most tokenless protocols may never launch a token, TVL can leave as fast as it arrived, and farming spends real gas against an uncertain distribution. Nothing here is financial advice.</p></footer>' +
    '<div id="detail-host"></div>';

  function stat(k, v, s) {
    return '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>';
  }

  function controlsHtml() {
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option' + (c === state.category ? ' selected' : '') + ' value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chains.map(function (c) {
      return '<option' + (c === state.chain ? ' selected' : '') + ' value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
    var sortOpts = [['implied', 'Implied value'], ['ev', 'Expected value (implied × odds)'], ['odds', 'Launch odds'], ['efficiency', 'Farm efficiency'], ['confidence', 'Confidence'], ['tvl', 'TVL'], ['growth', '7d growth'], ['age', 'Age']].map(function (o) {
      return '<option value="' + o[0] + '"' + (o[0] === state.sort ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
    return '<div class="controls"><div class="row">' +
      '<input type="search" id="q" placeholder="Search protocol, category, chain…  ( / )" value="' + esc(state.q) + '" aria-label="Search">' +
      '<label>Category <select id="category">' + catOpts + '</select></label>' +
      '<label>Chain <select id="chain">' + chainOpts + '</select></label>' +
      '<label>Sort <select id="sort">' + sortOpts + '</select></label>' +
      '<label><input type="checkbox" id="watchlist"' + (state.watchlist ? ' checked' : '') + '> Watchlist only</label>' +
      '<label>Min implied <input type="range" id="min" min="0" max="' + maxImplied + '" step="' + Math.max(1, Math.round(maxImplied / 200)) + '" value="' + state.min + '"> <span class="num" id="min-label">' + compact(state.min) + '</span></label>' +
      '<div class="tabs" role="tablist">' +
      tabBtn('board', 'Board') + tabBtn('live', 'Live tokens') + tabBtn('method', 'Method') +
      '</div></div><div class="rowcount" id="rowcount"></div></div>';
  }
  function tabBtn(id, label) {
    return '<button class="tab" role="tab" data-tab="' + id + '" aria-selected="' + (state.tab === id) + '">' + label + '</button>';
  }

  // ------------------------------------------------------------------- hero
  document.getElementById('hero').innerHTML = rows.slice().sort(function (a, b) { return a.ev_rank - b.ev_rank; }).slice(0, 5).map(function (r) {
    var v = verdict(r), c = core(r), m = committed(r);
    return '<button class="signal" data-slug="' + esc(r.slug) + '">' +
      '<div class="rank">EV #' + r.ev_rank + ' · value #' + r.rank + (r.on_watchlist ? ' · watchlist' : ' · early') + '</div>' +
      '<div class="name">' + esc(r.name) + '</div>' +
      '<div class="sub">' + esc(r.family) + ' · ' + esc(r.chains.join(', ') || 'no chain') + '</div>' +
      '<div class="value">' + compact(r.expected_value_usd) + ' expected</div>' +
      '<div class="band">' + compact(r.implied_value_usd) + ' × ' + pct1(r.launch_odds * 100) + ' odds · band ' + compact(r.implied_low) + '–' + compact(r.implied_high) + '</div>' +
      '<div style="margin-top:5px"><span class="pill ' + v.cls + '">' + esc(v.text) + '</span></div>' +
      '<div class="evmeta">Core EV ' + evFmt(c.expected_value_usd) + ' · Committed ' + evFmt(m.expected_value_usd) + '</div>' +
      '</button>';
  }).join('');

  // ------------------------------------------------------------------ board
  var HEADERS = [
    ['rank', 'Rank'], [null, 'Protocol'], [null, 'Set'], ['tvl', 'TVL'], ['growth', '7d'],
    ['age', 'Age'], ['confidence', 'Confidence'], ['odds', 'Launch odds'], ['farm', 'Farm cost'], ['implied', 'Implied value'], ['ev', 'Expected value'],
  ];
  function renderHead() {
    document.querySelector('#board-table thead').innerHTML = '<tr>' + HEADERS.map(function (h) {
      if (!h[0]) return '<th>' + h[1] + '</th>';
      var arrow = state.sort === h[0] ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
      return '<th class="sortable" data-sort="' + h[0] + '">' + h[1] + arrow + '</th>';
    }).join('') + '</tr>';
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.watchlist && !r.on_watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (r.implied_value_usd < state.min) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.family + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var key = SORTS[state.sort] || SORTS.implied;
    out.sort(function (a, b) {
      var va = key(a), vb = key(b);
      if (typeof va === 'string') return state.dir * va.localeCompare(vb);
      return state.dir * (va - vb);
    });
    return out;
  }
  function confDot(c) {
    var color = c >= 70 ? 'var(--teal)' : c >= 50 ? 'var(--amber)' : 'var(--neg)';
    return '<span class="dot" style="background:' + color + '"></span>' + c;
  }
  function renderBoard() {
    renderHead();
    var list = filtered();
    var tbody = document.querySelector('#board-table tbody');
    var empty = document.getElementById('empty');
    document.getElementById('rowcount').textContent =
      'Showing ' + list.length + ' of ' + rows.length + ' protocols';
    if (list.length === 0) {
      tbody.innerHTML = '';
      empty.hidden = false;
      empty.innerHTML = '<p>No protocols match the current filters.</p><button class="action" id="clear-filters">Clear filters</button>';
      document.getElementById('clear-filters').addEventListener('click', clearFilters);
      return;
    }
    empty.hidden = true;
    tbody.innerHTML = list.map(function (r) {
      var c = core(r);
      var width = Math.max(2, Math.sqrt(r.implied_value_usd / maxImplied) * 100);
      var chgCls = r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      return '<tr tabindex="0" data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="proto"><div class="pname">' + esc(r.name) + '</div><div class="psub">' + esc(r.family) + ' · ' + esc(r.chains.join(', ') || 'no chain') + '</div></td>' +
        '<td>' + (r.on_watchlist ? '<span class="badge watch">Watchlist</span>' : '<span class="badge early">Early</span>') + '</td>' +
        '<td class="num">' + compact(r.tvl_usd) + '</td>' +
        '<td class="num ' + chgCls + '">' + changeFmt(r.change_7d) + '</td>' +
        '<td class="num">' + ageFmt(r.age_days) + '</td>' +
        '<td class="num">' + confDot(r.confidence) + '</td>' +
        '<td class="num">' + pct1(r.launch_odds * 100) + '</td>' +
        '<td><div class="num">' + full(c.capital_usd) + ' · ' + r.farm_totals.hold_days + 'd</div>' +
        '<div class="farmline">EV ' + evFmt(c.expected_value_usd) + ' · pays ' + paysAt(c) + '%</div></td>' +
        '<td><div class="num">' + compact(r.implied_value_usd) + '</div><div class="bar"><i style="width:' + width + '%"></i></div>' +
        '<div class="bandline">80% band ' + compact(r.implied_low) + '–' + compact(r.implied_high) + '</div></td>' +
        '<td><div class="num">' + compact(r.expected_value_usd) + '</div><div class="bandline">EV rank #' + r.ev_rank + '</div></td></tr>';
    }).join('');
  }
  function clearFilters() {
    state.q = ''; state.category = ''; state.chain = ''; state.watchlist = false; state.min = 0;
    document.getElementById('q').value = '';
    document.getElementById('category').value = '';
    document.getElementById('chain').value = '';
    document.getElementById('watchlist').checked = false;
    document.getElementById('min').value = '0';
    document.getElementById('min-label').textContent = compact(0);
    writeHash(); renderBoard();
  }

  // ------------------------------------------------------------- below board
  (function below() {
    var byFamily = {};
    rows.forEach(function (r) { byFamily[r.family] = (byFamily[r.family] || 0) + r.implied_value_usd; });
    var famList = Object.keys(byFamily).map(function (f) { return [f, byFamily[f]]; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var famMax = famList.length ? famList[0][1] : 1;
    var famHtml = famList.map(function (e) {
      return '<div class="fambar"><span>' + esc(e[0]) + '</span><span class="track"><i style="width:' + (e[1] / famMax * 100) + '%"></i></span><span class="num">' + compact(e[1]) + '</span></div>';
    }).join('');
    var best = rows.slice().sort(function (a, b) { return b.farm_efficiency - a.farm_efficiency; }).slice(0, 5);
    var bestHtml = best.map(function (r) {
      var c = core(r);
      return '<div class="evrow"><span><b>' + esc(r.name) + '</b> <span class="faint">#' + r.rank + '</span></span>' +
        '<span class="num">' + evFmt(c.ev_per_dollar_week * 1000) + ' /$1k-wk · EV ' + evFmt(c.expected_value_usd) + '</span></div>';
    }).join('');
    document.getElementById('below').innerHTML =
      '<div class="card"><h3>Implied value by family</h3>' + famHtml +
      '<p class="note">Totals across the ' + rows.length + '-row board. Families with few live calibration samples borrow the global intercept, so their totals carry wider uncertainty than the bars suggest.</p></div>' +
      '<div class="card"><h3>Best EV per farm-week</h3>' + bestHtml +
      '<p class="note">Reading the board: implied value says what a launch could be worth; farm efficiency says what an hour of farming might earn. A huge implied value with a crowded farm can pay less per week than a modest one nobody is farming — check the break-even allocation in each detail view before committing capital.</p></div>';
  })();

  // -------------------------------------------------------------------- live
  function liveHtml() {
    var body = live.map(function (r) {
      var cls = r.loo_error_pct >= 0 ? 'pos' : 'neg';
      return '<tr><td class="proto"><div class="pname">' + esc(r.name) + '</div><div class="psub">' + esc(r.family) + ' · ' + esc(r.chains.join(', ') || 'no chain') + '</div></td>' +
        '<td><span class="badge live">Trades live</span></td>' +
        '<td class="num">' + compact(r.tvl_usd) + '</td><td class="num">' + compact(r.mcap_usd) + '</td>' +
        '<td class="num">' + r.ratio.toFixed(2) + 'x</td><td class="num">' + compact(r.loo_predicted_usd) + '</td>' +
        '<td class="num ' + cls + '">' + (r.loo_error_pct > 0 ? '+' : '') + r.loo_error_pct + '%</td></tr>';
    }).join('');
    return '<h2 class="section-title">Live tokens — the calibration set</h2>' +
      '<p class="note">The ' + live.length + ' largest of ' + cal.live_samples + ' live tokens (CEX excluded) that fit the model. Each prediction is leave-one-out: the token was held out, the model refit on the rest, then asked to price it. Large errors here are the honest width of the bands on the board.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Protocol</th><th>Status</th><th>TVL</th><th>Market cap</th><th>Ratio</th><th>Held-out model prediction</th><th>Error</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  // ------------------------------------------------------------------ method
  function methodHtml() {
    var conf = cal.conformal, res = cal.research;
    var bt = cal.backtest.map(function (b) {
      return '<tr><td>' + esc(b.method) + '</td><td class="num">' + b.median_abs_log_error.toFixed(4) + '</td><td class="num">' + b.within_2x_pct + '%</td><td class="num">' + b.within_3x_pct + '%</td><td class="num">' + b.mean_abs_log_error.toFixed(4) + '</td><td class="num">' + b.rmse.toFixed(4) + '</td></tr>';
    }).join('');
    var bands = conf.quartiles.map(function (q) {
      return '<tr><td>' + q.label + '</td><td class="num">' + compact(q.tvl_low) + '–' + compact(q.tvl_high) + '</td><td class="num">' + q.live_samples + '</td>' +
        '<td class="num">' + q.q50.toFixed(4) + '</td><td class="num">' + q.q80.toFixed(4) + '</td>' +
        '<td class="num">' + q.span50 + 'x</td><td class="num">' + q.span80 + 'x</td>' +
        '<td class="num">' + q.coverage80_global_pct + '%</td><td class="num">' + q.coverage80_quartile_pct + '%</td>' +
        '<td class="num">' + q.median_span80_global + 'x</td><td class="num">' + q.median_span80_quartile + 'x</td></tr>';
    }).join('');
    var fams = cal.families.map(function (f) {
      return '<tr><td>' + esc(f.family) + '</td><td class="num">' + f.live_samples + '</td><td class="num">' + compact(f.intercept_usd) + '</td>' +
        '<td class="num">' + f.multiple_at_reference.toFixed(4) + 'x</td><td class="num">' + f.ratio_p25.toFixed(2) + '–' + f.ratio_p75.toFixed(2) + 'x</td>' +
        '<td class="num">' + f.loo_median_abs_log_error.toFixed(4) + '</td><td class="num">' + f.loo_within_3x_pct + '%</td><td class="num">' + f.loo_bias.toFixed(4) + '</td></tr>';
    }).join('');
    var qs = cal.quartiles.map(function (q) {
      return '<tr><td>' + q.label + '</td><td class="num">' + compact(q.tvl_low) + '–' + compact(q.tvl_high) + '</td><td class="num">' + q.live_samples + '</td><td class="num">' + q.loo_median_abs_log_error.toFixed(4) + '</td><td class="num">' + q.loo_within_3x_pct + '%</td></tr>';
    }).join('');
    var rej = res.rejected.map(function (r) {
      return '<tr><td>' + esc(r.method) + '</td><td class="num">' + r.median_abs_log_error.toFixed(4) + '</td><td class="num">' + r.within_3x_pct + '%</td></tr>';
    }).join('');
    return '<div class="method">' +
      '<section><h3>How implied value is computed</h3>' +
      '<div class="formula">implied = intercept_family × (TVL / $100M)^' + cal.size_exponent.toFixed(4) + ' × growth tilt × age tilt\n' +
      'growth tilt = 1 + 0.2 × tanh(clamp(7d change, −80, 200) / 55)\n' +
      'age tilt = 0.9 + 0.2 × (1 − exp(−age days / 500))   (missing age → median ' + Math.round(cal.median_age_days) + 'd)</div>' +
      '<p>The exponent is a Huber-robust slope of log market cap on log TVL across the ' + cal.live_samples + ' live tokens, clamped to [0.5, 0.75]; it lands at the floor, so value scales with roughly the square root of TVL. Each family intercept is the interquartile mean of its live residuals, shrunk toward the global intercept (' + compact(cal.global_intercept_usd) + ') with weight n/(n+4) so thin families borrow strength instead of shouting. The detail view also shows a peer-multiple contrast (TVL × family median multiple) so you can see when the power law and the simple multiple disagree. Implied value is a launch-day market-cap scenario, before any float adjustment; the FDV range assumes a 15–30% initial float.</p></section>' +
      '<section><h3>Backtest — leave-one-out on live tokens</h3>' +
      '<div class="tablewrap"><table><thead><tr><th>Method</th><th>Median |log err|</th><th>Within 2x</th><th>Within 3x</th><th>Mean |log err|</th><th>RMSE</th></tr></thead><tbody>' + bt + '</tbody></table></div>' +
      '<p>Honest paired comparison: in nested cross-validation (configuration re-selected inside each fold) the shipped estimator scores ' + res.nested_median_abs_log_error.toFixed(4) + ' against v2 median intercepts at ' + res.v2_nested_median_abs_log_error.toFixed(4) + '. But token-by-token the median paired improvement is only ' + res.paired_median_improvement.toFixed(4) + ' with a 95% interval of [' + res.paired_ci_low.toFixed(4) + ', ' + res.paired_ci_high.toFixed(4) + '] — it includes zero, and the shipped model wins ' + res.paired_wins + ' tokens to ' + res.paired_losses + ' losses. So the interquartile-mean choice is a reasonable, robust default, not a proven edge; the flat 0.25x baseline at ' + flat.median_abs_log_error.toFixed(4) + ' is the comparison the model clearly wins.</p></section>' +
      '<section><h3>Launch odds — fitted, held out, calibrated</h3>' +
      '<p>The odds model learns from the snapshot itself: the label is whether a token already trades (market cap present — ' + cal.odds.traded + ' of ' + cal.odds.protocols + ' protocols), and the features are snapshot figures only (TVL, 7-day growth, age with no token, chain count, category, and their interactions), so traded and to-come protocols are separated by evidence, not by hand. In nested cross-validation (outer 5-fold × 3 seeds, inner folds pick the regularization) it scores <strong>AUC ' + cal.odds.nested_auc.toFixed(3) + '</strong> and Brier <strong>' + cal.odds.nested_brier.toFixed(4) + '</strong>, against ' + cal.odds.base_brier.toFixed(4) + ' for guessing the base rate. The hand-set launch weight this replaces scored AUC ' + cal.odds.replaced_weight_auc.toFixed(3) + ' / Brier ' + cal.odds.replaced_weight_brier.toFixed(4) + ' on the same folds — it ranked worse and its probabilities were far too confident. Snapshot figures cap what any odds model can know (no feature set we tried breaks AUC 0.70 honestly), so the odds are used as a ranking weight inside expected value (implied × odds, the farm-priority order), never as a promise. Bootstrap refits keep at least 4 of the EV top-5 in place in 42 of 50 resamples.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Odds bin</th><th>Protocols</th><th>Mean predicted</th><th>Observed traded rate</th></tr></thead><tbody>' + cal.odds.calibration_bins.map(function (b) { return '<tr><td>' + pct1(b.lo * 100) + '–' + pct1(b.hi * 100) + '</td><td class="num">' + b.n + '</td><td class="num">' + pct1(b.mean_pred * 100) + '</td><td class="num">' + pct1(b.obs_rate * 100) + '</td></tr>'; }).join('') + '</tbody></table><p class="note">Calibration on the full snapshot (in-sample bins; the held-out Brier above is the honest score). Predicted and observed rates track across bins — the odds mean roughly what they say.</p></div></section>' +
      '<section><h3>Farm economics</h3>' +
      '<div class="formula">EV = implied × (capital / (0.10 × TVL)) × eligibility × launch odds × 0.10 − (gas drag + slippage)\n' +
      'break-even allocation = costs / gross-at-100% × 100</div>' +
      '<p>Two separate 10% assumptions drive every EV: <strong>10% of supply reaches farmers</strong> (the allocation share), and <strong>10% of TVL farms</strong> (participation), so your share of the pool is your capital over 10% of TVL. If more capital farms, your share dilutes proportionally — a crowded farm pays less than the tier card says. The <strong>break-even allocation</strong> is the decision number: farm only if you believe the eventual farmer allocation will clear it. Gas drag by chain: Ethereum $12 + $4/week, L2 $2 + $0.50/week, Solana $1 + $0.20/week. Slippage is 2.5 × sqrt(capital / TVL) percent, clamped to 0.2–8%. Eligibility (0.35–0.9) rewards protocol age and multi-chain presence and penalizes hype spikes; launch odds are the fitted probabilities from the section above.</p></section>' +
      '<section><h3>Uncertainty — conformal bands by TVL quartile</h3>' +
      '<p>Bands are Mondrian conformal: each TVL quartile gets its own quantiles of leave-one-out residuals, so small protocols are not priced with big-protocol confidence. Global q50 ' + conf.q50.toFixed(4) + ' / q80 ' + conf.q80.toFixed(4) + ' over ' + conf.residuals + ' residuals; nested 80% coverage ' + conf.coverage80_global_pct + '% global, ' + conf.coverage80_quartile_pct + '% quartile (research nested Mondrian coverage ' + res.mondrian_coverage_pct + '%). Global bands span 122x; the shipped quartile bands span 65x (Q3) to 1053x (Q1) — the smallest protocols carry the least information, and their bands say so. Nested leave-one-out coverage holds per quartile (80.0-82.8% at the 80% level), so the width is priced uncertainty, not slack.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Quartile</th><th>TVL range</th><th>Samples</th><th>q50</th><th>q80</th><th>Span 50</th><th>Span 80</th><th>Cov80 global</th><th>Cov80 quartile</th><th>Med span80 G</th><th>Med span80 Q</th></tr></thead><tbody>' + bands + '</tbody></table><p class="note">Med span80 G / Q: median 80% band span (high ÷ low) under global / quartile bands.</p></div></section>' +
      '<section><h3>Family calibration</h3>' +
      '<div class="tablewrap"><table><thead><tr><th>Family</th><th>Live samples</th><th>Intercept</th><th>Multiple at $100M</th><th>Ratio p25–p75</th><th>LOO median err</th><th>Within 3x</th><th>LOO bias</th></tr></thead><tbody>' + fams + '</tbody></table></div>' +
      '<p>Bias is the median signed log error: positive means the model overprices that family out of sample. Families absent here use the global intercept and multiple.</p></section>' +
      '<section><h3>Accuracy by size</h3>' +
      '<div class="tablewrap"><table><thead><tr><th>Quartile</th><th>TVL range</th><th>Live samples</th><th>LOO median err</th><th>Within 3x</th></tr></thead><tbody>' + qs + '</tbody></table></div></section>' +
      '<section><h3>What was tried and rejected</h3>' +
      '<div class="tablewrap"><table><thead><tr><th>Method</th><th>Median |log err|</th><th>Within 3x</th></tr></thead><tbody>' + rej + '</tbody></table></div>' +
      '<p>Limits: this is a point-in-time snapshot — TVL can be mercenary, wash-traded, or one incentive program from leaving. The live calibration set suffers survivorship (dead tokens are absent), so errors are optimistic for young protocols. Eligibility remains structured judgment; launch odds are fitted probabilities, but they learn from who already trades, so they inherit the snapshot’s survivorship too. The bands are wide because launch values genuinely are; treat any single implied number as the center of a range, and size farm capital to the break-even allocation, not to the headline.</p></section>' +
      '</div>';
  }

  // ------------------------------------------------------------------ detail
  function recompute(row) {
    var fam = null;
    for (var i = 0; i < cal.families.length; i++) {
      if (cal.families[i].family === row.family) { fam = cal.families[i]; break; }
    }
    var intercept = fam ? fam.intercept_usd : cal.global_intercept_usd;
    var growth = row.change_7d == null || !isFinite(row.change_7d) ? 0 : row.change_7d;
    growth = Math.min(model.growth_cap, Math.max(model.growth_floor, growth));
    var gMult = 1 + model.growth_weight * Math.tanh(growth / model.growth_scale);
    var age = row.age_days == null ? cal.median_age_days : row.age_days;
    var aMult = model.age_center + model.age_span * (1 - Math.exp(-Math.max(0, age) / model.age_tau_days));
    var value = Math.round(intercept * Math.exp(cal.size_exponent * (Math.log(row.tvl_usd) - Math.log(cal.reference_tvl_usd))) * gMult * aMult);
    return { value: value, intercept: intercept, family: fam };
  }
  function tiltBar(mult) {
    var pct = Math.min(100, Math.max(0, (mult - 0.75) / 0.5 * 100));
    var down = mult < 1;
    var left = down ? pct : 50, width = Math.abs(pct - 50);
    return '<div class="tiltbar"><i class="' + (down ? 'down' : '') + '" style="left:' + left + '%;width:' + Math.max(1.5, width) + '%"></i></div>';
  }
  function parseStep(step) {
    var ci = step.indexOf(' Cost: ');
    if (ci === -1) return { action: step, cost: '', time: '' };
    var rest = step.slice(ci + 7);
    var ti = rest.indexOf('. Time: ');
    if (ti === -1) return { action: step.slice(0, ci), cost: rest.replace(/\.$/, ''), time: '' };
    return { action: step.slice(0, ci), cost: rest.slice(0, ti), time: rest.slice(ti + 8).replace(/\.$/, '') };
  }
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) { row = rows[i]; break; }
    if (!row) return;
    state.p = slug; writeHash();
    var c = core(row), rec = recompute(row);
    var agree = rec.value === row.implied_value_usd
      ? 'matches the board value exactly'
      : 'within ' + Math.abs((rec.value / row.implied_value_usd - 1) * 100).toFixed(2) + '% of the board value (rounding of published tilts)';
    var ln = function (v) { return Math.log(Math.max(1, v)); };
    var span = ln(row.implied_high) - ln(row.implied_low) || 1;
    var innerL = (ln(row.implied_p50_low) - ln(row.implied_low)) / span * 100;
    var innerW = (ln(row.implied_p50_high) - ln(row.implied_p50_low)) / span * 100;
    var marker = (ln(row.implied_value_usd) - ln(row.implied_low)) / span * 100;
    var v = verdict(row);
    var tiersHtml = row.farm_totals.tiers.map(function (t) {
      return '<div class="tier' + (t.name === 'Core' ? ' core' : '') + '"><div class="tname">' + esc(t.name) + '</div>' +
        '<div class="ev ' + (t.expected_value_usd > 0 ? 'pos' : 'neg') + '">' + evFmt(t.expected_value_usd) + '</div>' +
        '<div>' + evFmt(t.ev_per_dollar_week * 1000) + ' per $1k-week</div>' +
        '<div>Capital <b>' + full(t.capital_usd) + '</b></div>' +
        '<div>Gas drag <b>' + evFmt(t.gas_drag_usd) + '</b> · slippage <b>' + t.slippage_pct + '%</b></div>' +
        '<div>Time <b>' + t.weekly_minutes + ' min/week</b></div>' +
        '<div>Eligibility <b>' + pct1(t.eligibility_probability * 100) + '</b> · launch odds <b>' + pct1(t.launch_probability * 100) + '</b></div>' +
        '<div>Breaks even at <b>' + paysAt(t) + '% alloc</b></div></div>';
    }).join('');
    var costs = c.gas_drag_usd + c.slippage_pct / 100 * c.capital_usd;
    var grossFull = (c.expected_value_usd + costs) / c.allocation_share;
    var scenario = [5, 10, 15].map(function (a) {
      var gross = grossFull * a / 100;
      var per1k = gross / c.capital_usd * 1000;
      return '<tr><td class="num">' + a + '%</td><td class="num">' + compact(row.implied_value_usd * a / 100) + '</td><td class="num">' + evFmt(per1k) + '</td><td class="num ' + (gross - costs > 0 ? 'pos' : 'neg') + '">' + evFmt(gross - costs) + '</td></tr>';
    }).join('');
    var stepsHtml = row.farm_steps.map(function (s) {
      var p = parseStep(s);
      return '<li><span class="stext">' + esc(p.action) + '</span><span class="stepchips">' +
        (p.cost ? '<span class="chip">Cost: ' + esc(p.cost) + '</span>' : '') +
        (p.time ? '<span class="chip">Time: ' + esc(p.time) + '</span>' : '') + '</span></li>';
    }).join('');
    var signalsHtml = row.signals.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');

    document.getElementById('detail-host').innerHTML =
      '<div class="scrim" id="scrim"></div><aside class="detail" role="dialog" aria-label="' + esc(row.name) + ' detail">' +
      '<button class="close" id="detail-close" aria-label="Close">×</button>' +
      '<div class="faint num">#' + row.rank + ' · percentile ' + row.percentile + '</div>' +
      '<h2>' + esc(row.name) + '</h2>' +
      '<div class="muted">' + esc(row.category) + ' · ' + esc(row.family) + ' · ' + esc(row.chains.join(', ') || 'no chain') + ' ' +
      (row.on_watchlist ? '<span class="badge watch">Watchlist</span>' : '<span class="badge early">Early</span>') + '</div>' +
      '<div style="margin-top:8px"><span class="pill ' + v.cls + '">' + esc(v.text) + '</span></div>' +
      '<h3>Value waterfall</h3><div class="water">' +
      '<span>Family power-law base (' + esc(row.family) + ' intercept ' + compact(rec.intercept) + ')</span><span class="amt">' + compact(row.base_power_usd) + '</span>' +
      '<span>Peer-multiple contrast (TVL × family multiple)</span><span class="amt">' + compact(row.base_linear_usd) + '</span>' +
      '<span>Growth tilt (7d ' + changeFmt(row.change_7d) + ')</span><span class="amt">×' + row.growth_multiplier.toFixed(4) + '</span>' + tiltBar(row.growth_multiplier) +
      '<span>Age tilt (' + ageFmt(row.age_days) + ')</span><span class="amt">×' + row.age_multiplier.toFixed(4) + '</span>' + tiltBar(row.age_multiplier) +
      '<span><b>Implied value</b></span><span class="amt"><b>' + full(row.implied_value_usd) + '</b></span></div>' +
      '<p class="note">The peer multiple ' + (row.base_linear_usd > row.base_power_usd ? 'prices this protocol higher than the power law — the square-root scaling is the conservative voice here.' : 'prices this protocol lower than the power law — family peers trade richer than the size curve alone suggests.') + '</p>' +
      '<h3>Uncertainty band</h3><div class="bandbar"><span class="inner" style="left:' + innerL + '%;width:' + innerW + '%"></span><span class="marker" style="left:' + marker + '%"></span></div>' +
      '<div class="bandlabels"><span>' + compact(row.implied_low) + '</span><span>50% ' + compact(row.implied_p50_low) + '–' + compact(row.implied_p50_high) + '</span><span>' + compact(row.implied_high) + '</span></div>' +
      '<h3>Key figures</h3><div class="kv">' +
      kv('TVL', full(row.tvl_usd)) + kv('7d change', changeFmt(row.change_7d)) +
      kv('Age', ageFmt(row.age_days) + (row.listed_at ? ' (since ' + row.listed_at + ')' : '')) +
      kv('Effective multiple', row.effective_multiple.toFixed(4) + 'x TVL') +
      kv('Implied value', full(row.implied_value_usd)) +
      kv('Recomputed here', full(rec.value) + ' — ' + agree) +
      kv('80% band (' + quartileLabel(row.tvl_usd) + ')', compact(row.implied_low) + '–' + compact(row.implied_high)) +
      kv('50% band', compact(row.implied_p50_low) + '–' + compact(row.implied_p50_high)) +
      kv('FDV range (15–30% float)', compact(row.fdv_low) + '–' + compact(row.fdv_high)) +
      kv('Eligibility', pct1(c.eligibility_probability * 100)) +
      kv('Launch odds (fitted)', pct1(row.launch_odds * 100)) +
      kv('Expected value (implied × odds)', full(row.expected_value_usd) + ' · EV rank #' + row.ev_rank) +
      kv('Core EV / $1k-week', evFmt(c.ev_per_dollar_week * 1000)) +
      kv('Confidence', String(row.confidence)) + kv('Evidence score', String(row.evidence)) +
      '</div>' +
      '<h3>Farm plan</h3><div class="tiers">' + tiersHtml + '</div>' +
      '<p class="note">EV = implied × (capital / (10% × TVL)) × eligibility × launch odds × 10% allocation − (gas drag + slippage). Both 10%s matter: 10% of supply assumed to reach farmers, and 10% of TVL assumed to farm — if the farm crowds, your share dilutes. Gas by chain: Ethereum $12 + $4/wk, L2 $2 + $0.50/wk, Solana $1 + $0.20/wk. Slippage = 2.5 × sqrt(capital / TVL)%, clamped 0.2–8%. Judge the plan by its break-even allocation, not the headline EV.</p>' +
      '<div class="chips"><span class="chip">Hold ' + row.farm_totals.hold_days + ' days</span><span class="chip">Gas ' + evFmt(row.farm_totals.gas_usd) + '</span><span class="chip">Farm efficiency ' + row.farm_efficiency + '/100</span><span class="chip">' + row.farm_totals.weekly_minutes + ' min/week</span></div>' +
      '<ol class="steps">' + stepsHtml + '</ol>' +
      '<p class="note">Sybil survival: one wallet, funded once, with varied days and amounts. Clustered wallets funded from a single source are exactly what sybil filters remove; a single consistent history is the safest shape.</p>' +
      '<h3>Eligibility signals</h3><ul class="signals">' + signalsHtml + '</ul>' +
      '<h3>What farming could be worth</h3>' +
      '<table class="scenario"><thead><tr><th>Farmer allocation</th><th>Pool</th><th>Gross per $1k farmed</th><th>Core EV</th></tr></thead><tbody>' + scenario + '</tbody></table>' +
      '<p class="note">The 10% row is the tier-EV assumption; 5% is the stress case. Core breaks even at ' + paysAt(c) + '% allocation — that break-even is the decision number.</p>' +
      '</aside>';
    document.getElementById('scrim').addEventListener('click', closeDetail);
    document.getElementById('detail-close').addEventListener('click', closeDetail);
  }
  function kv(k, v) { return '<div><div class="k">' + k + '</div><div class="v">' + esc(v) + '</div></div>'; }
  function closeDetail() {
    document.getElementById('detail-host').innerHTML = '';
    state.p = ''; writeHash();
  }

  // ------------------------------------------------------------------- wiring
  function setTab(tab) {
    state.tab = tab; writeHash();
    document.getElementById('view-board').hidden = tab !== 'board';
    document.getElementById('view-live').hidden = tab !== 'live';
    document.getElementById('view-method').hidden = tab !== 'method';
    document.querySelectorAll('.tab').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    });
  }
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { setTab(b.dataset.tab); });
  });
  var qEl = document.getElementById('q');
  qEl.addEventListener('input', function () { state.q = qEl.value; writeHash(); renderBoard(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderBoard(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderBoard(); });
  document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; state.dir = -1; writeHash(); renderBoard(); });
  document.getElementById('watchlist').addEventListener('change', function (e) { state.watchlist = e.target.checked; writeHash(); renderBoard(); });
  document.getElementById('min').addEventListener('input', function (e) {
    state.min = Number(e.target.value);
    document.getElementById('min-label').textContent = compact(state.min);
    writeHash(); renderBoard();
  });
  document.querySelector('#board-table thead').addEventListener('click', function (e) {
    var th = e.target.closest('[data-sort]');
    if (!th) return;
    var key = th.dataset.sort;
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'rank' || key === 'name' ? 1 : -1; }
    var sel = document.getElementById('sort');
    if (sel.querySelector('option[value="' + key + '"]')) sel.value = key;
    writeHash(); renderBoard();
  });
  document.querySelector('#board-table tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.dataset.slug);
  });
  document.querySelector('#board-table tbody').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.dataset.slug);
  });
  document.getElementById('hero').addEventListener('click', function (e) {
    var b = e.target.closest('[data-slug]');
    if (b) openDetail(b.dataset.slug);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeDetail();
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      setTab('board');
      qEl.focus();
    }
  });

  setTab(state.tab);
  renderBoard();
  if (state.p) openDetail(state.p);
})();
