"""
Concept-Based + TF-IDF Secondary Signal Selector built from the 45 canonical questions
plus Period Summary/Report and Customer default entries.
"""
from __future__ import annotations

import calendar
import difflib
import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from sklearn.metrics.pairwise import cosine_similarity

from routes.descriptive_stats import (
    compute_inventory_stats,
    compute_sales_stats,
    fmt_rs,
)
from routes.intent_selector import stem_token
from routes.question_bank import (
    MONTH_LOOKUP,
    QUESTION_BANK,
    STOPWORDS,
    _MATRIX,
    _META,
    _VECTORIZER,
    _get_logged_expenses_for_ym,
    _get_monthly_finance_rows,
)

CONCEPTS_JSON_PATH = Path(__file__).resolve().parent / "concepts.json"
SELECTOR_REPORT_PATH = Path(__file__).resolve().parent.parent / "selector_report.md"
REPORT_MD_PATH = Path(__file__).resolve().parent.parent / "keyword_bank_report.md"


def _load_lexicon() -> Dict[str, Any]:
    with open(CONCEPTS_JSON_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


_LEXICON_DATA = _load_lexicon()
CONCEPT_LEXICON: Dict[str, List[str]] = _LEXICON_DATA["concepts"]
PERIOD_PHRASES: Dict[str, List[str]] = _LEXICON_DATA.get("period_phrases", {})
FILLER_WORDS: List[str] = _LEXICON_DATA.get("fillers", [])

# Precompute phrase patterns and single-word lookup for fast concept extraction
_PHRASE_MATCHERS: List[Tuple[str, re.Pattern[str], str]] = []
_SINGLE_WORD_TO_CONCEPTS: Dict[str, Set[str]] = {}
_STEMMED_WORD_TO_CONCEPTS: Dict[str, Set[str]] = {}

for _concept, _syns in CONCEPT_LEXICON.items():
    for _syn in _syns:
        _s_low = _syn.lower().strip()
        if not _s_low:
            continue
        if " " in _s_low or "-" in _s_low:
            _pat = re.compile(r"(?<!\w)" + re.escape(_s_low) + r"(?!\w)")
            _PHRASE_MATCHERS.append((_concept, _pat, _s_low))
        else:
            _SINGLE_WORD_TO_CONCEPTS.setdefault(_s_low, set()).add(_concept)
            _st = stem_token(_s_low)
            if len(_st) >= 3:
                _STEMMED_WORD_TO_CONCEPTS.setdefault(_st, set()).add(_concept)

# Longest phrases first so multi-word phrases like "gross profit" or "net loss" match before single words
_PHRASE_MATCHERS.sort(key=lambda x: len(x[2]), reverse=True)

_GENERIC_NON_PRODUCT_WORDS = {
    "product", "products", "item", "items", "stock", "stocks", "inventory",
    "good", "goods", "best", "slow", "slowest", "top", "most", "least",
    "sold", "sell", "selling", "low", "high", "adequate", "risk", "fine",
    "enough", "more", "less", "month", "week", "today", "yesterday", "last",
    "next", "this", "report", "summary", "sales", "revenue", "profit",
    "expense", "expenses", "cost", "costs", "price", "order", "orders",
    "demand", "reorder", "restock", "increase", "decrease", "check",
    "status", "level", "target", "analysis", "biggest", "seller", "name",
    "give", "show", "tell", "which", "what", "how", "why", "with", "from",
}

SAFETY_NET_CONCEPT_DEFAULTS: Dict[str, str] = {
    "REPORT": "R1",
    "REVENUE": "S1",
    "PROFIT": "F5",
    "NET_PROFIT": "F5",
    "NET_LOSS": "F5",
    "EXPENSE": "F6",
    "STOCK": "I3",
    "REORDER": "I7",
    "CUSTOMER": "C1",
    "FORECAST": "S6",
    "DEMAND": "I1",
}


def _levenshtein_le1(a: str, b: str) -> bool:
    """True if edit distance between a and b is <= 1."""
    if a == b:
        return True
    la, lb = len(a), len(b)
    if abs(la - lb) > 1:
        return False
    if la == lb:
        return sum(1 for ca, cb in zip(a, b) if ca != cb) <= 1
    if la > lb:
        a, b = b, a
        la, lb = lb, la
    i = j = diffs = 0
    while i < la and j < lb:
        if a[i] != b[j]:
            diffs += 1
            if diffs > 1:
                return False
            j += 1
        else:
            i += 1
            j += 1
    return True


def extract_concepts(text: str) -> Set[str]:
    """Convert any text into a set of canonical concepts using concepts.json."""
    raw = (text or "").lower().strip()
    if not raw:
        return set()
    found: Set[str] = set()

    # 1. Multi-word / hyphenated phrases
    for concept, pat, _ in _PHRASE_MATCHERS:
        if pat.search(raw):
            found.add(concept)

    # 2. Single-word exact, stemmed, and 1-char typo match
    words = re.findall(r"[a-z0-9]+", raw)
    for w in words:
        if w in _SINGLE_WORD_TO_CONCEPTS:
            found.update(_SINGLE_WORD_TO_CONCEPTS[w])
            continue
        st = stem_token(w)
        if st in _STEMMED_WORD_TO_CONCEPTS:
            found.update(_STEMMED_WORD_TO_CONCEPTS[st])
            continue
        # 1-char typo tolerance for words >= 5 chars
        if len(w) >= 5 and w not in STOPWORDS:
            for lex_w, cset in _SINGLE_WORD_TO_CONCEPTS.items():
                if len(lex_w) >= 5 and _levenshtein_le1(w, lex_w):
                    found.update(cset)

    # Refine composite concepts: if GROSS_PROFIT or NET_PROFIT matched, keep PROFIT too for broader overlap
    if "GROSS_PROFIT" in found or "NET_PROFIT" in found or "NET_LOSS" in found:
        found.add("PROFIT")
    if any(c in found for c in ("RENT", "SALARY", "MARKETING", "ELECTRICITY", "MAINTENANCE")):
        found.add("EXPENSE")

    return found


def _safe_handler_call(fn: Callable[..., dict], *args: Any) -> dict:
    try:
        return fn(*args)
    except Exception:
        return {
            "reply": "I couldn't fetch that right now, please try another question.",
            "agent": "assistant",
            "data": None,
        }


# ------------------------------------------------------------
# Period Summary Handler & Ranking / Customer Helpers
# ------------------------------------------------------------
def handle_period_summary(msg: str, ctx: Dict[str, Any], hist: Any, modifiers: Optional[Dict[str, Any]] = None) -> dict:
    complete, partial = _get_monthly_finance_rows(ctx)
    all_rows = complete + ([partial] if partial else [])
    if not all_rows:
        return ctx["handle_overview"]()

    tp = (modifiers or {}).get("time_period")
    target_rows: List[Dict[str, Any]] = []

    if tp == "this_month":
        target_rows = [partial] if partial else [complete[-1]]
    elif tp == "last_month":
        target_rows = [complete[-1]] if complete else [all_rows[-1]]
    elif tp == "last_n_months":
        n = int((modifiers or {}).get("n_months") or 3)
        target_rows = complete[-n:] if complete else all_rows[-n:]
    elif tp and re.match(r"^\d{4}-\d{2}$", str(tp)):
        matched = [r for r in all_rows if r["ym"] == tp]
        target_rows = matched if matched else ([complete[-1]] if complete else [all_rows[-1]])
    elif (modifiers or {}).get("named_month"):
        m_num = int((modifiers or {})["named_month"])
        matched = [r for r in all_rows if int(r["order_month"]) == m_num]
        target_rows = matched if matched else ([complete[-1]] if complete else [all_rows[-1]])
    else:
        target_rows = [complete[-1]] if complete else [all_rows[-1]]

    orders = sum(int(r.get("total_orders") or 0) for r in target_rows)
    revenue = sum(float(r.get("monthly_revenue") or 0) for r in target_rows)
    gross = sum(float(r.get("gross_profit") or 0) for r in target_rows)
    recurring = sum(
        float((r.get("rent_cost") or 0) + (r.get("salary_cost") or 0) + (r.get("marketing_cost") or 0))
        for r in target_rows
    )
    logged = sum(_get_logged_expenses_for_ym(ctx, r["ym"]) for r in target_rows)
    total_exp = recurring + logged
    net = gross - total_exp

    if len(target_rows) == 1:
        r0 = target_rows[0]
        is_partial = partial is not None and r0["ym"] == partial["ym"]
        period_label = f"{r0['label']} (month to date)" if is_partial else r0["label"]
        y, m = int(r0["order_year"]), int(r0["order_month"])
        last_d = calendar.monthrange(y, m)[1]
        start_d, end_d = f"{y:04d}-{m:02d}-01", f"{y:04d}-{m:02d}-{last_d:02d}"
    else:
        period_label = f"{target_rows[0]['short_label']} to {target_rows[-1]['short_label']}"
        y0, m0 = int(target_rows[0]["order_year"]), int(target_rows[0]["order_month"])
        y1, m1 = int(target_rows[-1]["order_year"]), int(target_rows[-1]["order_month"])
        last_d = calendar.monthrange(y1, m1)[1]
        start_d, end_d = f"{y0:04d}-{m0:02d}-01", f"{y1:04d}-{m1:02d}-{last_d:02d}"

    tx_filter = ctx["get_clean_tx_filter"]()
    prod_filter = ctx["get_clean_product_filter"]()
    s_stats = compute_sales_stats(tx_filter, prod_filter, start_d, end_d)
    inv_stats = compute_inventory_stats(tx_filter, prod_filter)
    top_prod = s_stats["top_3_products"][0] if s_stats.get("top_3_products") else None
    top_text = f"{top_prod['name']} ({top_prod['qty']} sold)" if top_prod else "N/A"

    bullets = [
        f"Orders: {orders:,} | Revenue: {fmt_rs(revenue)} | Gross profit: {fmt_rs(gross)}.",
        f"Total expenses: {fmt_rs(total_exp)} | Net profit: {fmt_rs(net)}.",
        f"Best-selling product: {top_text} | Low-stock items right now: {inv_stats['low_count']}.",
    ]
    if len(target_rows) == 1:
        from routes.question_bank import _detect_month_outlier
        out_note = _detect_month_outlier(ctx, target_rows[0]["ym"])
        if out_note:
            bullets.append(out_note)

    order_word = "order" if orders == 1 else "orders"
    return {
        "reply": ctx["format_owner_reply"](
            f"Business report for {period_label}: {fmt_rs(revenue)} revenue and {fmt_rs(net)} net profit across {orders:,} {order_word}.",
            bullets,
            "Open the Dashboard or Stock Levels tab to drill into product-level restocking.",
        ),
        "agent": "period_summary",
        "data": {
            "period": period_label,
            "orders": orders,
            "revenue": round(revenue, 2),
            "gross_profit": round(gross, 2),
            "total_expenses": round(total_exp, 2),
            "net_profit": round(net, 2),
            "low_stock_count": inv_stats["low_count"],
        },
    }


def _handle_profit_check(msg: str, ctx: Dict[str, Any], mods: Dict[str, Any]) -> dict:
    """Direct yes/no profit handler for 'did we make profit this month' / 'are we in profit'."""
    complete, partial = _get_monthly_finance_rows(ctx)
    all_rows = complete + ([partial] if partial else [])
    if not all_rows:
        return ctx["handle_overview"]()

    tp = mods.get("time_period")
    if tp == "last_month":
        r0 = complete[-1] if complete else all_rows[-1]
    elif tp and re.match(r"^\d{4}-\d{2}$", str(tp)):
        r0 = next((r for r in all_rows if r["ym"] == tp), partial or all_rows[-1])
    elif mods.get("named_month"):
        r0 = next((r for r in all_rows if int(r["order_month"]) == int(mods["named_month"])), partial or all_rows[-1])
    else:
        r0 = partial if partial else all_rows[-1]

    is_partial = partial is not None and r0["ym"] == partial["ym"]
    rev = float(r0.get("monthly_revenue") or 0)
    gross = float(r0.get("gross_profit") or 0)
    recurring = float((r0.get("rent_cost") or 0) + (r0.get("salary_cost") or 0) + (r0.get("marketing_cost") or 0))
    logged = _get_logged_expenses_for_ym(ctx, r0["ym"])
    total_exp = recurring + logged
    net = gross - total_exp
    orders = int(r0.get("total_orders") or 0)

    when_phrase = f"so far in {r0['label']} (month to date)" if is_partial else f"in {r0['label']}"
    if net >= 0:
        headline = f"Yes. Net profit of {fmt_rs(net)} {when_phrase}."
    else:
        headline = f"No. Net loss of {fmt_rs(abs(net))} {when_phrase}."

    order_word = "order" if orders == 1 else "orders"
    bullets = [
        f"Revenue: {fmt_rs(rev)} across {orders:,} {order_word} | Gross profit: {fmt_rs(gross)}.",
        f"Total expenses (rent + salary + marketing + logged): {fmt_rs(total_exp)}.",
        f"Net {'profit' if net >= 0 else 'loss'}: {fmt_rs(net)} ({fmt_rs(gross)} - {fmt_rs(total_exp)}).",
    ]
    return {
        "reply": ctx["format_owner_reply"](
            headline,
            bullets,
            "Compare against previous complete months in the Dashboard Business Overview.",
        ),
        "agent": "profit_check",
        "data": {"period": r0["label"], "net_profit": round(net, 2), "gross_profit": round(gross, 2), "total_expenses": round(total_exp, 2)},
    }


def _handle_low_stock_list(ctx: Dict[str, Any]) -> dict:
    """List ALL products below reorder level sorted by shortage."""
    prod_filter = ctx["get_clean_product_filter"]()
    df = ctx["_sql"](
        f"""
        SELECT product_id, product_name, current_stock, reorder_level,
               (reorder_level - current_stock) AS shortage
        FROM product_inventory
        WHERE {prod_filter} AND current_stock <= reorder_level
        ORDER BY shortage DESC, current_stock ASC, product_name ASC
        """
    )
    if df.empty:
        return {
            "reply": ctx["format_owner_reply"](
                "No products are below their reorder level right now.",
                ["All active products are currently above their reorder threshold."],
                "Keep monitoring top sellers weekly.",
            ),
            "agent": "inventory_restock",
            "data": {"items": []},
        }

    rows = df.to_dict(orient="records")
    lines = [
        f"{r['product_name']}: {int(r['current_stock'])} in stock (reorder level: {int(r['reorder_level'])}, short by {max(0, int(r['shortage']))})"
        for r in rows
    ]
    return {
        "reply": ctx["format_owner_reply"](
            f"{len(rows)} products are at or below their reorder level (sorted by shortage):",
            lines,
            f"Prioritize reordering {rows[0]['product_name']} first.",
        ),
        "agent": "inventory_restock",
        "data": {"products": [r["product_name"] for r in rows], "items": rows},
    }


def _c1_customers_default(msg: str, ctx: Dict[str, Any], hist: Any) -> dict:
    from routes.agents import handle_customer_query
    return handle_customer_query()


def _prev_churn_state(history: Optional[List[Dict[str, Any]]]) -> Tuple[bool, int]:
    """Return (was_prev_churn, next_offset) from conversation history."""
    if not history:
        return False, 0
    # Check most recent assistant turn
    last_asst = None
    for item in reversed(history):
        role = (item.get("role") or "").lower()
        if role == "user":
            continue
        last_asst = item
        break
    if not last_asst:
        return False, 0

    agent = last_asst.get("agent") or ""
    pdata = last_asst.get("data") if isinstance(last_asst.get("data"), dict) else {}
    content = (last_asst.get("content") or last_asst.get("reply") or "").lower()

    is_churn_turn = (
        agent in ("customer_churn", "customer_churn_more")
        or "likely to churn" in content
        or "that's all the customers likely to churn" in content
    )
    if not is_churn_turn:
        return False, 0
    if "next_offset" in pdata:
        return True, int(pdata["next_offset"])
    # Fallback if caller passed content without data
    churn_turns = 0
    for item in reversed(history):
        if (item.get("role") or "").lower() == "user":
            continue
        c = (item.get("content") or item.get("reply") or "").lower()
        a = item.get("agent") or ""
        if a in ("customer_churn", "customer_churn_more") or "likely to churn" in c:
            churn_turns += 1
        else:
            break
    return True, churn_turns * 3


def _handle_customer_churn(
    msg: str,
    ctx: Dict[str, Any],
    hist: Any = None,
    offset: int = 0,
    is_more: bool = False,
) -> dict:
    """Compute customer churn (> 90 days since last order) directly from transactions."""
    tx_filter = ctx["get_clean_tx_filter"]()
    df = ctx["_sql"](
        f"""
        SELECT COALESCE(NULLIF(TRIM(customer_name), ''), customer_id) AS cname,
               MAX(date(order_date)) AS last_date,
               COUNT(DISTINCT order_id) AS orders
        FROM transactions
        WHERE {tx_filter}
          AND customer_name IS NOT NULL
          AND TRIM(customer_name) != ''
          AND LOWER(TRIM(customer_name)) != 'walk-in customer'
        GROUP BY LOWER(TRIM(customer_name))
        """
    )
    if df.empty:
        return {
            "reply": "No order history, churn can't be determined.",
            "agent": "customer_churn_more" if is_more else "customer_churn",
            "data": {"customers": [], "next_offset": offset},
        }

    today = datetime.now().date()
    records: List[Dict[str, Any]] = []
    for _, row in df.iterrows():
        last_str = str(row["last_date"] or "")[:10]
        try:
            last_dt = datetime.strptime(last_str, "%Y-%m-%d").date()
        except Exception:
            continue
        days_since = (today - last_dt).days
        is_churn = days_since > 90
        records.append({
            "name": str(row["cname"]),
            "last_date": last_dt,
            "last_date_fmt": last_dt.strftime("%d %b %Y"),
            "days_since": days_since,
            "is_churn": is_churn,
            "orders": int(row["orders"] or 0),
        })

    if not records:
        return {
            "reply": "No order history, churn can't be determined.",
            "agent": "customer_churn_more" if is_more else "customer_churn",
            "data": {"customers": [], "next_offset": offset},
        }

    # Check if the user asked about a specific customer (only when not a follow-up pagination request)
    if not is_more:
        raw = (msg or "").strip()
        cleaned_name = re.sub(
            r"\b(will|is|are|do|does|did|can|could|would|which|who|what|that|these|those|"
            r"the|a|an|my|our|customer|customers|churn|churning|churned|likely|to|be|"
            r"leave|leaving|lost|inactive|stop|buying|at|risk|check|about|for|please|"
            r"more|give|me|show|next|others|remaining)\b",
            " ",
            raw,
            flags=re.IGNORECASE,
        )
        cleaned_name = re.sub(r"[^\w\s]", " ", cleaned_name)
        cleaned_name = re.sub(r"\s+", " ", cleaned_name).strip()

        if cleaned_name:
            q_low = cleaned_name.lower()
            matches = [r for r in records if q_low in r["name"].lower()]
            if not matches:
                return {
                    "reply": "No customer found with that name.",
                    "agent": "customer_churn",
                    "data": {"query_name": cleaned_name, "matched": []},
                }
            exact = [r for r in matches if r["name"].lower() == q_low]
            target = exact[0] if exact else matches[0]
            if target["is_churn"]:
                line = f"{target['name']}: last order was on {target['last_date_fmt']}, which is more than 90 days ago. Likely to churn."
            else:
                line = f"{target['name']}: last order was on {target['last_date_fmt']}, which is less than 90 days ago. Not likely to churn."
            return {
                "reply": line,
                "agent": "customer_churn",
                "data": {"customer": target["name"], "days_since": target["days_since"], "is_churn": target["is_churn"]},
            }

    # General or paginated churn list: top 3 per page by days inactive
    churn_list = sorted([r for r in records if r["is_churn"]], key=lambda x: x["days_since"], reverse=True)
    total_customers = len(records)
    churn_count = len(churn_list)

    if is_more:
        page = churn_list[offset:offset + 3]
        if not page:
            return {
                "reply": "That's all the customers likely to churn.",
                "agent": "customer_churn_more",
                "data": {"churn_count": churn_count, "total_customers": total_customers, "offset": offset, "next_offset": offset},
            }
        next_offset = offset + len(page)
        remaining = max(0, churn_count - next_offset)
        lines = [
            f"{r['name']}: last order was on {r['last_date_fmt']}, which is more than 90 days ago ({r['days_since']} days). Likely to churn."
            for r in page
        ]
        if remaining > 0:
            lines.append(f"{remaining} more remaining.")
        else:
            lines.append("That's all the customers likely to churn.")
        return {
            "reply": "\n".join(lines),
            "agent": "customer_churn_more",
            "data": {
                "churn_count": churn_count,
                "total_customers": total_customers,
                "offset": offset,
                "next_offset": next_offset,
            },
        }

    # Initial general churn response: top 3 + real counts summary + suggestion
    if churn_count == 0:
        return {
            "reply": f"0 of {total_customers} customers are likely to churn.",
            "agent": "customer_churn",
            "data": {"churn_count": 0, "total_customers": total_customers, "offset": 0, "next_offset": 0},
        }

    top3 = churn_list[:3]
    lines = [
        f"{r['name']}: last order was on {r['last_date_fmt']}, which is more than 90 days ago ({r['days_since']} days). Likely to churn."
        for r in top3
    ]
    if churn_count > 3:
        lines.append(f"{churn_count} of {total_customers} customers are likely to churn. There are still many more, but these are the top 3.")
        lines.append("Ask 'Give me more customers likely to churn' to see the next ones.")
    else:
        lines.append(f"{churn_count} of {total_customers} customers are likely to churn.")

    return {
        "reply": "\n".join(lines),
        "agent": "customer_churn",
        "data": {
            "churn_count": churn_count,
            "total_customers": total_customers,
            "offset": 0,
            "next_offset": len(top3),
        },
    }


def _handle_ranking_query(
    direction: str,
    msg: str,
    ctx: Dict[str, Any],
    mods: Dict[str, Any],
) -> dict:
    """Period-aware product ranking (top or slow) with singular-first formatting."""
    from routes.agents import handle_slow_products, handle_top_products

    if direction == "top":
        res = handle_top_products(msg)
        if mods.get("is_singular") and isinstance(res.get("data"), dict):
            prods = res["data"].get("products") or []
            if prods:
                p0 = prods[0]
                pname = p0.get("name") or p0.get("product_name") or "Unknown"
                res["reply"] = f"Top product: {pname} ({int(p0.get('units_sold', 0)):,} sold).\n\n" + res.get("reply", "")
        return res

    # Slow / bottom ranking (supports period if specified)
    tp = mods.get("time_period")
    if tp and (re.match(r"^\d{4}-\d{2}$", str(tp)) or tp in ("last_month", "this_month")):
        complete, partial = _get_monthly_finance_rows(ctx)
        all_rows = complete + ([partial] if partial else [])
        target = None
        if tp == "last_month" and complete:
            target = complete[-1]
        elif tp == "this_month":
            target = partial or (complete[-1] if complete else None)
        elif re.match(r"^\d{4}-\d{2}$", str(tp)):
            target = next((r for r in all_rows if r["ym"] == tp), None)
        if target:
            y, m = int(target["order_year"]), int(target["order_month"])
            last_d = calendar.monthrange(y, m)[1]
            start_d, end_d = f"{y:04d}-{m:02d}-01", f"{y:04d}-{m:02d}-{last_d:02d}"
            tx_f = ctx["get_clean_tx_filter"]("t")
            prod_f = ctx["get_clean_product_filter"]("p")
            df = ctx["_sql"](
                f"""
                SELECT p.product_id, p.product_name,
                       COALESCE(SUM(CASE WHEN {tx_f} AND date(t.order_date) BETWEEN :s AND :e THEN t.product_count ELSE 0 END), 0) AS units_sold
                FROM product_inventory p
                LEFT JOIN transactions t ON t.product_id = p.product_id
                WHERE {prod_f}
                GROUP BY p.product_id, p.product_name
                ORDER BY units_sold ASC, p.product_name ASC
                LIMIT 5
                """,
                {"s": start_d, "e": end_d},
            )
            if not df.empty:
                rows = df.to_dict(orient="records")
                first = rows[0]
                others = ", ".join(f"{r['product_name']} ({int(r['units_sold'])} sold)" for r in rows[:5])
                headline = (
                    f"{first['product_name']} was the slowest-selling item in {target['label']} ({int(first['units_sold'])} sold)."
                    if mods.get("is_singular")
                    else f"Slowest-selling items in {target['label']}: {others}."
                )
                return {
                    "reply": ctx["format_owner_reply"](
                        headline,
                        [f"Bottom 5 in {target['label']}: {others}."],
                        "Consider bundling slow-moving items with top sellers or running a small discount.",
                    ),
                    "agent": "inventory",
                    "data": {"period": target["label"], "slow_moving": rows},
                }

    res = handle_slow_products()
    if mods.get("is_singular") and isinstance(res.get("data"), dict):
        slow = res["data"].get("slow_moving") or []
        if slow:
            s0 = slow[0]
            res["reply"] = (
                f"Slowest product: {s0.get('product_name')} ({int(s0.get('units_sold', 0))} sold).\n\n"
                + res.get("reply", "")
            )
    return res


EXTRA_BANK_ENTRIES: List[Dict[str, Any]] = [
    {
        "id": "R1",
        "domain": "report",
        "handler_name": "period_summary",
        "handler": handle_period_summary,
        "canonical": "Give me a business report and summary",
        "paraphrases": [
            "give me last month's report",
            "last month report",
            "previous month summary",
            "monthly report",
            "how am I doing",
            "how did I do in October",
            "pichle mahine ka hisaab",
        ],
    },
    {
        "id": "C1",
        "domain": "customer",
        "handler_name": "top_customers",
        "handler": _c1_customers_default,
        "canonical": "Who are my top customers?",
        "paraphrases": [
            "customers",
            "repeat buyers summary",
            "best customers by spend",
            "customer overview",
        ],
    },
]


# ------------------------------------------------------------
# Concept-Based Canonical Question Bank Builder
# ------------------------------------------------------------
def _strip_period_for_concept_derivation(text: str) -> str:
    low = (text or "").lower()
    for _, phrases in PERIOD_PHRASES.items():
        for ph in sorted(phrases, key=len, reverse=True):
            low = re.sub(r"(?<!\w)" + re.escape(ph) + r"(?!\w)", " ", low)
    for m_tok in MONTH_LOOKUP:
        low = re.sub(rf"\b{re.escape(m_tok)}\b", " ", low)
    return re.sub(r"\s+", " ", low).strip()


def _build_concept_bank() -> List[Dict[str, Any]]:
    all_entries = list(QUESTION_BANK) + EXTRA_BANK_ENTRIES
    bank: List[Dict[str, Any]] = []

    for entry in all_entries:
        eid = entry["id"]
        dom = entry["domain"]
        raw_fn_name = getattr(entry["handler"], "__name__", "")
        if entry.get("handler_name"):
            h_name = entry["handler_name"]
        elif raw_fn_name and raw_fn_name != "_handler":
            h_name = raw_fn_name
        else:
            h_name = f"{dom}_{eid.lower()}"
        canonical = entry["canonical"]
        paraphrases = entry["paraphrases"]

        req_concepts = extract_concepts(_strip_period_for_concept_derivation(canonical))
        all_para_concepts: Set[str] = set()
        para_freq: Counter = Counter()
        for p in paraphrases:
            cset = extract_concepts(_strip_period_for_concept_derivation(p))
            all_para_concepts.update(cset)
            for c in cset:
                para_freq[c] += 1

        # If canonical had <= 1 concept, promote concepts appearing in >= 50% of paraphrases
        if len(req_concepts) <= 1 and paraphrases:
            for c, cnt in para_freq.items():
                if cnt >= max(2, len(paraphrases) // 2):
                    req_concepts.add(c)

        opt_concepts = (all_para_concepts - req_concepts)

        # Declarative forbidden concepts to prevent cross-intent collisions
        forb_concepts: Set[str] = set()
        if eid in ("S1", "S2", "S3", "S4", "S5"):
            forb_concepts.update(["FORECAST", "ACCURACY", "RENT", "SALARY"])
        elif eid in ("S6", "S7", "S8", "S9", "S10"):
            forb_concepts.update(["ACCURACY", "RENT", "SALARY", "PROFIT", "NET_PROFIT", "NET_LOSS"])
            if eid != "S10":
                forb_concepts.add("RECOMMEND")
        elif eid in ("S11", "S13", "S14"):
            forb_concepts.update(["REORDER", "RENT", "SALARY"])
        elif dom == "finance" and eid != "F1":
            forb_concepts.update(["REORDER", "LEAD_TIME"])
        elif dom == "inventory":
            forb_concepts.update(["RENT", "SALARY", "ACCURACY", "MODEL"])
        elif eid == "R1":
            forb_concepts.update(["ACCURACY", "MODEL", "REORDER"])

        # Remove any overlap between required/optional and forbidden
        forb_concepts -= req_concepts
        forb_concepts -= opt_concepts

        bank.append(
            {
                "id": eid,
                "domain": dom,
                "handler_name": h_name,
                "handler": entry["handler"],
                "canonical": canonical,
                "paraphrases": paraphrases,
                "required_concepts": sorted(req_concepts),
                "optional_concepts": sorted(opt_concepts),
                "forbidden_concepts": sorted(forb_concepts),
                "requires_product": dom == "inventory",
                "accepts_period": eid in ("R1", "S1", "S2", "S3", "S4", "S5"),
            }
        )

    return bank


KEYWORD_BANK = _build_concept_bank()


# ------------------------------------------------------------
# Slot Extraction (Period + Product + Singular/Compare)
# ------------------------------------------------------------
_PRODUCT_CACHE: Optional[List[Dict[str, str]]] = None


def _get_products_catalog(ctx: Dict[str, Any]) -> List[Dict[str, str]]:
    global _PRODUCT_CACHE
    if _PRODUCT_CACHE is not None:
        return _PRODUCT_CACHE
    try:
        pf = ctx["get_clean_product_filter"]()
        df = ctx["_sql"](f"SELECT product_id, product_name FROM product_inventory WHERE {pf}")
        _PRODUCT_CACHE = df.to_dict(orient="records") if not df.empty else []
    except Exception:
        _PRODUCT_CACHE = []
    return _PRODUCT_CACHE


def _match_product_slot(raw_lower: str, ctx: Dict[str, Any], history: Optional[List[Dict[str, Any]]]) -> Optional[Dict[str, str]]:
    # Direct product ID match (e.g. PROD003)
    m_pid = re.search(r"\bprod\d+\b", raw_lower)
    catalog = _get_products_catalog(ctx)
    if m_pid:
        pid = m_pid.group(0).upper()
        for row in catalog:
            if row["product_id"].upper() == pid:
                return {"product_id": row["product_id"], "product_name": row["product_name"], "match_type": "id"}

    # Fuzzy match against product names using non-generic tokens
    q_tokens = [
        t for t in re.findall(r"[a-z0-9]+", raw_lower)
        if len(t) >= 3 and t not in STOPWORDS and t not in _GENERIC_NON_PRODUCT_WORDS
    ]
    if q_tokens and catalog:
        best_row = None
        best_score = 0.0
        for row in catalog:
            pname_low = row["product_name"].lower()
            p_tokens = [t for t in re.findall(r"[a-z0-9]+", pname_low) if len(t) >= 3]
            if not p_tokens:
                continue
            overlap = sum(1 for qt in q_tokens if any(qt == pt or (len(qt) >= 4 and pt.startswith(qt)) for pt in p_tokens))
            if overlap == 0:
                continue
            # Also check sequence similarity for multi-word product names like "whole wheat"
            seq_sim = difflib.SequenceMatcher(None, " ".join(q_tokens), pname_low).ratio()
            score = overlap * 2.0 + seq_sim
            if overlap >= 2 or (overlap == 1 and any(len(qt) >= 5 for qt in q_tokens)):
                if score > best_score:
                    best_score = score
                    best_row = row
        if best_row and best_score >= 2.2:
            return {"product_id": best_row["product_id"], "product_name": best_row["product_name"], "match_type": "name"}

    # Session context ("this product", "is product")
    if any(p in raw_lower for p in ("this product", "this item", "is product", "yeh item", "that product")) and history:
        for h in reversed(history):
            txt = (h.get("content") or h.get("message") or "").lower()
            if txt:
                for row in catalog:
                    if row["product_name"].lower() in txt or row["product_id"].lower() in txt:
                        return {"product_id": row["product_id"], "product_name": row["product_name"], "match_type": "history"}
    return None


def extract_bank_modifiers(
    message: str,
    ctx: Dict[str, Any],
    history: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    raw_lower = (message or "").lower().strip()
    time_period = None
    n_months = None
    named_month = None
    cleaned_for_scoring = raw_lower

    m_last_n = re.search(r"\blast\s+(\d+)\s+months?\b", raw_lower)
    if m_last_n:
        time_period = "last_n_months"
        n_months = int(m_last_n.group(1))
        cleaned_for_scoring = re.sub(r"\blast\s+\d+\s+months?\b", " ", cleaned_for_scoring)
    else:
        for period_key in (
            "next_three_months", "next_week", "next_month",
            "last_week", "last_month", "this_week", "this_month",
            "yesterday", "today",
        ):
            phrases = sorted(PERIOD_PHRASES.get(period_key, []), key=len, reverse=True)
            matched_ph = next(
                (ph for ph in phrases if re.search(r"(?<!\w)" + re.escape(ph) + r"(?!\w)", raw_lower)),
                None,
            )
            if matched_ph:
                time_period = period_key
                # Strip past/present period phrases so they don't pollute handler concepts; keep future cue if needed
                if period_key in ("last_month", "this_month", "last_week", "this_week", "yesterday", "today"):
                    cleaned_for_scoring = re.sub(
                        r"(?<!\w)" + re.escape(matched_ph) + r"(?:'s)?(?!\w)",
                        " ",
                        cleaned_for_scoring,
                    )
                break

    tokens = re.findall(r"[a-z]+", raw_lower)
    month_hits: List[int] = []
    for tok in tokens:
        if tok in MONTH_LOOKUP and MONTH_LOOKUP[tok] not in month_hits:
            month_hits.append(MONTH_LOOKUP[tok])
    if len(month_hits) == 1 and time_period is None:
        named_month = month_hits[0]
        time_period = f"2026-{named_month:02d}"
        for tok in tokens:
            if tok in MONTH_LOOKUP:
                cleaned_for_scoring = re.sub(rf"\b{re.escape(tok)}\b", " ", cleaned_for_scoring)

    is_compare = len(month_hits) >= 2 and any(
        k in raw_lower for k in ("compare", "compair", "vs", "versus", "better", "between", "difference")
    )
    is_future_period = time_period in ("next_week", "next_month", "next_three_months")
    is_singular = any(
        p in raw_lower
        for p in ("give me the name", "name of the", "which item", "which product", "slowest product", "top product", "best seller", "biggest seller")
    )

    product_slot = _match_product_slot(raw_lower, ctx, history)
    if product_slot and product_slot.get("match_type") == "name":
        for pt in re.findall(r"[a-z0-9]+", product_slot["product_name"].lower()):
            if len(pt) >= 4 and pt not in _GENERIC_NON_PRODUCT_WORDS:
                cleaned_for_scoring = re.sub(rf"\b{re.escape(pt)}\b", " ", cleaned_for_scoring)

    return {
        "time_period": time_period,
        "n_months": n_months,
        "named_month": named_month,
        "month_hits": month_hits,
        "is_compare": is_compare,
        "is_future_period": is_future_period,
        "is_singular": is_singular,
        "product": product_slot,
        "cleaned_for_scoring": re.sub(r"\s+", " ", cleaned_for_scoring).strip(),
    }


def _tfidf_scores_by_id(message: str) -> Dict[str, float]:
    vec = _VECTORIZER.transform([(message or "").lower().strip()])
    sims = cosine_similarity(vec, _MATRIX)[0]
    by_id: Dict[str, float] = {}
    for row_i, sim in enumerate(sims):
        q_idx = _META[row_i][0]
        qid = QUESTION_BANK[q_idx]["id"]
        if qid not in by_id or sim > by_id[qid]:
            by_id[qid] = float(sim)
    return by_id


def _score_entry_concepts(
    entry: Dict[str, Any],
    user_concepts: Set[str],
    tfidf_sim: float,
) -> Tuple[float, Dict[str, Any]]:
    req = set(entry["required_concepts"])
    opt = set(entry["optional_concepts"])
    forb = set(entry["forbidden_concepts"])

    matched_req = user_concepts & req
    matched_opt = user_concepts & opt
    forbidden_hit = user_concepts & forb
    missing_req = req - user_concepts

    concept_score = (
        3.0 * len(matched_req)
        + 1.0 * len(matched_opt)
        - 3.0 * len(forbidden_hit)
        - 1.5 * len(missing_req)
    )
    final_score = round(max(0.0, concept_score) + 5.0 * tfidf_sim, 4)
    return final_score, {
        "matched_req": sorted(matched_req),
        "matched_opt": sorted(matched_opt),
        "forbidden_hit": sorted(forbidden_hit),
        "missing_req": sorted(missing_req),
        "concept_score": round(concept_score, 2),
        "tfidf_sim": round(tfidf_sim, 4),
    }


def match_keyword_bank(
    message: str,
    ctx: Dict[str, Any],
    history: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    mods = extract_bank_modifiers(message, ctx, history)
    raw_lower = (message or "").lower().strip()

    score_text = mods["cleaned_for_scoring"] or raw_lower
    user_concepts = extract_concepts(score_text)
    # If future time_period was extracted (e.g. "next week") and FORECAST wasn't explicitly matched, add FORECAST
    if mods["is_future_period"] and "FORECAST" not in user_concepts:
        user_concepts.add("FORECAST")

    # ------------------------------------------------------------
    # Rule-based Disambiguations (Requirement 4 + Fix Pass A1-A5)
    # ------------------------------------------------------------
    # 0. Dedicated customer_churn_more follow-up & customer_churn intent (higher priority than top_customers)
    was_prev_churn, prev_next_offset = _prev_churn_state(history)
    more_phrases = ("more customers", "give me more", "show more", "next", "others", "remaining")
    is_more_query = any(re.search(rf"\b{re.escape(p)}\b", raw_lower) for p in more_phrases)
    if is_more_query and (was_prev_churn or "CHURN" in user_concepts or "churn" in raw_lower):
        offset = prev_next_offset if was_prev_churn else 3
        res = _safe_handler_call(_handle_customer_churn, message, ctx, history, offset, True)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 12.5,
            "matched_id": "C2_CHURN_MORE",
            "handler": "customer_churn_more",
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    churn_phrases = ("churn", "churning", "likely to leave", "lost customers", "inactive customers", "stop buying", "at risk customers")
    if "CHURN" in user_concepts or any(p in raw_lower for p in churn_phrases):
        res = _safe_handler_call(_handle_customer_churn, message, ctx, history, 0, False)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 12.0,
            "matched_id": "C2_CHURN",
            "handler": "customer_churn",
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # A1. Yes/no profit check without WHY -> direct _handle_profit_check (never F5)
    is_yes_no_profit = any(
        p in raw_lower
        for p in ("did we make profit", "did i make profit", "are we in profit", "am i in profit", "profit or loss", "in profit", "make a profit")
    )
    if ("PROFIT" in user_concepts or "NET_PROFIT" in user_concepts or "NET_LOSS" in user_concepts) and "WHY" not in user_concepts and is_yes_no_profit:
        res = _safe_handler_call(_handle_profit_check, message, ctx, mods)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 11.0,
            "matched_id": "PROFIT_CHECK",
            "handler": "profit_check",
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # A2. List/show/give me low/running low/out of stock items with NO product named -> _handle_low_stock_list
    has_this_it = bool(re.search(r"\b(this|that)\s+(product|item)\b|\bit\b|\bis product\b|\byeh item\b", raw_lower))
    is_low_stock_list = (
        not mods["product"]
        and not has_this_it
        and ("STOCK" in user_concepts or "REORDER" in user_concepts or "RISK" in user_concepts or "STATUS" in user_concepts)
        and any(p in raw_lower for p in ("running low", "low stock", "low running", "out of stock", "below reorder", "list", "items", "products"))
        and not ("RANK_BOTTOM" in user_concepts or "RANK_TOP" in user_concepts)
    )
    if is_low_stock_list:
        res = _safe_handler_call(_handle_low_stock_list, ctx)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 10.5,
            "matched_id": "LOW_STOCK_LIST",
            "handler": "inventory_restock",
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # A5. Sensitivity handler ("sensitive", "if purchase cost rises/falls X%", "10% rise in purchase cost") -> F8
    if "SENSITIVITY" in user_concepts or ("purchase cost" in raw_lower and ("%" in raw_lower or "rise" in raw_lower or "fall" in raw_lower)):
        f8 = next(e for e in KEYWORD_BANK if e["id"] == "F8")
        res = _safe_handler_call(f8["handler"], message, ctx, history)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 10.5,
            "matched_id": "F8",
            "handler": f8["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # A4. Product + (STOCK/REORDER/DEMAND) + (COMPARE/SUFFICIENT) -> inventory combined assessment (I14 or I3), never sales
    if mods["product"] and (user_concepts & {"STOCK", "REORDER", "DEMAND"}) and (user_concepts & {"COMPARE", "SUFFICIENT"}):
        tid = "I14" if ("COMPARE" in user_concepts or "compare" in raw_lower) else "I3"
        target_e = next(e for e in KEYWORD_BANK if e["id"] == tid)
        res = _safe_handler_call(target_e["handler"], message, ctx, history)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 10.5,
            "matched_id": tid,
            "handler": target_e["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # A3. Compound next-month forecast + target ("sell more or less next month and what target")
    if (
        not mods["product"]
        and mods["time_period"] in ("next_month", "next_three_months")
        and (" and " in raw_lower)
        and ("target" in raw_lower or "goal" in raw_lower)
        and any(w in raw_lower for w in ("more or less", "increase", "decrease", "up or down", "sell"))
    ):
        s9 = next(e for e in KEYWORD_BANK if e["id"] == "S9")
        s10 = next(e for e in KEYWORD_BANK if e["id"] == "S10")
        r9 = _safe_handler_call(s9["handler"], message, ctx, history)
        r10 = _safe_handler_call(s10["handler"], message, ctx, history)
        combined = {
            "reply": f"{r9.get('reply', '')}\n\n{r10.get('reply', '')}",
            "agent": "sales",
            "data": {"direction": r9.get("data"), "target": r10.get("data")},
            "debug": {
                "path": "concept_selector",
                "tier": 1,
                "score": 10.5,
                "matched_id": "S9+S10",
                "handler": f"{s9['handler_name']}+{s10['handler_name']}",
                "period": mods["time_period"],
                "concepts": sorted(user_concepts),
            },
        }
        return {"matched": True, "response": combined, "modifiers": mods}

    if not mods["product"] and mods["time_period"] in ("next_month", "next_three_months") and not (user_concepts & {"STOCK", "REORDER", "DEMAND"}):
        if "target" in raw_lower or "goal" in raw_lower:
            tid = "S10"
        elif any(w in raw_lower for w in ("more or less", "increase", "decrease", "up or down")):
            tid = "S9"
        elif mods["time_period"] == "next_three_months":
            tid = "S8"
        elif "REVENUE" in user_concepts or "sell" in raw_lower:
            tid = "S7"
        else:
            tid = None
        if tid:
            te = next(e for e in KEYWORD_BANK if e["id"] == tid)
            res = _safe_handler_call(te["handler"], message, ctx, history)
            res["debug"] = {
                "path": "concept_selector",
                "tier": 1,
                "score": 10.0,
                "matched_id": tid,
                "handler": te["handler_name"],
                "period": mods["time_period"],
                "concepts": sorted(user_concepts),
            }
            return {"matched": True, "response": res, "modifiers": mods}

    # 1. COMPARE + two months -> S3 month comparison
    if mods["is_compare"] or ("COMPARE" in user_concepts and len(mods["month_hits"]) >= 2):
        s3 = next(e for e in KEYWORD_BANK if e["id"] == "S3")
        res = _safe_handler_call(s3["handler"], message, ctx, history)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 12.0,
            "matched_id": "S3",
            "handler": s3["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # 2. Ranking concepts (RANK_TOP / RANK_BOTTOM) with PRODUCT ("which product/item") & NO named product
    #    (unless STOCK/SUFFICIENT/REORDER is also present, e.g. "is my stock fine for the biggest seller" -> I3)
    if (
        ("RANK_TOP" in user_concepts or "RANK_BOTTOM" in user_concepts)
        and "PRODUCT" in user_concepts
        and not mods["product"]
        and not (user_concepts & {"STOCK", "SUFFICIENT", "REORDER", "DEMAND", "LEAD_TIME"})
    ):
        direction = "bottom" if "RANK_BOTTOM" in user_concepts else "top"
        res = _safe_handler_call(_handle_ranking_query, direction, message, ctx, mods)
        h_name = "slow_products" if direction == "bottom" else "top_products"
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": 10.0,
            "matched_id": "RANK_BOTTOM" if direction == "bottom" else "RANK_TOP",
            "handler": h_name,
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # 3. REPORT + period (or REPORT alone without EXPENSE/STOCK/MODEL/ACCURACY/RISK) -> period_summary (R1)
    if "REPORT" in user_concepts and not (user_concepts & {"EXPENSE", "STOCK", "MODEL", "ACCURACY", "REORDER", "RISK"}):
        r1 = next(e for e in KEYWORD_BANK if e["id"] == "R1")
        tier = 1 if (mods["time_period"] or len(user_concepts) >= 2) else 2
        res = _safe_handler_call(r1["handler"], message, ctx, history, mods)
        if tier == 2:
            related = [
                "What is my total revenue across all months?",
                "Why do I have gross profit but a net loss?",
            ]
            res["reply"] = (
                f"I understood this as: {r1['canonical']}.\n\n"
                f"{res.get('reply', '')}\n\n"
                f"Related questions:\n" + "\n".join(f"• {q}" for q in related)
            )
            res["suggestions"] = related
        res["debug"] = {
            "path": "concept_selector",
            "tier": tier,
            "score": 9.0 if tier == 1 else 4.0,
            "matched_id": "R1",
            "handler": r1["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # ------------------------------------------------------------
    # Concept Overlap + Secondary TF-IDF Scoring
    # ------------------------------------------------------------
    tfidf_map = _tfidf_scores_by_id(message)
    scored: List[Tuple[Dict[str, Any], float, Dict[str, Any]]] = []

    for entry in KEYWORD_BANK:
        sc, detail = _score_entry_concepts(entry, user_concepts, tfidf_map.get(entry["id"], 0.0))

        # Rule 4 disambiguation boosts (do not override concept overlap, only resolve ties cleanly)
        if mods["product"] and entry["requires_product"]:
            sc += 1.5
            if ("FORECAST" in user_concepts or mods["time_period"] in ("next_month", "next_week")) and entry["id"] in ("I1", "I2"):
                sc += 2.0
        if (user_concepts & {"ACCURACY", "MODEL", "FACTORS"}) and entry["id"] in ("S11", "S13", "S14", "F3"):
            sc += 1.5

        scored.append((entry, sc, detail))

    scored.sort(key=lambda x: x[1], reverse=True)
    best_entry, best_score, best_detail = scored[0]
    second_entry, second_score, _ = scored[1]

    def _invoke(entry: Dict[str, Any]) -> dict:
        if entry["id"] == "R1":
            return _safe_handler_call(entry["handler"], message, ctx, history, mods)
        return _safe_handler_call(entry["handler"], message, ctx, history)

    margin = best_score - second_score
    all_req_matched = len(best_detail["missing_req"]) == 0 and len(best_detail["matched_req"]) > 0
    same_handler_runner = best_entry["handler_name"] == second_entry["handler_name"]

    # Tier 1: Direct answer — strong concept match, no missing required concepts, clear lead
    if best_score >= 4.5 and all_req_matched and (margin >= 0.5 or same_handler_runner):
        res = _invoke(best_entry)
        res["debug"] = {
            "path": "concept_selector",
            "tier": 1,
            "score": round(best_score, 4),
            "matched_id": best_entry["id"],
            "handler": best_entry["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # Tier 2: Partial match (missing required concepts) or close runner-up
    if best_score >= 2.2 and (len(best_detail["matched_req"]) >= 1 or best_detail["tfidf_sim"] >= 0.35):
        related = [e["canonical"] for e, _, _ in scored if e["id"] != best_entry["id"]][:2]
        res = _invoke(best_entry)
        clean_canon = best_entry["canonical"].rstrip("?.")
        res["reply"] = (
            f"I understood this as: {clean_canon}.\n\n"
            f"{res.get('reply', '')}\n\n"
            f"Related questions:\n" + "\n".join(f"• {q}" for q in related)
        )
        res["suggestions"] = related
        res["debug"] = {
            "path": "concept_selector",
            "tier": 2,
            "score": round(best_score, 4),
            "matched_id": best_entry["id"],
            "handler": best_entry["handler_name"],
            "period": mods["time_period"],
            "concepts": sorted(user_concepts),
        }
        return {"matched": True, "response": res, "modifiers": mods}

    # One-concept safety net before fallback
    for c in sorted(user_concepts):
        if c in SAFETY_NET_CONCEPT_DEFAULTS:
            tid = SAFETY_NET_CONCEPT_DEFAULTS[c]
            target_entry = next(e for e in KEYWORD_BANK if e["id"] == tid)
            related = [e["canonical"] for e, _, _ in scored if e["id"] != tid][:2]
            res = _invoke(target_entry)
            clean_canon = target_entry["canonical"].rstrip("?.")
            res["reply"] = (
                f"I understood this as: {clean_canon}.\n\n"
                f"{res.get('reply', '')}\n\n"
                f"Related questions:\n" + "\n".join(f"• {q}" for q in related)
            )
            res["suggestions"] = related
            res["debug"] = {
                "path": "concept_safety_net",
                "tier": 2,
                "score": round(best_score, 4),
                "matched_id": target_entry["id"],
                "handler": target_entry["handler_name"],
                "period": mods["time_period"],
                "concepts": sorted(user_concepts),
            }
            return {"matched": True, "response": res, "modifiers": mods}

    return {
        "matched": False,
        "best_score": round(best_score, 4),
        "modifiers": mods,
        "concepts": sorted(user_concepts),
    }


def export_selector_report_markdown(
    robustness_rows: Optional[List[Dict[str, Any]]] = None,
    worked_examples: Optional[List[Dict[str, Any]]] = None,
    path: Path = SELECTOR_REPORT_PATH,
) -> None:
    lines: List[str] = [
        "# MIRAI Concept-Based Chatbot Selector Report",
        "",
        "## (a) Concept Lexicon Summary",
        "",
        "| Concept | Synonym Count | 5 Sample Synonyms |",
        "|---|---:|---|",
    ]
    for cname, syns in CONCEPT_LEXICON.items():
        samples = ", ".join(syns[:5]).replace("|", "\\|")
        lines.append(f"| `{cname}` | {len(syns)} | {samples} |")

    lines.extend([
        "",
        "## (b) Canonical Questions & Derived Concepts",
        "",
        "| ID | Domain | Handler | Required Concepts | Optional Concepts | Forbidden Concepts |",
        "|---|---|---|---|---|---|",
    ])
    for item in KEYWORD_BANK:
        req = ", ".join(item["required_concepts"]) or "-"
        opt = ", ".join(item["optional_concepts"]) or "-"
        forb = ", ".join(item["forbidden_concepts"]) or "-"
        lines.append(
            f"| {item['id']} | {item['domain']} | `{item['handler_name']}` | {req} | {opt} | {forb} |"
        )

    if robustness_rows is not None:
        total_v = sum(r["total"] for r in robustness_rows)
        total_ok = sum(r["correct"] for r in robustness_rows)
        pct = (100.0 * total_ok / total_v) if total_v else 0.0
        lines.extend([
            "",
            f"## (c) Robustness Test Results ({total_ok}/{total_v} = {pct:.1f}%)",
            "",
            "| ID | Handler | Variants Tested | Correct | % Correct |",
            "|---|---|---:|---:|---:|",
        ])
        for r in robustness_rows:
            rpct = 100.0 * r["correct"] / r["total"] if r["total"] else 0.0
            lines.append(f"| {r['id']} | `{r['handler']}` | {r['total']} | {r['correct']} | {rpct:.1f}% |")

    if worked_examples:
        lines.extend([
            "",
            "## (d) 5 Worked Examples",
            "",
            "| User Message | Extracted Concepts | Matched Canonical | Tier | Handler |",
            "|---|---|---|---:|---|",
        ])
        for ex in worked_examples[:5]:
            msg = str(ex["message"]).replace("|", "\\|")
            cons = ", ".join(ex["concepts"]) or "-"
            canon = str(ex["matched_canonical"]).replace("|", "\\|")
            lines.append(f"| {msg} | {cons} | {canon} | {ex['tier']} | `{ex['handler']}` |")

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# Keep legacy report updated as well
export_selector_report_markdown()
