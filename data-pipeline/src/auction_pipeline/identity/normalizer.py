"""Name normalization helpers for identity candidate matching."""

from __future__ import annotations

import re
import unicodedata

_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_WHITESPACE_RE = re.compile(r"\s+")


def normalize_name(raw_name: str) -> str:
    """Normalize a player name for candidate matching without mutating raw source text."""
    decomposed = unicodedata.normalize("NFKD", raw_name)
    ascii_text = decomposed.encode("ascii", "ignore").decode("ascii")
    cleaned = _NON_ALNUM_RE.sub(" ", ascii_text.lower())
    return _WHITESPACE_RE.sub(" ", cleaned).strip()
