"""
Shared Forecasting Service for Sales and Finance Agents.
Reads live data directly from weekly_finance table in backend/business_ai.db.
Provides identical next-week revenue and net profit predictions.
"""
import os
import sqlite3
from pathlib import Path
from typing import Any, Dict

import joblib
import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parents[1]
DB_PATH = BACKEND_DIR / "business_ai.db"
PROJECT_DIR = BACKEND_DIR.parent
FINANCE_DIR = PROJECT_DIR / "AI Agents" / "finance"

REVENUE_MODEL_PATH = FINANCE_DIR / "models" / "finance" / "target_next_week_revenue_model.pkl"
PROFIT_MODEL_PATH = FINANCE_DIR / "models" / "finance" / "target_next_week_net_profit_model.pkl"
FEATURES_PATH = FINANCE_DIR / "models" / "finance" / "finance_features.pkl"


def get_live_weekly_forecast() -> Dict[str, Any]:
    """
    Shared function called by sales forecasting, finance agent, and routes.
    Reads live weeks directly from weekly_finance in business_ai.db.
    Returns synchronized predictions for revenue and net profit.
    """
    conn = sqlite3.connect(DB_PATH)
    df = pd.read_sql_query("SELECT * FROM weekly_finance ORDER BY year ASC, week ASC", conn)
    conn.close()

    if df.empty:
        raise ValueError("weekly_finance table is empty in business_ai.db.")

    features = joblib.load(FEATURES_PATH)
    rev_model = joblib.load(REVENUE_MODEL_PATH)
    prof_model = joblib.load(PROFIT_MODEL_PATH)

    start_week = int(df.iloc[0]["week"])
    end_week = int(df.iloc[-1]["week"])
    year = int(df.iloc[-1]["year"])
    start_date = f"{year}-W{start_week:02d}"
    end_date = f"{year}-W{end_week:02d}"

    latest = df.iloc[[-1]][features].copy()
    for col in features:
        latest[col] = pd.to_numeric(latest[col], errors="coerce")

    pred_rev = max(0.0, float(rev_model.predict(latest)[0]))
    pred_prof = float(prof_model.predict(latest)[0])

    last_4w_avg = float(df["weekly_revenue"].tail(4).mean())
    pct_diff = ((pred_rev - last_4w_avg) / last_4w_avg * 100) if last_4w_avg > 0 else 0.0

    return {
        "predicted_revenue": round(pred_rev, 2),
        "predicted_profit": round(pred_prof, 2),
        "start_week": start_week,
        "end_week": end_week,
        "date_range": f"{start_date} to {end_date}",
        "weeks_label": f"weeks {start_week} to {end_week}",
        "live_weeks_count": len(df),
        "last_4w_avg_revenue": round(last_4w_avg, 2),
        "pct_diff_from_4w": round(pct_diff, 2),
        "latest_features": latest.iloc[0].to_dict(),
        "notes": f"Based on live data (weeks {start_week} to {end_week})."
    }

