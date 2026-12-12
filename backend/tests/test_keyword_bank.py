import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app
from routes.question_bank import QUESTION_BANK

SHORT_AND_ODD = [
    "Give me last month's report",
    "last month report",
    "monthly report",
    "report",
    "summary",
    "how am I doing",
    "sales",
    "profit",
    "stock",
    "expenses",
    "customers",
    "forecast",
    "kitna becha aaj",
    "which items are running low",
    "compare September and October",
    "are costs eating my earnings",
    "is stock fine for the biggest seller",
    "tell me about the model quality",
]


def run_suite():
    client = TestClient(app)

    total = 0
    matched = 0
    failures = []

    for entry in QUESTION_BANK:
        qid = entry["id"]
        domain = entry["domain"]
        variants = [entry["canonical"]] + entry["paraphrases"][:2]
        for idx, q in enumerate(variants):
            qt = q
            hist = []
            if domain == "inventory":
                if idx == 0:
                    qt = q.replace("this product", "Whole Wheat Atta 5kg")
                elif idx == 1:
                    qt = q.replace("product", "Whole Wheat Atta 5kg")
                else:
                    hist = [{"role": "ai", "data": {"product_id": "PROD002", "products": ["Sona Masoori Rice 10kg"]}}]

            r = client.post("/agents/chat", json={"message": qt, "history": hist})
            assert r.status_code == 200
            body = r.json()
            dbg = body.get("debug", {})
            reply = body.get("reply", "")
            total += 1
            if dbg.get("matched_id") == qid:
                matched += 1
            else:
                failures.append((qid, qt, dbg.get("path", "selector"), dbg.get("matched_id"), dbg.get("tier"), reply.splitlines()[0]))

    print(f"45 Canonical + 2 Paraphrases Each: {matched}/{total} ({matched/total*100:.1f}%) exact handler match")
    if failures:
        print(f"Rerouted / Mismatched ({len(failures)}):")
        for f in failures:
            print(" ", f)

    print("\n=== 18 SHORT & ODD QUERIES ===")
    for q in SHORT_AND_ODD:
        hist = [{"role": "ai", "data": {"product_id": "PROD003", "products": ["Whole Wheat Atta 5kg"]}}] if "seller" in q or q == "stock" else []
        r = client.post("/agents/chat", json={"message": q, "history": hist})
        assert r.status_code == 200
        body = r.json()
        dbg = body.get("debug", {})
        lines = [ln.strip() for ln in (body.get("reply") or "").splitlines() if ln.strip()][:2]
        handler = dbg.get("handler") or body.get("agent")
        period = dbg.get("period") or "-"
        tier = dbg.get("tier") or "-"
        print(f"  msg={q!r} | handler={handler} | period={period} | tier={tier} | path={dbg.get('path','selector')}")
        print(f"    L1: {lines[0] if lines else ''}")
        if len(lines) > 1:
            print(f"    L2: {lines[1]}")
        assert "I'm not sure I understood that" not in (body.get("reply") or ""), f"Unexpected fallback for {q}"
        assert "OperationalError" not in (body.get("reply") or ""), f"Raw SQL error for {q}"


if __name__ == "__main__":
    run_suite()
