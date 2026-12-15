#!/usr/bin/env python3
"""Live out-of-sample tracking for the Equity Factor Research project (dipenwho.com/factor-dashboard/).

Re-implements the study's rules exactly (quant-alpha-research-platform: src/factors/momentum.py,
research_panel.py, backtester/momentum_portfolio.py) on fresh Yahoo Finance data:
  - monthly returns from last-trading-day adjusted closes; signal at month t, return of month t+1
  - momentum 12-1 = compounded monthly returns of months t-11..t-1
  - volatility = 63-day std of daily returns x sqrt(252); liquidity = log(1 + 63-day mean of close x volume)
  - each factor clipped at the month's 5th/95th percentile and z-scored (population std); composite = mean of
    momentum z, -volatility z, liquidity z
  - long the top 3, short the bottom 3 (equal weight, 100% each side), 10 bp on traded notional
The study's holdout ended with March 2026 signals; live tracking starts with the April 2026 signal (May 2026 holding
month), carrying the March 2026 positions so the first live month pays only the real turnover.
Writes static/ and docs/factor-dashboard/data.json (the study results from dashboard/factor_study.json are merged in).
Run: python3 dashboard/factor_engine.py [--verify]   (--verify also replays the study holdout and prints the match)
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
STUDY = json.loads((ROOT / "dashboard" / "factor_study.json").read_text())
TK = STUDY["universe"]
COST = STUDY["cost_bps"] / 1e4
LIVE_FIRST_SIGNAL = pd.Timestamp("2026-04-30")
STRATS = {"momentum": "momentum_z", "composite": "composite_score"}


def fetch(start="2015-01-01"):
    import yfinance as yf
    d = yf.download(TK + ["SPY"], start=start, auto_adjust=False, progress=False)
    adj, close, vol = d["Adj Close"], d["Close"], d["Volume"]
    for x in (adj, close, vol):
        x.index = pd.to_datetime(x.index).tz_localize(None)
    return adj.dropna(how="all"), close, vol


def zscore(df):
    lo, hi = df.quantile(0.05, axis=1), df.quantile(0.95, axis=1)
    c = df.clip(lower=lo, upper=hi, axis=0)
    return c.sub(c.mean(axis=1), axis=0).div(c.std(axis=1, ddof=0).replace(0, np.nan), axis=0)


def panel(adj, close, vol):
    a = adj[TK]
    last = a.groupby(a.index.to_period("M")).tail(1)                     # last trading day of each month
    mret = last.pct_change()
    mret.index = last.index.to_period("M").to_timestamp("M")
    mom = (1 + mret.shift(1)).rolling(11, min_periods=11).apply(np.prod, raw=True) - 1
    dret = a.pct_change()
    v63 = dret.rolling(63, min_periods=63).std() * np.sqrt(252)
    l63 = np.log1p((close[TK] * vol[TK]).rolling(63, min_periods=63).mean())
    v63m = v63.loc[last.index]; v63m.index = mret.index
    l63m = l63.loc[last.index]; l63m.index = mret.index
    mz, vz, lz = zscore(mom), -zscore(v63m), zscore(l63m)
    comp = (mz + vz + lz) / 3
    fwd = mret.shift(-1)
    # the newest month is incomplete until its last business day: its signal has no forward return yet
    lastday = a.index.max()
    if lastday < lastday + pd.offsets.BMonthEnd(0):
        fwd.loc[fwd.index.max() - pd.offsets.MonthEnd(1)] = np.nan
        incomplete = True
    else:
        incomplete = False
    return dict(mret=mret, mom=mom, vol=v63m, liq=l63m, momentum_z=mz, low_volatility_z=vz, liquidity_z=lz,
                composite_score=comp, fwd=fwd, last=last, incomplete=incomplete)


def books(score_row):
    s = score_row.dropna()
    ranked = sorted(s.index, key=lambda t: (-s[t], t))                    # factor desc, ticker asc (study rule)
    return ranked[:3], ranked[-3:]


def run_strategy(pn, factor, signals, prev=None):
    prev = dict(prev or {}); out = []
    for m in signals:
        lg, sh = books(pn[factor].loc[m])
        w = {t: 1 / 3 for t in lg} | {t: -1 / 3 for t in sh}
        traded = sum(abs(w.get(t, 0) - prev.get(t, 0)) for t in w.keys() | prev.keys())
        f = pn["fwd"].loc[m]
        gross = float(f[lg].mean() - f[sh].mean()) if not f[lg + sh].isna().any() else None
        out.append(dict(signal=m, long=lg, short=sh, traded=traded, cost=traded * COST, gross=gross,
                        net=None if gross is None else gross - traded * COST))
        prev = w
    return out, prev


def verify(pn):
    """Replay the study holdout (Jan 2021 - Mar 2026 signals, opening cost charged) and compare with saved results."""
    sig = [m for m in pn["fwd"].index if pd.Timestamp("2021-01-31") <= m <= pd.Timestamp("2026-03-31")]
    for s, fac in STRATS.items():
        res, _ = run_strategy(pn, fac, sig)
        mine = np.array([r["net"] for r in res]); theirs = np.array(STUDY["series"][s]["net"])
        same_books = all(", ".join(r["long"]) == L and ", ".join(r["short"]) == S
                         for r, L, S in zip(res, STUDY["series"][s]["long"], STUDY["series"][s]["short"]))
        print(f"verify {s:10s}: months {len(mine)}/{len(theirs)} | max |net diff| {np.abs(mine - theirs).max():.2e} | "
              f"cum {np.prod(1 + mine) - 1:.4%} vs study {STUDY['series'][s]['cum'][-1]:.4%} | same long/short books: {same_books}")


def ic(pn, factor, months):
    out = []
    for m in months:
        f, x = pn["fwd"].loc[m], pn[factor].loc[m]
        ok = f.notna() & x.notna()
        if ok.sum() >= 5:
            out.append(float(x[ok].rank().corr(f[ok].rank())))
    return out


def main():
    adj, close, vol = fetch()
    pn = panel(adj, close, vol)
    if "--verify" in sys.argv:
        verify(pn)
    months = list(pn["fwd"].index)
    pre = [m for m in months if pd.Timestamp("2021-01-31") <= m <= pd.Timestamp("2026-03-31")]
    complete = months[:-1] if pn["incomplete"] else months                # a month is a signal only once it has ended
    live_sig = [m for m in complete if m >= LIVE_FIRST_SIGNAL and pn["composite_score"].loc[m].notna().all()]
    asof = adj.index.max()
    out_live = {}
    for s, fac in STRATS.items():
        _, prev = run_strategy(pn, fac, pre)                              # positions carried from the study's last month
        res, _ = run_strategy(pn, fac, live_sig, prev)
        # daily path: within each holding month the baskets are bought at the signal-month close and held
        dates, eq, e = [], [], 1.0
        start_px = pn["last"]
        for r in res:
            m = r["signal"]; d0 = start_px.index[start_px.index.to_period("M").to_timestamp("M") == m][0]
            nxt_end = (m + pd.offsets.MonthEnd(1))
            px = adj[TK].loc[(adj.index > d0) & (adj.index <= nxt_end)]
            if px.empty:
                continue
            g = px / adj[TK].loc[d0]
            path = g[r["long"]].mean(axis=1) - g[r["short"]].mean(axis=1) - r["cost"]
            for d, v in path.items():
                dates.append(str(d.date())); eq.append(round(e * (1 + float(v)), 6))
            e = e * (1 + float(path.iloc[-1]))
            r["mtd"] = float(path.iloc[-1]) if r["net"] is None else None
        out_live[s] = dict(
            months=[dict(signal=r["signal"].strftime("%Y-%m"), holding=(r["signal"] + pd.offsets.MonthEnd(1)).strftime("%Y-%m"),
                         long=r["long"], short=r["short"], turnover=r["traded"] / 2, cost=r["cost"], net=r["net"], mtd=r.get("mtd"))
                    for r in res],
            dates=dates, equity=eq,
            ic=ic(pn, fac, [r["signal"] for r in res if r["net"] is not None]))
    # context over the same live period: SPY and the equal-weight 10 stocks (both long-only, not like-for-like)
    d0 = pn["last"].index[pn["last"].index.to_period("M").to_timestamp("M") == LIVE_FIRST_SIGNAL][0]
    ctx = adj.loc[adj.index >= d0]
    spy = (ctx["SPY"] / ctx["SPY"].iloc[0]).round(6)
    ew = (ctx[TK].pct_change().fillna(0).mean(axis=1).add(1).cumprod()).round(6)  # daily rebalanced equal weight
    latest = live_sig[-1] if live_sig else months[-1]
    snap = []
    for t in TK:
        snap.append(dict(ticker=t, momentum=float(pn["mom"].loc[latest, t]), volatility=float(pn["vol"].loc[latest, t]),
                         liquidity=float(pn["liq"].loc[latest, t]), momentum_z=float(pn["momentum_z"].loc[latest, t]),
                         low_volatility_z=float(pn["low_volatility_z"].loc[latest, t]), liquidity_z=float(pn["liquidity_z"].loc[latest, t]),
                         composite=float(pn["composite_score"].loc[latest, t])))
    mlong, mshort = books(pn["momentum_z"].loc[latest]); clong, cshort = books(pn["composite_score"].loc[latest])
    out = dict(generated_utc=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), asof=str(asof.date()),
               live_start=str(d0.date()), latest_signal=latest.strftime("%Y-%m"), study=STUDY, live=out_live,
               context=dict(dates=[str(d.date()) for d in ctx.index], spy=list(spy), equal_weight=list(ew)),
               snapshot=dict(rows=snap, momentum=dict(long=mlong, short=mshort), composite=dict(long=clong, short=cshort)))
    text = json.dumps(out, separators=(",", ":"), allow_nan=False, default=lambda o: o.item() if hasattr(o, "item") else float(o))
    for d in (ROOT / "static" / "factor-dashboard", ROOT / "docs" / "factor-dashboard"):
        if d.parent.exists():
            d.mkdir(parents=True, exist_ok=True); (d / "data.json").write_text(text)
    for s in STRATS:
        L = out_live[s]; done = [m for m in L["months"] if m["net"] is not None]
        print(f"live {s:10s}: {len(done)} complete months, cumulative {np.prod([1 + m['net'] for m in done]) - 1:+.2%}, "
              f"latest equity {L['equity'][-1] if L['equity'] else 1:.4f}, mean IC {np.mean(L['ic']) if L['ic'] else float('nan'):+.3f}")
    print(f"as of {out['asof']} | latest signal {out['latest_signal']} | momentum long {mlong} short {mshort}")


if __name__ == "__main__":
    main()
