"""
Verification suite for the Chatbot Fix Pass:
Runs all 28 Q&A questions from the user's checklist and prints handler, tier, and first 3 lines.
"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from routes.agents import ChatRequest, chat

QA_QUESTIONS = [
    "restock cheese slices",
    "what is my total revenue across all months?",
    "did we make profit this month",
    "give me the list low running items",
    "Give me last month's report",
    "last month's report PDF",
    "last month's report in one file",
    "which expense categories are pressuring profit the most?",
    "who are my top customers?",
    "what will my revenue be next week?",
    "what is my average monthly revenue?",
    "which month had the highest and lowest revenue?",
    "how many units should I reorder for groundnut oil?",
    "which item was least sold in October?",
    "how accurate is the sales prediction model?",
    "current stock of toor dal",
    "why do I have gross profit but a net loss?",
    "how has my revenue changed over recent months?",
    "what is the lead-time demand for sunflower oil?",
    "which factors influence the sales predictions most?",
    "why is next week revenue predicted to increase or decrease?",
    "which forecasting model performed best in evaluation?",
    "will we sell more or less next month and what target should we set?",
    "compare current stock, reorder level and predicted demand for whole wheat atta",
    "expense pressure",
    "should I prioritize sales volume or cutting expenses?",
    "what happens if there is a 10% rise in purchase cost in October?",
    "give me a complete inventory analysis for sugar",
    "give me a complete inventory analysis for macbook",
    "is my current cost structure sustainable?",
]


def main() -> None:
    failures = []
    for idx, q in enumerate(QA_QUESTIONS, 1):
        resp = chat(ChatRequest(message=q, history=[]))
        dbg = resp.get("debug", {})
        handler = dbg.get("handler") or resp.get("agent")
        tier = dbg.get("tier") or "-"
        reply = resp.get("reply", "")
        if "no such column" in reply.lower() or "traceback" in reply.lower():
            failures.append((q, "SQL/stack trace error"))
        if "?." in reply:
            failures.append((q, "Double punctuation '?.' found"))
        lines = [ln for ln in reply.splitlines() if ln.strip()][:3]
        print(f"{idx:02d}. Q: {q!r}")
        print(f"    handler={handler} | tier={tier}")
        for ln in lines:
            print(f"    | {ln}")
    print(f"\nTotal Q&A tested: {len(QA_QUESTIONS)} | Failures: {len(failures)}")
    if failures:
        for f in failures:
            print("  FAIL:", f)


if __name__ == "__main__":
    main()
