import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app
from routes.intent_selector import select_intent, UNMATCHED_LOG_PATH


TEST_CASES = [
    # 6 known failures from spec
    ("which items are running low", "inventory_low_stock"),
    ("bad performing products", "bad_products"),
    ("kitna becha aaj", "today_summary"),
    ("profit this month", "profit"),
    ("am I spending too much on rent", "rent_share"),
    ("should I increase stock of most sold items for next month", "restock_advice"),

    # Sales (English + Hinglish + typos)
    ("how are my sales", "sales"),
    ("how is my sales doing", "sales"),
    ("give me total sales", "sales"),
    ("kitna becha", "sales"),
    ("total revenue this month", "sales"),
    ("sales summary", "sales"),

    # Profit (English + Hinglish + typos)
    ("what is my profit", "profit"),
    ("profit today", "profit"),
    ("prfit this month", "profit"),
    ("how much munafa did I make", "profit"),
    ("money left after expenses", "profit"),
    ("net earnings this month", "profit"),

    # Expenses & Rent share
    ("how much did I spend this month", "expenses"),
    ("what are my monthly expenses", "expenses"),
    ("kitna kharcha hua", "expenses"),
    ("electricity bill this month", "expenses"),
    ("expnses summary", "expenses"),
    ("rent share of total spending", "rent_share"),
    ("is my kiraya too high", "rent_share"),

    # Inventory low stock & Restock advice
    ("items low on stock", "inventory_low_stock"),
    ("stock kam hai kya", "inventory_low_stock"),
    ("anything out of stock", "inventory_low_stock"),
    ("inventry running low", "inventory_low_stock"),
    ("what should I restock", "restock_advice"),
    ("what do I need to reorder", "restock_advice"),
    ("kya mangwana hai", "restock_advice"),

    # Top products & Bad products
    ("what is selling most", "top_products"),
    ("who are my best sellers", "top_products"),
    ("sabse zyada bika kya", "top_products"),
    ("top selling items", "top_products"),
    ("worst selling products", "bad_products"),
    ("dead stock items", "bad_products"),
    ("items not selling at all", "bad_products"),

    # Top customers
    ("who are my top customers", "top_customers"),
    ("repeat buyers summary", "top_customers"),
    ("custmer spending report", "top_customers"),

    # Today summary
    ("today sales", "today_summary"),
    ("aaj ka hisaab", "today_summary"),

    # Overview, Forecast & What-if
    ("give me a business overview", "overview"),
    ("business health summary", "overview"),
    ("what will my revenue be next week", "forecast"),
    ("forcast sales for next week", "forecast"),
    ("what if I raise prices by 10%", "what_if"),
]


def run_suite():
    passed = 0
    failures = []

    for query, expected in TEST_CASES:
        res = select_intent(query, log_misses=False)
        got = res["intent"]
        if got == expected:
            passed += 1
        else:
            failures.append((query, expected, got, res.get("score"), res.get("second_intent"), res.get("second_score")))

    total = len(TEST_CASES)
    rate = (passed / total) * 100
    print(f"Intent Test Suite: {passed}/{total} passed ({rate:.1f}%)")
    if failures:
        print("Failures:")
        for q, exp, got, s1, s2_int, s2 in failures:
            print(f"  - {q!r}: expected={exp}, got={got} (score={s1}, second={s2_int}:{s2})")

    assert rate >= 90.0, f"Pass rate {rate:.1f}% is below 90%"

    # Verify modifier differentiation: profit this month vs profit today
    p_month = select_intent("profit this month", log_misses=False)
    p_today = select_intent("profit today", log_misses=False)
    assert p_month["modifiers"]["time_period"] == "this_month"
    assert p_today["modifiers"]["time_period"] == "today"

    # Verify HTTP endpoints via TestClient
    client = TestClient(app)

    r_month = client.post("/agents/chat", json={"message": "profit this month"}).json()
    r_today = client.post("/agents/chat", json={"message": "profit today"}).json()
    assert r_month["reply"] != r_today["reply"], "profit this month and profit today must return different results"

    # Verify fallback & unmatched logging + GET /agents/unmatched
    r_unk = client.post("/agents/chat", json={"message": "asdfghjkl qwerty"}).json()
    assert r_unk.get("suggestions") and len(r_unk["suggestions"]) >= 4

    r_unmatched = client.get("/agents/unmatched")
    assert r_unmatched.status_code == 200
    assert r_unmatched.json()["count"] >= 1

    # Verify the 5 existing core chatbot questions
    core_questions = [
        "How are my sales?",
        "What is selling most?",
        "What should I restock?",
        "How much did I spend?",
        "Give me a business overview",
    ]
    print("\n5 Core Questions Check:")
    for q in core_questions:
        resp = client.post("/agents/chat", json={"message": q})
        assert resp.status_code == 200
        body = resp.json()
        assert body.get("reply"), f"Empty reply for {q}"
        print(f"  [OK] {q} -> agent={body.get('agent')} | {body['reply'].splitlines()[0]}")


if __name__ == "__main__":
    run_suite()
