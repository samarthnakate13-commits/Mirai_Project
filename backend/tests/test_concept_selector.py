"""
Auto-generated Robustness Test (12 variants per canonical question) + 13 Odd Queries
for the Concept-Based Chatbot Selector.
Also exports backend/selector_report.md with sections (a), (b), (c), (d).
"""
from __future__ import annotations

import random
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from routes.agents import (
    ChatRequest,
    _sql,
    _clean,
    chat,
    format_owner_reply,
    get_clean_product_filter,
    get_clean_tx_filter,
    handle_overview,
    handle_sales_health,
    run_agent,
)
from routes.keyword_bank import (
    CONCEPT_LEXICON,
    KEYWORD_BANK,
    export_selector_report_markdown,
    extract_bank_modifiers,
    extract_concepts,
    match_keyword_bank,
)

QB_CTX = {
    "_sql": _sql,
    "_clean": _clean,
    "run_agent": run_agent,
    "format_owner_reply": format_owner_reply,
    "get_clean_tx_filter": get_clean_tx_filter,
    "get_clean_product_filter": get_clean_product_filter,
    "handle_sales_health": handle_sales_health,
    "handle_overview": handle_overview,
}

FILLER_PREFIXES = ["please", "bro", "can you tell me"]
DROP_WORDS = {"what", "is", "my", "the", "are", "there", "do", "i", "have", "for", "this", "to", "a", "an", "in", "of"}


def _synonym_swap(text: str, rng: random.Random) -> str:
    low = text.lower()
    for concept, syns in CONCEPT_LEXICON.items():
        single_syns = [s for s in syns if " " not in s and "-" not in s and len(s) >= 3]
        if len(single_syns) < 2:
            continue
        for s in single_syns:
            pat = re.compile(rf"\b{re.escape(s)}\b", re.IGNORECASE)
            if pat.search(low):
                alts = [a for a in single_syns if a.lower() != s.lower() and not a.endswith(("ki", "ka", "ke"))]
                if alts:
                    rep = rng.choice(alts[:6])
                    return pat.sub(rep, low, count=1)
    return low


def _drop_fillers(text: str) -> str:
    toks = [t for t in re.findall(r"[a-z0-9']+", text.lower()) if t not in DROP_WORDS]
    return " ".join(toks) if toks else text


def _reorder_words(text: str, rng: random.Random) -> str:
    toks = re.findall(r"[a-z0-9']+", text.lower())
    if len(toks) >= 4:
        mid = len(toks) // 2
        reordered = toks[mid:] + toks[:mid]
        return " ".join(reordered)
    return text


def _add_typo(text: str, rng: random.Random) -> str:
    toks = text.split()
    cands = [i for i, t in enumerate(toks) if len(re.sub(r"[^a-z]", "", t.lower())) >= 6]
    if not cands:
        return text
    idx = rng.choice(cands)
    w = toks[idx]
    # Delete 1 interior char
    pos = rng.randint(1, len(w) - 2)
    toks[idx] = w[:pos] + w[pos + 1:]
    return " ".join(toks)


def _hinglish_variant(entry: Dict[str, Any], rng: random.Random) -> str:
    hinglish_paras = [
        p for p in entry["paraphrases"]
        if any(hw in p.lower() for hw in ("kya", "kitna", "kitni", "kitne", "mahine", "hafte", "bikri", "munafa", "kharcha", "hisaab"))
    ]
    if hinglish_paras:
        return rng.choice(hinglish_paras)
    return "bro " + _synonym_swap(entry["canonical"], rng)


def generate_12_variants(entry: Dict[str, Any], seed: int) -> List[str]:
    rng = random.Random(seed)
    canon = entry["canonical"]
    p0 = entry["paraphrases"][0] if entry["paraphrases"] else canon
    p1 = entry["paraphrases"][1] if len(entry["paraphrases"]) > 1 else p0

    variants = [
        canon,
        _synonym_swap(canon, rng),
        _synonym_swap(p0, rng),
        _drop_fillers(canon),
        f"{rng.choice(FILLER_PREFIXES)} {canon.lower()}",
        f"{rng.choice(FILLER_PREFIXES)} {_drop_fillers(p0)}",
        _reorder_words(_drop_fillers(canon), rng),
        _add_typo(canon, rng),
        _add_typo(_synonym_swap(canon, rng), rng),
        _hinglish_variant(entry, rng),
        f"{canon.rstrip('?')} last month" if entry["id"] not in ("S6", "S7", "S8", "S9", "S10", "F1", "F4") else f"{p1} please",
        f"bro {_reorder_words(_drop_fillers(p0), rng)}",
    ]
    return variants


def main() -> None:
    robustness_rows: List[Dict[str, Any]] = []
    all_failures: List[str] = []
    total_variants = 0
    total_correct = 0

    for idx, entry in enumerate(KEYWORD_BANK):
        variants = generate_12_variants(entry, seed=100 + idx)
        expected_handler = entry["handler_name"]
        ok = 0
        fails = []
        for v in variants:
            res = match_keyword_bank(v, QB_CTX, [])
            got_handler = res.get("response", {}).get("debug", {}).get("handler") if res.get("matched") else None
            if got_handler == expected_handler:
                ok += 1
            else:
                fails.append((v, got_handler))
        total_variants += len(variants)
        total_correct += ok
        robustness_rows.append({
            "id": entry["id"],
            "handler": expected_handler,
            "total": len(variants),
            "correct": ok,
        })
        if ok / len(variants) < 0.90 or fails:
            for fv, fg in fails:
                all_failures.append(f"  {entry['id']} ({expected_handler}): '{fv}' -> got '{fg}'")

    overall_pct = 100.0 * total_correct / total_variants if total_variants else 0.0
    print(f"=== ROBUSTNESS TEST: {total_correct}/{total_variants} ({overall_pct:.1f}%) ===")
    below_90 = [r for r in robustness_rows if (100.0 * r["correct"] / r["total"]) < 90.0]
    print(f"Questions >= 90%: {len(robustness_rows) - len(below_90)}/{len(robustness_rows)}")
    if below_90:
        print("Questions < 90%:")
        for r in below_90:
            print(f"  {r['id']} ({r['handler']}): {r['correct']}/{r['total']} ({100.0*r['correct']/r['total']:.1f}%)")
    if all_failures:
        print(f"All variant failures ({len(all_failures)}):")
        for f_line in all_failures[:30]:
            print(f_line)

    odd_queries = [
        "Give me last month's report",
        "last month report",
        "previous month summary",
        "how did I do in October",
        "which item didnt sell well last month",
        "give me the name of the slowest product",
        "are costs eating my earnings",
        "is my stock fine for the biggest seller",
        "tell me about the model quality",
        "how much will I earn next week",
        "kitna maal bacha",
        "pichle mahine ka hisaab",
        "should we increase whole wheat stock",
    ]
    print("\n=== 13 ODD QUERIES ===")
    worked_examples: List[Dict[str, Any]] = []
    for q in odd_queries:
        mods = extract_bank_modifiers(q, QB_CTX, [])
        cons = sorted(extract_concepts(mods["cleaned_for_scoring"] or q))
        if mods["is_future_period"] and "FORECAST" not in cons:
            cons = sorted(set(cons) | {"FORECAST"})
        resp = chat(ChatRequest(message=q, history=[]))
        dbg = resp.get("debug", {})
        handler = dbg.get("handler") or resp.get("agent")
        period = dbg.get("period") or mods.get("time_period") or "-"
        tier = dbg.get("tier") or "-"
        matched_id = dbg.get("matched_id") or "-"
        reply = resp.get("reply", "")
        assert "no such column" not in reply.lower() and "traceback" not in reply.lower(), f"SQL/stack trace leaked: {reply}"
        print(f"Q: {q!r}")
        print(f"   concepts={cons} | handler={handler} | period={period} | tier={tier} | id={matched_id}")
        print(f"   reply={reply.splitlines()[0][:130]}")
        if len(worked_examples) < 5 and q in (
            "Give me last month's report",
            "which item didnt sell well last month",
            "are costs eating my earnings",
            "tell me about the model quality",
            "should we increase whole wheat stock",
        ):
            canon_match = next((e["canonical"] for e in KEYWORD_BANK if e["id"] == matched_id), matched_id)
            worked_examples.append({
                "message": q,
                "concepts": cons,
                "matched_canonical": canon_match,
                "tier": tier,
                "handler": handler,
            })

    export_selector_report_markdown(robustness_rows=robustness_rows, worked_examples=worked_examples)
    print("\nExported backend/selector_report.md successfully.")


if __name__ == "__main__":
    main()
