"""
Descriptive statistics & plain-language reply helpers for the Mirai Admin chatbot.
Reads live data from business_ai.db using SQLAlchemy / pandas.
"""
import calendar
import re
from datetime import datetime
from typing import Any, Dict, List, Optional
import pandas as pd
from sqlalchemy import text
from database import engine


def _prefix_alias(expr: str, alias: str, cols: List[str]) -> str:
    """Prefix bare column names with `alias.` without double-prefixing existing aliases."""
    out = expr
    for col in cols:
        out = re.sub(rf"(?<![\w.]){re.escape(col)}\b", f"{alias}.{col}", out)
    return out


def _query_df(sql_str: str, params: Optional[dict] = None) -> pd.DataFrame:
    with engine.connect() as conn:
        return pd.read_sql(text(sql_str), conn, params=params or {})


def fmt_rs(val: Any) -> str:
    """Format a number in Indian rupee grouping (e.g. ₹19,42,228)."""
    try:
        num = int(round(float(val or 0)))
    except Exception:
        num = 0
    neg = num < 0
    s = str(abs(num))
    if len(s) <= 3:
        grouped = s
    else:
        last3 = s[-3:]
        rest = s[:-3]
        parts = []
        while len(rest) > 2:
            parts.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            parts.append(rest)
        grouped = ",".join(reversed(parts)) + "," + last3
    return f"-₹{grouped}" if neg else f"₹{grouped}"


def fmt_date_short(date_str: str) -> str:
    """Format YYYY-MM-DD as '11 Nov'."""
    try:
        dt = datetime.strptime(str(date_str)[:10], "%Y-%m-%d")
        return f"{dt.day} {dt.strftime('%b')}"
    except Exception:
        return str(date_str)


def fmt_month_long(ym_str: str) -> str:
    """Format YYYY-MM as 'November 2026'."""
    try:
        parts = str(ym_str).strip().split("-")
        year = int(parts[0])
        month = int(parts[1])
        return f"{calendar.month_name[month]} {year}"
    except Exception:
        return str(ym_str)


def format_owner_reply(headline: str, bullets: List[str], suggestion: str) -> str:
    """Consistent 3-part shop-owner format: headline, 2-3 bullets, 1 suggestion."""
    clean_bullets = [f"• {b.strip()}" for b in bullets if b and b.strip()][:3]
    parts = [headline.strip()]
    if clean_bullets:
        parts.append("\n" + "\n".join(clean_bullets))
    if suggestion and suggestion.strip():
        parts.append(f"\nWhat you can do: {suggestion.strip()}")
    return "\n".join(parts)


def get_live_weekly_average(clean_tx_filter: str) -> float:
    """Compute average weekly revenue from live transactions."""
    df = _query_df(
        f"""
        SELECT strftime('%Y-%W', order_date) AS yw, SUM(total_price) AS rev
        FROM transactions
        WHERE {clean_tx_filter} AND order_date IS NOT NULL
        GROUP BY yw
        """
    )
    if df.empty:
        return 0.0
    return float(df["rev"].mean() or 0.0)


def compute_sales_stats(
    clean_tx_filter: str,
    clean_prod_filter: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> Dict[str, Any]:
    """Compute sales total, average/day, best/worst day, top 3 products by units sold, and trend."""
    where = clean_tx_filter
    params: Dict[str, Any] = {}
    if start_date and end_date:
        where += " AND date(order_date) BETWEEN :start_d AND :end_d"
        params["start_d"] = start_date
        params["end_d"] = end_date

    daily_df = _query_df(
        f"""
        SELECT date(order_date) AS day,
               SUM(total_price) AS rev,
               COUNT(DISTINCT order_id) AS orders
        FROM transactions
        WHERE {where} AND order_date IS NOT NULL
        GROUP BY date(order_date)
        ORDER BY day ASC
        """,
        params,
    )

    if daily_df.empty:
        return {
            "total": 0.0,
            "orders": 0,
            "avg_per_day": 0.0,
            "best_day": None,
            "worst_day": None,
            "top_3_products": [],
            "trend": "flat",
            "trend_pct": 0.0,
            "days": 0,
        }

    total = float(daily_df["rev"].sum())
    orders = int(daily_df["orders"].sum())
    days = len(daily_df)
    avg_per_day = total / days if days > 0 else 0.0

    best_row = daily_df.loc[daily_df["rev"].idxmax()]
    worst_row = daily_df.loc[daily_df["rev"].idxmin()]
    best_day_str = str(best_row["day"])

    # Check if top day has a single order > 3x the next-largest order that day
    day_orders_df = _query_df(
        f"""
        SELECT order_id, SUM(total_price) AS order_total
        FROM transactions
        WHERE {clean_tx_filter} AND date(order_date) = :best_d
        GROUP BY order_id
        ORDER BY order_total DESC
        LIMIT 2
        """,
        {"best_d": best_day_str},
    )
    is_one_time_spike = False
    if len(day_orders_df) >= 2:
        largest = float(day_orders_df.iloc[0]["order_total"] or 0)
        second = float(day_orders_df.iloc[1]["order_total"] or 0)
        if second > 0 and largest > 3.0 * second:
            is_one_time_spike = True
    elif len(day_orders_df) == 1 and avg_per_day > 0:
        largest = float(day_orders_df.iloc[0]["order_total"] or 0)
        if largest > 3.0 * avg_per_day:
            is_one_time_spike = True

    # Top 3 products ranked by units sold (never call a product best seller if < 5 units sold)
    t_filter = f"({clean_tx_filter})"
    if start_date and end_date:
        t_filter += " AND date(order_date) BETWEEN :start_d AND :end_d"

    t_filter_aliased = _prefix_alias(
        t_filter, "t", ["order_id", "total_price", "order_date", "product_id"]
    )
    p_filter_aliased = _prefix_alias(
        clean_prod_filter, "p", ["product_id", "product_name"]
    )

    top_df = _query_df(
        f"""
        SELECT COALESCE(p.product_name, t.product_id) AS name,
               SUM(t.product_count) AS qty,
               SUM(t.total_price) AS revenue
        FROM transactions t
        LEFT JOIN product_inventory p ON t.product_id = p.product_id
        WHERE {t_filter_aliased} AND {p_filter_aliased}
        GROUP BY t.product_id
        HAVING SUM(t.product_count) >= 5
        ORDER BY qty DESC, revenue DESC
        LIMIT 3
        """,
        params,
    )
    top_3 = [
        {"name": str(r["name"]), "qty": int(r["qty"] or 0), "revenue": float(r["revenue"] or 0)}
        for _, r in top_df.iterrows()
    ]

    # Trend: compare latest month vs previous month (or second half vs first half of period)
    trend = "flat"
    trend_pct = 0.0
    if start_date and end_date and days >= 2:
        mid = days // 2
        first_half = float(daily_df.iloc[:mid]["rev"].sum())
        second_half = float(daily_df.iloc[mid:]["rev"].sum())
        if first_half > 0:
            trend_pct = ((second_half - first_half) / first_half) * 100.0
    else:
        m_df = _query_df(
            f"""
            SELECT strftime('%Y-%m', order_date) AS ym, SUM(total_price) AS rev
            FROM transactions
            WHERE {clean_tx_filter} AND order_date IS NOT NULL
            GROUP BY ym
            ORDER BY ym DESC
            LIMIT 2
            """
        )
        if len(m_df) >= 2:
            cur_rev = float(m_df.iloc[0]["rev"] or 0)
            prev_rev = float(m_df.iloc[1]["rev"] or 0)
            if prev_rev > 0:
                trend_pct = ((cur_rev - prev_rev) / prev_rev) * 100.0

    if trend_pct > 3.0:
        trend = "up"
    elif trend_pct < -3.0:
        trend = "down"

    return {
        "total": round(total, 2),
        "orders": orders,
        "avg_per_day": round(avg_per_day, 2),
        "best_day": {
            "date": fmt_date_short(best_day_str),
            "revenue": float(best_row["rev"]),
            "is_one_time_spike": is_one_time_spike,
        },
        "worst_day": {
            "date": fmt_date_short(str(worst_row["day"])),
            "revenue": float(worst_row["rev"]),
        },
        "top_3_products": top_3,
        "trend": trend,
        "trend_pct": round(trend_pct, 1),
        "days": days,
    }


def compute_inventory_stats(clean_tx_filter: str, clean_prod_filter: str) -> Dict[str, Any]:
    """Compute low-stock items, fastest-selling items, and slow-moving items."""
    inv_df = _query_df(
        f"""
        SELECT product_id,
               product_name,
               COALESCE(current_stock, 0) AS current_stock,
               COALESCE(reorder_level, 10) AS reorder_level
        FROM product_inventory
        WHERE {clean_prod_filter}
        """
    )

    t_filter_aliased = _prefix_alias(
        clean_tx_filter, "t", ["order_id", "total_price", "order_date", "product_id"]
    )
    p_filter_aliased = _prefix_alias(
        clean_prod_filter, "p", ["product_id", "product_name"]
    )

    sales_df = _query_df(
        f"""
        SELECT p.product_id,
               p.product_name,
               COALESCE(SUM(t.product_count), 0) AS units_sold
        FROM product_inventory p
        LEFT JOIN transactions t
          ON p.product_id = t.product_id AND ({t_filter_aliased})
        WHERE {p_filter_aliased}
        GROUP BY p.product_id, p.product_name
        ORDER BY units_sold DESC
        """
    )

    fastest = [
        {"product_id": str(r["product_id"]), "product_name": str(r["product_name"]), "units_sold": int(r["units_sold"])}
        for _, r in sales_df.head(3).iterrows()
        if int(r["units_sold"]) > 0
    ]
    slow_df = sales_df.sort_values("units_sold", ascending=True).head(3)
    slow_moving = [
        {"product_id": str(r["product_id"]), "product_name": str(r["product_name"]), "units_sold": int(r["units_sold"])}
        for _, r in slow_df.iterrows()
    ]
    slow_ids = {i["product_id"] for i in slow_moving}

    low_df = inv_df[inv_df["current_stock"] <= inv_df["reorder_level"]].sort_values("current_stock")
    low_items = [
        {
            "product_id": str(r["product_id"]),
            "product_name": str(r["product_name"]),
            "current_stock": int(r["current_stock"]),
            "reorder_level": int(r["reorder_level"]),
            "is_slow_moving": str(r["product_id"]) in slow_ids,
        }
        for _, r in low_df.iterrows()
    ]

    # Never recommend stocking up items that appear in the slow-moving list
    restock_candidates = [i for i in low_items if not i["is_slow_moving"]]

    return {
        "total_products": len(inv_df),
        "low_count": len(low_items),
        "low_stock_items": low_items,
        "restock_candidates": restock_candidates,
        "fastest_selling": fastest,
        "slow_moving": slow_moving,
    }


def compute_customer_stats(clean_tx_filter: str) -> Dict[str, Any]:
    """Compute total customers, repeat vs new, and top customers by spend."""
    df = _query_df(
        f"""
        SELECT COALESCE(NULLIF(TRIM(customer_phone), ''), customer_id) AS cust_key,
               MAX(COALESCE(NULLIF(TRIM(customer_name), ''), 'Customer')) AS cust_name,
               COUNT(DISTINCT order_id) AS order_count,
               SUM(total_price) AS total_spend
        FROM transactions
        WHERE {clean_tx_filter}
        GROUP BY cust_key
        ORDER BY total_spend DESC
        """
    )

    if df.empty:
        return {
            "total_customers": 0,
            "repeat_customers": 0,
            "new_customers": 0,
            "top_customers": [],
        }

    total_customers = len(df)
    repeat_customers = int((df["order_count"] >= 2).sum())
    new_customers = int((df["order_count"] == 1).sum())

    named_df = df[df["cust_name"].str.lower() != "walk-in customer"]
    top_source = named_df if not named_df.empty else df
    top_customers = [
        {
            "name": str(r["cust_name"]),
            "orders": int(r["order_count"]),
            "spend": float(r["total_spend"] or 0),
        }
        for _, r in top_source.head(3).iterrows()
    ]

    return {
        "total_customers": total_customers,
        "repeat_customers": repeat_customers,
        "new_customers": new_customers,
        "top_customers": top_customers,
    }


def compute_expenses_stats() -> Dict[str, Any]:
    """Compute recurring + logged expenses by category, biggest category, and this month vs last month."""
    fin_df = _query_df(
        """
        SELECT order_year, order_month,
               COALESCE(marketing_cost, 0) AS marketing,
               COALESCE(salary_cost, 0) AS salary,
               COALESCE(rent_cost, 0) AS rent
        FROM finance
        ORDER BY order_year DESC, order_month DESC
        LIMIT 2
        """
    )

    exp_df = _query_df(
        """
        SELECT strftime('%Y-%m', expense_date) AS ym,
               category,
               SUM(amount) AS total
        FROM expenses
        GROUP BY ym, category
        """
    )

    def _month_logged(ym: str) -> Dict[str, float]:
        if exp_df.empty:
            return {"Electricity": 0.0, "Maintenance": 0.0}
        sub = exp_df[exp_df["ym"] == ym]
        elec = float(sub[sub["category"] == "Electricity"]["total"].sum()) if not sub.empty else 0.0
        maint = float(sub[sub["category"] == "Maintenance"]["total"].sum()) if not sub.empty else 0.0
        return {"Electricity": elec, "Maintenance": maint}

    if fin_df.empty:
        return {
            "month_label": "Latest month",
            "prev_month_label": "Previous month",
            "this_month_total": 0.0,
            "last_month_total": 0.0,
            "by_category": {},
            "biggest_category": None,
        }

    cur = fin_df.iloc[0]
    cur_ym = f"{int(cur['order_year']):04d}-{int(cur['order_month']):02d}"
    cur_logged = _month_logged(cur_ym)

    by_category = {
        "Salary": float(cur["salary"]),
        "Rent": float(cur["rent"]),
        "Marketing": float(cur["marketing"]),
        "Electricity": cur_logged["Electricity"],
        "Maintenance": cur_logged["Maintenance"],
    }
    this_month_total = sum(by_category.values())
    biggest_cat = max(by_category.items(), key=lambda kv: kv[1])

    last_month_total = 0.0
    prev_label = "Previous month"
    prev_by_category: Dict[str, float] = {}
    if len(fin_df) >= 2:
        prev = fin_df.iloc[1]
        prev_ym = f"{int(prev['order_year']):04d}-{int(prev['order_month']):02d}"
        prev_label = fmt_month_long(prev_ym)
        prev_logged = _month_logged(prev_ym)
        prev_by_category = {
            "Salary": float(prev["salary"]),
            "Rent": float(prev["rent"]),
            "Marketing": float(prev["marketing"]),
            "Electricity": prev_logged["Electricity"],
            "Maintenance": prev_logged["Maintenance"],
        }
        last_month_total = sum(prev_by_category.values())

    return {
        "month_ym": cur_ym,
        "month_label": fmt_month_long(cur_ym),
        "prev_month_label": prev_label,
        "this_month_total": round(this_month_total, 2),
        "last_month_total": round(last_month_total, 2),
        "by_category": {k: round(v, 2) for k, v in by_category.items()},
        "prev_by_category": {k: round(v, 2) for k, v in prev_by_category.items()},
        "biggest_category": {"category": biggest_cat[0], "total": round(biggest_cat[1], 2)},
    }


def compute_today_sales(clean_tx_filter: str) -> Dict[str, Any]:
    """Compute today's sales total and order count."""
    today_iso = datetime.now().strftime("%Y-%m-%d")
    df = _query_df(
        f"""
        SELECT COALESCE(SUM(total_price), 0) AS total,
               COUNT(DISTINCT order_id) AS orders
        FROM transactions
        WHERE {clean_tx_filter} AND date(order_date) = :today_d
        """,
        {"today_d": today_iso},
    )
    total = float(df.iloc[0]["total"] or 0) if not df.empty else 0.0
    orders = int(df.iloc[0]["orders"] or 0) if not df.empty else 0
    return {
        "date_iso": today_iso,
        "date_label": fmt_date_short(today_iso),
        "total": round(total, 2),
        "orders": orders,
    }


def compute_month_sales(clean_tx_filter: str, ym_str: str) -> Dict[str, Any]:
    """Compute total sales and orders for a specific YYYY-MM month."""
    df = _query_df(
        f"""
        SELECT COALESCE(SUM(total_price), 0) AS total,
               COUNT(DISTINCT order_id) AS orders
        FROM transactions
        WHERE {clean_tx_filter} AND strftime('%Y-%m', order_date) = :ym
        """,
        {"ym": ym_str},
    )
    total = float(df.iloc[0]["total"] or 0) if not df.empty else 0.0
    orders = int(df.iloc[0]["orders"] or 0) if not df.empty else 0
    return {
        "month_ym": ym_str,
        "month_label": fmt_month_long(ym_str),
        "total": round(total, 2),
        "orders": orders,
    }
