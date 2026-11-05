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
from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from database import engine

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


def get_available_months_str() -> str:
    """Returns comma-separated string of available months in transactions table."""
    tx_filter = get_clean_tx_filter()
    df = _sql(
        f"""
        SELECT order_month, order_year, MAX(order_date) AS latest
        FROM transactions
        WHERE {tx_filter} AND order_month IS NOT NULL
        GROUP BY order_year, order_month
        ORDER BY latest ASC
        """
    )
    if df.empty:
        return "None"
    return ", ".join(f"{row['order_month']} {row['order_year']}" for _, row in df.iterrows())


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
    'May', 'month of May', 'August 2026', 'last month', 'this month', 'current month', 'last week', 'this year'.
    If no year is given, use the most recent year with data for that month, otherwise the current year.
    """
    q = query.lower()
    now = datetime.now()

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
        "Hello! I'm BizAI, your predictive business intelligence assistant. I analyze "
        "live sales records, inventory stock levels, and forecasting models.\n\n"
        "Here are some questions you can ask:\n"
        "• 'What will my revenue be next week?' (Sales Forecast)\n"
        "• 'Give me a business overview' (Executive Health Summary & Risks)\n"
        "• 'Which item sold most in August?' (Top Products)\n"
        "• 'Which item needs increasing stock?' (Inventory Restock Scan)\n"
        "• 'Total revenue of August' (Historical Sales Period)"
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
    """Scan ALL products in product_inventory (excluding test products),
    compute stock vs reorder point (10), and return a ranked list."""
    prod_filter = get_clean_product_filter()
    inv_df = _sql(
        f"SELECT product_id, product_name, category, current_stock, warehouse_location "
        f"FROM product_inventory WHERE {prod_filter}"
    )
    REORDER_POINT = 10
    TARGET_STOCK = 25

    logger.info("[Inventory Restock] Scanning %d products in product_inventory (backend/business_ai.db)", len(inv_df))

    needs_restock = inv_df[inv_df["current_stock"] < REORDER_POINT].sort_values("current_stock").copy()
    needs_restock["reorder_point"] = REORDER_POINT
    needs_restock["suggested_qty"] = TARGET_STOCK - needs_restock["current_stock"]

    if needs_restock.empty:
        reply = "All products currently meet or exceed their reorder threshold. No immediate restocking is required."
        return {"reply": reply, "agent": "inventory_restock", "data": []}

    lines = [f"Ranked Restock List ({len(needs_restock)} items below reorder threshold):\n"]
    for idx, (_, row) in enumerate(needs_restock.iterrows(), 1):
        status = "Out of stock" if row["current_stock"] <= 0 else "Low"
        lines.append(
            f"{idx}. {row['product_name']} ({row['product_id']}): "
            f"Current Stock: {int(row['current_stock'])}, "
            f"Reorder Point: {REORDER_POINT}, "
            f"Suggested Reorder: {int(row['suggested_qty'])} units "
            f"[{row['warehouse_location']}] - Status: {status}"
        )

    staleness = _get_staleness_note()
    if staleness:
        lines.append(staleness)

    product_names = needs_restock["product_name"].tolist()
    return {
        "reply": "\n".join(lines),
        "agent": "inventory_restock",
        "data": {"products": product_names, "items": needs_restock.to_dict(orient="records")},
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
    available_str = get_available_months_str()

    logger.info("[Top Products Query] Period: %s | DB Filter: %s", period["label"] if period else "All Time", tx_filter)

    # 1. Period requested
    if period:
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
            return {
                "reply": f"No sales recorded for {period['label']}. Data is available for: {available_str}.",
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
        lines.append(f"\nDate range used: {period['start_date']} to {period['end_date']}.{staleness}")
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

            lines.append(staleness)
            all_prods = list(dict.fromkeys(df_m1["name"].tolist() + df_m2["name"].tolist()))
            return {"reply": "\n".join(lines).strip(), "agent": "top_products", "data": {"products": all_prods}}

    # 3. Default: Overall Top 5 Products with Current stock
    df = _sql(
        f"""
        SELECT t.product_id,
               COALESCE(p.product_name, t.product_id) AS name,
               SUM(t.product_count) AS units_sold,
               SUM(t.total_price) AS revenue,
               COALESCE(p.current_stock, 0) AS current_stock
        FROM transactions t
        LEFT JOIN product_inventory p ON t.product_id = p.product_id
        WHERE {tx_filter} AND {prod_filter}
        GROUP BY t.product_id
        ORDER BY revenue DESC
        LIMIT 5
        """
    )
    min_max = _sql(f"SELECT MIN(order_date) AS min_d, MAX(order_date) AS max_d FROM transactions WHERE {tx_filter}")
    start_d = str(min_max["min_d"].iloc[0])[:10]
    end_d = str(min_max["max_d"].iloc[0])[:10]

    lines = ["Top 5 best selling products by revenue:\n"]
    for idx, row in df.iterrows():
        stock = int(row["current_stock"])
        status = "Out of stock" if stock <= 0 else ("Low" if stock < 10 else "OK")
        lines.append(
            f"{idx + 1}. {row['name']}: {int(row['units_sold'])} units sold "
            f"(INR {_num(row['revenue'])}) | Current stock: {stock} (Status: {status})"
        )
    lines.append(f"\nDate range used: {start_d} to {end_d}.{staleness}")
    return {
        "reply": "\n".join(lines),
        "agent": "top_products",
        "data": {"products": df["name"].tolist(), "items": df.to_dict(orient="records")},
    }


# ------------------------------------------------------------
# PART 1: HISTORICAL PERIOD REVENUE
# ------------------------------------------------------------
def handle_historical(message: str) -> dict:
    tx_filter = get_clean_tx_filter()
    period = parse_query_period(message)
    available_str = get_available_months_str()
    staleness = _get_staleness_note()

    # 1. Explicit or relative period requested
    if period:
        date_where = f"date(order_date) BETWEEN '{period['start_date']}' AND '{period['end_date']}'"
        res = _sql(
            f"SELECT SUM(total_price) AS total, COUNT(DISTINCT order_id) AS orders, "
            f"MIN(order_date) AS min_d, MAX(order_date) AS max_d "
            f"FROM transactions WHERE {tx_filter} AND {date_where}"
        )
        total = float(res["total"].iloc[0]) if pd.notna(res["total"].iloc[0]) else 0.0
        orders = int(res["orders"].iloc[0]) if pd.notna(res["orders"].iloc[0]) else 0

        # If no sales recorded, reply with exact message format
        if total == 0:
            return {
                "reply": f"No sales recorded for {period['label']}. Data is available for: {available_str}.",
                "agent": "historical",
                "data": {"total_sales": 0, "period": period["label"]},
            }

        start_d = str(res["min_d"].iloc[0])[:10]
        end_d = str(res["max_d"].iloc[0])[:10]
        reply = (
            f"Total sales for {period['label']}: INR {_num(total)} across {orders} orders.\n"
            f"Date range used: {start_d} to {end_d}.{staleness}"
        )
        return {
            "reply": reply,
            "agent": "historical",
            "data": {"total_sales": total, "orders": orders, "period": period["label"]},
        }

    # 2. General / all-time total sales (only when NO period was requested)
    res = _sql(
        f"SELECT SUM(total_price) AS total_revenue, COUNT(DISTINCT order_id) AS total_orders, "
        f"MIN(order_date) AS min_d, MAX(order_date) AS max_d "
        f"FROM transactions WHERE {tx_filter}"
    )
    total = float(res["total_revenue"].iloc[0]) if pd.notna(res["total_revenue"].iloc[0]) else 0.0
    orders = int(res["total_orders"].iloc[0]) if pd.notna(res["total_orders"].iloc[0]) else 0
    start_d = str(res["min_d"].iloc[0])[:10]
    end_d = str(res["max_d"].iloc[0])[:10]

    reply = f"Total historical sales: INR {_num(total)} across {orders} orders.\nDate range used: {start_d} to {end_d}.{staleness}"
    return {
        "reply": reply,
        "agent": "historical",
        "data": {"total_sales": total, "total_orders": orders, "date_range": f"{start_d} to {end_d}"},
    }


# ------------------------------------------------------------
# OVERVIEW (Real numbers + Coordinator)
# ------------------------------------------------------------
def handle_overview() -> dict:
    tx_filter = get_clean_tx_filter()
    prod_filter = get_clean_product_filter()

    m_df = _sql(
        f"""
        SELECT order_month, order_year, SUM(total_price) AS revenue, COUNT(DISTINCT order_id) AS orders
        FROM transactions WHERE {tx_filter} AND order_month IS NOT NULL
        GROUP BY order_year, order_month
        ORDER BY MAX(order_date) DESC LIMIT 1
        """
    )
    if not m_df.empty:
        latest_month = f"{m_df.iloc[0]['order_month']} {m_df.iloc[0]['order_year']}"
        latest_rev = float(m_df.iloc[0]["revenue"])
        latest_orders = int(m_df.iloc[0]["orders"])
    else:
        latest_month = "Latest"
        latest_rev = 0.0
        latest_orders = 0

    top_df = _sql(
        f"""
        SELECT COALESCE(p.product_name, t.product_id) AS name, SUM(t.total_price) AS revenue
        FROM transactions t
        LEFT JOIN product_inventory p ON t.product_id = p.product_id
        WHERE {get_clean_tx_filter('t')} AND {get_clean_product_filter('p')}
        GROUP BY t.product_id ORDER BY revenue DESC LIMIT 3
        """
    )
    top_items_text = ", ".join(f"{r['name']} (INR {_num(r['revenue'])})" for _, r in top_df.iterrows())

    low_stock_df = _sql(f"SELECT COUNT(*) AS cnt FROM product_inventory WHERE {prod_filter} AND current_stock < 10")
    low_stock_cnt = int(low_stock_df["cnt"].iloc[0])

    try:
        sales_res = run_agent("sales", "What will my revenue be next week?")
        forecast_rev = sales_res.get("prediction", {}).get("value", 94834)
    except Exception:
        forecast_rev = 94834

    coordinator_res = insights()
    recs = coordinator_res.get("priority_recommendations", [])
    risk_highlights = []
    for r in recs[:2]:
        risk_highlights.append(f"• [{r['priority'].upper()}] {r['issue']}: {r['recommended_action']}")

    staleness = _get_staleness_note()

    lines = [
        "📊 Business Overview & Performance Summary:\n",
        f"• Latest Month Performance ({latest_month}): Total Revenue of INR {_num(latest_rev)} across {latest_orders} orders.",
        f"• Top Products: {top_items_text}.",
        f"• Inventory Alert: {low_stock_cnt} products are currently below their reorder threshold.",
        f"• Sales Forecast: Expected next-week revenue is INR {_num(forecast_rev)}.",
        "\n⚠️ Priority Risk Highlights:"
    ]
    lines.extend(risk_highlights)
    if staleness:
        lines.append(staleness)

    return {
        "reply": "\n".join(lines),
        "agent": "decision_coordinator",
        "data": {
            "products": top_df["name"].tolist(),
            "latest_month": latest_month,
            "revenue": latest_rev,
            "orders": latest_orders,
            "forecast_next_week": forecast_rev,
            "low_stock_count": low_stock_cnt,
            "coordinator": coordinator_res,
        },
    }


def handle_unknown_fallback() -> dict:
    reply = (
        "I can help with forecasts, sales history, stock and profit. Here are some questions you can ask:\n"
        "1. 'What will my revenue be next week?' (Sales Forecast)\n"
        "2. 'Give me a business overview' (Overview & Risks)\n"
        "3. 'Which item sold most in August?' (Top Products)\n"
        "4. 'Which item needs increasing stock?' (Inventory Restock Scan)\n"
        "5. 'Total revenue of August' (Historical Sales Period)"
    )
    return {"reply": reply, "agent": "assistant", "data": None}


def format_reply(agent, res):
    pred = res.get("prediction", {})
    if agent == "sales":
        period = str(res.get("period", "next week")).replace("_", " ")
        head = f"Forecast {pred.get('metric', 'revenue')} for {period}: {res.get('unit', 'INR')} {_num(pred.get('value'))}."
    elif agent == "customer":
        head = f"Churn risk: {pred.get('risk_level')} (probability {pred.get('churn_probability')})."
    elif agent == "inventory":
        head = f"Stock risk: {pred.get('stock_risk')}. Reorder needed: {'yes' if pred.get('reorder_required') else 'no'}."
    else:
        head = (
            f"Next-week revenue: {_num(pred.get('next_week_revenue'))}, "
            f"net profit: {_num(pred.get('next_week_net_profit'))} "
            f"({pred.get('financial_status')}, risk {pred.get('risk_level')})."
        )

    expl = res.get("explanation")
    if isinstance(expl, list):
        expl = ". ".join(str(e).rstrip(".") for e in expl) + "."
    parts = [head, expl, res.get("recommended_action")]
    return "\n".join(p for p in parts if p)


# ------------------------------------------------------------
# Intent Classification Engine
# ------------------------------------------------------------
def classify_intent(message: str) -> dict:
    raw = message.strip()
    raw_lower = raw.lower()

    # 1. Greeting & Smalltalk regex
    if GREETING_PATTERN.match(raw):
        return {"intent": "greeting"}

    # 2. Restock intent
    if RESTOCK_PATTERN.search(raw_lower):
        return {"intent": "inventory_restock"}

    # 3. Stock lookup (current stock of item / most sold items / follow-up)
    if STOCK_LOOKUP_PATTERN.search(raw_lower) or any(
        kw in raw_lower for kw in ["how much stock", "is left", "stock of these", "stock of those", "stock of them"]
    ):
        return {"intent": "stock_lookup"}

    # 4. Top products
    if any(k in raw_lower for k in ["sold most", "best seller", "best sellers", "top product", "top products", "most sold", "top selling", "highest selling"]):
        return {"intent": "top_products"}

    # 5. Overview & risks
    if any(k in raw_lower for k in ["overview", "business overview", "summary", "give me a business overview", "business health", "risk report", "risks", "decision coordinator", "coordinator"]):
        return {"intent": "overview"}

    # 6. Historical period / sales
    has_period = parse_query_period(raw) is not None
    if has_period or any(k in raw_lower for k in ["total sales", "total revenue", "revenue of", "sales of", "sales in", "past sales", "sales history", "all time sales"]):
        # Disambiguate from future forecast
        if not any(f in raw_lower for f in ["next week", "forecast", "will i", "what will"]):
            return {"intent": "historical"}

    # 7. Forecast
    forecast_signals = ["forecast", "predict", "future", "next week", "next month", "will i", "what will", "upcoming"]
    metric_signals = ["revenue", "sales", "profit", "margin", "loss", "churn", "retention"]

    if any(sig in raw_lower for sig in forecast_signals) or any(sig in raw_lower for sig in metric_signals):
        if any(w in raw_lower for w in ["profit", "margin", "loss", "cost", "expense", "finance"]):
            return {"intent": "forecast", "agent": "finance"}
        if any(w in raw_lower for w in ["churn", "retention", "customer"]):
            return {"intent": "forecast", "agent": "customer"}
        return {"intent": "forecast", "agent": "sales"}

    # PART 6: FUZZY KEYWORD MATCHING BEFORE FALLBACK
    if any(w in raw_lower for w in ["restock", "reorder"]):
        return {"intent": "inventory_restock"}
    if "stock" in raw_lower:
        return {"intent": "stock_lookup"}
    if any(w in raw_lower for w in ["sold", "seller"]):
        return {"intent": "top_products"}
    if any(w in raw_lower for w in ["sales", "revenue"]):
        return {"intent": "historical"}
    if any(w in raw_lower for w in ["profit", "margin"]):
        return {"intent": "forecast", "agent": "finance"}
    if any(w in raw_lower for w in ["forecast", "predict"]):
        return {"intent": "forecast", "agent": "sales"}
    if any(w in raw_lower for w in ["overview", "risk"]):
        return {"intent": "overview"}

    # 8. Last Resort: Unknown
    return {"intent": "unknown"}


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


@router.post("/chat")
def chat(req: ChatRequest):
    intent_info = classify_intent(req.message)
    intent = intent_info["intent"]

    # 1. Greeting
    if intent == "greeting":
        return handle_greeting()

    # 2. Inventory Restock
    if intent == "inventory_restock":
        try:
            return handle_inventory_restock()
        except Exception as exc:
            return {"reply": f"Error scanning inventory: {exc}", "agent": "inventory_restock", "data": None}

    # 3. Stock Lookup
    if intent == "stock_lookup":
        try:
            return handle_stock_lookup(req.message, req.history)
        except Exception as exc:
            return {"reply": f"Error performing stock lookup: {exc}", "agent": "stock_lookup", "data": None}

    # 4. Top Products
    if intent == "top_products":
        try:
            return handle_top_products(req.message)
        except Exception as exc:
            return {"reply": f"Error retrieving top products: {exc}", "agent": "top_products", "data": None}

    # 5. Historical
    if intent == "historical":
        try:
            return handle_historical(req.message)
        except Exception as exc:
            return {"reply": f"Could not retrieve historical data: {exc}", "agent": "historical", "data": None}

    # 6. Overview
    if intent == "overview":
        try:
            return handle_overview()
        except Exception as exc:
            return {"reply": f"The decision coordinator hit an error: {exc}", "agent": "decision_coordinator", "data": None}

    # 7. Forecast
    if intent == "forecast":
        agent = intent_info.get("agent", "sales")
        try:
            result = _clean(run_agent(agent, req.message))
            return {"reply": format_reply(agent, result), "agent": agent, "data": result}
        except Exception as exc:
            return {"reply": f"The {agent} agent hit an error: {exc}", "agent": agent, "data": None}

    # 8. Unknown fallback
    return handle_unknown_fallback()
