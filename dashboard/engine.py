#!/usr/bin/env python3
"""Daily data engine for the UW CEF model-portfolio dashboard (dipenwho.com/endowment-dashboard/).

Downloads adjusted closes (dividends reinvested) since inception, runs the portfolio with the IPS rules and
writes one JSON file the page reads:
  static/endowment-dashboard/data.json   (source, copied by build.py)
  docs/endowment-dashboard/data.json     (published copy, so the daily job needs no full site rebuild)

Portfolio rules (dashboard/config.json, exported from the verified Excel model):
  - starts at the strategic allocation (SAA) on the inception close with the starting value; no tilts
  - each month-end: if any asset is more than the band (5 points) away from its target, rebalance all to target;
    at fiscal year-end (June) always rebalance; trading cost on traded value
  - spending: 4.75% of the opening value for fiscal 2027, paid quarterly at quarter-end, taken pro rata
  - returns are time-weighted (spending is an external flow; trading costs reduce returns)
Run: python3 dashboard/engine.py   (needs yfinance, pandas, numpy)
"""
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / "dashboard" / "config.json").read_text())
STRAT = json.loads((ROOT / "dashboard" / "strategy.json").read_text())
TK = [a["ticker"] for a in CFG["assets"]]
TGT = np.array([a["target"] for a in CFG["assets"]])
BM = {p["ticker"]: p["weight"] for p in CFG["benchmark"]["parts"]}
D = 252                                                                   # trading days per year


def fetch_prices():
    import yfinance as yf
    start = (pd.Timestamp(CFG["inception"]) - pd.Timedelta(days=10)).strftime("%Y-%m-%d")
    df = yf.download(TK + list(BM), start=start, auto_adjust=False, progress=False)["Adj Close"]
    df = df[TK + list(BM)].dropna(how="all").ffill().dropna()
    df.index = pd.to_datetime(df.index).tz_localize(None)
    return df.loc[CFG["inception"]:]


def run(px):
    P = px[TK].values; dates = px.index
    V0 = float(CFG["start_value"]); units = V0 * TGT / P[0]
    yearly = CFG["spending_rate"] * V0; q_pay = yearly / 4
    values, rets, weights, flows, events = [V0], [], [TGT.copy()], [0.0], []
    for t in range(1, len(dates)):
        d = dates[t]; nxt = dates[t + 1] if t + 1 < len(dates) else None
        prev = values[-1]
        val = float(units @ P[t]); gross = val
        month_end = nxt is None and d.is_month_end or (nxt is not None and nxt.month != d.month)
        # a month-end is only "complete" once the next month has started (or the calendar month has ended)
        flow = cost = 0.0
        if month_end and nxt is not None:
            if d.month in (3, 6, 9, 12):                                     # quarterly spending, pro rata
                units *= (val - q_pay) / val; val -= q_pay; flow = q_pay
                events.append(dict(date=str(d.date()), type="Spending", amount=q_pay))
            w = units * P[t] / val; drift = np.abs(w - TGT).max()
            if drift > CFG["band"] or d.month == 6:
                traded = float(np.abs(val * TGT - units * P[t]).sum()); cost = traded * CFG["trading_cost"]
                val -= cost; units = val * TGT / P[t]
                events.append(dict(date=str(d.date()), type="Rebalance", amount=traded, cost=cost,
                                   reason="annual (fiscal year-end)" if d.month == 6 else f"drift {drift:.1%} above band"))
        r = (gross - cost) / prev - 1                                       # time-weighted: spending excluded
        values.append(val); rets.append(r); flows.append(flow); weights.append(units * P[t] / val)
    return dates, np.array(values), np.array(rets), np.array(weights), np.array(flows), events


def ann_mean(r): return (1 + np.mean(r)) ** D - 1
def ann_vol(r): return float(np.std(r, ddof=1) * math.sqrt(D))
def cagr(r): return float(np.prod(1 + r) ** (D / len(r)) - 1)


def metrics(r, b, rf_d):
    """Unit 6 metrics on daily returns r (portfolio) vs b (benchmark); rf_d = daily cash returns."""
    n = len(r); rf = cagr(rf_d); mean = ann_mean(r); vol = ann_vol(r)
    mar = (1 + rf) ** (1 / D) - 1                                           # Sortino MAR = risk-free (PSM)
    semi = math.sqrt(np.sum(np.minimum(r - mar, 0) ** 2) / n) * math.sqrt(D)
    up, dn = b > 0, b < 0                                                    # capture: benchmark up / down days
    gm = lambda x: float(np.prod(1 + x) ** (1 / len(x)) - 1) if len(x) else float("nan")
    uc = gm(r[up]) / gm(b[up]); dc = gm(r[dn]) / gm(b[dn])
    cov = np.cov(r, b, ddof=1); beta = float(cov[0, 1] / cov[1, 1])
    act = r - b; te = ann_vol(act)
    cum = np.cumprod(1 + r); dd = cum / np.maximum.accumulate(np.maximum(cum, 1)) - 1
    s = pd.Series(r)
    return dict(days=n, cum=float(np.prod(1 + r) - 1), ann_mean=mean, cagr=cagr(r), vol=vol, rf=rf,
                sharpe=(mean - rf) / vol, sortino=(mean - rf) / semi if semi else None, semi_dev=semi,
                skew=float(s.skew()), kurt=float(s.kurt()), beta=beta,
                alpha=mean - (rf + beta * (ann_mean(b) - rf)), treynor=(mean - rf) / beta,
                te=te, ir=(ann_mean(r) - ann_mean(b)) / te if te else None,
                upside_capture=uc, downside_capture=dc, capture_ratio=uc / dc,
                max_dd=float(dd.min()), var95_hist=float(-np.percentile(r, 5)),
                var95_param=float(-(np.mean(r) - 1.6449 * np.std(r, ddof=1))))


def main():
    px = fetch_prices()
    dates, V, r, W, flows, events = run(px)
    b = (px[list(BM)].pct_change().iloc[1:].values @ np.array(list(BM.values())))
    rf_d = px["BIL"].pct_change().iloc[1:].values
    asof = dates[-1]
    yrs = (asof - dates[0]).days / 365.25
    mp, mb = metrics(r, b, rf_d), metrics(b, b, rf_d)
    cum_p = np.concatenate([[1], np.cumprod(1 + r)]); cum_b = np.concatenate([[1], np.cumprod(1 + b)])
    obj = [(1 + CFG["objective_nominal"]) ** ((d - dates[0]).days / 365.25) for d in dates]
    dd = cum_p / np.maximum.accumulate(cum_p) - 1
    # drawdown duration (trading days under the previous peak, current or longest)
    under = dd < 0; run_len = longest = 0
    for u in under: run_len = run_len + 1 if u else 0; longest = max(longest, run_len)
    # asset returns and contributions since inception
    ar = px[TK].pct_change().iloc[1:].values
    contrib = (W[:-1] * ar).sum(0)                                          # sum of daily contributions
    asset_rows = []
    cmeA = {a["ticker"]: a for a in STRAT["cme"]["assets"]}
    for j, a in enumerate(CFG["assets"]):
        t = a["ticker"]; x = ar[:, j]
        asset_rows.append(dict(ticker=t, name=a["name"], group=a["group"], target=a["target"], min=a["min"], max=a["max"],
                               weight=float(W[-1, j]), drift=float(W[-1, j] - a["target"]),
                               value=float(V[-1] * W[-1, j]), trade_to_target=float(V[-1] * (a["target"] - W[-1, j])),
                               ret_cum=float(np.prod(1 + x) - 1), vol=ann_vol(x), contribution=float(contrib[j]),
                               exp_return=cmeA[t]["exp_return"], exp_vol=cmeA[t]["exp_vol"]))
    w = W[-1]; idx = {t: i for i, t in enumerate(TK)}
    growth = float(sum(w[idx[t]] for t in TK if CFG["assets"][idx[t]]["group"] == "growth"))
    eq = w[idx["SPY"]] + w[idx["VEA"]] + w[idx["EEM"]]
    L = CFG["limits"]
    # ranges limit the strategic targets; actual weights may drift up to the band (5 points) before rebalancing (IPS)
    checks = [dict(rule=f"{a['ticker']}: target {a['target']:.1%} within {a['min']:.0%}-{a['max']:.0%}; actual within ±{CFG['band'] * 100:.0f} points of target",
                   value=float(w[idx[a['ticker']]]), fmt="pct",
                   ok=bool(a["min"] - 1e-9 <= a["target"] <= a["max"] + 1e-9 and abs(w[idx[a["ticker"]]] - a["target"]) <= CFG["band"] + 1e-12))
              for a in CFG["assets"]]
    checks += [dict(rule="Growth assets 60%-90% (UW policy)", value=growth, fmt="pct", ok=L["growth"][0] <= growth <= L["growth"][1]),
               dict(rule="Defensive assets 10%-40% (UW policy)", value=1 - growth, fmt="pct", ok=L["defensive"][0] <= 1 - growth <= L["defensive"][1]),
               dict(rule="U.S. at least 60% of equity (home bias)", value=float(w[idx["SPY"]] / eq), fmt="pct", ok=w[idx["SPY"]] / eq >= L["us_share_of_equity_min"]),
               dict(rule="Largest sector at most 30% (UW: REITs are one sector)", value=float(w[idx["VNQ"]]), fmt="pct", ok=w[idx["VNQ"]] <= L["sector_max"]),
               dict(rule="Realized volatility at most the 70/30 benchmark's", value=mp["vol"], fmt="pct", ok=mp["vol"] <= mb["vol"] + 1e-12, note=f"benchmark {mb['vol']:.2%}"),
               dict(rule="Tracking error against the 70/30 benchmark at most 3% a year", value=mp["te"], fmt="pct", ok=bool(mp["te"] <= 0.03)),
               dict(rule="Foreign currency exposure, unhedged by policy", value=float(w[idx["VEA"]] + w[idx["EEM"]]), fmt="pct", ok=True,
                    note="information: developed ex-U.S. and emerging equity"),
               dict(rule="Drawdown smaller than 25% (Board reporting trigger)", value=mp["max_dd"], fmt="pct", ok=mp["max_dd"] > -L["drawdown_trigger"]),
               dict(rule="No leverage, no derivatives, long only", value=None, fmt="text", ok=bool((w >= -1e-12).all() and abs(w.sum() - 1) < 1e-9)),
               dict(rule="Liquidity: at least 25% convertible to cash within a month", value=1.0, fmt="pct", ok=True, note="all holdings are daily-traded ETFs")]
    # histogram of daily returns
    hist_edges = np.linspace(np.floor(r.min() * 400) / 400, np.ceil(r.max() * 400) / 400, 16)
    counts, edges = np.histogram(r, bins=hist_edges)
    corr = np.corrcoef(ar.T)
    roll = 21                                                                # 1-month (21 trading days) rolling return
    roll_ret = [None if t < roll else float(cum_p[t] / cum_p[t - roll] - 1) for t in range(len(dates))]
    roll_bm = [None if t < roll else float(cum_b[t] / cum_b[t - roll] - 1) for t in range(len(dates))]
    out = dict(
        generated_utc=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), asof=str(asof.date()),
        inception=str(dates[0].date()), years=yrs, config=CFG, strategy=STRAT,
        value=dict(start=float(V[0]), now=float(V[-1]), spending_paid=float(flows.sum()),
                   investment_gain=float(V[-1] - V[0] + flows.sum())),
        perf=dict(portfolio=mp, benchmark=mb,
                  objective_cum=float(obj[-1] - 1), excess_vs_benchmark=mp["cum"] - mb["cum"], excess_vs_objective=mp["cum"] - (obj[-1] - 1),
                  dd_now=float(dd[-1]), dd_longest_days=int(longest)),
        series=dict(dates=[str(d.date()) for d in dates], value=[round(float(v), 0) for v in V],
                    portfolio=[round(float(x), 6) for x in cum_p], benchmark=[round(float(x), 6) for x in cum_b],
                    objective=[round(float(x), 6) for x in obj], drawdown=[round(float(x), 6) for x in dd],
                    roll_ret=[None if x is None else round(x, 6) for x in roll_ret],
                    roll_bm=[None if x is None else round(x, 6) for x in roll_bm],
                    weights={t: [round(float(x), 5) for x in W[:, j]] for j, t in enumerate(TK)}),
        assets=asset_rows, checks=checks, events=events,
        hist=dict(edges=[float(x) for x in edges], counts=[int(c) for c in counts]),
        corr=dict(tickers=TK, realized=[[round(float(x), 3) for x in row] for row in corr], cme=STRAT["cme"]["corr"]),
    )
    text = json.dumps(out, separators=(",", ":"), allow_nan=False, default=lambda o: o.item() if hasattr(o, "item") else float(o))
    for d in (ROOT / "static" / "endowment-dashboard", ROOT / "docs" / "endowment-dashboard"):
        if d.parent.exists():
            d.mkdir(parents=True, exist_ok=True); (d / "data.json").write_text(text)
    print(f"as of {out['asof']}: value ${V[-1] / 1e6:,.1f}M | since inception {mp['cum']:.2%} vs benchmark {mb['cum']:.2%} "
          f"vs objective {obj[-1] - 1:.2%} | vol {mp['vol']:.2%} | max DD {mp['max_dd']:.2%} | events {len(events)}")


if __name__ == "__main__":
    main()
