# Stockroom Stakes

**[Play the live demo](https://igoldin670.github.io/stockroom-stakes/)**

[Open the model notebook](notebooks/sales-forecasting.ipynb) to see how the game predicts sales and how those predictions held up.

**You run the buying desk for a UK gift retailer during the 2011 holiday season.** Each Monday, you have a budget and eight products to stock. Place the order, reveal that week's recorded sales, and carry anything unsold into next week. At the end, compare your decisions with four automated buying policies.

The season is based on **1,067,371 real transaction lines** from UCI Online Retail II. The financial outcomes are simulated using historical retail prices and stated purchasing, storage, and liquidation assumptions.

![The Stockroom Stakes buying desk in week one](docs/buying-desk.webp)

## Play the season

Open the [live demo](https://igoldin670.github.io/stockroom-stakes/), or serve the app locally from the repository root. The replay data is included, so local play requires no Python packages or API keys.

```bash
python -m http.server 8765 --bind 127.0.0.1
```

For local play, open [the simulator on localhost](http://127.0.0.1:8765/). On your first visit, a seven-step tour highlights one part of the shop at a time. In **Practice**, spend up to £250 on candle holders at £1.60 each. Select **Buy & reveal sales**, then try another quantity to compare missed sales, storage charges and earnings. Practice uses illustrative demand and its own budget.

The last two steps explain the forecast and weekly budget on the **Buying desk**. Select **I’m ready to play** to take control. Only **Lock order & reveal sales** submits a real order. Use **Skip tour** or Escape to exit early, and **How to play → Replay guided tour** to revisit it without changing your order or progress.

The browser saves completed weeks locally. **Practice** stays available during a season. After eight rounds, download the ledger as a CSV. Use **Research** to inspect historical sales, forecast errors and policy results.

## What the data showed

A gradient-boosted median forecast reached **176.95 units of mean absolute error per product-week** on the October–November replay, versus **213.08** for a trailing four-week average. That is a **17.0% reduction** across 64 product-weeks. The same-week-last-year baseline had an MAE of **409.03**. The model beat the four-week average on four of the eight products, so the gain depends on the product. The [methodology](docs/methodology.md) documents the time splits and which information each weekly forecast can use.

With the same **£6,350 weekly purchase cap**, the forecast with a stock buffer produced the best simulated contribution and fill rate among the four tested policies:

| Buying policy | Simulated contribution | Fill rate | Missed units |
| --- | ---: | ---: | ---: |
| Recent four-week average | £27,299.72 | 72.9% | 7,516 |
| Same week last year | £26,847.57 | 79.7% | 5,643 |
| Median forecast | £27,670.74 | 74.5% | 7,084 |
| Forecast with buffer | £29,765.16 | 82.8% | 4,772 |

The buffer generated **£2,465.44 more simulated contribution** than the recent-average policy under this budget. In the cash-squeeze scenario, the median policy contributed **£237.34 less** than the recent-average policy despite its lower forecast error. Forecast accuracy and the economics of a buying decision can rank methods differently.

## Reproduce it

The forecast build was verified with Python 3.14. The default command downloads the UCI archive into `data/`. To use a copy you already have, pass `--archive path/to/online-retail-ii.zip`.

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
OMP_NUM_THREADS=2 python prepare.py
```

```bash
node --test
node benchmark.mjs
```

### Run the notebook

From the repository root, with the same virtual environment active:

```bash
python -m pip install jupyterlab matplotlib
jupyter lab notebooks/sales-forecasting.ipynb
```

Use **Run → Run All Cells** to train the models, compare the predictions, and plot one product's sales. The notebook uses the archive in `data/` or downloads it on the first run. To use a different local copy, set `STOCKROOM_ARCHIVE` to its absolute path before starting Jupyter.

- `prepare.py` filters transaction lines, builds a weekly product panel, trains time-aware forecasts, and writes `data/season.json`.
- `engine.mjs` prices the player's moves and the benchmark policies with the same settlement rules.
- `app.mjs` runs the buying season and research dashboard in the browser.
- [Research workbook](docs/research-workbook.md) lists follow-up experiments.

## Interface design

The redesign follows [Impeccable](https://github.com/pbakaus/impeccable) guidance for interactive onboarding and accessible controls. The site serves Newsreader and DM Sans locally under the SIL Open Font License. The [practice photograph](assets/candle-holders.webp) was created for this project using OpenAI’s built-in image generator.

<details>
<summary>Practice photograph prompt</summary>

Portrait orientation 4:5 fine art product photograph for a British independent holiday gift shop, full bleed. A sculptural white glazed ceramic heart-shaped tea light holder hanging from a thin rustic twine loop, standing upright on a dark red wooden counter, a warm lit tea light visible through the open heart cutout. A second matching unlit holder behind it to the right softly out of focus. Deep cherry red, oxblood background and counter, generous red breathing room at the top and edges, soft rich light from upper left, tactile artisan ceramic texture, subtle film grain. Hero object fully visible and fills middle of photograph, clear silhouette, off-white wax light, tactile handmade 2011 gift shop product still life. No writing, letters, labels, logos, people, patterns, border or UI. Vertical editorial studio image.

</details>

## Data attribution

Daqing Chen, *Online Retail II*, UCI Machine Learning Repository. The committed replay is an adaptation containing selected product descriptions, aggregated units, and modeled outputs. Source transaction data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Dataset and citation](https://doi.org/10.24432/C5CG6D)
