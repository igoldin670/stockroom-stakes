"""Rebuild the forecast and replay data from UCI Online Retail II."""
import argparse
import io
import json
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error

SOURCE = "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip"
FIRST_WEEK = pd.Timestamp("2009-12-07")
VALIDATION = pd.Timestamp("2011-08-01")
REPLAY = pd.Timestamp("2011-10-10")
LAST_WEEK = pd.Timestamp("2011-11-28")
VALIDATION_STOP = pd.Timestamp("2011-09-26")
REPLAY_STOP = LAST_WEEK + pd.Timedelta(days=7)
FEATURES = [
    "sku_index", "price_pence", "week_sin", "week_cos", "lag1", "lag2",
    "lag4", "lag8", "lag52", "average4", "average8",
]


def download_archive(archive):
    if not archive.exists():
        archive.parent.mkdir(parents=True, exist_ok=True)
        partial = archive.with_suffix(".download")
        urllib.request.urlretrieve(SOURCE, partial)
        partial.replace(archive)


def load_lines(archive):
    with zipfile.ZipFile(archive) as book:
        workbook = io.BytesIO(book.read("online_retail_II.xlsx"))
    sheets = pd.read_excel(workbook, sheet_name=None, engine="openpyxl", usecols=[
        "Invoice", "StockCode", "Description", "Quantity", "InvoiceDate", "Price", "Country",
    ])
    lines = pd.concat(sheets.values(), ignore_index=True)
    raw_count = len(lines)
    lines["sku"] = lines["StockCode"].astype(str).str.upper().str.strip()
    lines["date"] = pd.to_datetime(lines["InvoiceDate"])
    # Keep positive merchandise sales, including multiple invoice lines for an item.
    merchandise = lines["sku"].str.fullmatch(r"[0-9]{5}[A-Z]{0,2}")
    completed_sales = (
        lines["Country"].eq("United Kingdom") & merchandise
        & ~lines["Invoice"].astype(str).str.upper().str.startswith("C")
        & lines["Quantity"].gt(0) & lines["Price"].gt(0)
        & lines["date"].ge(FIRST_WEEK) & lines["date"].lt(REPLAY_STOP)
    )
    lines = lines.loc[completed_sales].copy()
    lines["week"] = lines["date"].dt.normalize() - pd.to_timedelta(lines["date"].dt.day_of_week, unit="D")
    return lines, raw_count


def build_panel(lines):
    history = lines[lines["week"] < VALIDATION]
    eligibility = history.groupby("sku").agg(active_weeks=("week", "nunique"))
    turnover = (history["Quantity"] * history["Price"]).groupby(history["sku"]).sum()
    # Select the assortment and prices using history available before validation.
    skus = turnover[eligibility["active_weeks"] >= 65].nlargest(8).index.tolist()
    prices = history.groupby("sku")["Price"].median()
    products = []
    for sku in skus:
        description = history.loc[history["sku"].eq(sku), "Description"].dropna().mode().iloc[0]
        price = int(round(prices[sku] * 100))
        cost = max(1, round(price * 0.55))
        products.append({
            "id": sku, "name": description.strip().title(), "price": price,
            "cost": cost, "holding": max(1, round(cost * 0.03)), "salvage": round(cost * 0.35),
        })
    dates = pd.date_range(FIRST_WEEK, LAST_WEEK, freq="W-MON")
    keys = pd.MultiIndex.from_product([skus, dates], names=["sku", "week"])
    weekly = lines.groupby(["sku", "week"])["Quantity"].sum()
    panel = weekly.reindex(keys, fill_value=0).rename("units").reset_index()
    by_sku = panel.groupby("sku")["units"]
    panel["sku_index"] = panel["sku"].map({sku: i for i, sku in enumerate(skus)})
    panel["price_pence"] = panel["sku"].map({product["id"]: product["price"] for product in products})
    phase = panel["week"].dt.isocalendar().week.astype(float) * 2 * np.pi / 52.18
    panel["week_sin"], panel["week_cos"] = np.sin(phase), np.cos(phase)
    for lag in (1, 2, 4, 8, 52):
        panel[f"lag{lag}"] = by_sku.shift(lag)
    for size in (4, 8):
        panel[f"average{size}"] = by_sku.transform(lambda units: units.shift(1).rolling(size).mean())
    return panel, products


def fit_forecasters(panel, start):
    train = panel[(panel["week"] < start) & panel["average8"].notna()]
    models = {}
    for quantile, label in [(0.5, "model"), (0.8, "buffer")]:
        model = HistGradientBoostingRegressor(
            loss="quantile", quantile=quantile, max_iter=120, max_leaf_nodes=12,
            l2_regularization=1, random_state=42,
        )
        model.fit(train[FEATURES], train["units"])
        models[label] = model
    return models


def score_window(panel, start, stop, models):
    scored = panel[panel["week"].ge(start) & panel["week"].lt(stop)].copy()
    scored["recent"] = scored["average4"].round().astype(int)
    scored["seasonal"] = scored["lag52"].fillna(scored["recent"]).astype(int)
    for label, model in models.items():
        scored[label] = np.maximum(0, np.rint(model.predict(scored[FEATURES]))).astype(int)
    # Separately trained quantiles can cross. The higher target must never be the lower buy.
    scored["buffer"] = scored[["model", "buffer"]].max(axis=1)
    return scored


def summarize(scored, products):
    methods = ["recent", "seasonal", "model"]
    return {
        "rows": len(scored),
        "mae": {method: round(mean_absolute_error(scored["units"], scored[method]), 2) for method in methods},
        "bufferCoverage": round(float((scored["units"] <= scored["buffer"]).mean()), 3),
        "byProduct": {
            product["id"]: {
                method: round(float((group[method] - group["units"]).abs().mean()), 2)
                for method in methods
            }
            for product in products
            for group in [scored[scored["sku"].eq(product["id"])]]
        },
    }


def build_data(archive):
    lines, raw_count = load_lines(archive)
    panel, products = build_panel(lines)
    validation = score_window(panel, VALIDATION, VALIDATION_STOP, fit_forecasters(panel, VALIDATION))
    replay = score_window(panel, REPLAY, REPLAY_STOP, fit_forecasters(panel, REPLAY))
    prior = panel[panel["week"].lt(VALIDATION)]
    weekly_buy = (prior["units"] * prior["sku"].map({p["id"]: p["cost"] for p in products})).groupby(prior["week"]).sum()
    budget = int(round(weekly_buy.tail(12).median() / 5_000) * 5_000)
    weeks = []
    for week, rows in replay.groupby("week"):
        rows = rows.set_index("sku").loc[[product["id"] for product in products]]
        weeks.append({
            "date": week.date().isoformat(),
            "actual": rows["units"].tolist(),
            **{label: rows[label].tolist() for label in ["recent", "seasonal", "model", "buffer"]},
        })
    assert len(products) == 8 and len(weeks) == 8 and budget > 0
    return {
        "dataVersion": 1, "products": products, "weeks": weeks,
        "history": [
            {
                "date": week.date().isoformat(),
                "units": rows.set_index("sku").loc[[p["id"] for p in products], "units"].tolist(),
            }
            for week, rows in prior.groupby("week")
        ],
        "scenarios": [
            {"id": "standard", "name": "Standard budget", "budget": budget},
            {"id": "tight", "name": "Cash squeeze", "budget": round(budget * 0.7)},
            {"id": "roomy", "name": "Room to bet", "budget": round(budget * 1.3)},
        ],
        "study": {
            "rawLines": raw_count, "eligibleLines": len(lines), "assortmentLines": int(lines["sku"].isin([p["id"] for p in products]).sum()),
            "validation": summarize(validation, products), "replay": summarize(replay, products),
        },
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--archive", type=Path, default=Path("data/online-retail-ii.zip"))
    args.add_argument("--output", type=Path, default=Path("data/season.json"))
    config = args.parse_args()
    download_archive(config.archive)
    result = build_data(config.archive)
    config.output.parent.mkdir(parents=True, exist_ok=True)
    config.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Built {config.output} from {result['study']['rawLines']:,} source rows.")
    print("Replay MAE:", result["study"]["replay"]["mae"])


if __name__ == "__main__":
    main()
