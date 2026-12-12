"""Sales forecasting agent for the MSME Business Intelligence project."""
from __future__ import annotations
import json
import logging
import sqlite3
from pathlib import Path
import joblib
import numpy as np
import pandas as pd

logger = logging.getLogger("agents.sales")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

BASE_DIR = Path(__file__).resolve().parent
FINANCE_DIR = BASE_DIR.parent / "finance"
DB_PATH = BASE_DIR.parent.parent / "backend" / "business_ai.db"
CSV_PATH = FINANCE_DIR / "finance_ml_df.csv"

REVENUE_MODEL_PATH = FINANCE_DIR / "models" / "finance" / "target_next_week_revenue_model.pkl"
FEATURES_PATH = FINANCE_DIR / "models" / "finance" / "finance_features.pkl"


def _period_from_query(query: str) -> str:
    q = query.lower()
    if any(word in q for word in ("month", "monthly", "next month")):
        return "next_month"
    return "next_week"


def sales_agent(query: str) -> dict:
    """Forecast next week's revenue using the shared weekly dataset and revenue model.

    Both sales_agent and finance_agent use the same weekly data source (table: weekly_finance)
    and produce consistent next-week revenue forecasts.
    """
    if not isinstance(query, str) or not query.strip():
        raise ValueError("query must be a non-empty string")

    if _period_from_query(query) == "next_month":
        raise ValueError("This Sales Agent currently supports one-week-ahead forecasts only. Ask: 'What will my revenue be next week?'")

    table_name = "weekly_finance"
    try:
        conn = sqlite3.connect(DB_PATH)
        df = pd.read_sql_query("SELECT * FROM weekly_finance ORDER BY year ASC, week ASC", conn)
        conn.close()
    except Exception:
        df = pd.read_csv(CSV_PATH).sort_values(["year", "week"]).reset_index(drop=True)
        table_name = "finance_ml_df.csv"

    start_date = f"{int(df.iloc[0]['year'])}-W{int(df.iloc[0]['week']):02d}"
    end_date = f"{int(df.iloc[-1]['year'])}-W{int(df.iloc[-1]['week']):02d}"
    time_unit = "weekly"

    # Log which table and date range is used
    logger.info("[Sales Agent] Data source: %s | Time unit: %s | Date range: %s to %s", table_name, time_unit, start_date, end_date)

    # Load shared features and model
    features = joblib.load(FEATURES_PATH)
    rev_model = joblib.load(REVENUE_MODEL_PATH)

    missing = [c for c in features if c not in df.columns]
    if missing:
        raise RuntimeError(f"Weekly sales/finance data is missing features: {missing}")

    latest = df.iloc[[-1]][features].copy()
    for col in features:
        latest[col] = pd.to_numeric(latest[col], errors="coerce")

    # Consistent revenue prediction
    prediction = max(0.0, float(rev_model.predict(latest)[0]))
    current_revenue = float(df.iloc[-1]["weekly_revenue"])

    recent = pd.to_numeric(df["weekly_revenue"].tail(4), errors="coerce").dropna()
    explanations = []
    if len(recent) >= 2:
        if recent.iloc[-1] > recent.iloc[0]:
            explanations.append("Revenue increased across the most recent four available weeks")
        elif recent.iloc[-1] < recent.iloc[0]:
            explanations.append("Revenue decreased across the most recent four available weeks")
        else:
            explanations.append("Revenue was broadly stable across the most recent four available weeks")

    if "weekly_orders" in df.columns and len(df) >= 2:
        if float(df.iloc[-1]["weekly_orders"]) > float(df.iloc[-2]["weekly_orders"]):
            explanations.append("Order volume increased versus the previous recorded week")
        elif float(df.iloc[-1]["weekly_orders"]) < float(df.iloc[-2]["weekly_orders"]):
            explanations.append("Order volume decreased versus the previous recorded week")
        else:
            explanations.append("Order volume was unchanged versus the previous recorded week")

    if not explanations:
        explanations.append(f"Forecast generated from historical weekly data ({start_date} to {end_date})")

    return {
        "agent": "sales",
        "status": "success",
        "query": query.strip(),
        "prediction": {"metric": "revenue", "value": round(prediction, 2)},
        "unit": "INR",
        "period": "next_week",
        "time_unit": time_unit,
        "data_source": table_name,
        "date_range": f"{start_date} to {end_date}",
        "forecast_horizon": "one_week",
        "current_week_revenue": round(current_revenue, 2),
        "model": "Target Next Week Revenue Model (Weekly Random Forest)",
        "explanation": explanations,
        "recommended_action": "Compare this forecast with recent order volume and known promotions before making purchasing or staffing decisions."
    }


if __name__ == "__main__":
    print(json.dumps(sales_agent("What will my revenue be next week?"), indent=2))
