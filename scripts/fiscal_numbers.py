"""Number normalization from FiscalQA Pro's scorer (scripts/score_nuggets.py), copied so results are
scored exactly as the paper scores them.

Copyright (c) 2026 The FiscalQA Pro Authors. MIT License:
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above
copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
"""
import re
import unicodedata

NUM = re.compile(r"\d+(?:\.\d+)?")


def normalize(text):
    if not text:
        return ""
    t = unicodedata.normalize("NFKC", text).lower()
    t = re.sub(r"(\d+)\s*(?:1/3|⅓)", lambda m: f"{int(m.group(1)) + 1/3:.4f}", t)
    t = re.sub(r"(?<=\d)[\s\u00a0\u202f\.](?=\d{3}\b)", "", t)
    t = re.sub(r"(?<=\d),(?=\d)", ".", t)
    return t


def parse_numbers(text):
    return [float(x) for x in NUM.findall(text)]
