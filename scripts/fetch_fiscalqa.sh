#!/usr/bin/env bash
# Fetch the FiscalQA Pro release at the exact commit this project was built and evaluated on.
# Data: CC BY 4.0, "FiscalQA Pro / Fiscal-FR-Bench v0 (Talia)"; legislation from Légifrance (DILA), Licence Ouverte / Etalab 2.0.
set -euo pipefail
DEST="${1:-.cache/fiscal-fr-bench}"
SHA=6ca3807d46926f6f5b355d2d435b4baa05300bdf
if [ ! -d "$DEST/.git" ]; then
  git clone --filter=blob:none https://github.com/rosecymbler/fiscal-fr-bench "$DEST"
fi
git -C "$DEST" checkout --quiet "$SHA"
echo "dabd76c9836c75b3d01fee39cbce94b1d67e8ecaf3cd0fcb9304a2946a0c8cb5  $DEST/data/articles_cgi_versioned.parquet" | sha256sum -c -
