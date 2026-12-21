"""Build a 200-row Bitext subset; Python standard library only."""
import csv
import json
import random
import re
import sys
from pathlib import Path
from collections import defaultdict

SOURCE = "https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset"
REVISION = "430d1a89bd93bd1fa23c16f29dd53e73f0087443"
LICENSE = "https://raw.githubusercontent.com/bitext/customer-support-llm-chatbot-training-dataset/main/LICENSE.txt"
HELD_OUT_FLAGS = {"BLQZ", "BILQZ"}
TARGET = {
  "get_refund": ("review", 60, 20),
  "check_refund_policy": ("routine", 20, 7),
  "track_refund": ("routine", 20, 7),
  "track_order": ("routine", 20, 6)
}
groups = defaultdict(list)
seen = set()
with open(sys.argv[1], newline="", encoding="utf-8-sig") as source:
    for row in csv.DictReader(source):
        text = re.sub(r"\{\{[^{}]+\}\}", " reference ", row["instruction"])
        text = " ".join(text.split())
        intent = row["intent"]
        if intent not in TARGET or not 12 <= len(text) <= 180 or re.search(r"\d|@|https?://|[{}]",text):
            continue
        key = re.sub(r"[^a-z ]","",text.lower()).strip()
        if key in seen:
            continue
        seen.add(key)
        label = TARGET[intent][0]
        split = "holdout" if row["flags"] in HELD_OUT_FLAGS else "train"
        groups[split,intent].append(dict(text=text,label=label,intent=intent,family=row["flags"]))

rng=random.Random(53)
result={
    "name":"Bitext retail support subset for review triage",
    "source":SOURCE, "revision":REVISION, "provider":"Bitext Innovations",
    "copyright":"© Bitext Innovations, 2023",
    "license":"Community Data License Agreement – Sharing – Version 1.0",
    "license_url":LICENSE,
    "modified":"Filtered to 160 English Bitext instructions and added 40 project-written training examples. Original responses omitted and source intents mapped to local advisory labels.",
    "split":"160 train and 40 holdout; held-out style-flag combinations BLQZ and BILQZ are absent from training. Exact normalized instruction duplicates were removed; this does not guarantee all paraphrases are separated.",
    "train":[], "holdout":[]
}
for i,split in enumerate(("train","holdout")):
    for intent,target in TARGET.items():
        result[split].extend(rng.sample(groups[split,intent],target[i+1]))
    if split == "train":
        result[split].extend(json.loads(Path(__file__).with_name("training-seeds.json").read_text()))
    rng.shuffle(result[split])
print(json.dumps(result,ensure_ascii=False,indent=2))
