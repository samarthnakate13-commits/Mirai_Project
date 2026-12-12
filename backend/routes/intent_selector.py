import difflib
import json
import os
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

UNMATCHED_LOG_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "unmatched_queries.json",
)

FILLER_WORDS = {
    "the", "is", "are", "am", "was", "were", "a", "an", "my", "me", "i",
    "to", "for", "of", "in", "on", "at", "and", "or", "do", "does", "did",
    "can", "could", "would", "please", "tell", "give", "show", "about",
    "with", "from", "that", "these", "those", "our", "your", "any", "some",
    "bhai", "yaar", "hai", "hain", "ka", "ki", "ke", "ko", "se", "pe",
    "mein", "batao", "bata", "karo", "kya", "mera", "meri", "mere", "humara",
}

STEM_MAP = {
    "sold": "sell",
    "selling": "sell",
    "sells": "sell",
    "sales": "sell",
    "sale": "sell",
    "profits": "profit",
    "profitable": "profit",
    "expenses": "expense",
    "expense": "expense",
    "spending": "spend",
    "spent": "spend",
    "spends": "spend",
    "customers": "customer",
    "customer": "customer",
    "buyers": "buyer",
    "products": "product",
    "product": "product",
    "items": "item",
    "stocks": "stock",
    "stocked": "stock",
    "stocking": "stock",
    "restocking": "restock",
    "restocked": "restock",
    "reordering": "reorder",
    "reordered": "reorder",
    "predicting": "predict",
    "prediction": "predict",
    "predicted": "predict",
    "forecasting": "forecast",
    "forecasted": "forecast",
    "forecasts": "forecast",
    "performing": "perform",
    "performance": "perform",
    "performed": "perform",
    "running": "run",
    "buying": "buy",
    "bought": "buy",
    "earning": "earn",
    "earnings": "earn",
    "earned": "earn",
    "increasing": "increase",
    "increased": "increase",
    "losing": "loss",
    "lost": "loss",
    "orders": "order",
    "ordered": "order",
    "bills": "bill",
    "billed": "bill",
    "costs": "cost",
}


def stem_token(tok: str) -> str:
    if tok in STEM_MAP:
        return STEM_MAP[tok]
    if len(tok) > 5 and tok.endswith("ing"):
        return tok[:-3]
    if len(tok) > 4 and tok.endswith("ed"):
        return tok[:-2]
    if len(tok) > 4 and tok.endswith("s") and not tok.endswith("ss"):
        return tok[:-1]
    return tok


def normalize_text(text: str) -> Dict[str, Any]:
    raw_lower = (text or "").lower().strip()
    cleaned = re.sub(r"[^\w\s]", " ", raw_lower)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    all_tokens = cleaned.split() if cleaned else []
    filtered_tokens = [t for t in all_tokens if t not in FILLER_WORDS]
    stemmed_tokens = [stem_token(t) for t in filtered_tokens]
    stemmed_phrase = " ".join(stem_token(t) for t in all_tokens)
    return {
        "raw_lower": raw_lower,
        "cleaned": cleaned,
        "all_tokens": all_tokens,
        "tokens": filtered_tokens,
        "stemmed_tokens": stemmed_tokens,
        "stemmed_phrase": stemmed_phrase,
    }


# ------------------------------------------------------------
# Intent Registry
# ------------------------------------------------------------
INTENT_REGISTRY: Dict[str, Dict[str, Any]] = {
    "sales": {
        "label": "Sales summary",
        "sample_query": "How are my sales?",
        "strong": [
            "how are my sales",
            "how is my sales",
            "sales summary",
            "sales health",
            "sales doing",
            "total sales",
            "total revenue",
            "sales history",
            "past sales",
            "revenue",
            "kitna becha",
            "bikri",
        ],
        "supporting": ["sell", "becha", "turnover", "revenue"],
        "negative": [
            "profit", "munafa", "earn", "income", "left after", "bacha",
            "expense", "kharcha", "spend", "rent", "salary", "electricity", "maintenance",
            "forecast", "predict", "will i", "next week", "future",
            "today", "aaj",
            "top product", "selling most", "best seller", "most sold", "sabse zyada",
            "bad performing", "slow", "worst", "not selling", "dead stock",
            "customer", "what if", "suppose",
        ],
    },
    "profit": {
        "label": "Profit & money left",
        "sample_query": "What is my profit this month?",
        "strong": [
            "profit",
            "munafa",
            "net profit",
            "gross profit",
            "left after expenses",
            "money left",
            "earnings",
            "income",
            "kamai",
            "fayda",
            "kitna bacha",
        ],
        "supporting": ["earn", "margin", "net", "bacha"],
        "negative": [
            "forecast", "predict", "will i", "next week", "what if", "suppose",
        ],
    },
    "expenses": {
        "label": "Expenses & spending",
        "sample_query": "How much did I spend this month?",
        "strong": [
            "expenses",
            "how much did i spend",
            "did i spend",
            "my expenses",
            "monthly expenses",
            "kharcha",
            "kitna kharcha",
            "spending",
            "electricity",
            "maintenance",
            "salary",
            "marketing",
        ],
        "supporting": ["spend", "bill", "paid", "outflow", "cost"],
        "negative": [
            "rent", "kiraya", "left after expenses", "profit", "munafa", "what if", "customer",
        ],
    },
    "rent_share": {
        "label": "Rent spending share",
        "sample_query": "Am I spending too much on rent?",
        "strong": [
            "too much on rent",
            "rent share",
            "spending on rent",
            "rent cost",
            "rent",
            "kiraya",
        ],
        "supporting": ["lease", "shop rent"],
        "negative": ["what if", "forecast", "predict"],
    },
    "inventory_low_stock": {
        "label": "Low-stock items",
        "sample_query": "Which items are running low?",
        "strong": [
            "running low",
            "low on stock",
            "low stock",
            "out of stock",
            "stock left",
            "stock kam",
            "kam stock",
            "khatam hone wala",
            "empty stock",
        ],
        "supporting": ["inventory", "shortage", "low", "khatam"],
        "negative": [
            "increase stock", "should i increase", "restock", "reorder",
            "most sold", "top selling", "bad performing", "slow", "dead stock",
        ],
    },
    "restock_advice": {
        "label": "Restock advice",
        "sample_query": "What should I restock?",
        "strong": [
            "what should i restock",
            "restock",
            "reorder",
            "need to order",
            "increase stock",
            "buy more stock",
            "order more",
            "stock of most sold",
            "kya mangwana hai",
            "stock badhana",
        ],
        "supporting": ["order", "supply", "replenish", "most sold"],
        "negative": [
            "not selling", "slow", "bad performing", "dead stock",
            "low on stock", "out of stock", "stock kam", "running low",
        ],
    },
    "top_products": {
        "label": "Top-selling products",
        "sample_query": "What is selling most?",
        "strong": [
            "selling most",
            "sold most",
            "selling best",
            "best seller",
            "best sellers",
            "top product",
            "top products",
            "top selling",
            "highest selling",
            "most sold",
            "sabse zyada bika",
            "sabse jyada bika",
            "fast moving",
        ],
        "supporting": ["bestseller", "popular", "bika"],
        "negative": [
            "increase stock", "restock", "reorder",
            "bad performing", "slow", "worst", "not selling", "dead stock",
            "customer",
        ],
    },
    "bad_products": {
        "label": "Slow / bad performing products",
        "sample_query": "Which products are bad performing?",
        "strong": [
            "bad performing",
            "worst product",
            "worst selling",
            "not selling",
            "slow moving",
            "slow product",
            "dead stock",
            "nahi bik raha",
            "kam bikne wala",
            "least sold",
        ],
        "supporting": ["slow", "worst", "poor", "unsold", "dead"],
        "negative": ["top product", "selling most", "best seller", "running low"],
    },
    "top_customers": {
        "label": "Top customers",
        "sample_query": "Who are my top customers?",
        "strong": [
            "top customer",
            "top customers",
            "best customer",
            "repeat customer",
            "repeat buyer",
            "loyal customer",
            "who buys most",
            "customer spend",
            "customer spending",
            "customer",
            "grahak",
        ],
        "supporting": ["buyer", "clients", "repeat"],
        "negative": ["churn", "retention", "predict"],
    },
    "today_summary": {
        "label": "Today's sales",
        "sample_query": "Kitna becha aaj?",
        "strong": [
            "kitna becha aaj",
            "aaj ka",
            "aaj ki sales",
            "today sales",
            "today summary",
            "today orders",
            "today",
            "aaj",
        ],
        "supporting": ["aajkal"],
        "negative": ["profit", "munafa", "earn", "income", "yesterday", "kal", "next week", "forecast"],
    },
    "overview": {
        "label": "Business overview",
        "sample_query": "Give me a business overview",
        "strong": [
            "business overview",
            "overview",
            "business health",
            "risk report",
            "overall summary",
            "how is my business",
            "poora hisaab",
            "sab kuch batao",
        ],
        "supporting": ["summary", "health", "risk", "overall"],
        "negative": ["today", "aaj", "rent"],
    },
    "forecast": {
        "label": "Sales & profit forecast",
        "sample_query": "What will my revenue be next week?",
        "strong": [
            "forecast",
            "predict",
            "will i sell",
            "what will my revenue",
            "next week revenue",
            "next week sales",
            "next month sales",
            "upcoming demand",
            "aane wale hafte",
        ],
        "supporting": ["future", "expected", "projection", "demand", "next week", "will i"],
        "negative": ["restock", "increase stock", "what if", "suppose"],
    },
    "what_if": {
        "label": "What-if scenario",
        "sample_query": "What if I raise prices by 10%?",
        "strong": [
            "what if",
            "suppose",
            "if i increase",
            "if i decrease",
            "if i cut",
            "if i raise",
            "scenario",
            "agar main",
        ],
        "supporting": ["simulate", "hypothetical", "what happens if"],
        "negative": [],
    },
}

SCORE_THRESHOLD = 2.0
AMBIGUITY_MARGIN = 0.15  # Top two within 15% triggers "Did you mean:"

DEFAULT_FALLBACK_CHIPS = [
    "How are my sales?",
    "Which items are running low?",
    "What is my profit this month?",
    "What is selling most?",
    "How much did I spend this month?",
]


def _build_single_vocab() -> List[str]:
    vocab = set()
    for cfg in INTENT_REGISTRY.values():
        for kw in cfg["strong"] + cfg["supporting"]:
            for tok in kw.split():
                st = stem_token(tok)
                if len(st) >= 4:
                    vocab.add(st)
    return sorted(vocab)


_SINGLE_VOCAB = _build_single_vocab()


def extract_modifiers(
    message: str,
    db_products: Optional[List[str]] = None,
    db_categories: Optional[List[str]] = None,
) -> Dict[str, Any]:
    raw_lower = (message or "").lower()
    time_period = None

    if any(p in raw_lower for p in ["next week", "agle hafte"]):
        time_period = "next_week"
    elif any(p in raw_lower for p in ["next month", "agle mahine"]):
        time_period = "next_month"
    elif any(p in raw_lower for p in ["this week", "is hafte"]):
        time_period = "this_week"
    elif any(p in raw_lower for p in ["this month", "is mahine", "current month"]):
        time_period = "this_month"
    elif any(p in raw_lower for p in ["yesterday", "kal"]):
        time_period = "yesterday"
    elif any(p in raw_lower for p in ["today", "aaj"]):
        time_period = "today"

    matched_product = None
    matched_category = None

    if db_products:
        for prod in sorted(db_products, key=len, reverse=True):
            if prod and len(prod) >= 3 and prod.lower() in raw_lower:
                matched_product = prod
                break

    if db_categories:
        for cat in sorted(db_categories, key=len, reverse=True):
            if cat and len(cat) >= 3 and cat.lower() in raw_lower:
                matched_category = cat
                break

    use_top_products = any(
        p in raw_lower for p in ["most sold", "top selling", "best selling", "selling most", "top product"]
    )

    return {
        "time_period": time_period,
        "product": matched_product,
        "category": matched_category,
        "use_top_products": use_top_products,
    }


def _phrase_matches(phrase: str, norm: Dict[str, Any]) -> bool:
    p_tokens = phrase.split()
    p_stemmed = " ".join(stem_token(t) for t in p_tokens)
    if len(p_tokens) > 1:
        return (
            phrase in norm["cleaned"]
            or p_stemmed in norm["stemmed_phrase"]
        )
    st = stem_token(phrase)
    if phrase in norm["all_tokens"] or st in norm["stemmed_tokens"]:
        return True
    # Fuzzy match only for typo tokens not already in known vocabulary
    if len(st) >= 4:
        for tok in norm["stemmed_tokens"]:
            if (
                len(tok) >= 4
                and tok not in _SINGLE_VOCAB
                and difflib.SequenceMatcher(None, tok, st).ratio() >= 0.8
            ):
                return True
    return False


def score_intents(message: str) -> List[Tuple[str, float]]:
    norm = normalize_text(message)
    scores: Dict[str, float] = {}

    for intent_name, cfg in INTENT_REGISTRY.items():
        score = 0.0
        matched_phrases: List[str] = []

        # Strong keywords (weight 3; multi-word phrases get +1.5 bonus)
        for kw in cfg["strong"]:
            if _phrase_matches(kw, norm):
                bonus = 1.5 if " " in kw else 0.0
                score += 3.0 + bonus
                matched_phrases.append(kw)

        # Supporting keywords (weight 1; multi-word phrases get +0.5 bonus)
        for kw in cfg["supporting"]:
            if kw in matched_phrases:
                continue
            if _phrase_matches(kw, norm):
                bonus = 0.5 if " " in kw else 0.0
                score += 1.0 + bonus

        # Negative keywords reduce score
        for neg in cfg["negative"]:
            if _phrase_matches(neg, norm):
                score -= 2.5 if " " in neg else 2.0

        scores[intent_name] = round(max(0.0, score), 3)

    ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
    return ranked


def log_unmatched_query(message: str, best_intent: Optional[str], score: float) -> None:
    try:
        records: List[Dict[str, Any]] = []
        if os.path.exists(UNMATCHED_LOG_PATH):
            with open(UNMATCHED_LOG_PATH, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, list):
                    records = loaded
        records.append(
            {
                "text": message,
                "best_intent": best_intent,
                "score": round(float(score), 3),
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        # Keep latest 500 entries
        records = records[-500:]
        with open(UNMATCHED_LOG_PATH, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2, ensure_ascii=False)
    except Exception:
        pass


def read_unmatched_queries() -> List[Dict[str, Any]]:
    if not os.path.exists(UNMATCHED_LOG_PATH):
        return []
    try:
        with open(UNMATCHED_LOG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception:
        return []


def select_intent(
    message: str,
    db_products: Optional[List[str]] = None,
    db_categories: Optional[List[str]] = None,
    log_misses: bool = True,
) -> Dict[str, Any]:
    modifiers = extract_modifiers(message, db_products=db_products, db_categories=db_categories)
    ranked = score_intents(message)
    top_intent, top_score = ranked[0]
    second_intent, second_score = ranked[1]

    if top_score < SCORE_THRESHOLD:
        if log_misses:
            log_unmatched_query(message, top_intent if top_score > 0 else None, top_score)
        return {
            "decision": "fallback",
            "intent": "unknown",
            "score": top_score,
            "second_intent": second_intent,
            "second_score": second_score,
            "modifiers": modifiers,
            "suggestions": DEFAULT_FALLBACK_CHIPS,
        }

    # Check if top two are within 15% of each other
    if second_score >= SCORE_THRESHOLD and (top_score - second_score) / top_score <= AMBIGUITY_MARGIN:
        if log_misses:
            log_unmatched_query(message, top_intent, top_score)
        opt1 = INTENT_REGISTRY[top_intent]
        opt2 = INTENT_REGISTRY[second_intent]
        return {
            "decision": "ambiguous",
            "intent": "ambiguous",
            "score": top_score,
            "second_intent": second_intent,
            "second_score": second_score,
            "modifiers": modifiers,
            "options": [
                {"intent": top_intent, "label": opt1["label"], "query": opt1["sample_query"]},
                {"intent": second_intent, "label": opt2["label"], "query": opt2["sample_query"]},
            ],
            "suggestions": [opt1["sample_query"], opt2["sample_query"]],
        }

    return {
        "decision": "matched",
        "intent": top_intent,
        "score": top_score,
        "second_intent": second_intent,
        "second_score": second_score,
        "modifiers": modifiers,
        "suggestions": [],
    }
