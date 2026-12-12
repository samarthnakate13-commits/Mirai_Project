"""
Three-tier TF-IDF Question Bank layer for the Admin chatbot (/agents/chat).
Covers 45 canonical questions (15 Sales, 15 Finance, 15 Inventory) with paraphrases
(English + Hinglish), domain keyword voting, and live DB / ML-agent-backed handlers.
"""
from __future__ import annotations

import calendar
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from routes.descriptive_stats import (
    compute_expenses_stats,
    compute_inventory_stats,
    compute_sales_stats,
    fmt_rs,
)
from routes.intent_selector import stem_token

BASE_DIR = Path(__file__).resolve().parent.parent
AI_AGENTS_DIR = BASE_DIR.parent / "AI Agents"
FINANCE_EVAL_CSV = AI_AGENTS_DIR / "finance" / "models" / "finance" / "model_evaluation.csv"
SALES_COMP_CSV = AI_AGENTS_DIR / "sales" / "models" / "model_comparison.csv"
REV_MODEL_PKL = AI_AGENTS_DIR / "finance" / "models" / "finance" / "target_next_week_revenue_model.pkl"
FIN_FEATURES_PKL = AI_AGENTS_DIR / "finance" / "models" / "finance" / "finance_features.pkl"

TIER1_THRESHOLD = 0.55
TIER2_THRESHOLD = 0.30
TIER1_MARGIN = 0.03

STOPWORDS = {
    "the", "is", "are", "am", "was", "were", "a", "an", "my", "me", "i", "we",
    "you", "your", "our", "to", "for", "of", "in", "on", "at", "and", "or",
    "do", "does", "did", "can", "could", "should", "would", "will", "what",
    "which", "who", "how", "why", "when", "where", "if", "about", "with",
    "from", "this", "that", "these", "those", "be", "been", "being", "have",
    "has", "had", "it", "its", "as", "by", "vs", "versus", "me", "tell",
    "give", "show", "please", "kya", "ka", "ki", "ke", "ko", "se", "mein",
    "hai", "hain", "hoga", "hogi", "honge", "kitna", "kitni", "kitne", "batao",
}

MONTH_LOOKUP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}


# ------------------------------------------------------------
# Helpers (live DB + saved model artifacts)
# ------------------------------------------------------------
def _clean_tokens(text: str) -> List[str]:
    cleaned = re.sub(r"[^\w\s]", " ", (text or "").lower())
    return [
        stem_token(t)
        for t in cleaned.split()
        if t and t not in STOPWORDS and len(t) > 1
    ]


def _get_monthly_finance_rows(ctx: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """Return (complete_months, partial_current_month) from finance table."""
    _sql = ctx["_sql"]
    df = _sql(
        """
        SELECT order_year, order_month, monthly_revenue, total_orders,
               total_qty_sold, total_freight_cost, purchase_cost,
               marketing_cost, salary_cost, rent_cost, gross_profit, net_profit
        FROM finance
        ORDER BY order_year ASC, order_month ASC
        """
    )
    if df.empty:
        return [], None

    now = datetime.now()
    rows = df.to_dict(orient="records")
    for r in rows:
        y = int(r["order_year"])
        m = int(r["order_month"])
        r["label"] = f"{calendar.month_name[m]} {y}"
        r["short_label"] = f"{calendar.month_abbr[m]} {y}"
        r["ym"] = f"{y:04d}-{m:02d}"

    # Exclude current partial calendar month (or latest month if it matches current month)
    partial = None
    complete = []
    for r in rows:
        if int(r["order_year"]) == now.year and int(r["order_month"]) == now.month:
            partial = r
        else:
            complete.append(r)

    # Also treat the latest month as partial if it has very few orders compared to prior months (< 10% of median)
    if partial is None and len(complete) >= 2:
        med_orders = float(np.median([int(x.get("total_orders") or 0) for x in complete[:-1]]))
        last_orders = int(complete[-1].get("total_orders") or 0)
        if med_orders > 20 and last_orders < max(5, 0.05 * med_orders):
            partial = complete.pop()

    return complete, partial


def _get_weekly_finance_df(ctx: Dict[str, Any]) -> pd.DataFrame:
    _sql = ctx["_sql"]
    return _sql("SELECT * FROM weekly_finance ORDER BY year ASC, week ASC")


def _get_logged_expenses_for_ym(ctx: Dict[str, Any], ym: str) -> float:
    _sql = ctx["_sql"]
    try:
        y, m = ym.split("-", 1)
        last_d = calendar.monthrange(int(y), int(m))[1]
        df = _sql(
            "SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date >= :s AND expense_date <= :e",
            {"s": f"{y}-{m}-01", "e": f"{y}-{m}-{last_d:02d}"},
        )
        return float(df.iloc[0]["total"] or 0) if not df.empty else 0.0
    except Exception:
        return 0.0


def _mtd_note(partial: Optional[Dict[str, Any]]) -> str:
    if not partial:
        return ""
    return (
        f"Current partial month ({partial['label']} month-to-date): "
        f"{fmt_rs(partial['monthly_revenue'])} across {int(partial['total_orders'] or 0)} orders."
    )


def _extract_two_months(message: str, complete: List[Dict[str, Any]]) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    tokens = re.findall(r"[a-z]+", (message or "").lower())
    found_nums: List[int] = []
    for tok in tokens:
        if tok in MONTH_LOOKUP and MONTH_LOOKUP[tok] not in found_nums:
            found_nums.append(MONTH_LOOKUP[tok])

    by_month = {int(r["order_month"]): r for r in complete}
    if len(found_nums) >= 2:
        r1 = by_month.get(found_nums[0])
        r2 = by_month.get(found_nums[1])
        if r1 and r2:
            return r1, r2

    # Default Sep vs Oct
    sep = by_month.get(9)
    oct_r = by_month.get(10)
    if sep and oct_r:
        return sep, oct_r
    if len(complete) >= 2:
        return complete[-2], complete[-1]
    return None, None


# ------------------------------------------------------------
# SALES HANDLERS (15)
# ------------------------------------------------------------
def _s1_total_revenue(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    comp_total = sum(float(r["monthly_revenue"] or 0) for r in complete)
    comp_orders = sum(int(r["total_orders"] or 0) for r in complete)
    mtd_rev = float(partial["monthly_revenue"] or 0) if partial else 0.0
    grand_total = comp_total + mtd_rev

    bullets = [
        f"Complete months ({len(complete)} months): {fmt_rs(comp_total)} across {comp_orders:,} orders.",
    ]
    if partial:
        bullets.append(_mtd_note(partial))
    return {
        "reply": ctx["format_owner_reply"](
            f"Your total recorded revenue is {fmt_rs(grand_total)}.",
            bullets,
            "Check Monthly Revenue on the Dashboard to inspect each month side by side.",
        ),
        "agent": "sales",
        "data": {"total_revenue": round(grand_total, 2), "complete_months_total": round(comp_total, 2)},
    }


def _get_monthly_sales_series(ctx: Dict[str, Any]):
    return _get_monthly_finance_rows(ctx)


def _s2_high_low_month(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    if not complete:
        return ctx["handle_sales_health"](msg)
    hi = max(complete, key=lambda r: float(r["monthly_revenue"] or 0))
    lo = min(complete, key=lambda r: float(r["monthly_revenue"] or 0))
    bullets = [
        f"Highest complete month: {hi['label']} with {fmt_rs(hi['monthly_revenue'])} ({int(hi['total_orders'] or 0)} orders).",
        f"Lowest complete month: {lo['label']} with {fmt_rs(lo['monthly_revenue'])} ({int(lo['total_orders'] or 0)} orders).",
    ]
    if partial:
        bullets.append(_mtd_note(partial))
    return {
        "reply": ctx["format_owner_reply"](
            f"{hi['label']} was your highest revenue month ({fmt_rs(hi['monthly_revenue'])}) and {lo['label']} was the lowest ({fmt_rs(lo['monthly_revenue'])}).",
            bullets,
            f"Review what drove higher order volume in {hi['label']} and repeat those promotions.",
        ),
        "agent": "sales",
        "data": {"highest": hi["label"], "lowest": lo["label"]},
    }


def _s3_compare_months(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    all_rows = complete + ([partial] if partial else [])
    r1, r2 = _extract_two_months(msg, all_rows)
    if not r1 or not r2:
        return ctx["handle_sales_health"](msg)
    v1 = float(r1["monthly_revenue"] or 0)
    v2 = float(r2["monthly_revenue"] or 0)
    o1 = int(r1["total_orders"] or 0)
    o2 = int(r2["total_orders"] or 0)
    diff = v2 - v1
    pct = (diff / v1 * 100.0) if v1 > 0 else 0.0
    better = r2 if v2 >= v1 else r1
    other = r1 if v2 >= v1 else r2
    better_diff = abs(v2 - v1)
    better_pct = (better_diff / float(other["monthly_revenue"] or 1) * 100.0) if float(other["monthly_revenue"] or 0) > 0 else 0.0

    def _lbl(r):
        if partial and r["ym"] == partial["ym"]:
            return f"{r['label']} (month to date)"
        return r["label"]

    bullets = [
        f"{_lbl(r1)}: {fmt_rs(v1)} across {o1:,} orders.",
        f"{_lbl(r2)}: {fmt_rs(v2)} across {o2:,} orders.",
        f"Difference: {fmt_rs(better_diff)} ({better_pct:.1f}% higher in {better['label']}).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"{better['label']} performed better than {other['label']} by {fmt_rs(better_diff)} ({better_pct:.1f}%).",
            bullets,
            "Click either bar in the Dashboard Monthly Revenue chart to compare profit and expenses.",
        ),
        "agent": "sales",
        "data": {"month_1": r1["label"], "month_2": r2["label"], "better": better["label"], "diff": round(diff, 2)},
    }


def _s4_avg_monthly_revenue(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    if not complete:
        return ctx["handle_sales_health"](msg)
    avg = sum(float(r["monthly_revenue"] or 0) for r in complete) / len(complete)
    avg_orders = sum(int(r["total_orders"] or 0) for r in complete) / len(complete)
    bullets = [
        f"Based on {len(complete)} complete months ({complete[0]['short_label']} to {complete[-1]['short_label']}).",
        f"Average monthly orders: {round(avg_orders):,} orders.",
    ]
    if partial:
        bullets.append(_mtd_note(partial))
    return {
        "reply": ctx["format_owner_reply"](
            f"Your average monthly revenue is {fmt_rs(avg)} across complete months.",
            bullets,
            "Use this monthly average as a baseline when planning rent and staff budgets.",
        ),
        "agent": "sales",
        "data": {"avg_monthly_revenue": round(avg, 2), "complete_months": len(complete)},
    }


def _s5_revenue_trend(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    if len(complete) < 2:
        return ctx["handle_sales_health"](msg)
    prev_r = float(complete[-2]["monthly_revenue"] or 0)
    last_r = float(complete[-1]["monthly_revenue"] or 0)
    pct = ((last_r - prev_r) / prev_r * 100.0) if prev_r > 0 else 0.0
    direction = "grew" if pct > 0 else ("dipped" if pct < 0 else "stayed flat")
    series_text = ", ".join(f"{r['short_label']}: {fmt_rs(r['monthly_revenue'])}" for r in complete[-4:])
    bullets = [
        f"Recent complete months: {series_text}.",
        f"{complete[-1]['label']} vs {complete[-2]['label']}: {pct:+.1f}%.",
    ]
    if partial:
        bullets.append(_mtd_note(partial))
    return {
        "reply": ctx["format_owner_reply"](
            f"Revenue {direction} by {abs(pct):.1f}% in {complete[-1]['label']} compared to {complete[-2]['label']}.",
            bullets,
            "Watch your top-selling items so stockouts don't slow down next month's sales.",
        ),
        "agent": "sales",
        "data": {"mom_pct": round(pct, 2)},
    }


def _s6_next_week_revenue(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    val = float(res.get("prediction", {}).get("value", 0))
    cur = float(res.get("current_week_revenue", 0))
    bullets = [
        f"Last recorded week revenue: {fmt_rs(cur)}.",
        f"Based on weekly history ({res.get('date_range', 'weekly_finance')}).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Expected next week (rough estimate based on past trends): {fmt_rs(val)}.",
            bullets,
            res.get("recommended_action", "Keep top sellers well stocked before next week starts."),
        ),
        "agent": "sales",
        "data": res,
    }


def _s7_next_month_estimate(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_sales_series(ctx)
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    weekly_val = float(res.get("prediction", {}).get("value", 0))
    ml_monthly = weekly_val * 4.33
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    avg_3 = sum(float(r["monthly_revenue"] or 0) for r in recent_3) / max(1, len(recent_3))
    bullets = [
        f"Next-week ML forecast scaled to a month ({fmt_rs(weekly_val)} × 4.33 weeks): {fmt_rs(ml_monthly)}.",
        f"Recent {len(recent_3)}-complete-month average: {fmt_rs(avg_3)}.",
        "Rough rule-based estimate (next-week ML forecast plus recent 3-complete-month average and trend), not a direct model prediction.",
    ]
    if partial:
        bullets.append(_mtd_note(partial))
    return {
        "reply": ctx["format_owner_reply"](
            f"Rough rule-based estimate for next month's revenue: around {fmt_rs(ml_monthly)} to {fmt_rs(avg_3)} (not a model prediction).",
            bullets,
            "Re-check weekly forecasts each Monday as new orders come in.",
        ),
        "agent": "sales",
        "data": {"ml_scaled": round(ml_monthly, 2), "recent_avg": round(avg_3, 2)},
    }


def _s8_next_three_months_range(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_sales_series(ctx)
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    weekly_val = float(res.get("prediction", {}).get("value", 0))
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    monthly_vals = [float(r["monthly_revenue"] or 0) for r in recent_3] + [weekly_val * 4.33]
    low_3m = min(monthly_vals) * 3
    high_3m = max(monthly_vals) * 3
    bullets = [
        f"Monthly range used (recent 3 complete months + next-week ML pace): {fmt_rs(min(monthly_vals))} to {fmt_rs(max(monthly_vals))} per month.",
        f"3-month scaled estimate from next-week ML forecast: {fmt_rs(weekly_val * 4.33 * 3)}.",
        "Rough rule-based estimate (next-week ML forecast plus recent 3-complete-month average and trend), not a direct model prediction.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Rough rule-based 3-month revenue range: {fmt_rs(low_3m)} to {fmt_rs(high_3m)} (not a model prediction).",
            bullets,
            "Review monthly performance at the end of each month to tighten your 3-month plan.",
        ),
        "agent": "sales",
        "data": {"low_3m": round(low_3m, 2), "high_3m": round(high_3m, 2)},
    }


def _s9_increase_or_decrease_next_month(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_sales_series(ctx)
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    weekly_val = float(res.get("prediction", {}).get("value", 0))
    ml_monthly = weekly_val * 4.33
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    avg_3 = sum(float(r["monthly_revenue"] or 0) for r in recent_3) / max(1, len(recent_3))
    last_complete = float(complete[-1]["monthly_revenue"] or 0) if complete else 0.0
    prev_complete = float(complete[-2]["monthly_revenue"] or 0) if len(complete) >= 2 else last_complete
    recent_trend = last_complete - prev_complete
    est_dir = "increase" if (ml_monthly > last_complete and recent_trend >= 0) else "stay lower or steady"
    bullets = [
        f"Recent {len(recent_3)}-complete-month average: {fmt_rs(avg_3)}; latest complete month ({complete[-1]['label']}): {fmt_rs(last_complete)}." if complete else "No complete month found.",
        f"Next-week ML forecast scaled to a month ({fmt_rs(weekly_val)} × 4.33): {fmt_rs(ml_monthly)}.",
        "Rough rule-based estimate (next-week ML forecast plus recent 3-complete-month average and trend), not a direct model prediction.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Rough rule-based estimate: next month is likely to {est_dir} compared to {complete[-1]['label'] if complete else 'recent months'} (not a model prediction).",
            bullets,
            "Keep fast-moving products stocked and run small bundles to lift order value.",
        ),
        "agent": "sales",
        "data": {"ml_monthly": round(ml_monthly, 2), "last_complete": round(last_complete, 2)},
    }


def _s10_revenue_target(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_sales_series(ctx)
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    weekly_val = float(res.get("prediction", {}).get("value", 0))
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    avg_3 = sum(float(r["monthly_revenue"] or 0) for r in recent_3) / max(1, len(recent_3))
    target_low = avg_3
    target_high = avg_3 * 1.05
    bullets = [
        f"Recent {len(recent_3)}-complete-month average: {fmt_rs(avg_3)}.",
        f"Next-week ML pace ({fmt_rs(weekly_val)} × 4.33): {fmt_rs(weekly_val * 4.33)}.",
        "Rough rule-based estimate (next-week ML forecast plus recent 3-complete-month average and trend, +0% to +5%), not a direct model prediction.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Rough rule-based revenue target for next month: {fmt_rs(target_low)} to {fmt_rs(target_high)} (not a model prediction).",
            bullets,
            "Track weekly progress against this target every Sunday evening.",
        ),
        "agent": "sales",
        "data": {"target_low": round(target_low, 2), "target_high": round(target_high, 2)},
    }


def _s11_feature_importances(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    PLAIN_NAMES = {
        "weekly_freight_cost": "Weekly delivery/freight cost",
        "rolling_orders_4w": "4-week rolling order count",
        "total_qty_sold": "Total units sold in the week",
        "weekly_orders": "Weekly order count",
        "purchase_cost": "Weekly stock purchase cost",
        "weekly_revenue": "Current week's revenue",
        "revenue_lag_1": "Previous week's revenue",
        "avg_order_value": "Average order value",
        "gross_profit": "Weekly gross profit",
        "net_profit": "Weekly net profit",
    }
    try:
        model = joblib.load(REV_MODEL_PKL)
        feats = joblib.load(FIN_FEATURES_PKL)
        imps = model.named_steps["regressor"].feature_importances_
        top5 = sorted(zip(feats, imps), key=lambda x: x[1], reverse=True)[:5]
        bullets = [
            f"{PLAIN_NAMES.get(f, f.replace('_', ' ').title())}: {round(float(v) * 100, 1)}% weight."
            for f, v in top5[:3]
        ]
        bullets.append("Freight tracks order volume, so it acts as an activity indicator rather than a cause of revenue.")
        for f, v in top5[3:]:
            bullets.append(f"{PLAIN_NAMES.get(f, f.replace('_', ' ').title())}: {round(float(v) * 100, 1)}% weight.")
        headline = f"The top driver of the weekly sales forecast is {PLAIN_NAMES.get(top5[0][0], top5[0][0])} ({round(float(top5[0][1]) * 100, 1)}%)."
    except Exception:
        bullets = ["Feature importances could not be loaded from the saved model file."]
        headline = "Model feature weights are currently unavailable."
    return {
        "reply": ctx["format_owner_reply"](
            headline,
            bullets,
            "Focus on steady weekly order volume and keeping fast-moving items stocked.",
        ),
        "agent": "sales",
        "data": {"source": str(REV_MODEL_PKL.name)},
    }


def _s12_why_change_next_week(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("sales", "What will my revenue be next week?"))
    val = float(res.get("prediction", {}).get("value", 0))
    wf = _get_weekly_finance_df(ctx)
    if not wf.empty and "weekly_revenue" in wf.columns:
        last_w = float(wf["weekly_revenue"].iloc[-1] or 0)
        avg_4w = float(wf["weekly_revenue"].tail(4).mean() or 0)
        diff_last = val - last_w
        dir_last = "below" if val < last_w else ("above" if val > last_w else "equal to")
        dir_4w = "below" if val < avg_4w else ("above" if val > avg_4w else "equal to")
        headline = (
            f"Next week's forecast ({fmt_rs(val)}) is {dir_last} last week's actual ({fmt_rs(last_w)}) "
            f"by {fmt_rs(abs(diff_last))}."
        )
        bullets = [
            f"Last week's actual revenue: {fmt_rs(last_w)} | 4-week average: {fmt_rs(avg_4w)}.",
            f"Next week's model forecast ({fmt_rs(val)}) is {dir_last} last week's actual and {dir_4w} the 4-week average.",
            "The model weighs recent 4-week rolling orders, freight activity, and prior-week revenue.",
        ]
    else:
        headline = f"Next week's forecast ({fmt_rs(val)}) reflects your last 4 weeks of revenue and order volume."
        bullets = (res.get("explanation") or ["Forecast is based on recent 4-week revenue and order trends."])[:3]
    return {
        "reply": ctx["format_owner_reply"](
            headline,
            bullets,
            "Compare this with your recent weekly order count in the Dashboard.",
        ),
        "agent": "sales",
        "data": res,
    }


def _s13_model_accuracy(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    df = pd.read_csv(FINANCE_EVAL_CSV)
    rev_row = df[df["target"] == "target_next_week_revenue"].iloc[0]
    mae = float(rev_row["MAE"])
    rmse = float(rev_row["RMSE"])
    r2 = float(rev_row["R2"])
    bullets = [
        f"Average error (MAE): {fmt_rs(mae)} per week; RMSE: {fmt_rs(rmse)}.",
        f"R² score: {r2:.2f} (trained on only 88 weeks of data, so accuracy is moderate).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Sales forecast accuracy is moderate: off by about {fmt_rs(mae)} per week on average (R² = {r2:.2f}).",
            bullets,
            "Treat the weekly forecast as a rough guide alongside your live daily sales.",
        ),
        "agent": "sales",
        "data": {"mae": round(mae, 2), "rmse": round(rmse, 2), "r2": round(r2, 4)},
    }


def _s14_best_model(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    df = pd.read_csv(SALES_COMP_CSV).sort_values("mae", ascending=True)
    best = df.iloc[0]
    rf = df[df["model"] == "Random Forest"].iloc[0]
    gb = df[df["model"].str.contains("Gradient Boosting", na=False)].iloc[0]
    bullets = [
        f"Best holdout MAE: {best['model']} ({fmt_rs(float(best['mae']))}, R² = {float(best['r2']):.2f}, WAPE = {float(best['wape_percent']):.1f}%).",
        f"Random Forest MAE: {fmt_rs(float(rf['mae']))} (R² = {float(rf['r2']):.2f}); Gradient Boosting MAE: {fmt_rs(float(gb['mae']))}.",
        "Because weekly history has only 88 rows, the simple Naive Baseline was very competitive.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"On holdout testing, the {best['model']} performed best (MAE {fmt_rs(float(best['mae']))}), beating more complex tree models.",
            bullets,
            "As more weeks of live store sales accumulate, tree models can be retrained on a larger history.",
        ),
        "agent": "sales",
        "data": ctx["_clean"](df.fillna("").to_dict(orient="records")),
    }


def _s15_sales_recommendations(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    tx_filter = ctx["get_clean_tx_filter"]()
    prod_filter = ctx["get_clean_product_filter"]()
    sales_stats = compute_sales_stats(tx_filter, prod_filter)
    inv_stats = compute_inventory_stats(tx_filter, prod_filter)
    exp_stats = compute_expenses_stats()
    top_name = sales_stats["top_3_products"][0]["name"] if sales_stats["top_3_products"] else "your top sellers"
    low_count = inv_stats["low_count"]
    bullets = [
        f"Sales trend is {sales_stats['trend']} ({sales_stats['trend_pct']:+.1f}% vs previous month); top seller is {top_name}.",
        f"{low_count} products are currently low on stock — restocking fast sellers protects weekly revenue.",
        f"Latest month logged expenses: {fmt_rs(exp_stats['this_month_total'])}.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Focus on keeping {top_name} in stock and watching your {low_count} low-stock items.",
            bullets,
            "Reorder low-stock fast movers first and bundle slow-moving items with popular staples.",
        ),
        "agent": "sales",
        "data": {"low_stock": low_count, "trend": sales_stats["trend"]},
    }


# ------------------------------------------------------------
# FINANCE HANDLERS (15)
# ------------------------------------------------------------
def _f1_next_week_revenue(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("finance", "What will my revenue be next week?"))
    pred = res.get("prediction", {})
    rev = float(pred.get("next_week_revenue", 0))
    prof = float(pred.get("next_week_net_profit", 0))
    return {
        "reply": ctx["format_owner_reply"](
            f"Expected next-week revenue (Finance Agent): {fmt_rs(rev)}.",
            [
                f"Expected next-week net profit: {fmt_rs(prof)}.",
                f"Financial status: {pred.get('financial_status', 'N/A')} (risk: {pred.get('risk_level', 'N/A')}).",
            ],
            res.get("recommended_action", "Monitor weekly revenue and fixed expenses closely."),
        ),
        "agent": "finance",
        "data": res,
    }


def _f2_growth_or_decline_signs(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    wf = _get_weekly_finance_df(ctx)
    if len(wf) < 4:
        return ctx["handle_sales_health"](msg)
    last = wf.iloc[-1]
    prev = wf.iloc[-4]
    r_now = float(last["rolling_revenue_4w"] or 0)
    r_prev = float(prev["rolling_revenue_4w"] or 0)
    p_now = float(last["rolling_profit_4w"] or 0)
    sign = "growth" if r_now >= r_prev else "a slowdown"
    bullets = [
        f"Latest 4-week rolling average revenue: {fmt_rs(r_now)} vs {fmt_rs(r_prev)} three weeks earlier.",
        f"Latest 4-week rolling average net profit: {fmt_rs(p_now)}.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Your 4-week rolling trend shows {sign} in weekly revenue.",
            bullets,
            "Watch whether weekly order counts keep pace with your 4-week average.",
        ),
        "agent": "finance",
        "data": {"rolling_revenue_4w": round(r_now, 2), "rolling_profit_4w": round(p_now, 2)},
    }


def _f3_reliability_vs_trend(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    df = pd.read_csv(FINANCE_EVAL_CSV)
    rev_row = df[df["target"] == "target_next_week_revenue"].iloc[0]
    prof_row = df[df["target"] == "target_next_week_net_profit"].iloc[0]
    wf = _get_weekly_finance_df(ctx)
    avg_4w = float(wf["weekly_revenue"].tail(4).mean()) if not wf.empty else 0.0
    bullets = [
        f"Revenue model holdout: MAE = {fmt_rs(float(rev_row['MAE']))}, R² = {float(rev_row['R2']):.2f}.",
        f"Net profit model holdout: MAE = {fmt_rs(float(prof_row['MAE']))}, R² = {float(prof_row['R2']):.2f} (negative R² means weak fit on profit).",
        f"Recent 4-week average revenue in live DB: {fmt_rs(avg_4w)} per week.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            "The revenue forecast has moderate reliability, while the net profit model is weak on its own.",
            bullets,
            "Use your recent 4-week average alongside the forecast rather than relying on the profit model alone.",
        ),
        "agent": "finance",
        "data": {"rev_r2": float(rev_row["R2"]), "prof_r2": float(prof_row["R2"])},
    }


def _f4_financial_position_next_week(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("finance", "What is my financial position next week?"))
    pred = res.get("prediction", {})
    rev = float(pred.get("next_week_revenue", 0))
    prof = float(pred.get("next_week_net_profit", 0))
    margin = pred.get("predicted_profit_margin_percent")
    bullets = [
        f"Forecast revenue: {fmt_rs(rev)}; forecast net profit: {fmt_rs(prof)}.",
        f"Predicted profit margin: {margin}%." if margin is not None else "Profit margin unavailable.",
        f"Risk level: {pred.get('risk_level', 'N/A')} ({pred.get('financial_status', '')}).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Next week's projected position: {fmt_rs(rev)} revenue and {fmt_rs(prof)} net profit.",
            bullets,
            res.get("recommended_action", "Keep fixed costs under control and track weekly sales."),
        ),
        "agent": "finance",
        "data": res,
    }


def _f5_gross_profit_but_net_loss(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, partial = _get_monthly_finance_rows(ctx)
    all_rows = complete + ([partial] if partial else [])
    # Prefer the most recent month with net_profit < 0 (e.g., Nov 2026), else latest complete
    loss_rows = [r for r in all_rows if float(r.get("net_profit") or 0) < 0]
    row = loss_rows[-1] if loss_rows else (complete[-1] if complete else all_rows[-1])
    logged = _get_logged_expenses_for_ym(ctx, row["ym"])
    fixed = float((row["rent_cost"] or 0) + (row["salary_cost"] or 0) + (row["marketing_cost"] or 0))
    tot_exp = fixed + logged
    gross = float(row["gross_profit"] or 0)
    net = gross - tot_exp
    bullets = [
        f"Gross profit in {row['label']}: {fmt_rs(gross)} (sales minus stock purchase cost).",
        f"Fixed + logged expenses: Rent {fmt_rs(row['rent_cost'])} + Salary {fmt_rs(row['salary_cost'])} + Marketing {fmt_rs(row['marketing_cost'])} + Logged {fmt_rs(logged)} = {fmt_rs(tot_exp)}.",
        f"Net profit: {fmt_rs(gross)} − {fmt_rs(tot_exp)} = {fmt_rs(net)}.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"In {row['label']}, gross profit ({fmt_rs(gross)}) was positive, but {fmt_rs(tot_exp)} in fixed and logged expenses led to a net result of {fmt_rs(net)}.",
            bullets,
            "Increase monthly sales volume or trim non-essential expenses so gross profit exceeds fixed costs.",
        ),
        "agent": "finance",
        "data": {"month": row["label"], "gross_profit": gross, "total_expenses": tot_exp, "net_profit": net},
    }


def _f6_expense_categories_pressure(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    row = complete[-1]
    logged = _get_logged_expenses_for_ym(ctx, row["ym"])
    cats = [
        ("Salary", float(row["salary_cost"] or 0)),
        ("Rent", float(row["rent_cost"] or 0)),
        ("Marketing", float(row["marketing_cost"] or 0)),
        ("Electricity & Maintenance", logged),
    ]
    cats.sort(key=lambda x: x[1], reverse=True)
    tot = sum(v for _, v in cats)
    bullets = [
        f"{name}: {fmt_rs(val)} ({(val / tot * 100):.0f}% of expenses)"
        for name, val in cats if val > 0 and tot > 0
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"{cats[0][0]} ({fmt_rs(cats[0][1])}) and {cats[1][0]} ({fmt_rs(cats[1][1])}) put the most pressure on profit in {row['label']}.",
            bullets[:3],
            "Review fixed salary and rent commitments alongside monthly sales targets.",
        ),
        "agent": "finance",
        "data": {"month": row["label"], "categories": cats},
    }


def _f7_revenue_growth_improving_margin(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    if len(complete) < 2:
        return ctx["handle_overview"]()
    prev, last = complete[-2], complete[-1]
    m_prev = (float(prev["net_profit"] or 0) / float(prev["monthly_revenue"] or 1)) * 100
    m_last = (float(last["net_profit"] or 0) / float(last["monthly_revenue"] or 1)) * 100
    improved = m_last > m_prev
    bullets = [
        f"{prev['label']}: revenue {fmt_rs(prev['monthly_revenue'])}, net margin {m_prev:.1f}%.",
        f"{last['label']}: revenue {fmt_rs(last['monthly_revenue'])}, net margin {m_last:.1f}%.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"{'Yes' if improved else 'No'}, net margin moved from {m_prev:.1f}% ({prev['label']}) to {m_last:.1f}% ({last['label']}).",
            bullets,
            "Higher revenue spreads fixed rent and salary across more sales, lifting net margin.",
        ),
        "agent": "finance",
        "data": {"prev_margin": round(m_prev, 2), "last_margin": round(m_last, 2)},
    }


def _detect_month_outlier(ctx: Dict[str, Any], ym: str) -> Optional[str]:
    """Detect if a single order makes up >50% of the given month's revenue."""
    try:
        tx_f = ctx["get_clean_tx_filter"]("t")
        df = ctx["_sql"](
            f"""
            SELECT t.order_id, SUM(t.total_price) AS ord_rev,
                   COALESCE(MAX(t.customer_name), MAX(p.product_name), t.order_id) AS who
            FROM transactions t
            LEFT JOIN product_inventory p ON p.product_id = t.product_id
            WHERE {tx_f} AND strftime('%Y-%m', t.order_date) = :ym
            GROUP BY t.order_id
            ORDER BY ord_rev DESC LIMIT 1
            """,
            {"ym": ym},
        )
        tot_df = ctx["_sql"](
            f"SELECT COALESCE(SUM(t.total_price), 0) AS mrev FROM transactions t WHERE {tx_f} AND strftime('%Y-%m', t.order_date) = :ym",
            {"ym": ym},
        )
        mrev = float(tot_df.iloc[0]["mrev"] or 0) if not tot_df.empty else 0.0
        if not df.empty and mrev > 0:
            ord_rev = float(df.iloc[0]["ord_rev"] or 0)
            if ord_rev > 0.5 * mrev:
                pct = ord_rev / mrev * 100.0
                who = str(df.iloc[0]["who"] or df.iloc[0]["order_id"])
                y, m = ym.split("-", 1)
                mlabel = f"{calendar.month_name[int(m)]} {y}"
                return f"Note: one large order ({fmt_rs(ord_rev)}, {who}) makes up {pct:.1f}% of {mlabel} revenue."
    except Exception:
        pass
    return None


def _f8_cost_sensitivity(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    low = (msg or "").lower()
    row = complete[-1]
    for tok in re.findall(r"[a-z]+", low):
        if tok in MONTH_LOOKUP:
            mnum = MONTH_LOOKUP[tok]
            matched = [r for r in complete if int(r["order_month"]) == mnum]
            if matched:
                row = matched[-1]
            break

    pc = float(row["purchase_cost"] or 0)
    fr = float(row["total_freight_cost"] or 0)
    gross = float(row["gross_profit"] or 0)
    recurring = float((row["rent_cost"] or 0) + (row["salary_cost"] or 0) + (row["marketing_cost"] or 0))
    logged = _get_logged_expenses_for_ym(ctx, row["ym"])
    net = gross - (recurring + logged)

    m_pct = re.search(r"(\d+(?:\.\d+)?)\s*%", low)
    pct = float(m_pct.group(1)) if m_pct else 10.0
    is_fall = any(w in low for w in ("fall", "falls", "drop", "drops", "decrease", "decreases", "lower", "cut"))
    sign = -1.0 if is_fall else 1.0
    include_freight = "freight" in low

    base_cost = pc + (fr if include_freight else 0.0)
    delta = sign * base_cost * (pct / 100.0)
    after_gross = gross - delta
    after_net = net - delta

    dir_word = "falls" if is_fall else "rises"
    cost_label = "purchase + freight cost" if include_freight else "purchase cost"
    bullets = [
        f"Before ({row['label']}): purchase cost {fmt_rs(pc)}, gross profit {fmt_rs(gross)}, operating expenses {fmt_rs(recurring + logged)}, net profit {fmt_rs(net)}.",
        f"Arithmetic ({pct:g}% {dir_word} on {fmt_rs(base_cost)}): {delta:+,.0f} cost change → after gross profit = {fmt_rs(gross)} - ({delta:+,.0f}) = {fmt_rs(after_gross)}; after net profit = {fmt_rs(net)} - ({delta:+,.0f}) = {fmt_rs(after_net)}.",
        "Assumption: selling prices, order volume, and fixed operating expenses stay unchanged.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"If {row['label']} {cost_label} {dir_word} by {pct:g}%, net profit changes from {fmt_rs(net)} to {fmt_rs(after_net)}.",
            bullets,
            "Negotiate supplier rates on high-volume staples to protect your net profit.",
        ),
        "agent": "finance",
        "data": {"month": row["label"], "pct": pct, "before_net": round(net, 2), "after_net": round(after_net, 2)},
    }


def _f9_cost_structure_sustainable(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    rev_3 = sum(float(r["monthly_revenue"] or 0) for r in recent_3)
    gross_3 = sum(float(r["gross_profit"] or 0) for r in recent_3)
    exp_3 = sum(
        float((r["rent_cost"] or 0) + (r["salary_cost"] or 0) + (r["marketing_cost"] or 0))
        + _get_logged_expenses_for_ym(ctx, r["ym"])
        for r in recent_3
    )
    pct = (exp_3 / rev_3 * 100.0) if rev_3 > 0 else 0.0
    net_3 = gross_3 - exp_3
    sustainable = pct < 15.0
    span_lbl = f"{recent_3[0]['short_label']}–{recent_3[-1]['short_label']}" if len(recent_3) > 1 else recent_3[0]["label"]
    bullets = [
        f"Across the last {len(recent_3)} complete months ({span_lbl}), average operating expenses ({fmt_rs(exp_3 / len(recent_3))}/mo) were {pct:.1f}% of revenue ({fmt_rs(rev_3 / len(recent_3))}/mo).",
        f"3-month net profit after stock and operating costs: {fmt_rs(net_3)} (margin {net_3 / rev_3 * 100:.1f}%)." if rev_3 > 0 else "No revenue recorded.",
    ]
    for r in recent_3:
        note = _detect_month_outlier(ctx, r["ym"])
        if note:
            bullets.append(note)
            break
    return {
        "reply": ctx["format_owner_reply"](
            f"{'Yes, your cost structure looks sustainable' if sustainable else 'Costs are taking a heavy share'}: operating expenses average {pct:.1f}% of revenue ({span_lbl}).",
            bullets,
            "Keep operating expenses below 15% of monthly sales for a healthy buffer.",
        ),
        "agent": "finance",
        "data": {"expense_pct": round(pct, 2), "total_expenses_3m": round(exp_3, 2)},
    }


def _f10_more_orders_more_profit(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    best_ord = max(complete, key=lambda r: int(r["total_orders"] or 0))
    low_ord = min(complete, key=lambda r: int(r["total_orders"] or 0))
    bullets = [
        f"Highest-order month ({best_ord['label']}, {int(best_ord['total_orders'])} orders): {fmt_rs(best_ord['monthly_revenue'])} revenue, {fmt_rs(best_ord['gross_profit'])} gross profit.",
        f"Lowest-order month ({low_ord['label']}, {int(low_ord['total_orders'])} orders): {fmt_rs(low_ord['monthly_revenue'])} revenue, {fmt_rs(low_ord['gross_profit'])} gross profit.",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            "Yes, months with more orders consistently delivered higher revenue and gross profit.",
            bullets,
            "Focus on repeat customer visits and basket size to grow order volume steadily.",
        ),
        "agent": "finance",
        "data": {"best_orders": int(best_ord["total_orders"]), "low_orders": int(low_ord["total_orders"])},
    }


def _f11_rolling_stability(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    wf = _get_weekly_finance_df(ctx)
    last4 = wf.tail(4)
    rev_std = float(last4["weekly_revenue"].std() or 0)
    rev_mean = float(last4["weekly_revenue"].mean() or 0)
    cv = (rev_std / rev_mean * 100) if rev_mean > 0 else 0.0
    bullets = [
        f"Last 4 weeks average revenue: {fmt_rs(rev_mean)} (rolling 4-week avg: {fmt_rs(float(last4.iloc[-1]['rolling_revenue_4w'] or 0))}).",
        f"Week-to-week swing is about {cv:.1f}% ({'steady' if cv < 15 else 'moderate variation'}).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Weekly sales are {'relatively steady' if cv < 15 else 'showing moderate swings'} around {fmt_rs(rev_mean)} per week.",
            bullets,
            "Keep buffer stock for your top items so weekly swings don't cause shortages.",
        ),
        "agent": "finance",
        "data": {"mean_4w": round(rev_mean, 2), "cv_pct": round(cv, 2)},
    }


def _f12_recent_vs_prev_three_weeks(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    wf = _get_weekly_finance_df(ctx)
    last = wf.iloc[-1]
    prev3 = wf.iloc[-4:-1]
    r_last = float(last["weekly_revenue"] or 0)
    r_prev3 = float(prev3["weekly_revenue"].mean() or 0)
    p_last = float(last["net_profit"] or 0)
    p_prev3 = float(prev3["net_profit"].mean() or 0)
    diff_pct = ((r_last - r_prev3) / r_prev3 * 100) if r_prev3 > 0 else 0.0
    bullets = [
        f"Latest week (W{int(last['week'])}): {fmt_rs(r_last)} revenue, {fmt_rs(p_last)} net profit.",
        f"Previous 3-week average: {fmt_rs(r_prev3)} revenue, {fmt_rs(p_prev3)} net profit ({diff_pct:+.1f}%).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"Your latest week (W{int(last['week'])}) was {diff_pct:+.1f}% vs the prior 3-week average.",
            bullets,
            "Check if any product category drove that shift in Orders & Stock Levels.",
        ),
        "agent": "finance",
        "data": {"latest_rev": round(r_last, 2), "prev3_avg": round(r_prev3, 2)},
    }


def _f13_volume_or_cost_control(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    complete, _ = _get_monthly_finance_rows(ctx)
    recent_3 = complete[-3:] if len(complete) >= 3 else complete
    rev = sum(float(r["monthly_revenue"] or 0) for r in recent_3) or 1.0
    gross = sum(float(r["gross_profit"] or 0) for r in recent_3)
    gm_pct = gross / rev * 100.0
    fixed = sum(
        float((r["rent_cost"] or 0) + (r["salary_cost"] or 0) + (r["marketing_cost"] or 0))
        + _get_logged_expenses_for_ym(ctx, r["ym"])
        for r in recent_3
    )
    fixed_pct = fixed / rev * 100.0
    span_lbl = f"{recent_3[0]['short_label']}–{recent_3[-1]['short_label']}" if len(recent_3) > 1 else recent_3[0]["label"]
    prioritize = "cost control and supplier pricing" if gm_pct < 20 else "growing order volume"
    bullets = [
        f"3-month average gross margin ({span_lbl}): {gm_pct:.1f}% (stock purchase cost is {100 - gm_pct:.1f}% of sales).",
        f"3-month operating expenses: {fixed_pct:.1f}% of sales ({fmt_rs(fixed / len(recent_3))}/mo).",
    ]
    for r in recent_3:
        note = _detect_month_outlier(ctx, r["ym"])
        if note:
            bullets.append(note)
            break
    return {
        "reply": ctx["format_owner_reply"](
            f"Prioritize {prioritize} first, based on your last {len(recent_3)} complete months ({span_lbl}).",
            bullets,
            "Aim to nudge gross margin up by 1–2% while growing weekly order volume.",
        ),
        "agent": "finance",
        "data": {"gross_margin_pct": round(gm_pct, 2), "fixed_pct": round(fixed_pct, 2)},
    }


def _f14_financial_risks(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("finance", "What are the financial risks?"))
    pred = res.get("prediction", {})
    from decision_coordinator import DecisionCoordinator
    coord = DecisionCoordinator().coordinate_results(None, None, None, res)
    recs = coord.get("recommendations", [])
    bullets = [
        f"Finance Agent status: {pred.get('financial_status', 'N/A')} (risk level: {pred.get('risk_level', 'N/A')}).",
        f"Projected next week net profit: {fmt_rs(float(pred.get('next_week_net_profit', 0)))}.",
    ]
    if recs:
        bullets.append(f"Coordinator flag ({recs[0]['priority']}): {recs[0]['issue']}")
    return {
        "reply": ctx["format_owner_reply"](
            f"Financial risk level is {pred.get('risk_level', 'Medium')}: {pred.get('financial_status', '')}.",
            bullets,
            res.get("recommended_action", "Review operating costs and weekly sales pace."),
        ),
        "agent": "finance",
        "data": res,
    }


def _f15_profitability_strategies(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    res = ctx["_clean"](ctx["run_agent"]("finance", "How can I improve next week profitability?"))
    complete, _ = _get_monthly_finance_rows(ctx)
    row = complete[-1]
    bullets = [
        f"Keep your top expenses in check (Salary {fmt_rs(row['salary_cost'])}, Rent {fmt_rs(row['rent_cost'])} in {row['label']}).",
        "Push higher-margin products and avoid stockouts on your fastest-selling staples.",
        res.get("recommended_action", "Track weekly revenue against fixed expenses."),
    ]
    return {
        "reply": ctx["format_owner_reply"](
            "Three practical ways to boost next week's profitability:",
            bullets,
            "Review Stock Levels and Expenses together before placing your next supplier order.",
        ),
        "agent": "finance",
        "data": {"month": row["label"]},
    }


# ------------------------------------------------------------
# INVENTORY HANDLERS (15 - product-specific via inventory_agent)
# ------------------------------------------------------------
def _resolve_product_for_inventory(
    message: str, ctx: Dict[str, Any], history: Optional[List[Dict[str, Any]]]
) -> Optional[Dict[str, Any]]:
    _sql = ctx["_sql"]
    prod_filter = ctx["get_clean_product_filter"]()
    raw = (message or "").lower()

    inv_all = _sql(
        f"SELECT product_id, product_name, category, current_stock, reorder_level, warehouse_location "
        f"FROM product_inventory WHERE {prod_filter}"
    )
    if inv_all.empty:
        return None

    # 1. Explicit product_id match (e.g. PROD002)
    m_id = re.search(r"\bprod\d+\b", raw)
    if m_id:
        pid = m_id.group(0).upper()
        match = inv_all[inv_all["product_id"].str.upper() == pid]
        if not match.empty:
            return match.iloc[0].to_dict()

    # 2. Explicit product_name or distinctive token (> 3 chars) match
    for _, r in inv_all.iterrows():
        pname = str(r["product_name"] or "")
        if pname.lower() in raw:
            return r.to_dict()
    for _, r in inv_all.iterrows():
        pname = str(r["product_name"] or "")
        words = [w for w in re.findall(r"[a-z0-9]+", pname.lower()) if len(w) > 3]
        if any(re.search(rf"\b{re.escape(w)}\b", raw) for w in words):
            return r.to_dict()

    # 3. Session memory from history — ONLY when user refers to "this/that product", "this/that item", or "it"
    if history and re.search(r"\b(this|that)\s+(product|item)\b|\bit\b|\bis product\b|\byeh item\b", raw):
        for past in reversed(history):
            pdata = past.get("data")
            if isinstance(pdata, dict):
                if pdata.get("product_id"):
                    match = inv_all[inv_all["product_id"] == pdata["product_id"]]
                    if not match.empty:
                        return match.iloc[0].to_dict()
                if pdata.get("products") and isinstance(pdata["products"], list):
                    pname = pdata["products"][0]
                    match = inv_all[inv_all["product_name"] == pname]
                    if not match.empty:
                        return match.iloc[0].to_dict()
    return None


def _run_inventory_for_product(prod: Dict[str, Any], ctx: Dict[str, Any]) -> Dict[str, Any]:
    _sql = ctx["_sql"]
    tx_filter = ctx["get_clean_tx_filter"]()
    as_of = pd.to_datetime(
        _sql(f"SELECT MAX(order_date) AS d FROM transactions WHERE {tx_filter}")["d"].iloc[0]
    )
    t = _sql(
        f"SELECT order_date, product_count FROM transactions WHERE product_id = :pid AND {tx_filter}",
        {"pid": prod["product_id"]},
    )
    t["order_date"] = pd.to_datetime(t["order_date"], errors="coerce")
    recent = t[(t["order_date"].dt.year == as_of.year) & (t["order_date"].dt.month == as_of.month)]
    payload = {
        "order_year": int(as_of.year),
        "order_month": int(as_of.month),
        "monthly_sales": int(recent["product_count"].sum()),
        "current_stock": int(prod.get("current_stock") or 0),
        "reorder_level": int(prod.get("reorder_level") or 10),
        "lead_time_days": 4,
        "category": str(prod.get("category") or "General"),
        "warehouse_location": str(prod.get("warehouse_location") or "Unknown"),
    }
    from inventory.inventory_agent import inventory_agent
    res = inventory_agent(payload)
    res["product_id"] = prod["product_id"]
    res["product_name"] = prod["product_name"]
    return res


def _make_inventory_handler(mode: str) -> Callable[[str, Dict[str, Any], Any], dict]:
    def _handler(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
        prod = _resolve_product_for_inventory(msg, ctx, hist)
        if not prod:
            _sql = ctx["_sql"]
            sample_df = _sql(
                f"SELECT product_name FROM product_inventory WHERE {ctx['get_clean_product_filter']()} LIMIT 3"
            )
            samples = ", ".join(sample_df["product_name"].dropna().tolist()) or "Whole Wheat Atta 5kg"
            return {
                "reply": ctx["format_owner_reply"](
                    "Which product would you like me to check?",
                    [f"Try naming a product, for example: {samples}."],
                    "Ask again with the product name or ID (like PROD002).",
                ),
                "agent": "inventory",
                "data": None,
            }

        res = _run_inventory_for_product(prod, ctx)
        pred = res["prediction"]
        name = prod["product_name"]
        pid = prod["product_id"]
        model_demand = float(pred["predicted_next_month_demand"])
        cur = int(pred["current_stock"])
        reo_lvl = int(prod.get("reorder_level") or 10)
        reo_pt = float(pred["reorder_point"])
        lead_dem = float(pred["estimated_lead_time_demand"])

        # Last 3 complete months actual average from transactions
        complete_months, _ = _get_monthly_finance_rows(ctx)
        last3_yms = [r["ym"] for r in complete_months[-3:]] if complete_months else []
        actual_avg = 0.0
        if last3_yms:
            tx_f = ctx["get_clean_tx_filter"]()
            ym_list = ",".join(f"'{y}'" for y in last3_yms)
            df_m = ctx["_sql"](
                f"SELECT COALESCE(SUM(product_count), 0) AS qty FROM transactions "
                f"WHERE product_id = :pid AND {tx_f} AND strftime('%Y-%m', order_date) IN ({ym_list})",
                {"pid": pid},
            )
            tot_3 = float(df_m.iloc[0]["qty"] or 0) if not df_m.empty else 0.0
            actual_avg = round(tot_3 / len(last3_yms), 1)

        used_actual = actual_avg > model_demand
        effective_demand = max(model_demand, actual_avg)
        target = effective_demand + reo_lvl
        rec_qty = max(0, int(round(target - cur)))
        need_reo = cur < target
        status_label = "Low" if cur <= reo_lvl else ("At risk" if cur < target else "Adequate")
        risk = "High" if cur <= reo_lvl else ("Medium" if cur < target else "Low")

        if mode in ("demand", "units_sell"):
            headline = f"{name} ({pid}) expected next-month demand: {effective_demand:.1f} units (model estimate: {model_demand:.1f}; last 3-month actual avg: {actual_avg:.1f})."
        elif mode in ("sufficiency", "status"):
            enough_txt = "No, stock is below target." if need_reo else "Yes, stock is sufficient."
            headline = f"{name} ({pid}) stock status is {status_label}: {cur} units in stock vs {effective_demand:.1f} effective monthly demand. {enough_txt}"
        elif mode in ("stockout_risk", "why_flagged"):
            headline = f"{name} ({pid}) has {risk} stock-out risk ({cur} in stock vs target {target:.0f}, reorder level {reo_lvl})."
        elif mode == "below_reorder":
            headline = (
                f"Yes, {name} ({pid}) is below its reorder level ({cur} in stock vs {reo_lvl} reorder level)."
                if cur <= reo_lvl
                else f"No, {name} ({pid}) is above its reorder level ({cur} in stock vs {reo_lvl} reorder level)."
            )
        elif mode in ("units_reorder", "additional_needed", "restock_now"):
            headline = (
                f"Restock {name} ({pid}) now: order {rec_qty} more units to reach the target of {target:.0f} units."
                if need_reo
                else f"No restock needed for {name} ({pid}) right now ({cur} in stock meets target {target:.0f})."
            )
        elif mode == "target_stock":
            headline = f"Target stock level for {name} ({pid}) next month is {target:.0f} units (demand {effective_demand:.1f} + buffer {reo_lvl})."
        elif mode == "lead_time":
            eff_lead = round(effective_demand / 30.0 * 4.0, 1)
            headline = f"During the 4-day supplier lead time, {name} ({pid}) is expected to need {max(lead_dem, eff_lead):.1f} units."
        elif mode == "comparison":
            headline = f"{name} ({pid}): {cur} in stock | {reo_lvl} reorder level | {effective_demand:.1f} effective demand (status: {status_label})."
        else:  # complete / recommended_action
            headline = f"Complete inventory analysis for {name} ({pid}): Status is {status_label} ({risk} risk)."

        bullets = [
            f"Model estimate: {model_demand:.1f} units; actual average of the last 3 complete months: {actual_avg:.1f} units.",
            f"Current stock: {cur} units (reorder level: {reo_lvl}, target stock: {target:.0f} units).",
            f"Recommended order: {rec_qty} units (4-day lead-time demand: {max(lead_dem, round(effective_demand / 30.0 * 4.0, 1)):.1f} units).",
        ]
        if used_actual:
            bullets.append("The model estimate looks low versus your recent sales, so I used your recent sales average.")

        action_note = (
            f"Order {rec_qty} units of {name} to cover expected demand plus the {reo_lvl}-unit safety buffer."
            if need_reo
            else f"Current stock ({cur} units) covers expected demand plus buffer."
        )
        return {
            "reply": ctx["format_owner_reply"](
                headline,
                bullets,
                action_note,
            ),
            "agent": "inventory",
            "data": {
                "product_id": pid,
                "products": [name],
                "model_demand": model_demand,
                "actual_3m_avg": actual_avg,
                "effective_demand": effective_demand,
                "current_stock": cur,
                "reorder_level": reo_lvl,
                "target_stock": round(target, 1),
                "recommended_reorder_quantity": rec_qty,
                "status": status_label,
            },
        }
    return _handler


# ------------------------------------------------------------
# QUESTION BANK REGISTRY (45 canonical questions + paraphrases)
# ------------------------------------------------------------
QUESTION_BANK: List[Dict[str, Any]] = [
    # --- SALES (15) ---
    {
        "id": "S1", "domain": "sales", "handler": _s1_total_revenue,
        "canonical": "What is my total revenue across all months?",
        "paraphrases": [
            "total revenue so far", "how much total sales have I made",
            "overall revenue till now", "kul kamai kitni hui hai", "ab tak ki total bikri",
        ],
    },
    {
        "id": "S2", "domain": "sales", "handler": _s2_high_low_month,
        "canonical": "Which month had the highest and lowest revenue?",
        "paraphrases": [
            "best and worst revenue month", "highest sales month and lowest sales month",
            "kis mahine sabse zyada aur sabse kam bikri hui", "peak and lowest month revenue",
        ],
    },
    {
        "id": "S3", "domain": "sales", "handler": _s3_compare_months,
        "canonical": "Compare revenue between September and October",
        "paraphrases": [
            "compare two months revenue", "sep vs oct revenue",
            "compare the sales revenue of september and october which month performed better",
            "compare august and october sales", "september aur october ki sales compare karo",
        ],
    },
    {
        "id": "S4", "domain": "sales", "handler": _s4_avg_monthly_revenue,
        "canonical": "What is my average monthly revenue?",
        "paraphrases": [
            "average sales per month", "monthly revenue average",
            "har mahine average kitna bikta hai", "typical monthly sales",
        ],
    },
    {
        "id": "S5", "domain": "sales", "handler": _s5_revenue_trend,
        "canonical": "How has my revenue changed over recent months?",
        "paraphrases": [
            "recent months revenue trend", "month over month sales change",
            "pichle kuch mahino mein sales kaise badli", "is revenue growing or falling over months",
        ],
    },
    {
        "id": "S6", "domain": "sales", "handler": _s6_next_week_revenue,
        "canonical": "What will my revenue be next week?",
        "paraphrases": [
            "next week sales forecast", "agle hafte ka revenue kitna hoga",
            "predict next week revenue", "expected sales next week",
        ],
    },
    {
        "id": "S7", "domain": "sales", "handler": _s7_next_month_estimate,
        "canonical": "What is the expected revenue for next month?",
        "paraphrases": [
            "next month revenue forecast", "agle mahine kitni sales hogi",
            "estimate revenue for next month", "next month sales projection",
        ],
    },
    {
        "id": "S8", "domain": "sales", "handler": _s8_next_three_months_range,
        "canonical": "Forecast my revenue for the next three months",
        "paraphrases": [
            "next 3 months revenue estimate", "quarterly revenue forecast range",
            "agle teen mahine ki sales kya hogi", "three month sales projection",
        ],
    },
    {
        "id": "S9", "domain": "sales", "handler": _s9_increase_or_decrease_next_month,
        "canonical": "Will my revenue increase or decrease next month?",
        "paraphrases": [
            "will sales go up or down next month", "kya agle mahine bikri badhegi ya ghategi",
            "next month sales direction", "expected increase or decrease next month",
        ],
    },
    {
        "id": "S10", "domain": "sales", "handler": _s10_revenue_target,
        "canonical": "What revenue target should I set for next month?",
        "paraphrases": [
            "next month sales target", "recommended monthly revenue goal",
            "agle mahine ka sales target kya rakhna chahiye", "realistic revenue target",
        ],
    },
    {
        "id": "S11", "domain": "sales", "handler": _s11_feature_importances,
        "canonical": "Which factors influence the sales predictions most?",
        "paraphrases": [
            "top feature importances for sales model", "what drives the forecast",
            "sales prediction kin cheezon par depend karti hai", "tell me about the model features",
        ],
    },
    {
        "id": "S12", "domain": "sales", "handler": _s12_why_change_next_week,
        "canonical": "Why is next week revenue predicted to increase or decrease?",
        "paraphrases": [
            "reason behind next week forecast", "why did the sales forecast go up or down",
            "agle hafte ki sales kyun badhegi ya ghategi", "explain next week sales prediction",
        ],
    },
    {
        "id": "S13", "domain": "sales", "handler": _s13_model_accuracy,
        "canonical": "How accurate is the sales prediction model?",
        "paraphrases": [
            "sales model accuracy mae rmse r2", "tell me about the model quality",
            "kitna accurate hai forecast model", "how reliable is the sales model",
        ],
    },
    {
        "id": "S14", "domain": "sales", "handler": _s14_best_model,
        "canonical": "Which forecasting model performed best in evaluation?",
        "paraphrases": [
            "best model in sales comparison", "naive baseline vs random forest comparison",
            "kaunsa model sabse accha perform kiya", "model comparison results",
        ],
    },
    {
        "id": "S15", "domain": "sales", "handler": _s15_sales_recommendations,
        "canonical": "What sales recommendations do you have for my shop?",
        "paraphrases": [
            "how can I improve my sales", "actionable sales advice",
            "bikri badhane ke liye kya karun", "sales tips from my store data",
        ],
    },

    # --- FINANCE (15) ---
    {
        "id": "F1", "domain": "finance", "handler": _f1_next_week_revenue,
        "canonical": "What does the finance agent predict for next week revenue?",
        "paraphrases": [
            "finance forecast next week revenue", "expected revenue next week finance",
            "finance agent ka agle hafte ka revenue kya hai", "will my money grow soon",
        ],
    },
    {
        "id": "F2", "domain": "finance", "handler": _f2_growth_or_decline_signs,
        "canonical": "Are there signs of financial growth or decline?",
        "paraphrases": [
            "rolling 4 week growth or decline", "kya business financial growth dikha raha hai",
            "is weekly finance trending up or down", "signs of decline in finance",
        ],
    },
    {
        "id": "F3", "domain": "finance", "handler": _f3_reliability_vs_trend,
        "canonical": "How reliable is next week's financial prediction compared to recent trends?",
        "paraphrases": [
            "finance model accuracy vs recent trend", "can I trust the net profit prediction",
            "finance forecast kitna bharosemand hai", "profit model quality and r2",
        ],
    },
    {
        "id": "F4", "domain": "finance", "handler": _f4_financial_position_next_week,
        "canonical": "What will my financial position be next week if the trend continues?",
        "paraphrases": [
            "next week profit and revenue forecast", "agle hafte ki financial position kya hogi",
            "projected financial status next week", "next week net profit outlook",
        ],
    },
    {
        "id": "F5", "domain": "finance", "handler": _f5_gross_profit_but_net_loss,
        "canonical": "Why do I have gross profit but a net loss?",
        "paraphrases": [
            "why is net profit negative despite gross profit", "gross profit positive net loss reason",
            "gross profit hone ke baad bhi loss kyun hai", "are costs eating my earnings",
        ],
    },
    {
        "id": "F6", "domain": "finance", "handler": _f6_expense_categories_pressure,
        "canonical": "Which expense categories are pressuring profit the most?",
        "paraphrases": [
            "biggest cost drivers hurting profit", "which costs eat up my margin",
            "kaunse kharche munafa sabse zyada kam kar rahe hain", "top expense pressures",
        ],
    },
    {
        "id": "F7", "domain": "finance", "handler": _f7_revenue_growth_improving_margin,
        "canonical": "Is revenue growth improving my profit margin?",
        "paraphrases": [
            "does higher revenue improve net margin", "margin trend vs revenue growth",
            "kya sales badhne se profit margin badh raha hai", "profit margin improvement",
        ],
    },
    {
        "id": "F8", "domain": "finance", "handler": _f8_cost_sensitivity,
        "canonical": "How sensitive is net profit to purchase and freight cost changes?",
        "paraphrases": [
            "what happens if purchase cost increases 5 or 10 percent", "cost sensitivity analysis",
            "agar kharidari aur freight mehnga ho to profit par kya asar hoga", "purchase cost impact on profit",
        ],
    },
    {
        "id": "F9", "domain": "finance", "handler": _f9_cost_structure_sustainable,
        "canonical": "Is my current cost structure sustainable?",
        "paraphrases": [
            "expenses as percentage of revenue", "are my operating costs sustainable",
            "kya mera kharcha revenue ke hisaab se theek hai", "cost to revenue ratio",
        ],
    },
    {
        "id": "F10", "domain": "finance", "handler": _f10_more_orders_more_profit,
        "canonical": "Do more orders lead to more revenue and profit?",
        "paraphrases": [
            "does higher order count increase profit", "orders vs revenue and gross profit",
            "zyada orders se munafa badhta hai kya", "impact of order volume on profit",
        ],
    },
    {
        "id": "F11", "domain": "finance", "handler": _f11_rolling_stability,
        "canonical": "What does the 4-week rolling trend say about business stability?",
        "paraphrases": [
            "4 week rolling stability", "how stable are my weekly earnings",
            "4 hafte ka rolling trend stability ke baare mein kya kehta hai", "weekly revenue volatility",
        ],
    },
    {
        "id": "F12", "domain": "finance", "handler": _f12_recent_vs_prev_three_weeks,
        "canonical": "How do recent weekly results compare to the previous three weeks?",
        "paraphrases": [
            "latest week vs last 3 weeks", "compare this week with previous three weeks",
            "pichle teen hafton ke muqable latest week kaisa raha", "weekly comparison",
        ],
    },
    {
        "id": "F13", "domain": "finance", "handler": _f13_volume_or_cost_control,
        "canonical": "Should I prioritize sales volume or cost control?",
        "paraphrases": [
            "volume growth vs cost cutting", "focus on more sales or lower costs",
            "bechne par dhyan dun ya kharcha kam karne par", "volume or margin priority",
        ],
    },
    {
        "id": "F14", "domain": "finance", "handler": _f14_financial_risks,
        "canonical": "What financial risks do you see from recent performance?",
        "paraphrases": [
            "finance risk flags and alerts", "any financial danger in my numbers",
            "haal ke numbers mein kya financial risk hai", "coordinator finance risks",
        ],
    },
    {
        "id": "F15", "domain": "finance", "handler": _f15_profitability_strategies,
        "canonical": "What strategies can improve next week's profitability?",
        "paraphrases": [
            "how to increase net profit next week", "actionable finance tips for next week",
            "agle hafte ka munafa badhane ke tarike", "profit improvement plan",
        ],
    },

    # --- INVENTORY (15, product-specific) ---
    {
        "id": "I1", "domain": "inventory", "handler": _make_inventory_handler("demand"),
        "canonical": "What is the expected next-month demand for this product?",
        "paraphrases": [
            "predicted next month demand for product", "agle mahine is product ki kitni demand hogi",
            "demand forecast for product", "how much demand is expected for item",
        ],
    },
    {
        "id": "I2", "domain": "inventory", "handler": _make_inventory_handler("units_sell"),
        "canonical": "How many units of this product are likely to sell next month?",
        "paraphrases": [
            "units likely to sell for product", "agle mahine kitne units bikenge",
            "expected units sold next month", "how many pieces will sell",
        ],
    },
    {
        "id": "I3", "domain": "inventory", "handler": _make_inventory_handler("sufficiency"),
        "canonical": "Is current stock sufficient for this product?",
        "paraphrases": [
            "is stock fine for the biggest seller", "do I have enough stock of product",
            "kya is product ka stock kaafi hai", "stock sufficiency check",
        ],
    },
    {
        "id": "I4", "domain": "inventory", "handler": _make_inventory_handler("status"),
        "canonical": "What is the stock status of this product (Low, At risk, or Adequate)?",
        "paraphrases": [
            "inventory status of product", "is product stock low at risk or adequate",
            "is product ka stock status kya hai", "check product stock health",
        ],
    },
    {
        "id": "I5", "domain": "inventory", "handler": _make_inventory_handler("stockout_risk"),
        "canonical": "What is the stock-out risk for this product?",
        "paraphrases": [
            "risk of running out of stock for product", "kya yeh item out of stock ho sakta hai",
            "stockout risk level for item", "will this product run out",
        ],
    },
    {
        "id": "I6", "domain": "inventory", "handler": _make_inventory_handler("below_reorder"),
        "canonical": "Is this product below its reorder level?",
        "paraphrases": [
            "has product dropped below reorder point", "kya stock reorder level se neeche hai",
            "below reorder threshold check", "is product under reorder limit",
        ],
    },
    {
        "id": "I7", "domain": "inventory", "handler": _make_inventory_handler("units_reorder"),
        "canonical": "How many units should I reorder for this product?",
        "paraphrases": [
            "recommended reorder quantity for product", "is product ke kitne units order karun",
            "how much quantity to reorder", "reorder quantity needed",
        ],
    },
    {
        "id": "I8", "domain": "inventory", "handler": _make_inventory_handler("restock_now"),
        "canonical": "Should I restock this product right now?",
        "paraphrases": [
            "do I need to restock product now", "kya abhi is item ko restock karna chahiye",
            "restock now or wait", "should I buy more of this product",
        ],
    },
    {
        "id": "I9", "domain": "inventory", "handler": _make_inventory_handler("target_stock"),
        "canonical": "What is the target stock level for this product?",
        "paraphrases": [
            "ideal target stock for product", "is product ka target stock level kitna hona chahiye",
            "recommended stock level including buffer", "target inventory count",
        ],
    },
    {
        "id": "I10", "domain": "inventory", "handler": _make_inventory_handler("additional_needed"),
        "canonical": "How much additional stock is needed for this product?",
        "paraphrases": [
            "extra stock needed for product", "aur kitna stock mangwana padega",
            "shortfall units for product", "additional inventory required",
        ],
    },
    {
        "id": "I11", "domain": "inventory", "handler": _make_inventory_handler("why_flagged"),
        "canonical": "Why is this product flagged for inventory risk?",
        "paraphrases": [
            "why was product flagged low stock", "is item ko risk mein kyun dikhaya gaya",
            "reason for inventory alert on product", "explain stock risk flag",
        ],
    },
    {
        "id": "I12", "domain": "inventory", "handler": _make_inventory_handler("recommended_action"),
        "canonical": "What is the recommended inventory action for this product?",
        "paraphrases": [
            "what action should I take for product stock", "is product ke stock ke liye kya karun",
            "inventory advice for product", "next step for product stock",
        ],
    },
    {
        "id": "I13", "domain": "inventory", "handler": _make_inventory_handler("lead_time"),
        "canonical": "What is the lead-time demand for this product?",
        "paraphrases": [
            "demand during supplier lead time for product", "supplier aane tak kitne units bikenge",
            "lead time consumption for item", "4 day lead time demand",
        ],
    },
    {
        "id": "I14", "domain": "inventory", "handler": _make_inventory_handler("comparison"),
        "canonical": "Compare current stock vs reorder level vs predicted demand for this product",
        "paraphrases": [
            "stock vs reorder level vs demand for product", "compare stock and demand for item",
            "current stock aur predicted demand compare karo", "product stock breakdown comparison",
        ],
    },
    {
        "id": "I15", "domain": "inventory", "handler": _make_inventory_handler("complete"),
        "canonical": "Give me a complete inventory analysis for this product",
        "paraphrases": [
            "full inventory report for product", "is product ka poora inventory analysis do",
            "complete stock overview for item", "everything about product stock and demand",
        ],
    },
]


# ------------------------------------------------------------
# Build TF-IDF Index & Domain Keyword Sets once at module import
# ------------------------------------------------------------
def _build_index():
    texts: List[str] = []
    meta: List[Tuple[int, str]] = []  # (bank_idx, phrase_text)
    domain_kw: Dict[str, set] = {"sales": set(), "finance": set(), "inventory": set(), "customer": set()}

    for idx, entry in enumerate(QUESTION_BANK):
        all_phrases = [entry["canonical"]] + entry["paraphrases"]
        dom = entry["domain"]
        for p in all_phrases:
            texts.append(p.lower())
            meta.append((idx, p))
            for tok in _clean_tokens(p):
                domain_kw[dom].add(tok)

    # Seed customer domain keywords from customer concepts so Tier 3 / voting knows all 4 domains
    for kw in ["customer", "buyer", "repeat", "churn", "loyal", "grahak", "spend"]:
        domain_kw["customer"].add(stem_token(kw))

    vectorizer = TfidfVectorizer(ngram_range=(1, 2), lowercase=True)
    matrix = vectorizer.fit_transform(texts)
    return vectorizer, matrix, meta, domain_kw


_VECTORIZER, _MATRIX, _META, _DOMAIN_KEYWORDS = _build_index()

FOUR_DOMAIN_EXAMPLES = [
    QUESTION_BANK[0]["canonical"],   # Sales
    QUESTION_BANK[19]["canonical"],  # Finance (gross profit vs net loss)
    QUESTION_BANK[30]["canonical"],  # Inventory
    "Who are my top customers?",     # Customer
]


def _best_per_question(user_vec) -> List[Tuple[int, float]]:
    sims = cosine_similarity(user_vec, _MATRIX)[0]
    best_by_q: Dict[int, float] = {}
    for row_i, score in enumerate(sims):
        q_idx = _META[row_i][0]
        if q_idx not in best_by_q or score > best_by_q[q_idx]:
            best_by_q[q_idx] = float(score)
    return sorted(best_by_q.items(), key=lambda x: x[1], reverse=True)


def _domain_keyword_vote(message: str) -> Optional[str]:
    toks = _clean_tokens(message)
    counts = {
        dom: sum(1 for t in toks if t in kws)
        for dom, kws in _DOMAIN_KEYWORDS.items()
    }
    best_dom, best_cnt = max(counts.items(), key=lambda x: x[1])
    if best_cnt >= 2:
        return best_dom
    return None


def match_question_bank(
    message: str,
    ctx: Dict[str, Any],
    history: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Three-tier TF-IDF matcher:
      - Tier 1 (>= 0.55 and clearly ahead): run handler directly.
      - Tier 2 (0.30..0.55 or close runner-up): domain vote + "I understood your question as..." + 2 related questions.
      - Tier 3 (< 0.30): return matched=False so /agents/chat tries select_intent() first.
    """
    # Direct deterministic match for two-month revenue comparison queries
    raw_lower = (message or "").lower()
    tokens = re.findall(r"[a-z]+", raw_lower)
    month_hits = []
    for tok in tokens:
        if tok in MONTH_LOOKUP and MONTH_LOOKUP[tok] not in month_hits:
            month_hits.append(MONTH_LOOKUP[tok])
    if len(month_hits) >= 2 and any(k in raw_lower for k in ("compare", "vs", "versus", "better", "between")):
        s3_entry = next(e for e in QUESTION_BANK if e["id"] == "S3")
        result = s3_entry["handler"](message, ctx, history)
        result["debug"] = {
            "path": "question_bank",
            "tier": 1,
            "similarity": 1.0,
            "matched_id": "S3",
            "matched_canonical": s3_entry["canonical"],
        }
        return {"matched": True, "response": result}

    user_vec = _VECTORIZER.transform([(message or "").lower().strip()])
    ranked = _best_per_question(user_vec)
    best_idx, best_sim = ranked[0]
    second_idx, second_sim = ranked[1]
    best_entry = QUESTION_BANK[best_idx]

    # Tier 1: high confidence & clearly ahead
    if best_sim >= TIER1_THRESHOLD and (best_sim - second_sim) >= TIER1_MARGIN:
        result = best_entry["handler"](message, ctx, history)
        result["debug"] = {
            "path": "question_bank",
            "tier": 1,
            "similarity": round(best_sim, 4),
            "matched_id": best_entry["id"],
            "matched_canonical": best_entry["canonical"],
        }
        return {"matched": True, "response": result}

    # Tier 2: medium confidence (0.30..0.55) or close runner-up >= 0.55
    if best_sim >= TIER2_THRESHOLD:
        chosen_idx = best_idx
        voted_domain = _domain_keyword_vote(message)
        if voted_domain and voted_domain != best_entry["domain"] and voted_domain != "customer":
            for cand_idx, _ in ranked:
                if QUESTION_BANK[cand_idx]["domain"] == voted_domain:
                    chosen_idx = cand_idx
                    break

        chosen_entry = QUESTION_BANK[chosen_idx]
        related = [
            QUESTION_BANK[i]["canonical"]
            for i, _ in ranked
            if i != chosen_idx
        ][:2]

        result = chosen_entry["handler"](message, ctx, history)
        orig_reply = result.get("reply", "")
        prefix = f"I understood your question as: {chosen_entry['canonical']}.\n\n"
        suffix = "\n\nRelated questions you can ask:\n" + "\n".join(f"• {q}" for q in related)
        result["reply"] = f"{prefix}{orig_reply}{suffix}"
        result["suggestions"] = related
        result["debug"] = {
            "path": "question_bank",
            "tier": 2,
            "similarity": round(best_sim, 4),
            "matched_id": chosen_entry["id"],
            "matched_canonical": chosen_entry["canonical"],
            "domain_vote": voted_domain,
        }
        return {"matched": True, "response": result}

    # Tier 3: < 0.30 -> let caller try select_intent() first
    return {
        "matched": False,
        "best_sim": round(best_sim, 4),
        "best_id": best_entry["id"],
        "tier": 3,
    }


def build_tier3_fallback() -> dict:
    examples_text = "\n".join(f"• {q}" for q in FOUR_DOMAIN_EXAMPLES)
    return {
        "reply": f"I'm not sure I understood that. Here are things I can answer:\n\n{examples_text}",
        "agent": "assistant",
        "suggestions": FOUR_DOMAIN_EXAMPLES,
        "data": {"suggestions": FOUR_DOMAIN_EXAMPLES},
        "debug": {"path": "fallback", "tier": 3, "similarity": 0.0},
    }
