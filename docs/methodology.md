# Forecast methodology

## Quote convention and data

Let A denote the base currency sold and B the quote currency received. If the ECB publishes x units of A and y units of B per euro, the calculated A/B rate is y / x. EUR has a value of one. Only simultaneous positive observations enter the series. If trading in a currency was suspended, observations before a gap of more than 14 calendar days are discarded. The app never fills forward missing prices. Imported series must have no such gaps, no duplicate dates and no weekend quotes. Rates and dates are sorted in ascending time order.

Let Q be the amount sold, S the provider's starting rate in B per A, F a fixed fee in B, and G the net target. The model compares unrounded net proceeds with the goal.

```text
Current proceeds      = Q × S − F
Required rate         = (G + F) / Q
Required log increase = log((G + F) / (Q × S))
```

Enter the provider's net buying rate if available. Do not count a spread again in F. The starting rate defaults to an ECB-derived reference rate. The baseline assumes the provider's future rate moves in proportion to the market, so each simulated rate equals the starting rate times the exponential of cumulative log changes. Actual denomination, tick size, rounding and liquidity remain outside the model. Confirm the amount before exchanging.

## First passage

Today counts as a hit when the starting proceeds meet the target. Otherwise a path's first hit is the earliest scheduled observation at which net proceeds reach G. Its hitting time is censored when no hit occurs before the final observation. Cumulative probability uses **all** paths as the denominator. The median is the first date where that probability is at least 0.5. No extrapolation is made past the horizon. At inception, a goal already met has cumulative probability one and no future *first* hits.

Dates use the local calendar for the default start and UTC date arithmetic thereafter. A horizon of one month from 31 January ends on the last day of February. The first simulated change occurs on the first weekday strictly after the start. The model evolves once per weekday. Excluded dates suppress checks without suppressing price movement. Weekly checks occur on the final eligible day of each calendar week including partial weeks. The endpoint is the last available date on or before the calendar deadline.

The historical price chart uses reference rates even when a custom provider quote sets the forecast origin. The custom quote does not become an additional price observation. If the start date is later than the last historical date, the intervening period is not simulated. Use a fresh quote and price series when the snapshot is stale.

## Return models

The return at observation t is log(P[t] / P[t−1]). The history limit selects at most 252, 756 or 1,260 trailing returns. All models assume zero expected log return. This is different from assuming zero expected arithmetic return.

1. **Random walk** uses the sample standard deviation of the last 63 log returns and independent Gaussian shocks.
2. **GARCH-t** applies a conditional variance recursion with scaled Student-t innovations. The scaled shock has variance one. The degrees of freedom are chosen from 4, 5, 6, 8, 10, 14, 20, 30 and 60.
3. **Filtered bootstrap** divides daily returns by their conditional standard deviation, centers the latest 756 available residuals and rescales them to unit population variance. It draws circular blocks of five and applies the fitted variance recursion to simulated returns.
4. **Block bootstrap** centers up to 756 trailing returns and draws circular blocks of ten observations. Starting positions are uniform. Blocks wrap at the end of the sample.

For GARCH and filtered simulation, h is conditional variance and z is a standardized shock.

```text
r[t]   = sqrt(h[t]) × z[t]
h[t+1] = omega + alpha × r[t]^2 + beta × h[t]
```

The initial variance is the mean squared return. Parameters minimize the standardized Student-t negative log likelihood using a coarse grid and eight local coordinate refinement rounds. This is a numerical approximation. It does not guarantee the global optimum. Persistence is bounded above by 0.998. The reported volatility is annualized by multiplying daily standard deviation by the square root of 252. The raw volatility readout always covers 63 returns.

## Simulation and risk

Each model has a deterministic pseudorandom stream keyed by its identifier and the seed. When models are combined, each gets the same number of paths. Aggregating individual probabilities therefore equals pooling the paths. Quantiles are calculated from the pooled draws with linear interpolation. Averaging model medians would in general give different results.

The first-hit rule takes the observed rate at the first successful check, including any overshoot. It takes the terminal rate on paths without a hit. The alternative always uses the terminal rate. “Below now” counts outcomes strictly below the proceeds available at the starting quote. The missed-target median is conditional on failing to hit, so it should not be interpreted as an unconditional expected loss.

At 40,000 independent simulations the largest standard error from sampling alone is approximately 0.25 percentage points. Uncertainty about the volatility process, future trends and the price available from a given provider can be much larger. A 0% or 100% simulation estimate may reflect finite sampling. A currency peg may break despite very low historical volatility.

## Backtesting

Select Backtest explicitly to refit the chosen models on earlier origins. A month represents 21 observed sessions. The last origin is the latest point with an entirely observed future window. Earlier origins are five sessions apart, with at most 78 origins and a minimum of five. Each fit sees only the returns up to and including that origin. Each model uses at most 1,024 simulations per origin.

The target is the same proportional increase from each historical origin as in the current setup. Daily tests check each subsequent observed session. Weekly tests check every fifth session and the last one. Calendar exclusions and local execution spreads are not reconstructed. Overlapping test windows make the scores dependent. The implementation does not select weights from the test results.

The Brier score is the average of (p − y)², where p is the predicted hit probability and y is one for a hit or zero for a miss. Lower values are better. Compare methods on the same observations. Differences across different periods or target difficulties can be misleading.

## Export format

- The forecast CSV uses decimal fractions for probabilities. The check field flags scheduled observations. The first_hit column counts new hits on that date, and the per-model columns are cumulative.
- A scenario JSON stores the version tag, currency codes, historical pair, settings and seed. Reopening it recalculates the estimates. It does not restore the entire ECB panel, the active view or earlier backtest results.
- The backtest CSV contains origin and end dates, observed outcomes and each selected probability. The blend column is their arithmetic mean.
- The history CSV contains one date and one reference rate per row. For series derived from the ECB archive, credit ECB statistics when sharing the data.
