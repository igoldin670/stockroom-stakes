# Research workbook

Start each experiment with a one-paragraph decision memo. Record your hypothesis, metric, comparison and which weeks you will use before opening the results. Keep the October–November replay as the published reference result.

## 1. Audit the historical business

- Break down sales and cancellations by week and product. Find one unusually large order and measure how much it changes the product's weekly count.
- Compare assortment rankings by turnover, units, and number of active weeks. Document which products enter and leave the shortlist.
- Deliver an annotated chart and a short explanation of what an inventory planner learns from it.

## 2. Check that forecasts travel across seasons

- Add at least four walk-forward splits that end before the playable season. Compare a product's recent average, seasonal history, and the pooled gradient-boosted model.
- Remove each feature group in turn. Check whether the seasonal feature helps during peaks or only during steady weeks.
- Report both SKU-level and aggregate error, plus empirical coverage by product for the stock buffer. Use the validation splits to choose any new model settings.

## 3. Tie the model to a purchase decision

- Test different quantile targets on validation data. Make a chart of contribution versus fill rate for each candidate across all three budgets.
- Compare proportional purchasing with buying the products expected to contribute most per pound spent. Give both strategies the same weekly budget and record which products absorb the difference.
- Vary cost and liquidation assumptions and find a plausible range where the preferred policy changes. Use a table or heatmap to show the decision boundary.

## 4. Run your own buying case study

Play one season using a single repeatable strategy and another with manual overrides. For three orders you changed, record what the model recommended, what information you knew at the time, and what happened. Export both ledgers and write a one-page memo for a retail manager. Include the rule you would test on another season before spending real money.

A résumé bullet for the completed baseline project:

> Built a playable inventory simulator using 1.07M UK retail transaction lines, reduced held-out weekly SKU forecast MAE by 17%, and evaluated four purchase policies under three budget scenarios.
