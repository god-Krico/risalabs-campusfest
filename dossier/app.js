/* FOOTFALL LAB: renders every exhibit from window.CASE (data.js). Vanilla JS, works from file://. */
(function () {
  'use strict';
  var C = window.CASE;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var n = function (v, d) { return v == null || isNaN(v) ? 'N/A' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: d == null ? 0 : d }); };
  var inr = function (v) { return v == null || isNaN(v) ? 'N/A' : (Math.abs(v) >= 1e5 ? '₹' + (v / 1e5).toFixed(2) + ' L' : '₹' + n(v, 1)); };
  var pct = function (v, d) { return v == null || isNaN(v) ? 'N/A' : (v * 100).toFixed(d == null ? 1 : d) + '%'; };
  var src = function (k) { var s = C.sources[k]; return s ? s[0] + ' · ' + s[1] : ''; };
  // provenance badge: type in SOURCED | ESTIMATE | ASSUMPTION | UNKNOWN | SIMULATED
  var pb = function (type, tip) { return '<span class="pb ' + type + '" tabindex="0" data-tip="' + esc(type + ': ' + tip) + '">' + type + '</span>'; };
  var DS = function (what) { return pb('SOURCED', what + ' · ' + C.dataset_note); };
  var Y = C.y2025;
  var SERVED = /^https?:/.test(location.protocol);
  var APP = SERVED ? '/app/' : C.meta.live_app + '/app/';
  var LIVE = SERVED ? location.origin : C.meta.live_app;

  var EXHIBITS = [
    ['summary', 'Executive summary', 'THE ANSWER FIRST'],
    ['evidence', 'What 2025 tells us', 'CLICK A BAR · SWITCH THE METRIC'],
    ['market', 'Why Ahmedabad, and who', 'CLICK A SEGMENT'],
    ['target', 'How high can we aim', 'EDIT ANY INPUT · NUMBERS RECOMPUTE LIVE'],
    ['bets', 'Where we place our bets', 'SORT · RE-WEIGHT · CLICK A ROW FOR DETAIL'],
    ['signals', 'How we will know', 'EXPAND THE TREE · REPLAY THE LOOP'],
    ['risks', 'Risks and trade-offs', 'CLICK A RISK'],
    ['method', 'Methodology and sources', 'CONSISTENCY CHECKS RUN IN THE PAGE'],
  ];

  /* ---------------- growth model (mirrors model/growth_model.py) ---------------- */
  // Python's round() is round-half-to-even; mirror it so the page reproduces model.json exactly.
  function pyRound(x) { var r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; }
  function plan(p) {
    var F = C.fixed, ch = [];
    function add(key, sid, name, regs, cpr, show) {
      regs = pyRound(regs);
      ch.push({ key: key, strategy: sid, name: name, registrations: regs, cost_per_reg: cpr, budget: pyRound(regs * cpr / 1000) * 1000, base_show: show });
    }
    add('squads', 'S1', 'College Club Squads', p.clubs * p.per_club, F.cpr.C04 * p.penalty, F.show.C04);
    add('ambassadors', 'S3', 'Pay-per-Attendee Ambassadors', p.amb * p.per_amb, F.cpr.C01 * p.penalty, F.show.C01);
    var paidCpr = F.paid_cpr_raw * p.paid_mult;
    add('paid', 'S5', 'Retargeting Paid + Creators', p.paid_budget / paidCpr, paidCpr, F.paid_show);
    add('organic', 'BASE', 'Organic + community (always-on)', F.org_regs * p.org_mult, F.org_cpr_raw * F.org_cost_mult, F.org_show);
    var nonRef = ch.reduce(function (s, c) { return s + c.registrations; }, 0);
    add('referrals', 'S2', 'Verified-Attendance Referral Loop', nonRef * Y.referral_ratio * p.ref_mult, F.cpr.C05 * p.penalty, F.show.C05);
    var regs = 0, pre = 0, post = 0, spend = p.show_engine_budget;
    ch.forEach(function (c) {
      c.show_rate = pyRound(Math.min(c.base_show + p.show_uplift, F.show_cap) * 1e4) / 1e4;
      c.att_pre = pyRound(c.registrations * c.base_show);
      c.attendees = pyRound(c.registrations * c.show_rate);
      regs += c.registrations; pre += c.att_pre; post += c.attendees; spend += c.budget;
    });
    var walk = pyRound(post * Y.walkin_ratio * p.walk_mult);
    var cap = Math.floor(p.daily_cap * 2 / Y.days_per_visitor);
    var total = post + walk, att = Math.min(total, cap);
    return { channels: ch, registrations: regs, att_pre: pre, registered_attendees: post, show_engine_attendees: post - pre, walk_ins: walk,
      uncapped: total, attendees: att, capacity: cap, spend: spend, contingency: p.budget - spend, cpa: spend / att,
      reach: pyRound(regs / p.reach_to_reg / 1000) * 1000, identified: pyRound(regs / Y.identified_to_reg),
      peak: pyRound(att * Y.days_per_visitor / 2 * F.day_skew), blended_show: post / regs, budget: p.budget, daily_cap: p.daily_cap };
  }
  var BASE = plan(C.params.base), STRETCH = plan(C.params.stretch);

  /* ---------------- shell ---------------- */
  function shell() {
    var m = C.meta;
    $('#brand').innerHTML = esc(m.product) + '<small>' + esc(m.subtitle) + '</small>';
    $('#gutter').textContent = m.product + ' · ' + m.city.toUpperCase() + ' 2027';
    $('#dateline').textContent = m.dateline;
    $('#hero-q').innerHTML = 'How do we turn ₹6 lakh into <em>' + n(BASE.attendees) + '</em> students through the gates in Ahmedabad?';
    $('#sumline').innerHTML = '2025: <b>' + n(Y.attendees) + '</b> verified ' + DS('2025 unique verified external visitors') +
      ' · Target <b>' + n(BASE.attendees) + '</b> base / <b>' + n(STRETCH.attendees) + '</b> stretch ' + pb('ESTIMATE', 'bottom-up channel model, see Exhibit 03') +
      ' · ₹6.0 L ' + pb('ASSUMPTION', '2x the 2025 revised budget') + ' · ' + esc(m.dates) + ' · Challenge A: attendee growth';
    $('#legend').insertAdjacentHTML('afterend', '<div class="cta noprint"><button class="btn on" id="cta-ai">[ASK THE AI ANALYST]</button><a class="btn" href="' + APP + '">[OPEN THE GROWTH CENTER ↗]</a><a class="btn" href="#summary">[READ THE ANSWER ↓]</a></div>');
    $('#legend').innerHTML = '<span>PROVENANCE:</span>' + pb('SOURCED', 'cited public source or the original dataset; hover for the source') + pb('ESTIMATE', 'my calculation; hover for formula and inputs') +
      pb('ASSUMPTION', 'a value I chose; hover for the rationale') + pb('SIMULATED', 'generated demo data in the Growth Center, not real activity') + pb('UNKNOWN', 'needed but not available');
    $('#navlinks').innerHTML = EXHIBITS.map(function (e, i) { return '<a href="#' + e[0] + '" data-sec="' + e[0] + '">[0' + i + ' ' + e[0].toUpperCase() + ']</a>'; }).join('');
    $('#exhibits').innerHTML = EXHIBITS.map(function (e, i) {
      return '<section class="exhibit" id="' + e[0] + '" aria-labelledby="h-' + e[0] + '"><div class="band"><div><span class="no">EXHIBIT 0' + i + '</span><h2 id="h-' + e[0] + '">' + esc(e[1]) +
        '</h2></div><span class="cap">' + esc(e[2]) + '</span></div><div class="panel" id="p-' + e[0] + '"></div></section>';
    }).join('');
    $('#footer').innerHTML = esc(m.product) + ' · ' + esc(m.subtitle) + ' · Companion to strategy.pdf (the 3-slide submission). Growth Center: <a href="' + APP + '">' + esc(LIVE.replace(/^https?:\/\//, '')) + '/app/</a> · Source: <a href="' + m.repo + '">' + m.repo + '</a>';
  }

  function kpi(label, value, foot, badge, accent) {
    return '<div class="kpi"><div class="label">' + label + badge + '</div><div class="v' + (accent ? ' acc' : '') + '">' + value + '</div><div class="f">' + foot + '</div></div>';
  }

  /* ---------------- 00 summary ---------------- */
  function rSummary() {
    var html = '<h3>Recommendation</h3><p class="lede">Run a peer-led acquisition plan in Ahmedabad on <b>20-21 Feb 2027</b>, clear of Uttarayan and IIM-A’s mid-January Chaos. Put the money where 2025 produced <i>verified check-ins</i>: college club squads and a referral loop that pays only when a friend actually attends. Cap paid social. The base case is <b class="acc">' +
      n(BASE.attendees) + '</b> verified attendees, 2.4x 2025; the stretch is ' + n(STRETCH.attendees) + ', on the same budget and inside safe capacity.</p>';
    html += '<div class="kpis">' +
      kpi('2025 verified attendees', n(Y.attendees), n(Y.attributed) + ' registered + ' + n(Y.walkins) + ' walk-ins; target was ' + n(Y.targets.visitors), DS('unique external admitted + verified')) +
      kpi('2027 base target', n(BASE.attendees), n(BASE.registrations) + ' regs x ' + pct(BASE.blended_show) + ' show + ' + n(BASE.walk_ins) + ' walk-ins', pb('ESTIMATE', 'sum of channel registrations x show rate + walk-ins (Exhibit 03)'), true) +
      kpi('2027 stretch', n(STRETCH.attendees), 'same budget; ' + pct(STRETCH.attendees / BASE.capacity, 0) + ' of capacity', pb('ESTIMATE', 'stretch inputs in Exhibit 03 [STRETCH]')) +
      kpi('Marketing budget', '₹6.0 L', inr(BASE.spend) + ' allocated + ' + inr(BASE.contingency) + ' contingency', pb('ASSUMPTION', '2x the 2025 revised budget of ₹3.0 L')) +
      kpi('Cost / verified attendee', '₹' + n(BASE.cpa), '2025: ₹' + n(Y.cpa, 1) + ' · stretch ₹' + n(STRETCH.cpa), pb('ESTIMATE', 'allocated spend / attendees = ' + n(BASE.spend) + ' / ' + n(BASE.attendees))) +
      kpi('Safe capacity', n(BASE.capacity), '6,000 entries/day x 2 / ' + Y.days_per_visitor + ' days per visitor', pb('ESTIMATE', 'floor(6000 x 2 / 1.3537); 1.3537 days/visitor from 2025 [SOURCED]')) +
      '</div>';
    html += '<h4>First 30 / 60 / 110 days (campaign starts 2 Nov 2026; event is day 110)</h4><div class="grid3">' + C.plan_30_60_90.map(function (b) {
      return '<div><div class="label acc">' + esc(b.w) + '</div><ul style="margin:8px 0 0;padding-left:18px;font-size:13.5px">' + b.items.map(function (i) { return '<li>' + esc(i.replace(/Rs /g, '₹')) + '</li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>';
    html += '<div class="note"><b>Where the rest lives:</b> the 3-slide submission is strategy.pdf; the working Growth Center (dashboard, campaign and task management, AI analyst) runs at <a href="' + APP + '">/app/</a>, and the same AI analyst is embedded here: press <b>[ASK THE AI]</b> in the top bar. Every number on this page can be inspected.</div>';
    $('#p-summary').innerHTML = html;
  }

  /* ---------------- 01 evidence ---------------- */
  var METRICS = {
    cpa: ['₹ / VERIFIED ATTENDEE', function (c) { return c.cpa; }, function (v) { return '₹' + n(v, 1); }, 'spend / verified attendees', true],
    show: ['SHOW RATE', function (c) { return c.show; }, function (v) { return pct(v); }, 'verified attendees / registrations', false],
    regs: ['REGISTRATIONS', function (c) { return c.regs; }, n, 'distinct external registrants', false],
    spend: ['SPEND', function (c) { return c.spend; }, function (v) { return '₹' + n(v); }, 'net posted spend (debits - credits)', false],
    reg_rate: ['IDENTIFIED → REG', function (c) { return c.reg_rate; }, function (v) { return pct(v); }, 'registrations / identified people', false],
  };
  var evState = { metric: 'cpa', sel: 'C02' };
  function rEvidence() {
    var f = Y.funnel, mx = f[0][1];
    var html = '<p class="lede">The 2025 edition (fictional, from the assignment dataset) missed its own target: <b>' + n(Y.attendees) + '</b> verified visitors vs ' + n(Y.targets.visitors) + ' goal ' + DS('Targets sheet, revised plan') +
      ', on ₹' + n(Y.spend) + ' net spend. The channel split is the whole story.</p><div class="grid2"><div><h4>2025 funnel</h4><div class="bars">' +
      f.map(function (s, i) {
        return '<div class="bar" data-tip="' + esc(s[0] + ': ' + n(s[1]) + (i ? ' · ' + pct(s[1] / f[i - 1][1]) + ' of previous' : '') + (s[2] === 'anon' ? ' · anonymous event count, not people' : ' · distinct external people')) + '"><span class="nm">' + esc(s[0]) +
          '</span><span class="track"><span class="fill" style="width:' + Math.max(1, Math.sqrt(s[1] / mx) * 100) + '%;' + (s[2] === 'anon' ? 'background:var(--hair)' : '') + '"></span></span><span class="val">' + n(s[1]) + DS(s[0]) + '</span></div>';
      }).join('') + '</div><div class="note">+ ' + n(Y.walkins) + ' walk-ins without registration ' + DS('verified visitors with no registration') + ' → ' + n(Y.attendees) + ' total. Bar width is square-root scaled. Grey = anonymous events.</div></div>' +
      '<div><h4>What the check-in table actually contains (' + n(Y.checkins.reduce(function (s, r) { return s + r[1]; }, 0)) + ' rows)</h4>' + stack(Y.checkins) +
      '<div class="note">Only <b>' + n(Y.checkins[0][1]) + '</b> rows are valid admissions, from <b>' + n(Y.attendees) + '</b> distinct people (' + n(Math.round(Y.both_days_share * Y.attendees)) + ' came both days). Duplicates, denials, pending scans and internal/staff/test records are excluded.</div></div></div>';
    html += '<hr class="rule"><h4>Channel economics, 2025</h4><div class="controls"><div class="seg" role="group" aria-label="Metric">' + Object.keys(METRICS).map(function (k) {
      return '<button class="btn' + (k === evState.metric ? ' on' : '') + '" data-metric="' + k + '" aria-pressed="' + (k === evState.metric) + '">[' + METRICS[k][0] + ']</button>';
    }).join('') + '</div></div><div class="crumbs" id="ev-crumbs"></div><div class="bars" id="ev-bars"></div><div id="ev-detail"></div>';
    html += '<hr class="rule"><h4>Share of spend vs share of verified attendees</h4><div class="fly"><div class="fly-row fly-head"><div class="right">SHARE OF SPEND</div><div class="c">CHANNEL</div><div>SHARE OF ATTENDEES</div></div>' + butterfly() + '</div>' +
      '<div class="note"><b>What this means:</b> paid social and creators took ' + pct((Y.channels[1].spend + Y.channels[2].spend) / Y.spend, 0) + ' of spend for ' + pct((Y.channels[1].attendees + Y.channels[2].attendees) / Y.attributed, 0) +
      ' of attendees, at ₹274-337 each and a 50% show rate. Peer channels delivered at ₹69-108 with 75-86% showing up. The 2027 plan follows the check-ins, not the clicks.</div>';
    $('#p-evidence').innerHTML = html;
    drawEvBars();
    $$('[data-metric]', $('#p-evidence')).forEach(function (b) { b.addEventListener('click', function () { evState.metric = b.dataset.metric; rEvidence(); }); });
  }
  function drawEvBars() {
    var m = METRICS[evState.metric], vals = Y.channels.map(m[1]), mx = Math.max.apply(null, vals);
    $('#ev-bars').innerHTML = Y.channels.map(function (c) {
      return '<div class="bar' + (c.id === evState.sel ? ' sel' : '') + '" role="button" tabindex="0" data-ch="' + c.id + '" data-tip="' + esc(c.name + ' · ' + m[0] + ' = ' + m[2](m[1](c)) + ' (' + m[3] + ')') + '"><span class="nm">' + c.id + ' ' + esc(c.name) +
        '</span><span class="track"><span class="fill" style="width:' + (m[1](c) / mx * 100) + '%"></span></span><span class="val">' + m[2](m[1](c)) + '</span></div>';
    }).join('');
    var c = Y.channels.filter(function (x) { return x.id === evState.sel; })[0];
    $('#ev-crumbs').innerHTML = '<a data-crumb="all">ALL</a> <span>/</span> <a data-crumb="all">2025 CHANNELS</a> <span>/</span> ' + (c ? esc(c.id + ' ' + c.name.toUpperCase()) : '');
    $('#ev-detail').innerHTML = c ? '<div class="excerpt">' + esc(c.id + ' ' + c.name) + ': ' + n(c.identified) + ' identified → ' + n(c.regs) + ' registered (' + pct(c.reg_rate) + ') → ' + n(c.confirmed) + ' confirmed → <b>' + n(c.attendees) + '</b> verified (' + pct(c.show) +
      ') · ₹' + n(c.spend) + ' spend · ₹' + n(c.cpr, 1) + '/reg · <b>₹' + n(c.cpa, 1) + '/attendee</b> ' + DS(c.name + ' row') + ' <button class="btn" data-open="ch:' + c.id + '">[DETAIL]</button></div>' : '';
    $$('#ev-bars .bar').forEach(function (b) {
      var go = function () { evState.sel = b.dataset.ch; drawEvBars(); };
      b.addEventListener('click', go); b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    $$('[data-crumb]').forEach(function (a) { a.addEventListener('click', function () { evState.sel = null; drawEvBars(); }); });
  }
  function stack(rows) {
    var tot = rows.reduce(function (s, r) { return s + r[1]; }, 0);
    var col = ['var(--ink)', 'var(--acc)', 'var(--acc2)', 'var(--mute)', 'var(--hair)', '#a39f92', '#dcd9cf'];
    return '<div class="stack">' + rows.map(function (r, i) { return '<span style="width:' + (r[1] / tot * 100) + '%;background:' + col[i] + '" data-tip="' + esc(r[0] + ': ' + n(r[1]) + ' rows (' + pct(r[1] / tot) + ') · SOURCED from Check-ins sheet') + '"></span>'; }).join('') +
      '</div><div class="stack-legend">' + rows.map(function (r, i) { return '<span><i class="sw" style="background:' + col[i] + '"></i>' + esc(r[0]) + ' · ' + n(r[1]) + '</span>'; }).join('') + DS('Check-ins sheet, 3,390 rows') + '</div>';
  }
  function butterfly() {
    var spendTot = Y.channels.reduce(function (s, c) { return s + c.spend; }, 0), attTot = Y.channels.reduce(function (s, c) { return s + c.attendees; }, 0);
    var mx = Math.max.apply(null, Y.channels.map(function (c) { return Math.max(c.spend / spendTot, c.attendees / attTot); }));
    return Y.channels.map(function (c) {
      var a = c.spend / spendTot, b = c.attendees / attTot;
      return '<div class="fly-row" data-tip="' + esc(c.name + ': ' + pct(a) + ' of ₹' + n(spendTot) + ' spend vs ' + pct(b) + ' of ' + n(attTot) + ' attributed attendees · SOURCED (dataset)') + '"><div class="fly-l"><span>' + pct(a, 0) + '</span><i style="width:' + (a / mx * 100) + '%"></i></div><div class="c">' + esc(c.name) +
        '</div><div class="fly-r"><i style="width:' + (b / mx * 100) + '%"></i><span>' + pct(b, 0) + '</span></div></div>';
    }).join('');
  }

  /* ---------------- 02 market ---------------- */
  var segSel = 'A';
  function rMarket() {
    var html = '<div class="grid2"><div><h4>Why Ahmedabad</h4><div class="tbl-wrap"><table class="t"><tbody>' + C.why_city.map(function (w) {
      return '<tr><td style="width:150px"><b>' + esc(w.t.toUpperCase()) + '</b></td><td style="font-family:var(--sans);font-size:13.5px">' + esc(w.d) + (w.s ? pb(w.p, src(w.s)) : pb(w.p, 'my judgement; not provable from public data')) + '</td></tr>';
    }).join('') + '</tbody></table></div></div><div><h4>Calendar: the slot we take</h4><div class="tbl-wrap"><table class="t"><thead><tr><th>When</th><th>What</th><th>Us</th></tr></thead><tbody>' + C.calendar.map(function (r) {
      return '<tr' + (r[2] === 'OURS' ? ' class="chosen"' : '') + '><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + (r[3] ? pb('SOURCED', src(r[3])) : (r[2] === 'OURS' ? pb('ASSUMPTION', 'chosen date: after Uttarayan and Chaos, before March exams') : pb('ASSUMPTION', 'typical exam window; confirm with college calendars'))) +
        '</td><td><span class="tag' + (r[2] === 'OURS' ? ' acc' : ' mute') + '">' + r[2] + '</span></td></tr>';
    }).join('') + '</tbody></table></div><div class="note"><b>Constraint we respect:</b> IIM-A’s Chaos generally runs in mid-January. We do not compete with it for headliners or the same weekend.</div></div></div>';
    var segs = C.segments.filter(function (s) { return s.size; }), tot = segs.reduce(function (s, x) { return s + x.size; }, 0);
    html += '<hr class="rule"><h4>Who we target · segment sizes (slice-and-dice, width = students)</h4><div class="tree" role="list">' + segs.map(function (s) {
      return '<div role="listitem" tabindex="0" data-seg="' + s.id + '" class="' + (s.id === segSel ? 'sel' : '') + '" style="width:' + (s.size / tot * 100) + '%" data-tip="' + esc(s.name + ' · ' + n(s.size) + ' · ASSUMPTION: ' + s.basis) + '"><span class="t">' + s.id + ' · P' + s.priority + '</span><span><span class="s">' + (s.size / 1e5).toFixed(1) + ' L</span><br><span style="font:11px var(--mono)">' + esc(s.name) + '</span></span></div>';
    }).join('') + '<div class="rej" style="width:12%" data-tip="Out-of-city students: rejected (2-4 h travel, overnight stay); not sized"><span class="t">D · REJECTED</span><span style="font:11px var(--mono)">Out-of-city · UNKNOWN size</span></div></div><div id="seg-detail"></div>';
    $('#p-market').innerHTML = html;
    drawSeg();
    $$('[data-seg]').forEach(function (d) {
      var go = function () { segSel = d.dataset.seg; $$('[data-seg]').forEach(function (x) { x.classList.toggle('sel', x === d); }); drawSeg(); };
      d.addEventListener('click', go); d.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
  }
  function drawSeg() {
    var s = C.segments.filter(function (x) { return x.id === segSel; })[0], ab = C.segments[0].size + C.segments[1].size;
    $('#seg-detail').innerHTML = '<div class="excerpt"><b>' + esc(s.id + '. ' + s.name) + '</b> · ' + n(s.size) + ' students ' + pb('ASSUMPTION', s.basis) + '<br>Priority ' + s.priority + ': ' + esc(s.why) + '</div>' +
      '<div class="note">The base case needs <b>' + n(BASE.registrations) + '</b> registrations = <b>' + pct(BASE.registrations / ab) + '</b> of segments A + B (' + n(ab) + ') ' + pb('ESTIMATE', n(BASE.registrations) + ' / ' + n(ab)) + '. Penetration, not market size, is the binding constraint.</div>';
  }

  /* ---------------- 03 target model ---------------- */
  var INPUTS = [
    ['budget', 'Marketing budget (₹)', 1000, 'ASSUMPTION'], ['daily_cap', 'Safe entries per day', 100, 'ASSUMPTION'],
    ['clubs', 'S1 clubs signed', 1, 'ASSUMPTION'], ['per_club', 'S1 registrations per club', 1, 'ASSUMPTION'],
    ['amb', 'S3 ambassadors', 1, 'ASSUMPTION'], ['per_amb', 'S3 registrations per ambassador', 1, 'ASSUMPTION'],
    ['paid_budget', 'S5 paid budget (₹)', 1000, 'ASSUMPTION'], ['penalty', 'Cost/reg scale penalty (x)', 0.05, 'ASSUMPTION'],
    ['show_uplift', 'S4 show-up lift (0-1)', 0.01, 'ASSUMPTION'], ['ref_mult', 'Referral ratio multiplier (x 0.143)', 0.1, 'ASSUMPTION'],
    ['org_mult', 'Organic volume vs 2025 (x)', 0.1, 'ASSUMPTION'], ['walk_mult', 'Walk-in ratio multiplier (x 6.49%)', 0.1, 'ASSUMPTION'],
    ['reach_to_reg', 'Reach → registration (0-1)', 0.005, 'ASSUMPTION'],
  ];
  var cur = JSON.parse(JSON.stringify(C.params.base)), preset = 'base';
  function rTarget() {
    var html = '<div class="controls"><div class="seg" role="group" aria-label="Scenario preset"><button class="btn" data-preset="base">[BASE]</button><button class="btn" data-preset="stretch">[STRETCH]</button></div><button class="btn" data-preset="reset">[RESET]</button><span class="label" id="preset-label"></span></div>' +
      '<div class="model"><div class="inputs" role="group" aria-label="Model assumptions"><div class="head label">Inputs · every one is editable</div>' + INPUTS.map(function (i) {
        return '<div class="inp" data-k="' + i[0] + '"><label for="in-' + i[0] + '">' + esc(i[1]) + ' ' + pb(i[3], 'planning input; base value ' + C.params.base[i[0]] + ', stretch ' + C.params.stretch[i[0]]) + '</label><input id="in-' + i[0] + '" type="number" step="' + i[2] + '" min="0" value="' + cur[i[0]] + '"></div>';
      }).join('') + '</div><div id="model-out"></div></div>';
    $('#p-target').innerHTML = html;
    $$('#p-target input').forEach(function (inp) {
      inp.addEventListener('input', function () { var k = inp.id.slice(3); var v = parseFloat(inp.value); if (!isNaN(v)) { cur[k] = v; preset = 'custom'; drawModel(); } });
    });
    $$('[data-preset]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.dataset.preset === 'stretch' ? 'stretch' : 'base';
        cur = JSON.parse(JSON.stringify(C.params[p])); preset = p;
        INPUTS.forEach(function (i) { $('#in-' + i[0]).value = cur[i[0]]; });
        drawModel();
      });
    });
    drawModel();
  }
  function drawModel() {
    var r = plan(cur), ref = C.params[preset === 'stretch' ? 'stretch' : 'base'];
    $$('#p-target .inp').forEach(function (d) { d.classList.toggle('changed', cur[d.dataset.k] !== ref[d.dataset.k]); });
    $$('[data-preset]').forEach(function (b) { b.classList.toggle('on', b.dataset.preset === preset); });
    $('#preset-label').textContent = preset === 'custom' ? 'CUSTOM SCENARIO · CHANGED INPUTS IN ACCENT' : preset.toUpperCase() + ' CASE (MATCHES strategy.pdf)';
    var E = function (f) { return pb('ESTIMATE', f); };
    var html = '<div class="kpis">' +
      kpi('Verified attendees', n(r.attendees), r.uncapped > r.capacity ? 'capped from ' + n(r.uncapped) : pct(r.attendees / BASE.attendees, 0) + ' of base', E('registered attendees ' + n(r.registered_attendees) + ' + walk-ins ' + n(r.walk_ins)), true) +
      kpi('Registrations', n(r.registrations), 'reach ' + n(r.reach) + ' · identified ' + n(r.identified), E('sum of channel registrations')) +
      kpi('Spend', inr(r.spend), 'contingency ' + inr(r.contingency), E('sum of channel budgets + S4 ₹' + n(cur.show_engine_budget))) +
      kpi('₹ / attendee', '₹' + n(r.cpa), '2025: ₹' + n(Y.cpa, 1), E(n(r.spend) + ' / ' + n(r.attendees))) +
      kpi('Capacity used', pct(r.attendees / r.capacity, 0), n(r.attendees) + ' of ' + n(r.capacity) + ' unique', E('floor(' + n(cur.daily_cap) + ' x 2 / ' + Y.days_per_visitor + ')')) +
      kpi('Peak-day entries', n(r.peak), 'cap ' + n(cur.daily_cap) + '/day', E('attendees x ' + Y.days_per_visitor + ' / 2 x 1.15 day skew')) + '</div>';
    if (r.contingency < 0) html += '<div class="warn">✗ OVER BUDGET by ' + inr(-r.contingency) + ': this scenario is not fundable. Reduce volume inputs or the paid budget.</div>';
    else if (r.peak > cur.daily_cap) html += '<div class="warn">✗ PEAK DAY EXCEEDS SAFE ENTRY CAP: gate registrations or add time slots.</div>';
    else html += '<div class="ok">✓ Within budget and safe capacity.</div>';
    html += '<div class="tbl-wrap"><table class="t"><thead><tr><th>Channel (bet)</th><th class="num">Regs</th><th class="num">₹/reg</th><th class="num">Budget</th><th class="num">2025 show</th><th class="num">With S4</th><th class="num">Attendees</th></tr></thead><tbody>' +
      r.channels.map(function (c) {
        return '<tr><td>' + esc(c.name) + ' <span class="label">' + c.strategy + '</span></td><td class="num">' + n(c.registrations) + '</td><td class="num">' + n(c.cost_per_reg, 1) + '</td><td class="num">' + inr(c.budget) + '</td><td class="num">' + pct(c.base_show) + DS('2025 channel show rate') + '</td><td class="num">' + pct(c.show_rate) + '</td><td class="num">' + n(c.attendees) + E(n(c.registrations) + ' x ' + pct(c.show_rate)) + '</td></tr>';
      }).join('') + '<tr><td>S4 Show-Up Engine (lift credited above)</td><td class="num">–</td><td class="num">–</td><td class="num">' + inr(cur.show_engine_budget) + '</td><td class="num">–</td><td class="num">+' + pct(cur.show_uplift, 0) + '</td><td class="num">(+' + n(r.show_engine_attendees) + ')</td></tr>' +
      '<tr><td>Walk-ins (no bet credited)</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">+' + n(r.walk_ins) + '</td></tr>' +
      '<tr class="total"><td>Total</td><td class="num">' + n(r.registrations) + '</td><td class="num">' + n(r.spend / r.registrations, 0) + '</td><td class="num">' + inr(r.spend) + '</td><td class="num"></td><td class="num">' + pct(r.blended_show) + '</td><td class="num">' + n(r.attendees) + '</td></tr></tbody></table></div>' +
      '<div class="note"><b>How each row is built:</b> 2025 cost per registration of the matching channel x scale penalty; 2025 show rate + S4 lift (cap 92%). Referrals = ' + Y.referral_ratio + ' x multiplier per non-referral registration. Every registrant counts once (first touch), so nothing is double-counted.</div>';
    $('#model-out').innerHTML = html;
  }

  /* ---------------- 04 bets ---------------- */
  var betState = { sort: 'score', dir: -1, pw: 10, cw: 1 };
  function betScore(s) { return s.incremental_attendees * Math.pow(s.confidence, betState.cw) / (s.budget / 1e5 + s.effort * betState.pw / 100); }
  function rBets() {
    var html = '<p class="lede">Five bets ranked by <b>attendee-RICE</b>: incremental verified attendees x confidence ÷ effort, where effort = budget (₹ lakh) + person-weeks x opportunity cost. Change the weights; the ranking re-sorts.</p>' +
      '<div class="controls"><label class="slider">OPPORTUNITY COST / PERSON-WEEK <input type="range" min="0" max="40" step="1" id="w-pw" value="' + betState.pw + '" aria-label="Opportunity cost per person-week in thousand rupees"><span id="w-pw-v"></span></label>' +
      '<label class="slider">CONFIDENCE WEIGHT <input type="range" min="0" max="2" step="0.1" id="w-cw" value="' + betState.cw + '" aria-label="Confidence weight exponent"><span id="w-cw-v"></span></label><button class="btn" id="w-reset">[RESET]</button></div><div id="bets-table"></div>' +
      '<hr class="rule"><h4>Contribution: base vs stretch (attendees)</h4><div id="dumbbell"></div><div class="stack-legend"><span><i class="sw" style="background:var(--ink)"></i>Base</span><span><i class="sw" style="background:var(--acc)"></i>Stretch</span></div>' +
      '<hr class="rule"><h4>What we deliberately do not do</h4>' + C.rejected.map(function (r) { return '<div class="excerpt"><b>REJECTED · ' + esc(r.name.toUpperCase()) + '</b><br>' + esc(r.why.replace(/Rs /g, '₹')) + '</div>'; }).join('');
    $('#p-bets').innerHTML = html;
    var upd = function () { betState.pw = +$('#w-pw').value; betState.cw = +$('#w-cw').value; drawBets(); };
    $('#w-pw').addEventListener('input', upd); $('#w-cw').addEventListener('input', upd);
    $('#w-reset').addEventListener('click', function () { $('#w-pw').value = 10; $('#w-cw').value = 1; upd(); });
    drawBets(); drawDumbbell();
  }
  function drawBets() {
    $('#w-pw-v').textContent = '₹' + betState.pw + 'k'; $('#w-cw-v').textContent = betState.cw.toFixed(1);
    var rows = C.strategies.map(function (s) { return Object.assign({}, s, { live: betScore(s) }); });
    var ranked = rows.slice().sort(function (a, b) { return b.live - a.live; });
    ranked.forEach(function (s, i) { s.liveRank = i + 1; });
    var cols = [['liveRank', '#', 1], ['name', 'Bet', 0], ['decision', 'Decision', 0], ['incremental_attendees', '+Att. base', 1], ['incremental_attendees_stretch', '+Att. stretch', 1], ['budget', 'Budget', 1], ['confidence', 'Conf.', 1], ['effort', 'Person-wks', 1], ['live', 'Score', 1]];
    var k = betState.sort === 'score' ? 'live' : betState.sort;
    rows.sort(function (a, b) { var x = a[k], y = b[k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * betState.dir; });
    var isDefault = betState.pw === 10 && betState.cw === 1;
    var html = '<div class="tbl-wrap"><table class="t"><thead><tr>' + cols.map(function (c) {
      return '<th class="sortable' + (c[2] ? ' num' : '') + '" data-sort="' + c[0] + '" tabindex="0" aria-sort="' + (k === c[0] ? (betState.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' + c[1] + (k === c[0] ? ' <span class="arr">' + (betState.dir > 0 ? '▲' : '▼') + '</span>' : '') + '</th>';
    }).join('') + '</tr></thead><tbody>' + rows.map(function (s) {
      var dd = /DOUBLE/.test(s.decision);
      return '<tr class="clickable' + (dd ? ' chosen' : '') + '" tabindex="0" data-open="bet:' + s.id + '"><td class="num">' + s.liveRank + '</td><td><span class="caret">▸</span>' + s.id + ' ' + esc(s.name) + '</td><td><span class="tag' + (dd ? ' acc' : '') + '">' + esc(s.decision) + '</span></td><td class="num">' + n(s.incremental_attendees) + pb('ESTIMATE', 'from the bottom-up model; see Exhibit 03') +
        '</td><td class="num">' + n(s.incremental_attendees_stretch) + '</td><td class="num">' + inr(s.budget) + '</td><td class="num">' + s.confidence + pb('ASSUMPTION', 'my confidence that the 2025 evidence transfers') + '</td><td class="num">' + s.effort + '</td><td class="num"><b>' + n(s.live) + '</b></td></tr>';
    }).join('') + '</tbody></table></div><div class="note">' + (isDefault ? '<b>Default weights reproduce the model’s scores</b> (S1 573, S2 484, S3 316, S4 254, S5 154). S1 and S2 are the double-down bets: ' + n(C.strategies[0].incremental_attendees + C.strategies[1].incremental_attendees) + ' attendees, 45% of base.' :
      'Custom weights. Rank 1 is now <b>' + esc(ranked[0].id + ' ' + ranked[0].name) + '</b>. ' + (ranked[0].id === 'S1' || ranked[0].id === 'S2' ? 'The double-down call survives this re-weighting.' : 'The double-down call is sensitive to this weighting; note why before relying on it.')) + '</div>';
    $('#bets-table').innerHTML = html;
    $$('#bets-table th.sortable').forEach(function (th) {
      var go = function () { var s = th.dataset.sort === 'live' ? 'score' : th.dataset.sort; if (betState.sort === s) betState.dir *= -1; else { betState.sort = s; betState.dir = th.dataset.sort === 'name' || th.dataset.sort === 'liveRank' ? 1 : -1; } drawBets(); };
      th.addEventListener('click', go); th.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    });
  }
  function drawDumbbell() {
    var mx = Math.max.apply(null, C.strategies.map(function (s) { return Math.max(s.incremental_attendees, s.incremental_attendees_stretch); }));
    $('#dumbbell').innerHTML = C.strategies.map(function (s) {
      var a = s.incremental_attendees / mx * 100, b = s.incremental_attendees_stretch / mx * 100;
      return '<div class="db-row" data-tip="' + esc(s.id + ' ' + s.name + ': base ' + n(s.incremental_attendees) + ' → stretch ' + n(s.incremental_attendees_stretch) + ' · ESTIMATE') + '"><span class="nm">' + s.id + ' ' + esc(s.name) + '</span><span class="db-track"><span class="db-line" style="left:' + Math.min(a, b) + '%;width:' + Math.abs(b - a) + '%"></span><span class="db-dot a" style="left:' + a + '%"></span><span class="db-dot b" style="left:' + b + '%"></span></span><span class="right">' +
        n(s.incremental_attendees) + ' → ' + n(s.incremental_attendees_stretch) + '</span></div>';
    }).join('') + '<div class="note">S5 shrinks in the stretch on purpose: its budget moves to S1 squads.</div>';
  }

  /* ---------------- 05 signals ---------------- */
  var openRows = {}, step = 0, timer = null;
  function mnode(node, depth) {
    var kids = node.children && node.children.length;
    var val = node.pct ? pct(node.target) : n(node.target);
    return '<div class="mnode' + (depth === 0 ? ' root' : '') + (kids ? '' : ' leaf') + '" style="padding-left:' + (8 + depth * 20) + 'px" ' + (kids ? 'tabindex="0" role="button" aria-expanded="' + (depth === 0) + '" data-node="' + node.id + '"' : '') + '><span>' + (kids ? '<span class="caret">▸</span>' : '<span style="display:inline-block;width:14px"></span>') + esc(node.name) +
      '<span class="f">' + esc(node.f) + '</span></span><span class="right">' + val + pb(node.p, node.f) + '</span></div>' + (kids ? '<div class="mkids' + (depth === 0 ? ' show' : '') + '" id="k-' + node.id + '">' + node.children.map(function (c) { return mnode(c, depth + 1); }).join('') + '</div>' : '');
  }
  function rSignals() {
    var html = '<div class="grid2"><div><h4>North Star and metric tree</h4><div class="mtree">' + mnode(C.metric_tree, 0) + '</div><div class="note">North Star = <b>verified external attendees</b>: the same definition used for 2025 (admitted + verified check-in, external people only), so 2027 is comparable.</div></div>' +
      '<div><h4>Guardrails</h4><div class="tbl-wrap"><table class="t"><tbody>' + C.guardrails.map(function (g) { return '<tr><td>' + esc(g[0]) + '</td><td class="num">' + esc(g[1].replace(/Rs /g, '₹')) + pb(g[2], g[2] === 'ESTIMATE' ? 'derived in Exhibit 03' : 'threshold I set') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h4>Decision cadence</h4><div class="excerpt">DAILY: spend, regs, cost/reg logged; verdicts recomputed<br>WEEKLY (MON): money moves only on a threshold breach<br>GATES: wk 2 S5 ₹30k · wk 4 S1 regs/club · wk 6 S2 k-factor + stretch go/no-go · T-7 re-confirm · T-2 waitlist</div></div></div>';
    html += '<hr class="rule"><h4>Scale / change / stop rules per bet</h4><div class="tbl-wrap"><table class="t"><thead><tr><th>Bet</th><th>Leading indicator</th><th>Success</th><th>Failure</th></tr></thead><tbody>' + C.strategies.map(function (s) {
      var o = openRows[s.id], R = function (t) { return esc(String(t).replace(/Rs /g, '₹')); };
      return '<tr class="clickable' + (o ? ' open' : '') + '" tabindex="0" data-row="' + s.id + '" aria-expanded="' + !!o + '"><td><span class="caret">▸</span>' + s.id + ' ' + esc(s.name) + '</td><td>' + R(s.leading) + '</td><td style="color:#1f7a3a">' + R(s.success) + '</td><td class="acc">' + R(s.failure) + '</td></tr>' +
        (o ? ['Scale', 'Change', 'Stop', 'Risk', 'Also do'].map(function (k, i) { return '<tr class="child"><td style="padding-left:30px">' + k.toUpperCase() + '</td><td colspan="3">' + R([s.scale, s.change, s.stop, s.risks, s.action][i]) + '</td></tr>'; }).join('') : '');
    }).join('') + '</tbody></table></div>';
    html += '<hr class="rule"><h4>Operating loop in the Growth Center · replay</h4><div class="controls"><button class="btn" id="rp-reset" aria-label="Reset replay">[RESET]</button><button class="btn" id="rp-prev" aria-label="Previous step">[&lt;]</button><button class="btn" id="rp-play" aria-label="Play replay">[PLAY]</button><button class="btn" id="rp-next" aria-label="Next step">[&gt;]</button><span class="label" id="rp-label"></span></div>' +
      '<div class="replay" aria-live="polite">' + C.replay.map(function (s, i) { return '<div class="step" data-step="' + i + '"><div class="k">0' + (i + 1) + ' · ' + s.t + '</div><div class="n">' + esc(s.n.replace(/Rs /g, '₹')) + '</div><p>' + esc(s.d.replace(/Rs /g, '₹')) + ' ' + pb('SIMULATED', 'numbers from the Growth Center’s simulated Ahmedabad 2027 data (28 Nov 2026)') + '</p></div>'; }).join('') + '</div>' +
      '<div class="note">This loop runs for real: ask the embedded analyst <b>[ASK THE AI]</b> “Which campaign is underperforming?”, then “What should we do about it?” and “Create a task for that”, then approve it and see it on the <a href="' + APP + 'tasks">Growth Center task board</a>. Nothing is created until a human clicks Approve.</div>';
    $('#p-signals').innerHTML = html;
    $$('[data-node]').forEach(function (d) {
      var go = function () { var k = $('#k-' + d.dataset.node); var sh = !k.classList.contains('show'); k.classList.toggle('show', sh); d.classList.toggle('open', sh); d.setAttribute('aria-expanded', sh); };
      if (d.getAttribute('aria-expanded') === 'true') d.classList.add('open');
      d.addEventListener('click', go); d.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    $$('[data-row]').forEach(function (r) {
      var go = function () { openRows[r.dataset.row] = !openRows[r.dataset.row]; var y = window.scrollY; rSignals(); window.scrollTo(0, y); var el = $('[data-row="' + r.dataset.row + '"]'); if (el) el.focus({ preventScroll: true }); };
      r.addEventListener('click', go); r.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    $('#rp-prev').onclick = function () { stopPlay(); setStep(step - 1); };
    $('#rp-next').onclick = function () { stopPlay(); setStep(step + 1); };
    $('#rp-reset').onclick = function () { stopPlay(); setStep(0); };
    $('#rp-play').onclick = function () {
      if (timer) { stopPlay(); return; }
      if (step >= C.replay.length - 1) setStep(0);
      $('#rp-play').textContent = '[PAUSE]';
      timer = setInterval(function () { if (step >= C.replay.length - 1) { stopPlay(); return; } setStep(step + 1); }, 1800);
    };
    setStep(step);
  }
  function stopPlay() { clearInterval(timer); timer = null; var b = $('#rp-play'); if (b) b.textContent = '[PLAY]'; }
  function setStep(i) {
    step = Math.max(0, Math.min(C.replay.length - 1, i));
    $$('.step').forEach(function (s, j) { s.classList.toggle('cur', j === step); s.classList.toggle('done', j < step); });
    $('#rp-label').textContent = 'STEP ' + (step + 1) + ' / ' + C.replay.length;
  }

  /* ---------------- 06 risks ---------------- */
  var riskSel = 'R1';
  function rRisks() {
    var cells = '';
    for (var l = 3; l >= 1; l--) {
      cells += '<div class="raxis">L' + l + '</div>';
      for (var i = 1; i <= 3; i++) {
        var here = C.risks.filter(function (r) { return r.l === l && r.i === i; });
        cells += '<div class="rcell' + (l * i >= 6 ? ' hot' : '') + '">' + here.map(function (r) { return '<button class="rdot' + (r.id === riskSel ? ' sel' : '') + '" data-risk="' + r.id + '" data-tip="' + esc(r.id + ': ' + r.t) + '">' + r.id + '</button>'; }).join('') + '</div>';
      }
    }
    cells += '<div></div><div class="raxis">IMPACT 1</div><div class="raxis">IMPACT 2</div><div class="raxis">IMPACT 3</div>';
    var html = '<div class="grid2"><div><h4>Likelihood x impact ' + pb('ASSUMPTION', 'ratings on a 1-3 scale are my judgement') + '</h4><div class="rgrid" role="group" aria-label="Risk matrix">' + cells + '</div></div>' +
      '<div><h4>Risk register</h4><div class="tbl-wrap"><table class="t"><thead><tr><th>ID</th><th>Risk</th><th class="num">L x I</th><th>Mitigation</th></tr></thead><tbody>' + C.risks.slice().sort(function (a, b) { return b.l * b.i - a.l * a.i; }).map(function (r) {
        return '<tr class="' + (r.id === riskSel ? 'chosen' : '') + '" data-riskrow="' + r.id + '"><td>' + r.id + '</td><td>' + esc(r.t) + '</td><td class="num">' + r.l * r.i + '</td><td>' + esc(r.m) + '</td></tr>';
      }).join('') + '</tbody></table></div></div></div><div class="note"><b>The biggest risk is R1:</b> that 2025’s unit economics (from a fictional, unnamed-city dataset) do not transfer to Ahmedabad. The plan treats them as priors and checks them at weeks 4 and 6 before committing the stretch.</div>';
    $('#p-risks').innerHTML = html;
    $$('[data-risk]').forEach(function (b) { b.addEventListener('click', function () { riskSel = b.dataset.risk; rRisks(); $('[data-risk="' + riskSel + '"]').focus(); }); });
  }

  /* ---------------- 07 method ---------------- */
  function checks() {
    var mb = C.model_out.base, ms = C.model_out.stretch, cb = C.contributions.base;
    var sumC = cb.reduce(function (s, r) { return s + r.attendees; }, 0);
    var chSpend = Y.channels.reduce(function (s, c) { return s + c.spend; }, 0);
    var chAtt = Y.channels.reduce(function (s, c) { return s + c.attendees; }, 0);
    var ranked = C.strategies.slice().sort(function (a, b) { return b.score - a.score; }).map(function (s) { return s.id; }).join('');
    var liveScores = C.strategies.every(function (s) { return Math.round(s.incremental_attendees * s.confidence / (s.budget / 1e5 + s.effort * 0.1)) === s.score; });
    var shown = $('#p-summary .kpi .v.acc');
    return [
      ['In-page model (base) = model.json attendees ' + n(mb.attendees), BASE.attendees === mb.attendees],
      ['In-page model (base) registrations = ' + n(mb.registrations), BASE.registrations === mb.registrations],
      ['In-page model (base) spend = ' + inr(mb.spend), BASE.spend === mb.spend],
      ['In-page model (stretch) = model.json attendees ' + n(ms.attendees), STRETCH.attendees === ms.attendees],
      ['Bet contributions + always-on + walk-ins sum to the base target (' + n(sumC) + ')', sumC === BASE.attendees],
      ['Base and stretch spend ≤ ₹6.0 L budget', BASE.spend <= C.params.base.budget && STRETCH.spend <= C.params.stretch.budget],
      ['Stretch attendees ≤ safe capacity ' + n(STRETCH.capacity), STRETCH.attendees <= STRETCH.capacity],
      ['2025 channel spend sums to dataset total ₹' + n(Y.spend), chSpend === Y.spend],
      ['2025 attributed attendees ' + n(chAtt) + ' + walk-ins ' + n(Y.walkins) + ' = ' + n(Y.attendees), chAtt + Y.walkins === Y.attendees],
      ['2025 check-in rows reconcile to 3,390 source rows', Y.checkins.reduce(function (s, r) { return s + r[1]; }, 0) === 3390],
      ['Ranking follows score (S1 > S2 > S3 > S4 > S5)', ranked === 'S1S2S3S4S5'],
      ['Live attendee-RICE at default weights reproduces model scores', liveScores],
      ['Headline number on this page matches the model', shown && shown.textContent === n(mb.attendees)],
    ];
  }
  function rMethod() {
    var html = '<div class="grid2"><div><h4>Approach</h4><ol style="margin:0;padding-left:18px;font-size:14px"><li>Cleaned the 2025 attendee dataset using its own rules (dedupe by stable ID, external people only, admitted + verified check-ins, latest status version).</li><li>Measured channel economics on verified attendance, not reach.</li><li>Built the 2027 plan bottom-up per channel with penalised costs and capped show rates; ranked bets by attendee-RICE.</li><li>Set numeric scale / change / stop rules and built the Growth Center to enforce them.</li></ol>' +
      '<h4>Assumptions</h4><div class="tbl-wrap"><table class="t"><tbody>' + C.assumptions.map(function (a) { return '<tr><td>' + esc(a[0]) + '</td><td class="num">' + esc(a[1]) + pb('ASSUMPTION', a[2]) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h4>Limitations</h4>' + C.limitations.map(function (l) { return '<div class="note">' + esc(l) + '</div>'; }).join('') + '</div>' +
      '<div><h4>Sources</h4><div class="tbl-wrap"><table class="t"><tbody>' + Object.keys(C.sources).map(function (k) { var s = C.sources[k]; return '<tr><td>[' + k + ']</td><td style="font-family:var(--sans);font-size:13px">' + esc(s[0]) + '<br><span class="label">' + (s[2] ? '<a href="' + s[2] + '" target="_blank" rel="noopener">' + esc(s[1]) + '</a>' : esc(s[1])) + '</span></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h4>Consistency checks (recomputed in this page)</h4><ul class="checks" id="checks"></ul><h4>How AI was used</h4><div class="note">I used an AI assistant (Claude) to help with research, coding and building this presentation. The challenge choice, targets, bets and thresholds are mine and are documented in the README.</div></div></div>';
    $('#p-method').innerHTML = html;
    $('#checks').innerHTML = checks().map(function (c) { return '<li><span class="' + (c[1] ? 'pass">✓' : 'fail">✗') + '</span> ' + esc(c[0]) + '</li>'; }).join('');
  }

  /* ---------------- drawer ---------------- */
  var lastFocus = null;
  function openDrawer(key) {
    var parts = key.split(':'), html = '', title = '';
    if (parts[0] === 'bet') {
      var s = C.strategies.filter(function (x) { return x.id === parts[1]; })[0];
      var R = function (t) { return esc(String(t).replace(/Rs /g, '₹')); };
      title = s.id + ' · ' + s.name.toUpperCase();
      html = '<div class="crumbs"><span>ALL</span> / <span>BETS</span> / ' + esc(s.id) + '</div><h3 style="font:400 30px var(--serif);margin:0 0 6px">' + esc(s.name) + '</h3><span class="tag acc">' + esc(s.decision) + '</span><dl>' +
        [['Concept', s.concept], ['Why it should work', s.why], ['Incremental attendees', n(s.incremental_attendees) + ' base / ' + n(s.incremental_attendees_stretch) + ' stretch'], ['Budget · owner · timeline', inr(s.budget) + ' · ' + s.owner + ' · ' + s.timeline],
          ['Experiment', s.test], ['KPIs', s.kpis], ['Leading indicator', s.leading], ['Success / failure', s.success + ' / ' + s.failure], ['Scale', s.scale], ['Change', s.change], ['Stop', s.stop], ['Risks', s.risks],
          ['Score', s.score + ' = ' + n(s.incremental_attendees) + ' x ' + s.confidence + ' ÷ (' + (s.budget / 1e5).toFixed(2) + ' + ' + s.effort + ' x 0.1)']].map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + R(r[1]) + '</dd>'; }).join('') + '</dl>';
    } else if (parts[0] === 'ch') {
      var c = Y.channels.filter(function (x) { return x.id === parts[1]; })[0];
      title = c.id + ' · ' + c.name.toUpperCase() + ' · 2025';
      html = '<div class="crumbs"><span>ALL</span> / <span>2025 CHANNELS</span> / ' + c.id + '</div><h3 style="font:400 30px var(--serif);margin:0 0 6px">' + esc(c.name) + '</h3><dl>' +
        [['Identified people', n(c.identified)], ['Registrations', n(c.regs) + ' (' + pct(c.reg_rate) + ' of identified)'], ['Confirmed (latest status)', n(c.confirmed)], ['Verified attendees', n(c.attendees) + ' (' + pct(c.show) + ' show rate)'],
          ['Net spend', '₹' + n(c.spend)], ['Cost per registration', '₹' + n(c.cpr, 1)], ['Cost per verified attendee', '₹' + n(c.cpa, 1)]].map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') +
        '</dl><div class="note">' + pb('SOURCED', C.dataset_note) + ' Computed from person-level records; the same numbers appear in the live Growth Center (2025 view).</div>';
    }
    $('#drawer-title').textContent = title;
    $('#drawer-body').innerHTML = html;
    lastFocus = document.activeElement;
    $('#drawer').classList.add('show'); $('#drawer-bg').classList.add('show'); $('#drawer').setAttribute('aria-hidden', 'false');
    $('#drawer-close').focus();
  }
  function closeDrawer() {
    $('#drawer').classList.remove('show'); $('#drawer-bg').classList.remove('show'); $('#drawer').setAttribute('aria-hidden', 'true');
    if (lastFocus) lastFocus.focus();
  }

  /* ---------------- global wiring ---------------- */
  function wire() {
    document.addEventListener('click', function (e) { var t = e.target.closest('[data-open]'); if (t) openDrawer(t.dataset.open); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
      var t = e.target.closest && e.target.closest('tr[data-open]');
      if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDrawer(t.dataset.open); }
    });
    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#drawer-bg').addEventListener('click', closeDrawer);
    var tip = $('#tip');
    var show = function (el, x, y) { tip.textContent = el.dataset.tip; tip.classList.add('show'); var w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.max(6, Math.min(x + 12, window.innerWidth - w - 6)) + 'px'; tip.style.top = Math.max(6, (y - h - 10 < 0 ? y + 16 : y - h - 10)) + 'px'; };
    document.addEventListener('mousemove', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else tip.classList.remove('show'); });
    document.addEventListener('focusin', function (e) { var el = e.target.closest && e.target.closest('[data-tip]'); if (el) { var r = el.getBoundingClientRect(); show(el, r.left, r.top); } else tip.classList.remove('show'); });
    document.addEventListener('scroll', function () { tip.classList.remove('show'); }, { passive: true });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) $$('.navlinks a').forEach(function (a) { var on = a.dataset.sec === en.target.id; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }); });
      }, { rootMargin: '-45% 0px -50% 0px' });
      $$('.exhibit').forEach(function (s) { io.observe(s); });
    }
  }

  /* ---------------- embedded AI analyst (same backend as the Growth Center: /api/ai/*) ---------------- */
  var chat = { ed: 'AMD27', conv: null, busy: false, ok: null };
  var SUGG = {
    AMD27: ['Which campaign is underperforming?', 'Why?', 'What should we do about it?', 'What is the expected impact?', 'Create a task for that', 'Are we on track for the attendee goal?', 'Which tasks are overdue?'],
    CF25: ['How many unique verified visitors came in 2025?', 'Compare cost per verified attendee across campaigns', 'What was the show rate of Paid Social in 2025?', 'Where is the funnel bottleneck?', 'Which colleges did attendees come from?'],
  };
  function md(text) {
    var inl = function (t) { return esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])_([^_]+)_(?=$|[\s.,)])/g, '$1<em>$2</em>').replace(/`([^`]+)`/g, '<code>$1</code>'); };
    var L = String(text || '').split('\n'), out = '', i = 0;
    while (i < L.length) {
      var l = L[i];
      if (/^\s*\|.*\|\s*$/.test(l)) {
        var rows = []; while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) { rows.push(L[i]); i++; }
        var cells = function (r) { return r.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
        rows = rows.filter(function (r, k) { return !(k === 1 && /^[\s|:-]+$/.test(r)); });
        out += '<table><thead><tr>' + cells(rows[0]).map(function (c) { return '<th>' + inl(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.slice(1).map(function (r) { return '<tr>' + cells(r).map(function (c) { return '<td>' + inl(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
        continue;
      }
      if (/^\s*[-*]\s+/.test(l)) { var it = []; while (i < L.length && /^\s*[-*]\s+/.test(L[i])) { it.push(L[i].replace(/^\s*[-*]\s+/, '')); i++; } out += '<ul>' + it.map(function (t) { return '<li>' + inl(t) + '</li>'; }).join('') + '</ul>'; continue; }
      if (l.trim()) out += '<p>' + inl(l) + '</p>';
      i++;
    }
    return out;
  }
  function chatOpen() {
    lastFocus = document.activeElement;
    $('#chat').classList.add('show'); $('#chat').setAttribute('aria-hidden', 'false');
    if (chat.ok === null) chatHealth();
    drawSugg(); setTimeout(function () { $('#chat-in').focus(); }, 50);
  }
  function chatClose() { $('#chat').classList.remove('show'); $('#chat').setAttribute('aria-hidden', 'true'); if (lastFocus) lastFocus.focus(); }
  function chatHealth() {
    if (!SERVED) { chat.ok = false; chatOffline(); return; }
    fetch('/api/health').then(function (r) { return r.json(); }).then(function (h) {
      chat.ok = true;
      $('#chat-mode').textContent = h.ai.provider === 'local' ? 'LOCAL ANALYST (NO LLM KEY)' : (h.ai.provider + ' · ' + h.ai.model).toUpperCase();
      if (!$('#chat-log').children.length) addMsg('a', 'I answer from the live campaign database, show my calculations, separate evidence from hypotheses, and draft tasks you approve. Pick a data set above, then try a question below.');
    }).catch(function () { chat.ok = false; chatOffline(); });
  }
  function chatOffline() {
    $('#chat-mode').textContent = 'OFFLINE';
    $('#chat-log').innerHTML = '<div class="msg-a"><p><b>The analyst needs the server.</b> This copy was opened as a file, so there is no database to query.</p><p>Open the hosted version: <a href="' + C.meta.live_app + '">' + C.meta.live_app.replace('https://', '') + '</a>, or run <code>cd app; npm install; npm start</code> and open <code>http://localhost:3000</code>.</p></div>';
  }
  function addMsg(who, html, meta, proposals) {
    var d = document.createElement('div');
    if (who === 'u') { d.className = 'msg-u'; d.textContent = html; }
    else {
      d.className = 'msg-a'; d.innerHTML = md(html);
      if (meta && meta.tool_calls && meta.tool_calls.length) d.insertAdjacentHTML('beforeend', '<div class="msg-meta"><details><summary>' + meta.tool_calls.length + ' DATABASE QUER' + (meta.tool_calls.length > 1 ? 'IES' : 'Y') + ' · ' + esc((meta.mode || '').toUpperCase()) + (meta.secs ? ' · ' + meta.secs + ' S' : '') + '</summary>' + meta.tool_calls.map(function (t) { return '<div>' + esc(t.tool) + ' ' + esc(JSON.stringify(t.args || {})) + '</div>'; }).join('') + '</details></div>');
      if (meta && meta.fallback_reason) d.insertAdjacentHTML('beforeend', '<div class="msg-meta acc">LLM unavailable (' + esc(meta.fallback_reason.slice(0, 90)) + '), answered by the local analyst.</div>');
      (proposals || []).forEach(function (p) { d.appendChild(propCard(p)); });
    }
    $('#chat-log').appendChild(d); $('#chat-log').scrollTop = 1e9;
  }
  function propCard(p) {
    var el = document.createElement('div'); el.className = 'prop';
    el.innerHTML = '<div class="label">PROPOSED TASK · NEEDS YOUR APPROVAL</div><div style="margin:4px 0"><b>' + esc(p.title) + '</b></div><div class="mono" style="font-size:11.5px;color:var(--mute)">' + esc(p.campaign_name + ' (' + p.campaign_id + ') · ' + p.owner_name + ' · ' + p.priority + ' · due ' + p.due_date) + '</div>' +
      (p.rationale ? '<div style="font-size:12.5px;margin-top:4px"><b>Evidence:</b> ' + esc(p.rationale) + '</div>' : '') + (p.expected_impact ? '<div style="font-size:12.5px"><b>Expected impact:</b> ' + esc(p.expected_impact) + '</div>' : '') +
      '<div class="controls" style="margin:8px 0 0"><button class="btn on" data-dec="approve">[APPROVE &amp; CREATE]</button><button class="btn" data-dec="reject">[REJECT]</button></div>';
    $$('[data-dec]', el).forEach(function (b) {
      b.addEventListener('click', function () {
        fetch('/api/ai/proposals/' + p.proposal_id + '/' + b.dataset.dec, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          .then(function (r) { return r.json(); }).then(function (r) {
            $('.controls', el).innerHTML = r.error ? '<span class="acc mono">' + esc(r.error) + '</span>' : r.status === 'approved'
              ? '<span class="tag acc">APPROVED · TASK #' + r.task_id + ' CREATED</span> <a class="mono" style="font-size:11.5px" href="' + APP + 'tasks">view on the task board ↗</a>' : '<span class="tag mute">REJECTED</span>';
          });
      });
    });
    return el;
  }
  function drawSugg() { $('#chat-sugg').innerHTML = SUGG[chat.ed].map(function (q) { return '<button type="button">' + esc(q) + '</button>'; }).join(''); $$('#chat-sugg button').forEach(function (b) { b.addEventListener('click', function () { send(b.textContent); }); }); }
  function send(q) {
    q = (q || '').trim(); if (!q || chat.busy) return;
    if (chat.ok === false) { chatOffline(); return; }
    $('#chat-in').value = ''; addMsg('u', q); chat.busy = true;
    var t = document.createElement('div'); t.className = 'typing'; var t0 = Date.now(); t.textContent = 'QUERYING THE DATABASE…'; $('#chat-log').appendChild(t);
    var tick = setInterval(function () { var sec = Math.round((Date.now() - t0) / 1000); t.textContent = 'QUERYING THE DATABASE · ' + sec + ' S' + (sec > 8 ? ' · THE LLM IS CHAINING TOOL CALLS' : ''); }, 1000);
    fetch('/api/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: q, conversation_id: chat.conv || undefined, edition: chat.ed }) })
      .then(function (r) { return r.json(); }).then(function (r) {
        clearInterval(tick); t.remove(); chat.busy = false;
        if (r.error) { addMsg('a', 'Error: ' + r.error); return; }
        chat.conv = r.conversation_id;
        $('#chat-mode').textContent = r.mode === 'local' ? 'LOCAL ANALYST' : (r.mode + ' · ' + r.model).toUpperCase();
        addMsg('a', r.answer, { tool_calls: r.tool_calls, mode: r.mode, fallback_reason: r.fallback_reason, secs: Math.round((Date.now() - t0) / 100) / 10 }, r.proposals);
      }).catch(function (e) { clearInterval(tick); t.remove(); chat.busy = false; addMsg('a', 'Could not reach the server: ' + e.message); });
  }
  function wireChat() {
    $('#nav-ai').addEventListener('click', chatOpen);
    var c = $('#cta-ai'); if (c) c.addEventListener('click', chatOpen);
    $('#chat-close').addEventListener('click', chatClose);
    $('#chat-form').addEventListener('submit', function (e) { e.preventDefault(); send($('#chat-in').value); });
    $('#chat-new').addEventListener('click', function () { chat.conv = null; $('#chat-log').innerHTML = ''; chat.ok = null; chatHealth(); });
    $$('[data-ed]').forEach(function (b) { b.addEventListener('click', function () { chat.ed = b.dataset.ed; chat.conv = null; $$('[data-ed]').forEach(function (x) { x.classList.toggle('on', x === b); }); drawSugg(); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#chat').classList.contains('show') && !$('#drawer').classList.contains('show')) chatClose(); });
    if (!SERVED) { var a = $('#nav-app'); a.href = APP; }
  }

  shell(); rSummary(); rEvidence(); rMarket(); rTarget(); rBets(); rSignals(); rRisks(); rMethod(); wire(); wireChat();
  window.FOOTFALL = { plan: plan, checks: checks, BASE: BASE, STRETCH: STRETCH, openDrawer: openDrawer, closeDrawer: closeDrawer, send: send, chatOpen: chatOpen };
})();
