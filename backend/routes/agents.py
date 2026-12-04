"""
Agents router: connects the AI Agents (customer / sales / inventory / finance)
and the Decision Coordinator to the FastAPI backend and the Admin chatbot.

Endpoints:
  GET  /agents/insights  -> runs all 4 agents + coordinator, returns full JSON
  POST /agents/chat      -> {"message": "...", "history": [...]} -> {"reply": "...", "agent": "...", "data": {...}}
"""
import calendar
import importlib
import json
import logging
import re
import sys
import warnings
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import pandas as pd
from fastapi import APIRouter, Response, HTTPException, Query, Header
from pydantic import BaseModel
from sqlalchemy import text

from database import engine
from routes.revenue_report import generate_revenue_report_pdf
from routes.intent_selector import (
    select_intent,
    read_unmatched_queries,
    DEFAULT_FALLBACK_CHIPS,
)
from routes.question_bank import match_question_bank, build_tier3_fallback
from routes.keyword_bank import match_keyword_bank
from routes.descriptive_stats import (
    compute_sales_stats,
    compute_inventory_stats,
    compute_customer_stats,
    compute_expenses_stats,
    compute_today_sales,
    compute_month_sales,
    get_live_weekly_average,
    fmt_rs,
    format_owner_reply,
)

warnings.filterwarnings("ignore")

logger = logging.getLogger("agents")
if not logger.handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

# backend/routes/agents.py -> parents[2] is EDI_Project
AGENTS_DIR = Path(__file__).resolve().parents[2] / "AI Agents"
if str(AGENTS_DIR) not in sys.path:
    sys.path.append(str(AGENTS_DIR))

router = APIRouter(prefix="/agents", tags=["AI Agents"])


class ChatRequest(BaseModel):
    message: str
    history: Optional[List[Dict[str, Any]]] = None


# ------------------------------------------------------------
# PART 2: SHARED TEST DATA EXCLUSION HELPER
# ------------------------------------------------------------
def get_clean_tx_filter(table_alias: str = "") -> str:
    """Shared SQL WHERE clause excluding test rows:
    customer_name = 'Test Multi' and order_id IN ('ORD001', 'ORD002')."""
    prefix = f"{table_alias}." if table_alias else ""
    return f"({prefix}customer_name != 'Test Multi' AND {prefix}order_id NOT IN ('ORD001', 'ORD002'))"


def get_clean_product_filter(table_alias: str = "") -> str:
    """Filter out test items from product_inventory."""
    prefix = f"{table_alias}." if table_alias else ""
    return f"({prefix}product_id NOT LIKE 'TEST%' AND {prefix}product_name NOT LIKE '%Test%')"


def _sql(query: str, params: Optional[dict] = None) -> pd.DataFrame:
    return pd.read_sql_query(text(query), engine, params=params)


def _num(x) -> str:
    return f"{x:,.0f}" if isinstance(x, (int, float)) else "0"


def _clean(obj):
    """Make agent output JSON-safe (numpy types etc.)."""
    return json.loads(
        json.dumps(obj, default=lambda o: o.item() if hasattr(o, "item") else str(o))
    )


def _safe(builder):
    """A failing input builder must not kill the other agents."""
    try:
        return builder()
    except Exception:
        return {}


def _get_staleness_note() -> str:
    """Return staleness note if latest transaction is older than 30 days."""
    try:
        tx_filter = get_clean_tx_filter()
        res = _sql(f"SELECT MAX(order_date) AS max_d FROM transactions WHERE {tx_filter}")
        max_d_str = str(res["max_d"].iloc[0])[:10]
        if max_d_str and max_d_str != "None":
            max_dt = datetime.strptime(max_d_str, "%Y-%m-%d")
            if (datetime.now() - max_dt).days > 30:
                return f"\n\nNote: latest data is from {max_d_str}."
    except Exception:
        pass
    return ""


def get_db_coverage_info():
    """Derive date coverage and available months dynamically from transactions."""
    tx_filter = get_clean_tx_filter()
    res = _sql(
        f"""
        SELECT MIN(order_date) AS min_d, MAX(order_date) AS max_d,
               COUNT(DISTINCT order_id) AS total_orders,
               SUM(total_price) AS total_rev
        FROM transactions WHERE {tx_filter}
        """
    )
    min_d = str(res["min_d"].iloc[0])[:10] if pd.notna(res["min_d"].iloc[0]) else "2026-08-01"
    max_d = str(res["max_d"].iloc[0])[:10] if pd.notna(res["max_d"].iloc[0]) else "2026-10-31"

    m_df = _sql(
        f"""
        SELECT order_month, order_year, SUM(total_price) AS rev, COUNT(DISTINCT order_id) AS orders, MAX(order_date) as max_date
        FROM transactions WHERE {tx_filter} AND order_month IS NOT NULL
        GROUP BY order_year, order_month
        ORDER BY max_date ASC
        """
    )
    months = []
    for _, row in m_df.iterrows():
        months.append({
            "name": row["order_month"],
            "year": int(row["order_year"]),
            "rev": float(row["rev"]),
            "orders": int(row["orders"]),
            "label": f"{row['order_month']} {int(row['order_year'])}"
        })

    latest_month = months[-1] if months else {"name": "October", "year": 2026, "rev": 528440.35, "orders": 641, "label": "October 2026"}
    earliest_month = months[0] if months else {"name": "August", "year": 2026, "rev": 458149.10, "orders": 625, "label": "August 2026"}

    return {
        "min_date": min_d,
        "max_date": max_d,
        "total_orders": int(res["total_orders"].iloc[0]) if pd.notna(res["total_orders"].iloc[0]) else 0,
        "total_rev": float(res["total_rev"].iloc[0]) if pd.notna(res["total_rev"].iloc[0]) else 0.0,
        "months": months,
        "available_str": ", ".join(m["label"] for m in months),
        "coverage_label": f"{earliest_month['name']} to {latest_month['label']}",
        "latest_month": latest_month,
    }


def get_available_months_str() -> str:
    """Returns comma-separated string of available months in transactions table."""
    return get_db_coverage_info()["available_str"]


# ------------------------------------------------------------
# Input builders
# ------------------------------------------------------------
def build_customer_input():
    tx_filter = get_clean_tx_filter()
    df = _sql(
        f"SELECT customer_id, customer_state, customer_city, order_id, "
        f"order_date, total_price, review_score "
        f"FROM transactions WHERE customer_id IS NOT NULL AND {tx_filter}"
    )
    df["order_date"] = pd.to_datetime(df["order_date"], errors="coerce")
    df = df.dropna(subset=["order_date"])
    as_of = df["order_date"].max()

    date_range = f"{df['order_date'].min().strftime('%Y-%m-%d')} to {df['order_date'].max().strftime('%Y-%m-%d')}"
    logger.info("[Customer Agent] Data source: backend/business_ai.db (table: transactions, filtered) | Rows: %d | Date range: %s", len(df), date_range)

    top_id = df.groupby("customer_id")["total_price"].sum().idxmax()
    c = df[df["customer_id"] == top_id]

    orders = int(c["order_id"].nunique())
    spend = float(c["total_price"].sum())
    span = max((c["order_date"].max() - c["order_date"].min()).days, 1)
    review = c["review_score"].mean()

    return {
        "customer_state": str(c["customer_state"].iloc[0]),
        "customer_city": str(c["customer_city"].iloc[0]),
        "total_orders": orders,
        "total_spend": round(spend, 2),
        "avg_order_value": round(spend / max(orders, 1), 2),
        "avg_review_score": float(review) if pd.notna(review) else 4.0,
        "recency_days": int((as_of - c["order_date"].max()).days),
        "purchase_frequency": round(orders / span, 4),
        "avg_days_between_orders": round(span / (orders - 1), 2) if orders > 1 else 0,
        "_source": "backend/business_ai.db (transactions)",
        "_date_range": date_range,
    }


def build_inventory_input():
    prod_filter = get_clean_product_filter()
    p = _sql(
        f"SELECT product_id, category, current_stock, warehouse_location "
        f"FROM product_inventory WHERE {prod_filter} ORDER BY current_stock ASC LIMIT 1"
    ).iloc[0]

    tx_filter = get_clean_tx_filter()
    as_of = pd.to_datetime(_sql(f"SELECT MAX(order_date) AS d FROM transactions WHERE {tx_filter}")["d"].iloc[0])
    t = _sql(
        f"SELECT order_date, product_count FROM transactions WHERE product_id = :pid AND {tx_filter}",
        {"pid": p["product_id"]},
    )
    t["order_date"] = pd.to_datetime(t["order_date"], errors="coerce")
    recent = t[(t["order_date"].dt.year == as_of.year) & (t["order_date"].dt.month == as_of.month)]

    logger.info("[Inventory Agent Input] Data source: backend/business_ai.db (product_inventory, transactions) | Product: %s | As of: %s", p["product_id"], as_of.strftime("%Y-%m-%d"))

    return {
        "order_year": int(as_of.year),
        "order_month": int(as_of.month),
        "monthly_sales": int(recent["product_count"].sum()),
        "current_stock": int(p["current_stock"]),
        "reorder_level": 5,
        "lead_time_days": 4,
        "category": str(p["category"]),
        "warehouse_location": str(p["warehouse_location"] or "Unknown"),
        "_source": "backend/business_ai.db (product_inventory, transactions)",
    }


def build_finance_input():
    table_name = "weekly_finance"
    try:
        df = _sql("SELECT * FROM weekly_finance ORDER BY year ASC, week ASC")
    except Exception:
        fin_dir = AGENTS_DIR / "finance"
        df = pd.read_csv(fin_dir / "finance_ml_df.csv").sort_values(["year", "week"]).reset_index(drop=True)
        table_name = "finance_ml_df.csv"

    start_date = f"{int(df.iloc[0]['year'])}-W{int(df.iloc[0]['week']):02d}"
    end_date = f"{int(df.iloc[-1]['year'])}-W{int(df.iloc[-1]['week']):02d}"
    time_unit = "weekly"

    logger.info("[Finance Agent] Data source: backend/business_ai.db (table: %s) | Rows: %d | Time unit: %s | Date range: %s to %s", table_name, len(df), time_unit, start_date, end_date)

    fin_dir = AGENTS_DIR / "finance"
    features = joblib.load(fin_dir / "models" / "finance" / "finance_features.pkl")
    data = {k: float(df.iloc[-1][k]) for k in features}
    data["_table"] = table_name
    data["_time_unit"] = time_unit
    data["_date_range"] = f"{start_date} to {end_date}"
    data["_rows"] = len(df)
    return data


# ------------------------------------------------------------
# Running Agents
# ------------------------------------------------------------
AGENT_SPECS = {
    "customer": ("customer.customer_agent", "customer_agent"),
    "sales": ("sales.sales_agent", "sales_agent"),
    "inventory": ("inventory.inventory_agent", "inventory_agent"),
    "finance": ("finance.finance_agent", "finance_agent"),
}


def run_agent(name, message=""):
    module, func = AGENT_SPECS[name]
    fn = getattr(importlib.import_module(module), func)
    if name == "customer":
        return fn(build_customer_input())
    if name == "inventory":
        return fn(build_inventory_input())
    if name == "finance":
        return fn(build_finance_input())
    return fn(message)


# ------------------------------------------------------------
# PART 1: PERIOD PARSER
# ------------------------------------------------------------
MONTH_NAME_MAP = {
    "january": 1, "jan": 1,
    "february": 2, "feb": 2,
    "march": 3, "mar": 3,
    "april": 4, "apr": 4,
    "may": 5,
    "june": 6, "jun": 6,
    "july": 7, "jul": 7,
    "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}


def parse_query_period(query: str) -> Optional[dict]:
    """Parse explicit and relative periods:
    'May', 'month of May', 'August 2026', 'last month', 'this month', 'current month', 'last 3 months', 'last week', 'this year'.
    If no year is given, use the most recent year with data for that month, otherwise the current year.
    """
    q = query.lower()
    now = datetime.now()

    # Relative period: last 3 months / past 3 months
    if any(k in q for k in ["last 3 months", "past 3 months", "last three months", "past three months", "3 months"]):
        cov = get_db_coverage_info()
        return {
            "type": "coverage",
            "label": f"{cov['coverage_label']} (Last 3 Months)",
            "start_date": cov["min_date"],
            "end_date": cov["max_date"],
        
            "is_3_months": True,
        }

    # Relative period: last month
    if any(k in q for k in ["last month", "previous month", "past month"]):
        first_curr = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        last_prev = first_curr - timedelta(days=1)
        first_prev = last_prev.replace(day=1)
        return {
            "type": "month",
            "month": first_prev.month,
            "year": first_prev.year,
            "label": first_prev.strftime("%B %Y"),
            "month_name": first_prev.strftime("%B"),
            "start_date": first_prev.strftime("%Y-%m-%d"),
            "end_date": last_prev.strftime("%Y-%m-%d"),
        }

    # Relative period: current / this month
    if any(k in q for k in ["this month", "current month"]):
        first_curr = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        last_day = calendar.monthrange(now.year, now.month)[1]
        end_curr = now.replace(day=last_day)
        return {
            "type": "month",
            "month": now.month,
            "year": now.year,
            "label": now.strftime("%B %Y"),
            "month_name": now.strftime("%B"),
            "start_date": first_curr.strftime("%Y-%m-%d"),
            "end_date": end_curr.strftime("%Y-%m-%d"),
            "is_current_month": True,
        }

    # Relative period: last week
    if "last week" in q or "past week" in q:
        start_w = (now - timedelta(days=7)).strftime("%Y-%m-%d")
        end_w = now.strftime("%Y-%m-%d")
        return {
            "type": "week",
            "label": "Last Week",
            "start_date": start_w,
            "end_date": end_w,
        }

    # Relative period: this year
    if "this year" in q or "current year" in q:
        return {
            "type": "year",
            "year": now.year,
            "label": str(now.year),
            "start_date": f"{now.year}-01-01",
            "end_date": f"{now.year}-12-31",
        }

    # Explicit month matching
    found_month_num = None
    for name, num in sorted(MONTH_NAME_MAP.items(), key=lambda x: -len(x[0])):
        if re.search(r"\b" + re.escape(name) + r"\b", q):
            found_month_num = num
            break

    if found_month_num:
        # Check explicit year
        ym = re.search(r"\b(20\d\d)\b", q)
        if ym:
            year = int(ym.group(1))
        else:
            # Query transactions for most recent year having this month
            tx_filter = get_clean_tx_filter()
            try:
                m_df = _sql(
                    f"SELECT DISTINCT order_year FROM transactions WHERE {tx_filter} AND (order_month = :m OR strftime('%m', order_date) = :mn)",
                    {"m": calendar.month_name[found_month_num], "mn": f"{found_month_num:02d}"},
                )
                if not m_df.empty:
                    year = int(m_df["order_year"].max())
                else:
                    year = now.year
            except Exception:
                year = now.year

        m_name = calendar.month_name[found_month_num]
        last_day = calendar.monthrange(year, found_month_num)[1]
        return {
            "type": "month",
            "month": found_month_num,
            "year": year,
            "label": f"{m_name} {year}",
            "month_name": m_name,
            "start_date": f"{year}-{found_month_num:02d}-01",
            "end_date": f"{year}-{found_month_num:02d}-{last_day:02d}",
        }

    return None


# ------------------------------------------------------------
# PART 3: GREETING & SMALLTALK REGEX
# ------------------------------------------------------------
GREETING_PATTERN = re.compile(
    r"^(?:"
    r"h+i+[ey]*|"
    r"h+e+y+|"
    r"h+e+l+o+|"
    r"y+o+|"
    r"g+o+d+\s*(?:morning|afternoon|evening|day)|"
    r"how\s*are\s*you|"
    r"thanks?|thank\s*you|"
    r"b+y+e+|goodbye|"
    r"what'?s\s*up|sup|"
    r"namaste|greetings"
    r")[\s\W]*$",
    re.IGNORECASE,
)


def handle_greeting() -> dict:
    reply = (
        "Hello! I'm Mirai, your predictive business intelligence assistant. I analyze "
        "live sales records, inventory stock levels, and forecasting models.\n\n"
        "Here are some questions you can ask:\n"
        "• 'What will my revenue be next week?' (Sales Forecast)\n"
        "• 'Give me a business overview' (Executive Health Summary & Risks)\n"
        "• 'Which item sold most in October?' (Top Products)\n"
        "• 'Which item needs restocking?' (Inventory Restock Scan)\n"
        "• 'Total revenue of September' (Historical Sales Period)"
    )
    logger.info("[Greeting] Responded to greeting/smalltalk. Decision coordinator not invoked.")
    return {"reply": reply, "agent": "assistant", "data": {"intent": "greeting"}}


# ------------------------------------------------------------
# PART 4: RESTOCK & STOCK INTENTS
# ------------------------------------------------------------
RESTOCK_PATTERN = re.compile(
    r"\b("
    r"which item needs restocking|"
    r"what should i restock|"
    r"increase the stock|"
    r"which item needs increasing stock|"
    r"low stock|"
    r"running out|"
    r"need to order|"
    r"reorder stock|"
    r"restock"
    r")\b",
    re.IGNORECASE,
)

STOCK_LOOKUP_PATTERN = re.compile(
    r"\b("
    r"current stock of|"
    r"how much .+ is left|"
    r"stock of most sold items|"
    r"stock of the most sold items|"
    r"stock of these items|"
    r"stock of those items|"
    r"stock of"
    r")\b",
    re.IGNORECASE,
)


def handle_inventory_restock() -> dict:
    """Scan products against their reorder levels and return a plain-language restock summary."""
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    stats = compute_inventory_stats(tx_filter, prod_filter)
    low_items = stats["low_stock_items"]
    candidates = stats["restock_candidates"]

    if not low_items:
        reply = format_owner_reply(
            "All your products have enough stock right now.",
            [
                f"Checked {stats['total_products']} products and none are below their reorder level.",
                f"Fastest-selling items: {', '.join(i['product_name'] for i in stats['fastest_selling'][:2]) or 'None recorded yet'}.",
            ],
            "Keep an eye on your top sellers before the weekend.",
        )
        return {"reply": reply, "agent": "inventory_restock", "data": {"products": [], "items": []}}

    # Prefer active/non-slow-moving items in restock list & suggestion
    display_low = candidates if candidates else low_items
    top_low_text = ", ".join(
        f"{item['product_name']} ({item['current_stock']} left)"
        for item in display_low[:3]
    )
    fast_text = (
        ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in stats["fastest_selling"][:2])
        or "No sales recorded yet"
    )
    slow_text = (
        ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in stats["slow_moving"][:2])
        or "None"
    )

    suggestion = (
        f"Order more {candidates[0]['product_name']} today so you don't run out."
        if candidates
        else "Low-stock items are currently slow-moving; review demand before placing a new order."
    )

    reply = format_owner_reply(
        f"You have {len(low_items)} items running low on stock.",
        [
            f"Restock first: {top_low_text}.",
            f"Fastest-selling items: {fast_text}.",
            f"Slow-moving items (hold off on stocking up): {slow_text}.",
        ],
        suggestion,
    )

    return {
        "reply": reply,
        "agent": "inventory_restock",
        "data": {"products": [i["product_name"] for i in display_low], "items": display_low},
    }


def handle_stock_lookup(message: str, history: Optional[List[Dict[str, Any]]] = None) -> dict:
    """Handles:
    - 'current stock of <product>'
    - 'how much <product> is left'
    - 'stock of most sold items'
    - Follow-up: 'give me stock of these items' (resolved from conversation context)
    Returns product name, current_stock, reorder point, and status (OK / Low / Out of stock).
    """
    raw = message.lower()
    prod_filter = get_clean_product_filter()
    REORDER_POINT = 10

    # Case A: Contextual follow-up ("these items", "those", "them", "the same")
    is_follow_up = any(ref in raw for ref in ["these items", "those items", "these products", "those", "them", "the same"])
    target_product_names = []

    if is_follow_up:
        if history:
            for past in reversed(history):
                p_data = past.get("data")
                if isinstance(p_data, dict) and p_data.get("products"):
                    target_product_names = p_data["products"]
                    break
                elif isinstance(p_data, list) and p_data and isinstance(p_data[0], dict) and "name" in p_data[0]:
                    target_product_names = [r["name"] for r in p_data]
                    break
        if not target_product_names:
            return {
                "reply": "Which items are you referring to? You can ask for 'stock of most sold items' or specify a product name like 'current stock of Macbook'.",
                "agent": "assistant",
                "data": None,
            }

    # Case B: "stock of most sold items"
    elif "most sold" in raw or "best seller" in raw or "top sold" in raw:
        tx_filter = get_clean_tx_filter("t")
        top_df = _sql(
            f"""
            SELECT COALESCE(p.product_name, t.product_id) AS name
            FROM transactions t
            LEFT JOIN product_inventory p ON t.product_id = p.product_id
            WHERE {tx_filter} AND {get_clean_product_filter('p')}
            GROUP BY t.product_id ORDER BY SUM(t.total_price) DESC LIMIT 5
            """
        )
        target_product_names = top_df["name"].dropna().tolist()

    # Case C: Explicit product mention (e.g., "current stock of macbook")
    else:
        inv_all = _sql(f"SELECT product_name FROM product_inventory WHERE {prod_filter}")
        for p_name in inv_all["product_name"].dropna():
            # Check if product name appears in query
            if p_name.lower() in raw or any(w in raw for w in p_name.lower().split() if len(w) > 3):
                target_product_names.append(p_name)
                break

    if not target_product_names:
        return {
            "reply": "Which product would you like to check? You can ask for 'stock of most sold items' or specify a product like 'current stock of Macbook'.",
            "agent": "assistant",
            "data": None,
        }

    # Query product_inventory for target_product_names
    placeholders = ", ".join(f":p{i}" for i in range(len(target_product_names)))
    params = {f"p{i}": name for i, name in enumerate(target_product_names)}
    inv_res = _sql(
        f"SELECT product_id, product_name, current_stock, warehouse_location "
        f"FROM product_inventory WHERE product_name IN ({placeholders}) AND {prod_filter}",
        params,
    )

    if inv_res.empty:
        return {
            "reply": f"Could not find inventory records for {', '.join(target_product_names)} in the catalog.",
            "agent": "stock_lookup",
            "data": None,
        }

    lines = [f"Current Stock Lookup ({len(inv_res)} item{'s' if len(inv_res) > 1 else ''}):\n"]
    for idx, (_, r) in enumerate(inv_res.iterrows(), 1):
        stock = int(r["current_stock"])
        if stock <= 0:
            status = "Out of stock"
        elif stock < REORDER_POINT:
            status = "Low"
        else:
            status = "OK"

        lines.append(
            f"{idx}. {r['product_name']} ({r['product_id']}): "
            f"Current Stock: {stock} | Reorder Point: {REORDER_POINT} | Status: {status} [{r['warehouse_location']}]"
        )

    staleness = _get_staleness_note()
    if staleness:
        lines.append(staleness)

    lines.append("Data source: backend/business_ai.db (product_inventory).")

    return {
        "reply": "\n".join(lines),
        "agent": "stock_lookup",
        "data": {"products": target_product_names, "items": inv_res.to_dict(orient="records")},
    }


# ------------------------------------------------------------
# PART 1 & 4: TOP PRODUCTS WITH CURRENT STOCK & PERIOD FILTERING
# ------------------------------------------------------------
def handle_top_products(message: str) -> dict:
    tx_filter = get_clean_tx_filter("t")
    prod_filter = get_clean_product_filter("p")
    staleness = _get_staleness_note()
    period = parse_query_period(message)
    cov = get_db_coverage_info()
    latest_m = cov["latest_month"]

    logger.info("[Top Products Query] Period: %s | DB Filter: %s", period["label"] if period else "Coverage Default", tx_filter)

    # 1. Period requested
    if period:
        # Check if period is current month with no data
        if period.get("is_current_month"):
            reply = (
                f"No sales recorded for {period['label']} yet. "
                f"Detailed records are available for {cov['coverage_label']}. "
                f"Latest month recorded is {latest_m['label']}.\n"
                f"Data source: backend/business_ai.db (transactions, product_inventory)."
            )
            return {
                "reply": reply,
                "agent": "top_products",
                "data": {"products": []},
            }

        date_where = f"date(t.order_date) BETWEEN '{period['start_date']}' AND '{period['end_date']}'"
        df = _sql(
            f"""
            SELECT t.product_id,
                   COALESCE(p.product_name, t.product_id) AS name,
                   SUM(t.product_count) AS units_sold,
                   SUM(t.total_price) AS revenue,
                   COALESCE(p.current_stock, 0) AS current_stock
            FROM transactions t
            LEFT JOIN product_inventory p ON t.product_id = p.product_id
            WHERE {tx_filter} AND {prod_filter} AND {date_where}
            GROUP BY t.product_id
            ORDER BY revenue DESC
            LIMIT 5
            """
        )
        if df.empty:
            reply = (
                f"No sales recorded for {period['label']}. "
                f"Detailed records are available for {cov['coverage_label']}. "
                f"Latest month recorded is {latest_m['label']}.\n"
                f"Data source: backend/business_ai.db (transactions, product_inventory)."
            )
            return {
                "reply": reply,
                "agent": "top_products",
                "data": {"products": []},
            }

        lines = [f"Top selling products for {period['label']}:\n"]
        for idx, row in df.iterrows():
            stock = int(row["current_stock"])
            status = "Out of stock" if stock <= 0 else ("Low" if stock < 10 else "OK")
            lines.append(
                f"{idx + 1}. {row['name']}: {int(row['units_sold'])} units sold "
                f"(INR {_num(row['revenue'])}) | Current stock: {stock} (Status: {status})"
            )
        lines.append(f"\nDate range used: {period['start_date']} to {period['end_date']}.")
        lines.append("Data source: backend/business_ai.db (transactions, product_inventory).")
        if staleness:
            lines.append(staleness)
        return {
            "reply": "\n".join(lines),
            "agent": "top_products",
            "data": {"products": df["name"].tolist(), "items": df.to_dict(orient="records")},
        }

    # 2. Check for "current and last month" comparison
    if any(k in message.lower() for k in ["current and last", "last and current", "both month", "compare"]):
        months_df = _sql(
            f"SELECT DISTINCT order_year, order_month FROM transactions WHERE {get_clean_tx_filter()} AND order_month IS NOT NULL ORDER BY MAX(order_date) DESC LIMIT 2"
        )
        if len(months_df) >= 2:
            m1_name, m1_year = months_df.iloc[0]["order_month"], months_df.iloc[0]["order_year"]
            m2_name, m2_year = months_df.iloc[1]["order_month"], months_df.iloc[1]["order_year"]

            df_m1 = _sql(
                f"""
                SELECT COALESCE(p.product_name, t.product_id) AS name,
                       SUM(t.product_count) AS units, SUM(t.total_price) AS revenue,
                       COALESCE(p.current_stock, 0) AS current_stock
                FROM transactions t
                LEFT JOIN product_inventory p ON t.product_id = p.product_id
                WHERE {tx_filter} AND {prod_filter} AND t.order_month = '{m1_name}' AND t.order_year = {m1_year}
                GROUP BY t.product_id ORDER BY revenue DESC LIMIT 5
                """
            )
            df_m2 = _sql(
                f"""
                SELECT COALESCE(p.product_name, t.product_id) AS name,
                       SUM(t.product_count) AS units, SUM(t.total_price) AS revenue,
                       COALESCE(p.current_stock, 0) AS current_stock
                FROM transactions t
                LEFT JOIN product_inventory p ON t.product_id = p.product_id
                WHERE {tx_filter} AND {prod_filter} AND t.order_month = '{m2_name}' AND t.order_year = {m2_year}
                GROUP BY t.product_id ORDER BY revenue DESC LIMIT 5
                """
            )

            lines = [f"Top selling products comparison ({m2_name} vs {m1_name} {m1_year}):\n"]
            lines.append(f"📊 {m1_name} {m1_year} (Most Recent):")
            for idx, r in df_m1.iterrows():
                lines.append(f"  {idx + 1}. {r['name']}: {int(r['units'])} units (INR {_num(r['revenue'])}) | Stock: {int(r['current_stock'])}")

            lines.append(f"\n📊 {m2_name} {m2_year}:")
            for idx, r in df_m2.iterrows():
                lines.append(f"  {idx + 1}. {r['name']}: {int(r['units'])} units (INR {_num(r['revenue'])}) | Stock: {int(r['current_stock'])}")

            lines.append("\nData source: backend/business_ai.db (transactions, product_inventory).")
            if staleness:
                lines.append(staleness)
            all_prods = list(dict.fromkeys(df_m1["name"].tolist() + df_m2["name"].tolist()))
            return {"reply": "\n".join(lines).strip(), "agent": "top_products", "data": {"products": all_prods}}

    # 3. Default: Top 3 Products using descriptive-stats layer
    sales_stats = compute_sales_stats(get_clean_tx_filter(), get_clean_product_filter())
    inv_stats = compute_inventory_stats(get_clean_tx_filter(), get_clean_product_filter())
    top_3 = sales_stats["top_3_products"]

    if not top_3:
        return handle_unknown_fallback()

    leader = top_3[0]
    bullets = [
        "Top 3 products by units sold: " + ", ".join(f"{p['name']} ({p['qty']} sold, {fmt_rs(p['revenue'])})" for p in top_3) + ".",
        "Fastest-selling overall: " + ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in inv_stats["fastest_selling"][:3]) + "."
        if inv_stats["fastest_selling"]
        else "No unit volume recorded yet.",
    ]
    if inv_stats["slow_moving"]:
        bullets.append(
            "Slow-moving items: " + ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in inv_stats["slow_moving"][:2]) + "."
        )

    return {
        "reply": format_owner_reply(
            f"{leader['name']} is selling the most ({leader['qty']} units sold, {fmt_rs(leader['revenue'])}).",
            bullets,
            f"Keep plenty of {leader['name']} in stock and avoid overstocking slow-moving items.",
        ),
        "agent": "top_products",
        "data": {"products": [p["name"] for p in top_3]},
    }


def _forecast_phrase(val: float, tx_filter: str) -> str:
    weekly_avg = get_live_weekly_average(tx_filter)
    is_rough = weekly_avg > 0 and abs(val - weekly_avg) / weekly_avg > 0.25
    if is_rough:
        return f"Expected next week (rough estimate based on past trends): {fmt_rs(val)}"
    return f"Expected next week (based on past trends): {fmt_rs(val)}"


# ------------------------------------------------------------
# PART 1: HISTORICAL PERIOD REVENUE
# ------------------------------------------------------------
def _sales_bullets_from_stats(stats: dict) -> List[str]:
    bullets = [
        f"Total sales: {fmt_rs(stats['total'])} across {stats['orders']} orders (average {fmt_rs(stats['avg_per_day'])} per day)."
    ]
    if stats.get("best_day") and stats.get("worst_day"):
        b = stats["best_day"]
        w = stats["worst_day"]
        if b.get("is_one_time_spike"):
            day_line = (
                f"Highest day: {b['date']} ({fmt_rs(b['revenue'])} — one-time large sale); "
                f"slowest day: {w['date']} ({fmt_rs(w['revenue'])})."
            )
        else:
            day_line = (
                f"Best day: {b['date']} ({fmt_rs(b['revenue'])}); "
                f"slowest day: {w['date']} ({fmt_rs(w['revenue'])})."
            )
        bullets.append(day_line)
    if stats.get("top_3_products"):
        top_names = ", ".join(f"{p['name']} ({p['qty']} sold)" for p in stats["top_3_products"])
        bullets.append(f"Top 3 products by units sold: {top_names}.")
    return bullets


def handle_historical(message: str) -> dict:
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    period = parse_query_period(message)
    start_d = period["start_date"] if period and not period.get("is_current_month") else None
    end_d = period["end_date"] if period and not period.get("is_current_month") else None

    stats = compute_sales_stats(tx_filter, prod_filter, start_d, end_d)
    if stats["total"] == 0:
        overall = compute_sales_stats(tx_filter, prod_filter)
        reply = format_owner_reply(
            f"No sales were recorded for {period['label'] if period else 'that period'} yet.",
            _sales_bullets_from_stats(overall),
            "Ask 'How are my sales?' to see your full recent sales summary.",
        )
        return {"reply": reply, "agent": "historical", "data": {"total_sales": 0}}

    label = period["label"] if period and not period.get("is_current_month") else "overall"
    trend_word = "up" if stats["trend"] == "up" else ("down" if stats["trend"] == "down" else "steady")
    reply = format_owner_reply(
        f"Your sales for {label} are {fmt_rs(stats['total'])}, trending {trend_word} ({stats['trend_pct']:+.1f}% vs prior period).",
        _sales_bullets_from_stats(stats),
        "Keep your top 3 sellers well stocked to build on this momentum.",
    )
    return {
        "reply": reply,
        "agent": "historical",
        "data": {"total_sales": stats["total"], "orders": stats["orders"]},
    }


def handle_sales_health(message: str) -> dict:
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    stats = compute_sales_stats(tx_filter, prod_filter)

    try:
        sales_res = _clean(run_agent("sales", "What will my revenue be next week?"))
        next_week_val = float(sales_res.get("prediction", {}).get("value", 0))
    except Exception:
        sales_res = {}
        next_week_val = 0.0

    trend_word = "up" if stats["trend"] == "up" else ("so far this month" if stats["trend"] == "down" else "steady")
    if stats["trend"] == "down":
        trend_phrase = f"Sales so far this month are {fmt_rs(stats.get('this_month', 0))} (vs {fmt_rs(stats.get('last_month', 0))} full last month)"
    else:
        trend_phrase = f"Sales are {trend_word} ({stats['trend_pct']:+.1f}% vs last month)"
    headline = (
        f"{trend_phrase}. {_forecast_phrase(next_week_val, tx_filter)}."
        if next_week_val > 0
        else f"Your shop has made {fmt_rs(stats['total'])} in sales, {trend_phrase.lower()}."
    )
    reply = format_owner_reply(
        headline,
        _sales_bullets_from_stats(stats),
        "Watch your best-selling items this week so they don't go out of stock.",
    )
    return {"reply": reply, "agent": "sales", "data": sales_res}


def handle_expenses_query(message: str = "") -> dict:
    exp = compute_expenses_stats()
    by_cat = exp["by_category"]
    if not by_cat:
        reply = format_owner_reply(
            "No expense records were found yet.",
            ["Add recurring or electricity/maintenance bills in the Expenses tab to track spending."],
            "Open the Expenses tab to log your latest electricity or maintenance bill.",
        )
        return {"reply": reply, "agent": "expenses", "data": exp}

    # Check if user asked about a specific category
    msg_lower = (message or "").lower()
    matched_cat = None
    for cat_name in by_cat.keys():
        if cat_name.lower() in msg_lower:
            matched_cat = cat_name
            break

    if matched_cat:
        cat_val = float(by_cat.get(matched_cat, 0))
        total_val = float(exp["this_month_total"] or 0)
        share_pct = round((cat_val / total_val) * 100) if total_val > 0 else 0
        prev_val = float(exp.get("prev_by_category", {}).get(matched_cat, 0))
        cat_diff = cat_val - prev_val
        if prev_val > 0:
            cmp_text = (
                f"Up by {fmt_rs(abs(cat_diff))} compared to {exp['prev_month_label']} ({fmt_rs(prev_val)})."
                if cat_diff > 0
                else (
                    f"Down by {fmt_rs(abs(cat_diff))} compared to {exp['prev_month_label']} ({fmt_rs(prev_val)})."
                    if cat_diff < 0
                    else f"Same as {exp['prev_month_label']} ({fmt_rs(prev_val)})."
                )
            )
        else:
            cmp_text = f"No {matched_cat} spending was recorded in {exp['prev_month_label']}."

        reply = format_owner_reply(
            f"You spent {fmt_rs(cat_val)} on {matched_cat} in {exp['month_label']}.",
            [
                f"Share of total spending: {share_pct}% of {fmt_rs(total_val)}.",
                cmp_text,
            ],
            f"Check {matched_cat} details in the Expenses tab to keep monthly costs in check.",
        )
        return {"reply": reply, "agent": "expenses", "data": exp}

    cat_summary = ", ".join(f"{k}: {fmt_rs(v)}" for k, v in by_cat.items() if v > 0)
    biggest = exp["biggest_category"]
    diff = exp["this_month_total"] - exp["last_month_total"]
    vs_last = (
        f"Up by {fmt_rs(abs(diff))} compared to {exp['prev_month_label']} ({fmt_rs(exp['last_month_total'])})."
        if diff > 0
        else (
            f"Down by {fmt_rs(abs(diff))} compared to {exp['prev_month_label']} ({fmt_rs(exp['last_month_total'])})."
            if diff < 0
            else f"Same as {exp['prev_month_label']} ({fmt_rs(exp['last_month_total'])})."
        )
    )

    reply = format_owner_reply(
        f"You spent {fmt_rs(exp['this_month_total'])} in {exp['month_label']}.",
        [
            f"Breakdown by category: {cat_summary}.",
            f"Biggest expense: {biggest['category']} ({fmt_rs(biggest['total'])}).",
            vs_last,
        ],
        "Review your biggest expense category in the Expenses tab to see where you can save.",
    )
    return {"reply": reply, "agent": "expenses", "data": exp}


def handle_profit_summary(modifiers: Optional[Dict[str, Any]] = None) -> dict:
    """Sales minus expenses for the requested period (excludes stock purchase cost)."""
    tx_filter = get_clean_tx_filter()
    time_period = (modifiers or {}).get("time_period")

    if time_period in ("today", "yesterday"):
        offset_days = 0 if time_period == "today" else 1
        target_dt = datetime.now() - timedelta(days=offset_days)
        target_iso = target_dt.strftime("%Y-%m-%d")
        label = f"{'Today' if offset_days == 0 else 'Yesterday'}, {target_dt.strftime('%d %b')}"
        sales_df = _sql(
            f"""
            SELECT COALESCE(SUM(total_price), 0) AS total, COUNT(DISTINCT order_id) AS orders
            FROM transactions t
            WHERE {tx_filter} AND substr(CAST(order_date AS TEXT), 1, 10) = :d
            """,
            {"d": target_iso},
        )
        sales_val = float(sales_df.iloc[0]["total"] or 0) if not sales_df.empty else 0.0
        orders_val = int(sales_df.iloc[0]["orders"] or 0) if not sales_df.empty else 0
        exp_val = 0.0
        try:
            exp_df = _sql(
                "SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE substr(CAST(expense_date AS TEXT), 1, 10) = :d",
                {"d": target_iso},
            )
            if not exp_df.empty:
                exp_val = float(exp_df.iloc[0]["total"] or 0)
        except Exception:
            exp_val = 0.0
        left = sales_val - exp_val
        reply = format_owner_reply(
            f"Money left after expenses ({label}): {fmt_rs(left)}.",
            [
                f"Sales ({label}): {fmt_rs(sales_val)} across {orders_val} {'order' if orders_val == 1 else 'orders'}.",
                f"Logged expenses ({label}): {fmt_rs(exp_val)}.",
                "This does not include the cost of buying your stock.",
            ],
            "Check monthly profit too so fixed costs like rent and salary are included.",
        )
        return {"reply": reply, "agent": "finance", "data": {"period": time_period, "sales": sales_val, "expenses": exp_val, "money_left": left}}

    exp = compute_expenses_stats()
    ym = exp.get("month_ym") or datetime.now().strftime("%Y-%m")
    m_sales = compute_month_sales(tx_filter, ym)
    sales_val = float(m_sales["total"] or 0)
    exp_val = float(exp["this_month_total"] or 0)
    left = sales_val - exp_val

    reply = format_owner_reply(
        f"Money left after expenses ({exp['month_label']}): {fmt_rs(left)}.",
        [
            f"Sales in {exp['month_label']}: {fmt_rs(sales_val)} across {m_sales['orders']} {'order' if m_sales['orders'] == 1 else 'orders'}.",
            f"Expenses in {exp['month_label']}: {fmt_rs(exp_val)}.",
            "This does not include the cost of buying your stock.",
        ],
        "Compare this with your Dashboard Gross Profit to see your margin after stock costs.",
    )
    return {"reply": reply, "agent": "finance", "data": {"period": "this_month", "sales": sales_val, "expenses": exp_val, "money_left": left}}


def handle_restock_top_products() -> dict:
    """Restock advice focused on top-selling products by units sold."""
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    sales_stats = compute_sales_stats(tx_filter, prod_filter)
    top_3 = sales_stats.get("top_3_products", [])
    if not top_3:
        return handle_inventory_restock()

    names = [p["name"] for p in top_3]
    placeholders = ", ".join(f":p{i}" for i in range(len(names)))
    params = {f"p{i}": n for i, n in enumerate(names)}
    stock_df = _sql(
        f"SELECT product_name, current_stock, reorder_level FROM product_inventory WHERE product_name IN ({placeholders})",
        params,
    )
    stock_map = {
        row["product_name"]: (int(row["current_stock"] or 0), int(row["reorder_level"] or 10))
        for _, row in stock_df.iterrows()
    }
    bullets = []
    need_order = []
    for p in top_3:
        cur, reo = stock_map.get(p["name"], (0, 10))
        status = "low — order more" if cur <= reo else "healthy"
        if cur <= reo:
            need_order.append(p["name"])
        bullets.append(f"{p['name']}: {p['qty']} units sold ({fmt_rs(p['revenue'])}), {cur} in stock ({status}).")

    headline = (
        f"Yes, consider ordering more of {need_order[0]} — it is a top seller and running low."
        if need_order
        else "Your top-selling items are currently well stocked, but keep an eye on them for next month."
    )
    suggestion = (
        f"Prioritize restocking {', '.join(need_order)} before next month's rush."
        if need_order
        else "Check Stock Levels weekly to reorder your top 3 sellers before they drop below reorder level."
    )
    return {
        "reply": format_owner_reply(headline, bullets, suggestion),
        "agent": "inventory",
        "data": {"top_products": top_3, "restock_priority": need_order},
    }


def handle_what_if_stub(message: str) -> dict:
    reply = format_owner_reply(
        "What-if scenario modeling is coming soon.",
        [
            "Right now I can show you your live sales, profit, expenses, and stock forecasts.",
            "Try asking about next week's revenue forecast or your current month's profit.",
        ],
        "Ask \"What will my revenue be next week?\" or \"What is my profit this month?\" to see current numbers.",
    )
    return {"reply": reply, "agent": "what_if", "data": {"stub": True, "query": message}}


def handle_today_sales() -> dict:
    tx_filter = get_clean_tx_filter()
    today_stats = compute_today_sales(tx_filter)
    if today_stats["orders"] == 0:
        overall = compute_sales_stats(tx_filter, get_clean_product_filter())
        top_text = ", ".join(f"{p['name']} ({p['qty']} sold)" for p in overall["top_3_products"]) or "None yet"
        reply = format_owner_reply(
            f"No sales recorded today ({today_stats['date_label']}) yet.",
            [
                f"Your average day brings in {fmt_rs(overall['avg_per_day'])}.",
                f"Top sellers overall by units sold: {top_text}.",
            ],
            "Bills created in the Cashier POS will show up here right away.",
        )
    else:
        reply = format_owner_reply(
            f"Today ({today_stats['date_label']}): you made {fmt_rs(today_stats['total'])} across {today_stats['orders']} orders.",
            [
                f"Average order value today: {fmt_rs(today_stats['total'] / today_stats['orders'])}.",
            ],
            "Check Stock Levels at the end of the day to catch any fast-selling items running low.",
        )
    return {"reply": reply, "agent": "sales", "data": today_stats}


def handle_slow_products() -> dict:
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    inv_stats = compute_inventory_stats(tx_filter, prod_filter)
    slow = inv_stats["slow_moving"]
    if not slow:
        return handle_unknown_fallback()

    slow_text = ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in slow)
    fast_text = ", ".join(f"{i['product_name']} ({i['units_sold']} sold)" for i in inv_stats["fastest_selling"][:3]) or "None yet"
    reply = format_owner_reply(
        f"Your slowest-moving items are {slow_text}.",
        [
            f"Fastest-selling items by units sold: {fast_text}.",
            "Hold off on buying more stock for slow-moving items until current stock clears.",
        ],
        "Try bundling slow-moving items with a popular product or offering a small discount.",
    )
    return {"reply": reply, "agent": "inventory", "data": {"slow_moving": slow}}


def handle_customer_query() -> dict:
    tx_filter = get_clean_tx_filter()
    cust = compute_customer_stats(tx_filter)
    top_text = ", ".join(f"{c['name']} ({fmt_rs(c['spend'])})" for c in cust["top_customers"]) or "None yet"

    bullets = [
        f"Repeat vs new: {cust['repeat_customers']} repeat buyers and {cust['new_customers']} first-time buyers.",
        f"Top customers by spend: {top_text}.",
    ]
    # Check if top customer has a single order > 50% of their spend
    try:
        top_c = cust["top_customers"][0] if cust.get("top_customers") else None
        if top_c and float(top_c.get("spend") or 0) > 0:
            df_co = _sql(
                f"""
                SELECT order_id, SUM(total_price) AS ord_rev, strftime('%Y-%m', order_date) AS ym,
                       MAX(product_id) AS pid
                FROM transactions
                WHERE {tx_filter} AND customer_name = :cname
                GROUP BY order_id
                ORDER BY ord_rev DESC LIMIT 1
                """,
                {"cname": top_c["name"]},
            )
            if not df_co.empty:
                ord_rev = float(df_co.iloc[0]["ord_rev"] or 0)
                ym = str(df_co.iloc[0]["ym"] or "")
                m_tot_df = _sql(
                    f"SELECT COALESCE(SUM(total_price), 0) AS mrev FROM transactions WHERE {tx_filter} AND strftime('%Y-%m', order_date) = :ym",
                    {"ym": ym},
                )
                mrev = float(m_tot_df.iloc[0]["mrev"] or 0) if not m_tot_df.empty else 0.0
                if ord_rev > 0.5 * float(top_c["spend"]) and mrev > 0:
                    pct_m = ord_rev / mrev * 100.0
                    bullets.append(
                        f"Note: one large order ({fmt_rs(ord_rev)}, {top_c['name']}) makes up {pct_m:.1f}% of {ym} revenue."
                    )
    except Exception:
        pass

    reply = format_owner_reply(
        f"You have {cust['total_customers']} customers, with {cust['repeat_customers']} repeat buyers.",
        bullets,
        "Thank your top repeat buyers and invite first-time shoppers back with a small discount.",
    )
    return {"reply": reply, "agent": "customer", "data": cust}


def handle_overview() -> dict:
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()
    sales_stats = compute_sales_stats(tx_filter, prod_filter)
    inv_stats = compute_inventory_stats(tx_filter, prod_filter)
    exp_stats = compute_expenses_stats()

    try:
        sales_res = run_agent("sales", "What will my revenue be next week?")
        forecast_rev = float(sales_res.get("prediction", {}).get("value", 0))
    except Exception:
        forecast_rev = 0.0

    trend_word = "up" if sales_stats["trend"] == "up" else ("down" if sales_stats["trend"] == "down" else "steady")
    top_names = ", ".join(f"{p['name']} ({p['qty']} sold)" for p in sales_stats["top_3_products"]) or "N/A"
    headline = (
        f"Your shop has earned {fmt_rs(sales_stats['total'])} (trending {trend_word}). {_forecast_phrase(forecast_rev, tx_filter)}."
        if forecast_rev > 0
        else f"Your shop has earned {fmt_rs(sales_stats['total'])} across {sales_stats['orders']} orders."
    )

    bullets = [
        (
            f"Average sales: {fmt_rs(sales_stats['avg_per_day'])} per day (highest day {sales_stats['best_day']['date']}: {fmt_rs(sales_stats['best_day']['revenue'])} — one-time large sale)."
            if sales_stats.get("best_day", {}).get("is_one_time_spike")
            else f"Average sales: {fmt_rs(sales_stats['avg_per_day'])} per day; top sellers by units sold: {top_names}."
        ),
        f"Inventory: {inv_stats['low_count']} items are low on stock right now.",
        f"Expenses ({exp_stats['month_label']}): {fmt_rs(exp_stats['this_month_total'])} spent, mostly on {exp_stats['biggest_category']['category'] if exp_stats.get('biggest_category') else 'fixed costs'}.",
    ]
    candidates = inv_stats.get("restock_candidates", [])
    suggestion = (
        f"Restock {candidates[0]['product_name']} first so you don't lose sales next week."
        if candidates
        else "Keep your top sellers stocked and review monthly expenses in the Expenses tab."
    )

    return {
        "reply": format_owner_reply(headline, bullets, suggestion),
        "agent": "decision_coordinator",
        "data": {
            "sales": sales_stats,
            "low_stock_count": inv_stats["low_count"],
            "expenses": exp_stats,
            "forecast_next_week": forecast_rev,
        },
    }


def handle_unknown_fallback(suggestions: Optional[List[str]] = None) -> dict:
    chips = suggestions or DEFAULT_FALLBACK_CHIPS
    reply = format_owner_reply(
        "I didn't quite catch that — here are 5 questions you can ask me:",
        [f'"{q}"' for q in chips],
        "Tap any suggestion below or ask about sales, profit, expenses, or stock.",
    )
    return {"reply": reply, "agent": "assistant", "suggestions": chips, "data": {"suggestions": chips}}


def handle_ambiguous_intent(intent_info: Dict[str, Any]) -> dict:
    options = intent_info.get("options", [])
    chips = intent_info.get("suggestions", [])
    bullets = [f"{opt['label']}: \"{opt['query']}\"" for opt in options]
    reply = format_owner_reply(
        "Did you mean:",
        bullets,
        "Tap one of the suggestions below to continue.",
    )
    return {
        "reply": reply,
        "agent": "assistant",
        "suggestions": chips,
        "data": {"options": options, "suggestions": chips},
    }


def format_reply(agent, res):
    pred = res.get("prediction", {})
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()

    if agent == "sales":
        val = float(pred.get("value", 0))
        stats = compute_sales_stats(tx_filter, prod_filter)
        return format_owner_reply(
            f"{_forecast_phrase(val, tx_filter)}.",
            _sales_bullets_from_stats(stats),
            "Make sure your top 3 sellers have enough stock before the weekend.",
        )

    if agent == "finance":
        net_profit = float(pred.get("next_week_net_profit", 0))
        exp_stats = compute_expenses_stats()
        status_word = "a profit" if net_profit >= 0 else "a loss"
        return format_owner_reply(
            f"Expected next week (based on past trends): {status_word} of around {fmt_rs(abs(net_profit))}.",
            [
                f"Latest monthly expenses: {fmt_rs(exp_stats['this_month_total'])} ({exp_stats['month_label']}).",
                f"Biggest cost: {exp_stats['biggest_category']['category']} ({fmt_rs(exp_stats['biggest_category']['total'])}) ."
                if exp_stats.get("biggest_category")
                else "No recurring costs logged yet.",
            ],
            "Keep your highest-margin items stocked and watch your largest expense category.",
        )

    if agent == "customer":
        return handle_customer_query()["reply"]

    if agent == "inventory":
        return handle_inventory_restock()["reply"]

    return handle_unknown_fallback()["reply"]


# ------------------------------------------------------------
# REPORT DOWNLOAD INTENT HANDLER
# ------------------------------------------------------------
def handle_report_download(message: str) -> dict:
    tx_filter = get_clean_tx_filter()
    period = parse_query_period(message)
    available_str = get_available_months_str()

    # Find the latest month with clean data
    latest_df = _sql(
        f"""
        SELECT order_month, order_year, MAX(order_date) AS latest
        FROM transactions
        WHERE {tx_filter} AND order_month IS NOT NULL
        GROUP BY order_year, order_month
        ORDER BY latest DESC
        LIMIT 1
        """
    )
    latest_month_label = (
        f"{latest_df.iloc[0]['order_month']} {latest_df.iloc[0]['order_year']}"
        if not latest_df.empty
        else "N/A"
    )

    # 1. Period requested
    if period:
        date_where = f"date(order_date) BETWEEN '{period['start_date']}' AND '{period['end_date']}'"
        res = _sql(
            f"SELECT COUNT(*) AS cnt, SUM(total_price) AS total FROM transactions WHERE {tx_filter} AND {date_where}"
        )
        cnt = int(res["cnt"].iloc[0]) if not res.empty and pd.notna(res["cnt"].iloc[0]) else 0
        total = float(res["total"].iloc[0]) if not res.empty and pd.notna(res["total"].iloc[0]) else 0.0

        if cnt == 0 or total == 0:
            reply = (
                f"No sales recorded for {period['label']}. Latest month with data: {latest_month_label}. "
                f"Want that report instead?\nData is available for: {available_str}."
            )
            return {
                "reply": reply,
                "agent": "report_download",
                "data": None,
            }

        month_val = period.get("month")
        year_val = period.get("year", datetime.now().year)
        month_name = period.get("month_name", calendar.month_name[month_val])
        month_param = f"{year_val}-{month_val:02d}"
        filename = f"Revenue_Report_{month_name}_{year_val}.pdf"
        download_url = f"/agents/report/revenue?month={month_param}"

        reply = f"Your revenue report for {period['label']} is ready. Click below to download."
        return {
            "reply": reply,
            "agent": "report_download",
            "data": {
                "type": "report",
                "title": f"Revenue Report - {period['label']}",
                "period": period["label"],
                "filename": filename,
                "download_url": download_url,
            },
        }

    # 2. No period requested (e.g. "give me a PDF report", "download revenue report")
    if latest_df.empty:
        return {
            "reply": "No sales transactions recorded in the database to generate a report.",
            "agent": "report_download",
            "data": None,
        }

    l_month_name = str(latest_df.iloc[0]["order_month"])
    l_year = int(latest_df.iloc[0]["order_year"])
    l_month_num = MONTH_NAME_MAP.get(l_month_name.lower(), 9)
    month_param = f"{l_year}-{l_month_num:02d}"
    filename = f"Revenue_Report_{l_month_name}_{l_year}.pdf"
    download_url = f"/agents/report/revenue?month={month_param}"

    reply = f"Your revenue report for {latest_month_label} is ready. Click below to download."
    return {
        "reply": reply,
        "agent": "report_download",
        "data": {
            "type": "report",
            "title": f"Revenue Report - {latest_month_label}",
            "period": latest_month_label,
            "filename": filename,
            "download_url": download_url,
        },
    }


# ------------------------------------------------------------
# Intent Classification Engine (Scoring-Based)
# ------------------------------------------------------------
def _get_db_entities() -> tuple[List[str], List[str]]:
    try:
        df = _sql(
            f"SELECT DISTINCT product_name, category FROM product_inventory p WHERE {get_clean_product_filter('p')}"
        )
        products = [str(x) for x in df["product_name"].dropna().tolist()]
        categories = [str(x) for x in df["category"].dropna().tolist()]
        return products, categories
    except Exception:
        return [], []


def classify_intent(message: str, log_misses: bool = True) -> dict:
    raw = (message or "").strip()
    raw_lower = raw.lower()

    # 1. Greeting & Smalltalk regex
    if GREETING_PATTERN.match(raw):
        return {"intent": "greeting", "modifiers": {}}

    # 2. Report download intent
    is_report_intent = False
    if "pdf" in raw_lower:
        is_report_intent = True
    elif (
        any(re.search(rf"\b{w}\b", raw_lower) for w in ["download", "export", "generate", "get", "print"])
        and any(re.search(rf"\b{w}\b", raw_lower) for w in ["revenue", "sales", "report", "statement", "pdf"])
    ):
        is_report_intent = True
    elif (
        "report" in raw_lower
        and any(w in raw_lower for w in ["download", "export", "give me", "get", "send", "generate", "pdf", "revenue", "sales"])
        and not any(w in raw_lower for w in ["risk report", "risks"])
    ):
        is_report_intent = True

    if is_report_intent:
        return {"intent": "report_download", "modifiers": {}}

    # 3. Specific product stock lookup / follow-up (unless asking about top/most-sold restock)
    if (
        STOCK_LOOKUP_PATTERN.search(raw_lower)
        or any(kw in raw_lower for kw in ["how much stock", "is left", "stock of these", "stock of those", "stock of them"])
    ) and not any(k in raw_lower for k in ["increase stock", "most sold", "running low", "low on stock"]):
        return {"intent": "stock_lookup", "modifiers": {}}

    # 4. Scoring-based intent selection
    db_products, db_categories = _get_db_entities()
    selection = select_intent(
        raw,
        db_products=db_products,
        db_categories=db_categories,
        log_misses=log_misses,
    )
    selected = selection["intent"]
    modifiers = selection.get("modifiers", {})

    if selected == "ambiguous":
        return {
            "intent": "ambiguous",
            "options": selection.get("options", []),
            "suggestions": selection.get("suggestions", []),
            "modifiers": modifiers,
        }

    if selected == "unknown":
        return {
            "intent": "unknown",
            "suggestions": selection.get("suggestions", DEFAULT_FALLBACK_CHIPS),
            "modifiers": modifiers,
        }

    if selected == "sales":
        if parse_query_period(raw) is not None or any(
            k in raw_lower for k in ["total sales", "total revenue", "revenue of", "sales of", "sales in", "past sales", "sales history", "all time sales"]
        ):
            return {"intent": "historical", "modifiers": modifiers, "scored_intent": "sales"}
        return {"intent": "sales_summary", "modifiers": modifiers, "scored_intent": "sales"}

    if selected == "profit":
        return {"intent": "profit_summary", "modifiers": modifiers, "scored_intent": "profit"}

    if selected == "expenses":
        return {"intent": "expenses", "modifiers": modifiers, "scored_intent": "expenses"}

    if selected == "rent_share":
        return {"intent": "rent_share", "modifiers": modifiers, "scored_intent": "rent_share"}

    if selected == "inventory_low_stock":
        return {"intent": "inventory_restock", "modifiers": modifiers, "scored_intent": "inventory_low_stock"}

    if selected == "restock_advice":
        return {"intent": "restock_advice", "modifiers": modifiers, "scored_intent": "restock_advice"}

    if selected == "top_products":
        return {"intent": "top_products", "modifiers": modifiers, "scored_intent": "top_products"}

    if selected == "bad_products":
        return {"intent": "slow_products", "modifiers": modifiers, "scored_intent": "bad_products"}

    if selected == "top_customers":
        return {"intent": "customers", "modifiers": modifiers, "scored_intent": "top_customers"}

    if selected == "today_summary":
        return {"intent": "today_sales", "modifiers": modifiers, "scored_intent": "today_summary"}

    if selected == "overview":
        return {"intent": "overview", "modifiers": modifiers, "scored_intent": "overview"}

    if selected == "what_if":
        return {"intent": "what_if", "modifiers": modifiers, "scored_intent": "what_if"}

    if selected == "forecast":
        if any(w in raw_lower for w in ["profit", "margin", "loss", "cost", "expense", "finance"]):
            return {"intent": "forecast", "agent": "finance", "modifiers": modifiers, "scored_intent": "forecast"}
        if any(w in raw_lower for w in ["churn", "retention", "customer"]):
            return {"intent": "forecast", "agent": "customer", "modifiers": modifiers, "scored_intent": "forecast"}
        return {"intent": "forecast", "agent": "sales", "modifiers": modifiers, "scored_intent": "forecast"}

    return {"intent": "unknown", "suggestions": DEFAULT_FALLBACK_CHIPS, "modifiers": modifiers}


# ------------------------------------------------------------
# Endpoints
# ------------------------------------------------------------
@router.get("/insights")
def insights():
    from decision_coordinator import DecisionCoordinator

    result = DecisionCoordinator().run(
        customer_data=_safe(build_customer_input),
        sales_query="What will my revenue be next week?",
        inventory_data=_safe(build_inventory_input),
        finance_data=_safe(build_finance_input),
    )
    return _clean(result)


def _is_precheck_intent(message: str) -> Optional[dict]:
    raw = (message or "").strip()
    raw_lower = raw.lower()
    if GREETING_PATTERN.match(raw):
        return {"intent": "greeting", "modifiers": {}}

    is_report_intent = False
    if "pdf" in raw_lower or any(p in raw_lower for p in ["in one file", "single file", "as a file", "download report"]):
        is_report_intent = True
    elif (
        any(re.search(rf"\b{w}\b", raw_lower) for w in ["download", "export", "print"])
        and any(re.search(rf"\b{w}\b", raw_lower) for w in ["revenue", "sales", "report", "statement", "pdf"])
    ):
        is_report_intent = True
    if is_report_intent:
        return {"intent": "report_download", "modifiers": {}}

    if (
        STOCK_LOOKUP_PATTERN.search(raw_lower)
        or any(kw in raw_lower for kw in ["how much stock", "is left", "stock of these", "stock of those", "stock of them"])
    ) and not any(k in raw_lower for k in ["increase stock", "most sold", "running low", "low on stock"]):
        return {"intent": "stock_lookup", "modifiers": {}}

    return None


@router.post("/chat")
def chat(req: ChatRequest):
    if not req.message or not req.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    try:
        pre = _is_precheck_intent(req.message)
        if pre is not None:
            intent_info = pre
            qb_sim = 0.0
        else:
            qb_ctx = {
                "_sql": _sql,
                "_clean": _clean,
                "run_agent": run_agent,
                "format_owner_reply": format_owner_reply,
                "get_clean_tx_filter": get_clean_tx_filter,
                "get_clean_product_filter": get_clean_product_filter,
                "handle_sales_health": handle_sales_health,
                "handle_overview": handle_overview,
            }
            kw_res = match_keyword_bank(req.message, qb_ctx, req.history)
            if kw_res.get("matched"):
                tier = kw_res["response"].get("debug", {}).get("tier")
                if tier == 1:
                    return kw_res["response"]
                sel_check = select_intent(req.message, log_misses=False)
                if sel_check.get("decision") == "matched" and sel_check.get("score", 0) >= 4.0:
                    intent_info = classify_intent(req.message)
                    qb_sim = kw_res["response"]["debug"].get("score", 0.0)
                else:
                    return kw_res["response"]
            else:
                sel_check = select_intent(req.message, log_misses=False)
                if sel_check.get("decision") == "matched" and sel_check.get("score", 0) >= 4.0:
                    intent_info = classify_intent(req.message)
                    qb_sim = kw_res.get("best_score", 0.0)
                else:
                    qb_res = match_question_bank(req.message, qb_ctx, req.history)
                    if qb_res.get("matched"):
                        return qb_res["response"]
                    qb_sim = qb_res.get("best_sim", 0.0)
                    intent_info = classify_intent(req.message)

        intent = intent_info["intent"]
        selector_debug = {"path": "selector", "tier": 3, "similarity": qb_sim}

        def _with_debug(resp: dict, dbg: Optional[dict] = None) -> dict:
            if isinstance(resp, dict) and "debug" not in resp:
                resp["debug"] = dbg or selector_debug
            return resp

        def _safe_error_reply(exc: Exception, label: str = "chat", agent_name: str = "assistant") -> dict:
            logger.error(f"Chatbot handler error ({label}): {exc}", exc_info=True)
            return {
                "reply": "I couldn't fetch that right now, please try another question.",
                "agent": agent_name,
                "data": None,
            }

        # 1. Greeting
        if intent == "greeting":
            return handle_greeting()

        # 1b. Report Download
        if intent == "report_download":
            try:
                return handle_report_download(req.message)
            except Exception as exc:
                return _safe_error_reply(exc, "report_download", "report_download")

        # 2. Inventory Restock / Low Stock
        if intent == "inventory_restock":
            try:
                return handle_inventory_restock()
            except Exception as exc:
                return _safe_error_reply(exc, "inventory_restock", "inventory_restock")

        # 2b. Restock Advice (uses top_products when asked about most sold items)
        if intent == "restock_advice":
            try:
                if intent_info.get("modifiers", {}).get("use_top_products"):
                    return handle_restock_top_products()
                return handle_inventory_restock()
            except Exception as exc:
                return _safe_error_reply(exc, "restock_advice", "inventory_restock")

        # 3. Stock Lookup
        if intent == "stock_lookup":
            try:
                return handle_stock_lookup(req.message, req.history)
            except Exception as exc:
                return _safe_error_reply(exc, "stock_lookup", "stock_lookup")

        # 4. Top Products
        if intent == "top_products":
            try:
                return handle_top_products(req.message)
            except Exception as exc:
                return _safe_error_reply(exc, "top_products", "top_products")

        # 4b. Expenses & Rent Share
        if intent == "expenses":
            try:
                return handle_expenses_query(req.message)
            except Exception:
                return handle_unknown_fallback()

        if intent == "rent_share":
            try:
                return handle_expenses_query("rent")
            except Exception:
                return handle_unknown_fallback()

        # 4b2. Slow products
        if intent == "slow_products":
            try:
                return handle_slow_products()
            except Exception:
                return handle_unknown_fallback()

        # 4b3. Profit summary (period-aware via modifiers)
        if intent == "profit_summary":
            try:
                return handle_profit_summary(intent_info.get("modifiers"))
            except Exception:
                return handle_unknown_fallback()

        # 4b4. Today sales
        if intent == "today_sales":
            try:
                return handle_today_sales()
            except Exception:
                return handle_unknown_fallback()

        # 4c. Sales Summary
        if intent == "sales_summary":
            try:
                return handle_sales_health(req.message)
            except Exception:
                return handle_unknown_fallback()

        # 4d. Customers
        if intent == "customers":
            try:
                return handle_customer_query()
            except Exception:
                return handle_unknown_fallback()

        # 5. Historical
        if intent == "historical":
            try:
                return handle_historical(req.message)
            except Exception as exc:
                return _safe_error_reply(exc, "historical", "historical")

        # 6. Overview
        if intent == "overview":
            try:
                return handle_overview()
            except Exception as exc:
                return _safe_error_reply(exc, "overview", "decision_coordinator")

        # 7. Forecast
        if intent == "forecast":
            agent = intent_info.get("agent", "sales")
            try:
                result = _clean(run_agent(agent, req.message))
                return {"reply": format_reply(agent, result), "agent": agent, "data": result}
            except Exception as exc:
                # If the user asked for a monthly horizon on the 1-week sales model,
                # fall back gracefully to the 1-week forecast with monthly projection context
                if agent == "sales" and ("one-week-ahead" in str(exc) or "next_month" in str(exc)):
                    try:
                        fallback_result = _clean(run_agent("sales", "What will my revenue be next week?"))
                        weekly_val = float(fallback_result.get("prediction", {}).get("value", 0))
                        monthly_proj = weekly_val * 4.33
                        stats = compute_sales_stats(get_clean_tx_filter(), get_clean_product_filter())
                        reply_text = format_owner_reply(
                            f"{_forecast_phrase(weekly_val, get_clean_tx_filter())} (about {fmt_rs(monthly_proj)} for a full month).",
                            _sales_bullets_from_stats(stats),
                            "Keep your top 3 sellers well stocked before next week starts.",
                        )
                        return {
                            "reply": reply_text,
                            "agent": "sales",
                            "data": {
                                **fallback_result,
                                "monthly_projection": round(monthly_proj, 2),
                            },
                        }
                    except Exception:
                        pass
                return handle_unknown_fallback()

        # 7b. What-if stub
        if intent == "what_if":
            return handle_what_if_stub(req.message)

        # 8. Ambiguous ("Did you mean:")
        if intent == "ambiguous":
            return _with_debug(handle_ambiguous_intent(intent_info))

        # 9. Unknown fallback with 4 domain examples from Question Bank
        fb = build_tier3_fallback()
        fb["debug"]["similarity"] = qb_sim
        return fb
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Chat execution error: {exc}", exc_info=True)
        return {
            "reply": "I couldn't fetch that right now, please try another question.",
            "agent": "assistant",
            "data": None,
        }


@router.get("/unmatched")
def get_unmatched_queries():
    queries = read_unmatched_queries()
    return {"count": len(queries), "queries": queries}


@router.get("/report/revenue")
def get_revenue_report(
    month: str = Query(..., description="Month in YYYY-MM format"),
    authorization: Optional[str] = Header(None),
):
    """
    Download monthly revenue report PDF.
    Returns application/pdf with Content-Disposition attachment.
    """
    try:
        parts = month.strip().split("-")
        year = int(parts[0])
        month_num = int(parts[1])
        month_name = calendar.month_name[month_num]
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid month format. Expected YYYY-MM.")

    filename = f"Revenue_Report_{month_name}_{year}.pdf"
    try:
        file_path, pdf_bytes = generate_revenue_report_pdf(month)
    except Exception as e:
        logger.error("Error generating revenue report for %s: %s", month, e)
        raise HTTPException(status_code=500, detail=f"Failed to generate report: {str(e)}")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )

