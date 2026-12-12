import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app
from routes.question_bank import QUESTION_BANK

ODD_QUESTIONS = [
    "will my money grow soon",
    "is stock fine for the biggest seller",
    "are costs eating my earnings",
    "tell me about the model quality",
    "kya agle mahine bikri badhegi ya ghategi",
    "why am I making gross profit but losing money overall",
    "how much extra Atta should I buy right now",
    "which costs hurt my margin the most",
    "should I focus on selling more or cutting costs",
    "xyzzy qwerty blabla",
]

EXISTING_5 = [
    "How are my sales?",
    "profit this month",
    "which items are running low",
    "bad performing products",
    "kitna becha aaj",
]


def run_tests():
    client = TestClient(app)

    total_qb = 0
    matched_expected = 0
    failures = []

    print("=== 45 CANONICAL + 2 PARAPHRASES EACH (135 QUERIES) ===")
    for entry in QUESTION_BANK:
        qid = entry["id"]
        domain = entry["domain"]
        variants = [entry["canonical"]] + entry["paraphrases"][:2]

        for v_idx, q in enumerate(variants):
            query_text = q
            # For inventory product-specific questions, attach a real product in 2nd paraphrase or test session follow-up
            history = []
            if domain == "inventory":
                if v_idx == 0:
                    query_text = q.replace("this product", "Whole Wheat Atta 5kg")
                elif v_idx == 1:
                    query_text = q.replace("product", "Whole Wheat Atta 5kg")
                else:
                    history = [{"role": "ai", "data": {"product_id": "PROD002", "products": ["Sona Masoori Rice 10kg"]}}]

            resp = client.post("/agents/chat", json={"message": query_text, "history": history})
            assert resp.status_code == 200
            body = resp.json()
            dbg = body.get("debug", {})
            path = dbg.get("path", "selector")
            tier = dbg.get("tier", "-")
            matched_id = dbg.get("matched_id", "-")
            sim = dbg.get("similarity", 0.0)
            lines = [ln.strip() for ln in (body.get("reply") or "").splitlines() if ln.strip()][:2]

            total_qb += 1
            if path == "question_bank" and matched_id == qid:
                matched_expected += 1
            else:
                failures.append((qid, query_text, path, tier, matched_id, sim, lines[0] if lines else ""))

    print(f"\nQuestion Bank Exact Match: {matched_expected}/{total_qb} ({matched_expected/total_qb*100:.1f}%)")
    if failures:
        print(f"Mismatches / Lower-Tier Reroutes ({len(failures)}):")
        for qid, qt, path, tier, mid, sim, l1 in failures:
            print(f"  [{qid}] {qt!r} -> path={path}, tier={tier}, matched={mid}, sim={sim} | {l1[:90]}")

    print("\n=== 10 DELIBERATELY ODD QUESTIONS ===")
    for q in ODD_QUESTIONS:
        hist = [{"role": "ai", "data": {"product_id": "PROD003", "products": ["Whole Wheat Atta 5kg"]}}] if "seller" in q else []
        resp = client.post("/agents/chat", json={"message": q, "history": hist})
        body = resp.json()
        dbg = body.get("debug", {})
        first_line = next((ln.strip() for ln in (body.get("reply") or "").splitlines() if ln.strip()), "")
        print(f"  Q: {q!r}\n     -> path={dbg.get('path','selector')}, tier={dbg.get('tier','-')}, id={dbg.get('matched_id','-')}, sim={dbg.get('similarity',0)}\n     -> {first_line[:110]}")

    print("\n=== 5 EXISTING CORE QUESTIONS ===")
    for q in EXISTING_5:
        resp = client.post("/agents/chat", json={"message": q})
        body = resp.json()
        dbg = body.get("debug", {})
        first_line = next((ln.strip() for ln in (body.get("reply") or "").splitlines() if ln.strip()), "")
        print(f"  Q: {q!r} -> path={dbg.get('path','selector')}, agent={body.get('agent')} | {first_line[:110]}")


if __name__ == "__main__":
    run_tests()
