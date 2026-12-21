"""Extract model inputs from every row of the pinned Bitext CSV."""
import csv
import json
import sys
from collections import Counter
counts = Counter()
informational = {"track_refund", "check_refund_policy", "track_order", "delivery_options", "delivery_period"}
with open(sys.argv[1], newline="", encoding="utf-8-sig") as source:
    for row in csv.DictReader(source):
        text = row["instruction"].strip()
        intent = row["intent"]
        if not text or not intent:
            raise ValueError("A dataset row is missing its instruction or intent.")
        label = "review" if intent == "get_refund" else "routine" if intent in informational else "other"
        counts[intent] += 1
        print(json.dumps({"text":text,"label":label,"intent":intent},ensure_ascii=False))
assert len(counts) == 27, counts
