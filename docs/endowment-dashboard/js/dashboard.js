/* UW CEF model-portfolio dashboard: reads data.json (written daily by dashboard/engine.py) and renders the report. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const pct = (x, d = 2) => (x === null || x === undefined || !isFinite(x)) ? "–" : (x * 100).toFixed(d) + "%";
  const pp = (x, d = 2) => (x === null || x === undefined || !isFinite(x)) ? "–" : (x >= 0 ? "+" : "") + (x * 100).toFixed(d);
  const num = (x, d = 2) => (x === null || x === undefined || !isFinite(x)) ? "–" : x.toFixed(d);
  const usdm = (x) => "$" + (x / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + "M";
  const sgn = (x) => (x > 0 ? "pos" : x < 0 ? "neg" : "");
  const fmtDate = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const css = (n) => getComputedStyle($("dash")).getPropertyValue(n).trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const charts = [];

  function table(id, head, rows) {
    const t = $(id); const cap = t.querySelector("caption"); t.innerHTML = "";
    if (cap) t.appendChild(cap);
    t.insertAdjacentHTML("beforeend", "<thead><tr>" + head.map((h) => `<th scope="col">${h}</th>`).join("") + "</tr></thead><tbody>" +
      rows.map((r) => "<tr>" + r.map((c, i) => i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody>");
  }

  function baseOpts(yfmt) {
    const ink = css("--muted"), grid = css("--grid");
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top", align: "start", labels: { color: ink, boxWidth: 14, boxHeight: 3, usePointStyle: false } },
        tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.parsed.y === null ? "–" : yfmt(c.parsed.y)}` } },
      },
      scales: {
        x: { ticks: { color: ink, maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false }, border: { color: grid } },
        y: { ticks: { color: ink, callback: (v) => yfmt(v) }, grid: { color: grid }, border: { display: false } },
      },
      elements: { point: { radius: 0, hoverRadius: 4, hitRadius: 8 }, line: { borderWidth: 2, tension: 0 } },
    };
  }
  const shortDate = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

  function line(id, labels, sets, yfmt, extra) {
    const o = baseOpts(yfmt); if (extra) extra(o);
    charts.push(new Chart($(id), { type: "line", data: { labels: labels.map(shortDate), datasets: sets }, options: o }));
  }

  function render(d) {
    const C = d.config, P = d.perf.portfolio, B = d.perf.benchmark, S = d.strategy;
    const s1 = css("--s1"), s2 = css("--s2"), ref = css("--ref");
    $("asof").textContent = `As of the ${fmtDate(d.asof)} close · inception ${fmtDate(d.inception)} · updated ${d.generated_utc}`;
    if (d.years < 1) $("short-note").hidden = false;

    // 1 objectives
    const a = C.assets;
    $("objectives").innerHTML = [
      ["Spending policy", `<p>${(C.spending_rate * 100).toFixed(2)}% a year (4.00% programs + 0.75% administration). ${esc(C.spending)}.</p>`],
      ["Return and risk objectives", `<ul><li>Return: ${(C.objective_nominal * 100).toFixed(2)}% a year nominal (4.75% real + 2.0% inflation), net of costs.</li><li>Beat ${esc(C.benchmark.name)}.</li><li>Expected volatility no higher than the benchmark (${pct(C.limits.vol_limit)} under our CME); drawdown above 25% is reported to the Board.</li></ul>`],
      ["Asset allocation policy and limits", `<ul><li>${a.map((x) => `${esc(x.ticker)} ${pct(x.target, 1)} (${pct(x.min, 0)}–${pct(x.max, 0)})`).join(", ")}.</li><li>Growth 60–90%, defensive 10–40%; U.S. at least 60% of equity; rebalance outside ±5 points.</li></ul>`],
    ].map(([h, b]) => `<div class="dash-card"><h3>${h}</h3>${b}</div>`).join("");

    // 2 summary
    const fails = d.checks.filter((c) => !c.ok);
    const k = [
      ["Market value", usdm(d.value.now), `Start ${usdm(d.value.start)} · spending paid ${usdm(d.value.spending_paid)}`],
      ["Return since inception", pct(P.cum), `Benchmark ${pct(B.cum)} · objective ${pct(d.perf.objective_cum)}`],
      ["Against benchmark", pp(d.perf.excess_vs_benchmark) + " pts", d.perf.excess_vs_benchmark >= 0 ? "Ahead of the 70/30 benchmark" : "Behind the 70/30 benchmark"],
      ["Volatility (annualized)", pct(P.vol), `Benchmark ${pct(B.vol)} · policy limit ${pct(C.limits.vol_limit)}`],
      ["Maximum drawdown", pct(P.max_dd), `Current ${pct(d.perf.dd_now)} · Board trigger −25%`],
      ["Compliance", fails.length ? `${fails.length} issue${fails.length > 1 ? "s" : ""}` : "All clear", `${d.checks.length} policy checks`],
    ];
    $("kpis").innerHTML = k.map(([kk, v, s]) => `<div class="kpi"><p class="k">${kk}</p><p class="v">${v}</p><p class="s">${s}</p></div>`).join("");
    const best = [...d.assets].sort((x, y) => y.contribution - x.contribution);
    $("commentary").innerHTML = [
      `Since inception on ${fmtDate(d.inception)}, the portfolio returned ${pct(P.cum)} after trading costs, against ${pct(B.cum)} for ${esc(C.benchmark.name)}, so it is ${Math.abs(d.perf.excess_vs_benchmark * 100).toFixed(2)} points ${d.perf.excess_vs_benchmark >= 0 ? "ahead of" : "behind"} the benchmark. The return objective implies ${pct(d.perf.objective_cum)} over the same period.`,
      `The largest contribution came from ${esc(best[0].name)} (${pp(best[0].contribution)} points) and the weakest from ${esc(best[best.length - 1].name)} (${pp(best[best.length - 1].contribution)} points).`,
      `Realized volatility was ${pct(P.vol)} against ${pct(B.vol)} for the benchmark, with a beta of ${num(P.beta)} and a maximum drawdown of ${pct(P.max_dd)}. ${fails.length ? "Compliance issues: " + fails.map((f) => esc(f.rule)).join("; ") + "." : "All investment policy checks are met."}`,
    ].map((t) => `<p>${t}</p>`).join("");

    // 3 performance
    const s = d.series;
    line("c-growth", s.dates, [
      { label: "Portfolio", data: s.portfolio.map((x) => x * 100), borderColor: s1, backgroundColor: s1 },
      { label: "70/30 benchmark", data: s.benchmark.map((x) => x * 100), borderColor: s2, backgroundColor: s2 },
      { label: "Return objective (6.85% a year)", data: s.objective.map((x) => x * 100), borderColor: ref, backgroundColor: ref, borderDash: [6, 4], borderWidth: 1.5 },
    ], (v) => "$" + v.toFixed(1));
    const row = (lab, f, p, b) => [lab, f(p), f(b)];
    table("t-metrics", ["Metric", "Portfolio", "Benchmark"], [
      row("Return since inception", pct, P.cum, B.cum), row("Annualized mean return", pct, P.ann_mean, B.ann_mean),
      row("Compounded annual return (CAGR)", pct, P.cagr, B.cagr), row("Volatility (annualized)", pct, P.vol, B.vol),
      row("Sharpe ratio", num, P.sharpe, B.sharpe), row("Sortino ratio (MAR = risk-free)", num, P.sortino, B.sortino),
      row("Beta vs benchmark", num, P.beta, B.beta), row("Jensen's alpha (annual)", pct, P.alpha, B.alpha),
      row("Treynor ratio", num, P.treynor, B.treynor), ["Tracking error", pct(P.te), "–"], ["Information ratio", num(P.ir), "–"],
      ["Upside capture", pct(P.upside_capture, 1), "100.0%"], ["Downside capture", pct(P.downside_capture, 1), "100.0%"],
      ["Capture ratio", num(P.capture_ratio, 3), "1.000"], row("Maximum drawdown", pct, P.max_dd, B.max_dd),
      row("1-day VaR 95% (historical)", pct, P.var95_hist, B.var95_hist), row("Skewness (daily)", num, P.skew, B.skew),
      row("Excess kurtosis (daily)", num, P.kurt, B.kurt), row("Risk-free rate (cash earned, annualized)", pct, P.rf, B.rf),
    ]);
    line("c-dd", s.dates, [{ label: "Drawdown", data: s.drawdown.map((x) => x * 100), borderColor: s1, backgroundColor: s1 + "33", fill: "origin" }],
      (v) => v.toFixed(1) + "%", (o) => { o.plugins.legend.display = false; });
    line("c-roll", s.dates, [
      { label: "Portfolio", data: s.roll_ret.map((x) => x === null ? null : x * 100), borderColor: s1, backgroundColor: s1 },
      { label: "70/30 benchmark", data: s.roll_bm.map((x) => x === null ? null : x * 100), borderColor: s2, backgroundColor: s2 },
    ], (v) => v.toFixed(1) + "%");
    const e = d.hist.edges;
    const hl = d.hist.counts.map((_, i) => `${(e[i] * 100).toFixed(2)}% to ${(e[i + 1] * 100).toFixed(2)}%`);
    const ho = baseOpts((v) => v);
    ho.plugins.legend.display = false;
    ho.plugins.tooltip.callbacks = { title: (c) => hl[c[0].dataIndex], label: (c) => ` ${c.parsed.y} days` };
    ho.scales.x.ticks.callback = function (v, i) { return (e[i] * 100).toFixed(1) + "%"; };
    charts.push(new Chart($("c-hist"), { type: "bar", data: { labels: hl, datasets: [{ label: "Days", data: d.hist.counts, backgroundColor: s1, borderRadius: 4, borderSkipped: "bottom", barPercentage: 0.94, categoryPercentage: 1 }] }, options: ho }));
    $("hist-note").textContent = `Skewness ${num(P.skew)} and excess kurtosis ${num(P.kurt)} (a normal distribution has 0 and 0): ${P.kurt >= 1 ? "fatter tails than normal, so the Sharpe ratio understates tail risk" : "close to normal tails"}.`;

    // 4 asset classes
    table("t-assets", ["Asset class", "Return", "Volatility", "Contribution", "Expected return", "Expected vol"],
      d.assets.map((x) => [`${esc(x.name)} (${x.ticker})`, `<span class="${sgn(x.ret_cum)}">${pct(x.ret_cum)}</span>`, pct(x.vol), `<span class="${sgn(x.contribution)}">${pp(x.contribution)}</span>`, pct(x.exp_return), pct(x.exp_vol)]));
    const co = baseOpts((v) => v.toFixed(2)); co.indexAxis = "y"; co.plugins.legend.display = false;
    co.scales = { x: { ticks: { color: css("--muted"), callback: (v) => v.toFixed(1) }, grid: { color: css("--grid") } }, y: { ticks: { color: css("--muted") }, grid: { display: false } } };
    co.plugins.tooltip.callbacks = { label: (c) => ` ${pp(c.parsed.x / 100)} points` };
    charts.push(new Chart($("c-contrib"), { type: "bar", data: { labels: d.assets.map((x) => x.ticker), datasets: [{ data: d.assets.map((x) => x.contribution * 100), backgroundColor: d.assets.map((x) => x.contribution >= 0 ? css("--div-pos") : css("--div-neg")), borderRadius: 4, barPercentage: 0.8 }] }, options: co }));

    // 5 holdings
    const ao = baseOpts((v) => v.toFixed(0) + "%");
    ao.plugins.tooltip.callbacks = { label: (c) => ` ${c.dataset.label}: ${c.parsed.y.toFixed(2)}%` };
    charts.push(new Chart($("c-alloc"), { type: "bar", data: { labels: d.assets.map((x) => x.ticker), datasets: [
      { label: "Current", data: d.assets.map((x) => x.weight * 100), backgroundColor: s1, borderRadius: 4 },
      { label: "Target", data: d.assets.map((x) => x.target * 100), backgroundColor: css("--ref") + "88", borderRadius: 4 },
    ] }, options: ao }));
    table("t-holdings", ["Asset", "Value", "Weight", "Target", "Drift", "Band", "Trade to target"],
      d.assets.map((x) => [x.ticker, usdm(x.value), pct(x.weight), pct(x.target), pp(x.drift) + " pts",
        Math.abs(x.drift) > C.band ? '<span class="tag bad">⚠ outside</span>' : '<span class="tag ok">✓ inside</span>',
        (x.trade_to_target >= 0 ? "Buy " : "Sell ") + usdm(Math.abs(x.trade_to_target))]));
    table("t-events", ["Date", "Event", "Amount", "Detail"], d.events.length ? d.events.map((ev) => [ev.date, ev.type, usdm(ev.amount),
      ev.type === "Rebalance" ? `${esc(ev.reason)}; cost ${usdm(ev.cost)}` : "Quarterly spending distribution, taken pro rata"]) : [["–", "No events yet", "–", ""]]);

    // 6 compliance
    $("checks").innerHTML = d.checks.map((c) => `<li><span class="tag ${c.ok ? "ok" : "bad"}">${c.ok ? "✓ Met" : "⚠ Breach"}</span><span>${esc(c.rule)}${c.note ? ` <span class="muted">(${esc(c.note)})</span>` : ""}</span><span class="val">${c.fmt === "pct" ? pct(c.value) : ""}</span></li>`).join("");

    // 7 correlation heatmap (diverging: orange negative, gray 0, blue positive)
    function heat(kind) {
      const m = d.corr[kind], t = d.corr.tickers;
      const mix = (x) => { const a = Math.min(1, Math.abs(x)); const c = x >= 0 ? css("--div-pos") : css("--div-neg"); return `color-mix(in srgb, ${c} ${Math.round(a * 85)}%, ${css("--div-mid")})`; };
      table("t-corr", [""].concat(t), t.map((r, i) => [r].concat(m[i].map((x) => `<span style="display:block;border-radius:6px;padding:4px 0;background:${mix(x)};color:${Math.abs(x) > 0.55 ? "#fff" : "inherit"}">${x.toFixed(2)}</span>`))));
      document.querySelectorAll("[data-corr]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.corr === kind)));
    }
    heat("realized");
    document.querySelectorAll("[data-corr]").forEach((b) => b.addEventListener("click", () => heat(b.dataset.corr)));

    // 8 strategy evidence
    table("t-saa", ["Asset", "Target", "Range", "Expected return", "Expected vol"], a.map((x, i) => [`${esc(x.name)} (${x.ticker})`, pct(x.target, 1), `${pct(x.min, 0)}–${pct(x.max, 0)}`, pct(S.cme.assets[i].exp_return), pct(S.cme.assets[i].exp_vol)])
      .concat([["<strong>Portfolio (expected)</strong>", "100%", "", `<strong>${pct(S.expected.ret)}</strong>`, `<strong>${pct(S.expected.vol)}</strong>`]]));
    table("t-backtest", ["Window", "Period", "CAGR", "Volatility", "Sharpe"], S.backtests.map((b) => [`${esc(b.set)}, ${b.years} yr`, `${b.start.slice(0, 7)} – ${b.end.slice(0, 7)}`, pct(b.cagr), pct(b.vol), num(b.sharpe)]));
    table("t-scen", ["Scenario", "Period", "CAGR", "Volatility", "Max drawdown"], S.scenarios.map((x) => [`${esc(x.name)} <span class="muted">(${esc(x.type.toLowerCase())})</span>`, `${x.start.slice(0, 7)} – ${x.end.slice(0, 7)}`, `<span class="${sgn(x.cagr)}">${pct(x.cagr)}</span>`, pct(x.vol), pct(x.max_drawdown)]));
    table("t-mc", ["Scenario repeated", "Average", "5th pct", "Median", "95th pct", "Chance of loss"], S.monte_carlo.map((x) => [esc(x.name), pct(x.avg_return), pct(x.p05), pct(x.p50), pct(x.p95), pct(x.prob_loss, 0)]));

    // 9 method
    $("method").innerHTML = [
      `<strong>Portfolio.</strong> Starts at the strategic allocation with ${usdm(C.start_value)} on the ${fmtDate(d.inception)} close (UW CEF market value at June 30, 2026). No tactical tilts at inception. Holdings are seven index ETFs; prices are adjusted closes, so dividends are reinvested and ETF fees are already deducted.`,
      `<strong>Rebalancing and costs.</strong> Checked at each month-end; if any asset is more than ${(C.band * 100).toFixed(0)} points from target, all assets go back to target; otherwise once a year at fiscal year-end (June). Trading costs of ${(C.trading_cost * 1e4).toFixed(0)} basis points of traded value reduce returns.`,
      `<strong>Spending.</strong> ${esc(C.spending)}; taken pro rata from all holdings. Returns are time-weighted, so spending does not distort them; the market value is shown after spending. Gifts are not modeled.`,
      `<strong>Benchmark.</strong> ${esc(C.benchmark.name)}, rebalanced daily, using ${C.benchmark.parts.map((p) => esc(p.proxy)).join(" and ")} as investable proxies for UW's indices.`,
      `<strong>Metrics.</strong> Daily returns; annualized with 252 trading days. Sharpe and Sortino use the return on cash (BIL) over the same period; Sortino uses that rate as the minimum acceptable return. Capture ratios use days when the benchmark rose or fell (geometric means). VaR is the 5th percentile of daily returns.`,
      `<strong>Strategy evidence.</strong> ${esc(S.cme.source)}. The allocation maximizes expected return within the policy ranges at the benchmark's expected volatility. Backtests and scenarios use monthly ETF returns since 2008; the Monte Carlo follows the CFA module (independent normal draws), which understates volatility in crises.`,
    ].map((t) => `<p>${t}</p>`).join("");

    $("dash").setAttribute("aria-busy", "false");
  }

  $("print-report").addEventListener("click", () => window.print());
  fetch("/endowment-dashboard/data.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(render)
    .catch((err) => { $("asof").textContent = "The data could not be loaded (" + err.message + "). Please try again later."; });
  window.addEventListener("beforeprint", () => charts.forEach((c) => c.resize()));
})();
