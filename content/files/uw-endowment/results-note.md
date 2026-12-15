# UW endowment model portfolio: results note

*Dipen Bhatt, CFA · December 2026 · hypothetical model portfolio, not affiliated with the University of Washington, not investment advice*

## The question
Can a liquid, seven-ETF portfolio meet the investment policy of the University of Washington Consolidated Endowment Fund (CEF), and how robust is it when markets break?

## 1. Client and investment policy
- **Client:** UW Consolidated Endowment Fund, $6,707 million at June 30, 2026 (UWINCO report). Model inception: June 30, 2026 close.
- **Spending:** 4.75% of the five-year average value (4.00% programs + 0.75% administration), effective July 1, 2026.
- **Return objective:** 4.75% real + 2.0% inflation ≈ **6.85% a year nominal**, net of costs.
- **Risk:** expected volatility no higher than UW's 70/30 benchmark (70% MSCI ACWI / 30% intermediate government bonds); tracking error ≤ 3%; a drawdown above 25% is reported to the Board.
- **Constraints from UW policy:** growth assets 60%-90%, defensive assets 10%-40%; at most 30% in one sector; liquidity (25% convertible in a month); U.S. home bias; no alternatives in the model.

## 2. Capital market expectations (10-year, USD)
Consensus = plain average of **J.P. Morgan's 2026 Long-Term Capital Market Assumptions** and **Invesco's 2026 Capital Market Assumptions**, both published before inception (no hindsight). Correlations are averaged the same way.

| Asset class (ETF) | Expected return | Expected volatility |
|---|---|---|
| U.S. large cap (SPY) | 7.27% | 16.63% |
| Developed ex-U.S. (VEA) | 8.75% | 17.61% |
| Emerging markets (EEM) | 8.72% | 19.81% |
| U.S. intermediate Treasuries (IEF) | 4.03% | 3.24% |
| U.S. investment grade corporates (LQD) | 5.38% | 6.49% |
| U.S. REITs (VNQ) | 9.32% | 17.70% |
| Cash, T-bills (BIL) | 3.15% | 0.43% |

## 3. Strategic asset allocation
Mean-variance optimization (Python SciPy, checked against Excel with saved Solver models): maximize expected return subject to the IPS ranges, growth 60%-90%, U.S. ≥ 60% of equity and expected volatility ≤ the 70/30 benchmark's (11.64% under the same expectations).

| Asset | Weight | Policy range |
|---|---|---|
| SPY | 35.0% | 35%-50% |
| VEA | 10.5% | 10%-20% |
| EEM | 7.9% | 5%-15% |
| VNQ | 15.0% | 5%-15% |
| IEF | 15.6% | 10%-25% |
| LQD | 15.0% | 5%-15% |
| BIL | 1.0% | 1%-2% |

**Expected return 7.02% (about 6.3% compounded) at 11.64% volatility.** Growth 68.4%, defensive 31.6%. Ranges limit the strategic targets; actual weights are rebalanced when any asset drifts more than 5 percentage points.

Along the way: the unconstrained optimizer put 61% in REITs (the asset with the highest forecast), which is why per-asset ranges were added; history-based optimization (2008-2026 returns) instead put 78% in U.S. stocks, showing how strongly the inputs drive the answer.

## 4. Backtests against UW's 70/30 benchmark (monthly ETF total returns)
| Period | SAA: compounded / volatility | 70/30 benchmark |
|---|---|---|
| Jan 2010 – Jun 2026 (full history of both) | **8.88% / 10.60%** | 8.23% / 10.35% |
| 2010s (pre-COVID) | **9.22% / 8.68%** | 7.40% / 9.17% |
| Jul 2016 – Jun 2026 (last 10 years) | 8.63% / 11.35% | **9.47% / 10.57%** |

Over the full history the SAA beat the benchmark by about **0.6 points a year** at similar risk; over the last ten years the benchmark won because U.S. technology led global equity. Backtest results depend strongly on the window, and the weights use 2026 forecasts (look-ahead).

## 5. Stress tests
| Historical episode | Period | Compounded return | Volatility | Max drawdown |
|---|---|---|---|---|
| Global financial crisis | Feb 2008 – Dec 2009 | −2.94% | 21.8% | −38.0% |
| European debt crisis | 2009 – 2013 | +13.09% | 13.0% | −17.1% |
| COVID-19 | 2020 | +11.89% | 18.0% | −14.3% |
| 2022 inflation and rate shock | 2022 | **−18.30%** | 17.6% | −23.4% |

**Monte Carlo:** 10,000 simulations of each episode (40,000 in all), drawing each asset's monthly return from that episode's mean and volatility, as in the CFA Institute module:

| Episode repeated | Average annual return | 5th – 95th percentile | Chance of a loss |
|---|---|---|---|
| Global financial crisis | −0.3% | −13.8% to +14.8% | 52% |
| European debt crisis | +14.1% | +8.1% to +20.4% | 0% |
| COVID-19 | +14.2% | −4.5% to +34.7% | 11% |
| 2022 rate shock | −16.8% | −29.7% to −2.8% | 97% |

**Main risk:** a 2022-type shock, when stocks, bonds and REITs fall together. The simulation draws assets independently, so it understates crisis volatility (about 12% simulated against 22% actual in the financial crisis).

## 6. Rebalancing
Over 2016-2026, never rebalancing would have let growth assets drift from 68% to about 86% and defensive assets fall to about 14%, close to UW's 10% floor, with one asset 23 points off target; the IPS rule (monthly check, ±5-point band, annual rebalance) kept every asset within 4.1 points of target with ten annual rebalances.

## 7. Live monitoring
The portfolio has been tracked every U.S. trading day since inception on the live dashboard: **www.dipenwho.com/endowment-dashboard/** — market value after spending, return against the 6.85% objective and the 70/30 benchmark, Sharpe, Sortino, Treynor, information ratio, Jensen's alpha, up/down capture, volatility, beta, tracking error, drawdowns, Value at Risk, return distribution, correlations, contribution by asset, drift and trades to target, and 17 investment policy checks. A GitHub Actions job updates it after each close.

## Limitations
- The expected return (about 6.3% compounded) is below the 6.85% objective; a liquid ETF portfolio without private equity has a structural gap that the Board would need to accept, close with lower spending, or address with alternatives.
- Two forecasters' views are averaged; their disagreement (e.g., emerging markets 9.7% vs 7.7%) is not modeled.
- Backtests and scenarios use the past; the Monte Carlo ignores correlations.

## Sources
UW Statement of Investment Objectives and Policy for the CEF (amended May 9, 2024); UWINCO quarterly investment report, June 30, 2026; UW Treasury (spending rate); J.P. Morgan Asset Management, 2026 Long-Term Capital Market Assumptions; Invesco, 2026 Capital Market Assumptions (Q1 2026 update); U.S. Treasury (3-month bill, June 30, 2026: 3.87%); Yahoo Finance adjusted closes. Method follows the CFA Institute module "Portfolio Development and Construction".
