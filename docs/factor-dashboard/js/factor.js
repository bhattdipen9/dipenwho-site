/* Equity Factor Research dashboard: study results + live out-of-sample tracking (data.json from dashboard/factor_engine.py). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ok = (x) => x !== null && x !== undefined && isFinite(x);
  const pct = (x, d = 1) => ok(x) ? (x * 100).toFixed(d) + "%" : "–";
  const spct = (x, d = 1) => ok(x) ? (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%" : "–";
  const num = (x, d = 2) => ok(x) ? x.toFixed(d) : "–";
  const sgn = (x) => (x > 0 ? "pos" : x < 0 ? "neg" : "");
  const css = (n) => getComputedStyle($("dash")).getPropertyValue(n).trim();
  const fmtDate = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const mon = (s) => new Date(s + "-01T00:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });
  const charts = [];

  function table(id, head, rows) {
    const t = $(id); const cap = t.querySelector("caption"); t.innerHTML = ""; if (cap) t.appendChild(cap);
    t.insertAdjacentHTML("beforeend", "<thead><tr>" + head.map((h) => `<th scope="col">${h}</th>`).join("") + "</tr></thead><tbody>" +
      rows.map((r) => "<tr>" + r.map((c, i) => i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody>");
  }
  function opts(yfmt) {
    const ink = css("--muted"), grid = css("--grid");
    return {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "top", align: "start", labels: { color: ink, boxWidth: 14, boxHeight: 3 } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.parsed.y === null ? "–" : yfmt(c.parsed.y)}` } } },
      scales: { x: { ticks: { color: ink, maxTicksLimit: 9, maxRotation: 0 }, grid: { display: false }, border: { color: grid } },
        y: { ticks: { color: ink, callback: (v) => yfmt(v) }, grid: { color: grid }, border: { display: false } } },
      elements: { point: { radius: 0, hoverRadius: 4, hitRadius: 8 }, line: { borderWidth: 2, tension: 0 } },
    };
  }
  const chart = (id, cfg) => charts.push(new Chart($(id), cfg));

  function render(d) {
    const S = d.study, L = d.live, s1 = css("--s1"), s2 = css("--s2"), ref = css("--ref");
    const NAMES = { momentum: "Momentum (12-1)", composite: "Three-factor composite", validation_selected: "Random Forest (validation-selected)" };
    $("asof").textContent = `As of the ${fmtDate(d.asof)} close · live since ${fmtDate(d.live_start)} · updated ${d.generated_utc}`;

    // ---------- 1 summary ----------
    const sum = Object.fromEntries(S.summary.map((r) => [r.strategy, r]));
    const done = (s) => L[s].months.filter((m) => m.net !== null);
    const liveCum = (s) => done(s).reduce((a, m) => a * (1 + m.net), 1) - 1;
    const eqLast = (s) => L[s].equity.length ? L[s].equity[L[s].equity.length - 1] - 1 : 0;
    const icM = S.factor_ic.find((r) => r.factor === "momentum_z");
    const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
    const k = [
      ["Momentum, study holdout", spct(sum.momentum.cumulative_return), `63 months · Sharpe ${num(sum.momentum.sharpe_zero_rf)} · max drawdown ${pct(sum.momentum.max_drawdown)}`],
      ["Momentum rank IC, holdout", num(icM.mean_rank_ic, 3), `positive in ${pct(icM.positive_ic_rate, 0)} of months: a small, noisy edge`],
      ["Validation-selected model, holdout", spct(sum.validation_selected.cumulative_return), `Random Forest · Sharpe ${num(sum.validation_selected.sharpe_zero_rf)} · validation IC was negative`],
      ["Momentum, live since May 2026", spct(eqLast("momentum")), `${done("momentum").length} complete months ${spct(liveCum("momentum"))} + this month so far`],
      ["Composite, live since May 2026", spct(eqLast("composite")), `${done("composite").length} complete months ${spct(liveCum("composite"))} + this month so far`],
      ["Live mean IC (momentum / composite)", `${num(mean(L.momentum.ic), 2)} / ${num(mean(L.composite.ic), 2)}`, `over ${L.momentum.ic.length} completed live months`],
    ];
    $("kpis").innerHTML = k.map(([a, b, c]) => `<div class="kpi"><p class="k">${a}</p><p class="v">${b}</p><p class="s">${c}</p></div>`).join("");
    $("commentary").innerHTML = [
      `The study asked whether simple price-based factors (momentum, low volatility, liquidity) rank next-month returns across ten large U.S. stocks, and whether a long-short portfolio built on them survives trading costs. Over the 63-month holdout, momentum's rank IC was a modest ${num(icM.mean_rank_ic, 3)}, yet the momentum portfolio returned ${spct(sum.momentum.cumulative_return)} after costs, and the three-factor composite ${spct(sum.composite.cumulative_return)}.`,
      `Since the study ended, the same rules have been run on new data every day. After ${done("momentum").length} complete months, momentum is ${spct(liveCum("momentum"))} and the composite ${spct(liveCum("composite"))}, with live ICs averaging ${num(mean(L.momentum.ic), 2)} and ${num(mean(L.composite.ic), 2)}. The new data has not confirmed an edge, which is consistent with the study's cautious conclusion.`,
    ].map((t) => `<p>${t}</p>`).join("");

    // ---------- 2 live ----------
    const idx = new Map(d.context.dates.map((x, i) => [x, i]));
    const labels = d.context.dates.slice(1);
    const align = (s) => { const m = new Map(L[s].dates.map((x, i) => [x, L[s].equity[i]])); return labels.map((x) => m.has(x) ? m.get(x) : null); };
    const lo = opts((v) => "$" + v.toFixed(2));
    lo.spanGaps = true;
    chart("c-live", { type: "line", data: { labels: labels.map((x) => new Date(x + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })), datasets: [
      { label: "Momentum long-short", data: align("momentum"), borderColor: s1, backgroundColor: s1, spanGaps: true },
      { label: "Composite long-short", data: align("composite"), borderColor: s2, backgroundColor: s2, spanGaps: true },
      { label: "SPY (long-only, context)", data: labels.map((x) => d.context.spy[idx.get(x)]), borderColor: ref, backgroundColor: ref, borderDash: [6, 4], borderWidth: 1.5 },
    ] }, options: lo });
    const rows = L.momentum.months.map((m, i) => {
      const c = L.composite.months[i];
      const r = (x) => x.net !== null ? `<span class="${sgn(x.net)}">${spct(x.net)}</span>` : `<span class="${sgn(x.mtd)}">${spct(x.mtd)}</span> <span class="muted">so far</span>`;
      return [mon(m.holding), `${m.long.join(", ")} / ${m.short.join(", ")}`, r(m), `${c.long.join(", ")} / ${c.short.join(", ")}`, r(c)];
    });
    table("t-live", ["Holding month", "Momentum: long / short", "Momentum", "Composite: long / short", "Composite"], rows);

    // ---------- 3 signals ----------
    const sn = d.snapshot, tag = (t, b) => b.long.includes(t) ? '<span class="tag ok">long</span>' : b.short.includes(t) ? '<span class="tag bad">short</span>' : "";
    const rowsS = [...sn.rows].sort((a, b) => b.composite - a.composite).map((r) => [r.ticker, spct(r.momentum), pct(r.volatility), num(r.liquidity, 1), num(r.momentum_z), num(r.low_volatility_z), num(r.liquidity_z), `<strong>${num(r.composite)}</strong>`, tag(r.ticker, sn.momentum), tag(r.ticker, sn.composite)]);
    table("t-signals", ["Stock", "12-1 momentum", "63-day volatility", "Liquidity (log $ volume)", "Momentum z", "Low-vol z", "Liquidity z", "Composite", "Momentum book", "Composite book"], rowsS);
    $("t-signals").querySelector("caption").textContent = `Factor values at the ${mon(d.latest_signal)} month-end (positions held this month), sorted by composite score`;

    // ---------- 4 study ----------
    const sig = S.series.momentum.signal_month;
    chart("c-study", { type: "line", data: { labels: sig.map(mon), datasets: [
      { label: NAMES.momentum, data: S.series.momentum.cum.map((x) => x * 100), borderColor: s1, backgroundColor: s1 },
      { label: NAMES.composite, data: S.series.composite.cum.map((x) => x * 100), borderColor: s2, backgroundColor: s2 },
      { label: NAMES.validation_selected, data: S.series.validation_selected.cum.map((x) => x * 100), borderColor: ref, backgroundColor: ref, borderDash: [6, 4] },
    ] }, options: opts((v) => v.toFixed(0) + "%") });
    table("t-study", ["Strategy", "Cumulative", "Annualized", "Volatility", "Sharpe (0% rf)", "Max drawdown", "Months up", "Turnover / month"],
      ["momentum", "composite", "validation_selected"].map((s) => { const r = sum[s]; return [NAMES[s], `<span class="${sgn(r.cumulative_return)}">${spct(r.cumulative_return)}</span>`, spct(r.annualized_return), pct(r.annualized_volatility), num(r.sharpe_zero_rf), pct(r.max_drawdown), pct(r.positive_month_rate, 0), pct(r.mean_monthly_turnover, 0)]; }));

    // ---------- 5 factors ----------
    const FN = { momentum_z: "Momentum (12-1)", low_volatility_z: "Low volatility", liquidity_z: "Liquidity", composite_score: "Composite" };
    table("t-ic", ["Factor", "Mean rank IC", "Months with IC > 0"], S.factor_ic.map((r) => [FN[r.factor] || r.factor, `<span class="${sgn(r.mean_rank_ic)}">${num(r.mean_rank_ic, 3)}</span>`, pct(r.positive_ic_rate, 0)]));
    let qchart = null;
    function quint(f) {
      const q = S.quintiles.filter((r) => r.factor === f).sort((a, b) => a.quintile - b.quintile);
      const o = opts((v) => v.toFixed(1) + "%"); o.plugins.legend.display = false;
      o.plugins.tooltip.callbacks = { label: (c) => ` ${c.parsed.y.toFixed(2)}% average next-month return` };
      if (qchart) qchart.destroy();
      qchart = new Chart($("c-quint"), { type: "bar", data: { labels: q.map((r) => r.quintile === 1 ? "Q1 (lowest)" : r.quintile === 5 ? "Q5 (highest)" : "Q" + r.quintile), datasets: [{ data: q.map((r) => r.mean_forward_1m_return * 100), backgroundColor: s1, borderRadius: 4, barPercentage: 0.8 }] }, options: o });
      document.querySelectorAll("#q-seg .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.f === f)));
    }
    $("q-seg").innerHTML = Object.keys(FN).map((f) => `<button type="button" class="chip" data-f="${f}" aria-pressed="false">${FN[f]}</button>`).join("");
    document.querySelectorAll("#q-seg .chip").forEach((b) => b.addEventListener("click", () => quint(b.dataset.f)));
    quint("momentum_z");
    const mo = opts((v) => v.toFixed(2)); mo.plugins.legend.display = false;
    chart("c-mic", { type: "bar", data: { labels: S.momentum_ic.month.map(mon), datasets: [{ label: "Rank IC", data: S.momentum_ic.ic, backgroundColor: S.momentum_ic.ic.map((x) => x >= 0 ? css("--div-pos") : css("--div-neg")), barPercentage: 1, categoryPercentage: 0.9 }] }, options: mo });
    const ics = S.momentum_ic.ic;
    $("mic-note").textContent = `Average ${num(mean(ics), 3)} over ${ics.length} months, but the monthly IC swings between ${num(Math.min(...ics), 2)} and ${num(Math.max(...ics), 2)}: with ten stocks, one month's ranking says very little.`;

    // ---------- 6 robustness ----------
    table("t-cost", ["Cost per trade", "Cumulative", "Annualized", "Sharpe"], S.cost_sensitivity.map((r) => [`${r.cost_bps} bp`, spct(r.cumulative_return), spct(r.annualized_return), num(r.sharpe_zero_rf)]));
    table("t-sub", ["Period", "Months", "Cumulative", "Sharpe", "Max drawdown"], S.subperiods.map((r) => [r.period, r.months, `<span class="${sgn(r.cumulative_return)}">${spct(r.cumulative_return)}</span>`, num(r.sharpe_zero_rf), pct(r.max_drawdown)]));
    const MN = { momentum: NAMES.momentum, composite: NAMES.composite, random_forest: NAMES.validation_selected };
    table("t-mkt", ["Strategy", "Beta to SPY", "Correlation"], S.market_exposure.map((r) => [MN[r.strategy], num(r.market_beta), num(r.market_correlation)]));
    const rb = S.random_benchmark[0], rf = S.model_eval_rf;
    $("robust-notes").innerHTML = [
      `<strong>Model selection.</strong> ${S.selection_note} Its holdout IC was ${num(rf.find((r) => r.split === "test").mean_rank_ic, 3)}, so the model is not called predictive.`,
      `<strong>Random benchmark.</strong> ${rb.draws} random long-short selections had a median of ${spct(rb.median_cumulative_return)} (5th–95th: ${spct(rb.p05_cumulative_return)} to ${spct(rb.p95_cumulative_return)}); the selected model sat at the ${(rb.selected_strategy_percentile * 100).toFixed(0)}th percentile.`,
      `<strong>Market.</strong> SPY gained ${spct(S.market_exposure[0].spy_cumulative_return)} over the same months. The selected model's beta of ${num(S.market_exposure.find((r) => r.strategy === "random_forest").market_beta)} shows it was not market-neutral despite zero dollar exposure.`,
    ].map((t) => `<p>${t}</p>`).join("");

    // ---------- 7 method ----------
    $("method").innerHTML = [
      `<strong>Data.</strong> ${S.snapshot} for the study; the live section downloads fresh prices each trading day. Monthly returns use last-trading-day adjusted closes.`,
      `<strong>Factors.</strong> 12-1 momentum (11 monthly returns, skipping the latest month); 63-day volatility (annualized); liquidity = log of 63-day average dollar volume. Each is clipped at the month's 5th/95th percentiles and z-scored; the composite averages momentum, low volatility (negative volatility) and liquidity.`,
      `<strong>Portfolios.</strong> At each month-end, long the top three and short the bottom three stocks, equal weight, 100% each side; held for the next month; 10 bp on traded notional. No borrow or financing costs.`,
      `<strong>Model.</strong> Ridge and Random Forest were trained on ${S.splits.train} and compared on ${S.splits.validation}; the holdout was ${S.splits.holdout}. Results chosen after looking at the holdout (Ridge, an optimized portfolio) are not shown.`,
      `<strong>Live test.</strong> The same rules continue from the study's last positions with the April 2026 signal (May 2026 holding month). The live engine reproduces the study's 63 holdout months exactly (same long and short stocks every month; returns within 0.0001%).`,
      `<strong>Limitations.</strong> Ten hand-picked current mega-caps (survivorship and selection bias); a short and noisy test; no point-in-time fundamentals. This is a research prototype, not a trading strategy.`,
    ].map((t) => `<p>${t}</p>`).join("");
    $("dash").setAttribute("aria-busy", "false");
  }

  fetch("/factor-dashboard/data.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(render)
    .catch((e) => { $("asof").textContent = "The data could not be loaded (" + e.message + "). Please try again later."; });
})();
