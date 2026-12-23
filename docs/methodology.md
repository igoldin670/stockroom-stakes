# Data and evaluation

## Forecast results

Lower is better. Each error is the mean absolute error in units per product-week.

| Window | Median model | Recent four-week average | Same week last year |
| --- | ---: | ---: | ---: |
| Validation, August and September | **204.12** | 244.16 | 298.08 |
| Holiday replay, October and November | **176.95** | 213.08 | 409.03 |

The model’s advantage is uneven. In the replay it beat the recent average on four of
the eight products. Most of the overall gain came from the Jumbo Bag Red Retrospot
(341.50 against 638.88) and the Assorted Colour Bird Ornament (207.50 against 289.62).

## Transaction processing

Both worksheets from UCI Online Retail II are loaded. The source has 1,067,371 transaction lines. The pipeline excludes cancellations, negative or zero quantities, nonpositive price lines, non-UK sales, and codes outside the merchandise pattern. It also excludes partial boundary weeks. This leaves 925,987 eligible lines. No customer identifiers are included in the replay. A repeated invoice line is retained because the published fields do not establish whether it represents a duplicate or a separate item scan.

The assortment consists of the eight highest-turnover products among those that sold in at least 65 weeks before 1 August 2011. These products account for 22,062 eligible lines across the full panel. Quantities are summed by product and Monday-start week. Weeks with no qualifying transactions receive zero recorded units. Retail price is each product's median positive transaction-line price before 1 August and is held fixed in the simulation.

## Chronological forecasts

| Window | Monday starts | Use |
| --- | --- | --- |
| Initial history | 7 December 2009 through 25 July 2011 | Product selection, prices, initial training and budget calibration |
| Validation | 1 August through 19 September 2011 | Earlier out-of-time evaluation, 64 product-weeks |
| Holiday replay | 10 October through 28 November 2011 | Final evaluation and playable season, 64 product-weeks |

The pooled histogram gradient-boosted models learn from eight products, using product identity, fixed price, cyclic week of year, demand lags of 1, 2, 4, 8 and 52 weeks, and trailing four- and eight-week means. Lags and means are shifted so that the week being predicted cannot enter its own features. Each evaluation fits a model using only rows before that window; the fitted parameters stay fixed during that window. Features update as preceding weeks close. This is a sequence of one-week-ahead forecasts, using the actual prior week's recorded sales as input.

The baseline forecasts use the trailing four-week average and the same product's recorded units 52 weeks earlier. The median model targets the 50th percentile. A second model estimates the 80th percentile for a stock buffer, with its prediction clipped up to the median if the quantiles cross. The latter covered 48 of 64 replay product-weeks before purchase constraints. The 80th-percentile target does not imply an 80% business service level.

MAE gives each product-week equal weight. Errors are also available by product in the dashboard. Validation and replay cover eight weeks each from one retailer, so these metrics are descriptive for these periods.

## Buying and settlement rules

- Inventory starts at zero. New purchases arrive before that week's customers and compete for a fixed purchase budget that resets every week. There is no borrowing or unused-budget carryover.
- Each policy orders up to its forecast after subtracting on-hand inventory. When the purchase would exceed the budget, every shortage is scaled by the same fraction. Whole-unit remainders are allocated by the largest fractional quantities when affordable.
- The standard cap is the median weekly historical purchase-cost equivalent for the assortment over the final 12 weeks before validation, rounded to £50. The squeeze and roomy scenarios use 70% and 130% of that cap.
- Wholesale cost is 55% of the historical reference price. Weekly holding costs are 3% of wholesale cost per unsold unit. In the final week, remaining inventory is liquidated at 35% of wholesale cost and no further holding fee is charged. Unit amounts are rounded to pence, with a one-penny minimum for cost and holding. Ordering, settlement and all benchmark calculations use integer pence.
- Units sold equal the smaller of available inventory and recorded sales. Unfilled units are lost for that week. Fill rate is total simulated units sold divided by total recorded units across the season. Contribution is simulated sales and liquidation proceeds less purchase and holding costs.

The transaction data captures completed sales, which may already reflect supplier shortages, wholesale orders and changes in price. Virtual buying decisions do not affect the historical sales trace or future model features. Tax, labor, markdown demand, replenishment lead times, supplier minimums and ordinary business overhead are outside the replay. Financial figures measure outcomes under these simulation rules.

[UCI Online Retail II](https://doi.org/10.24432/C5CG6D)
