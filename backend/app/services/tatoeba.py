"""Tatoeba example sentences, mirroring scripts/seed/07_tatoeba_examples.mjs."""

from datetime import datetime, timezone
import logging
import re
from typing import Any

import httpx


logger = logging.getLogger(__name__)
TATOEBA_API_URL = "https://api.tatoeba.org/v1/sentences"
CANDIDATES = 20
MAX_SENTENCE_CHARS = 40


class TatoebaError(Exception):
    """Network/HTTP failure: the caller must leave the column NULL to retry later."""


def _sentence_url(sentence_id: int) -> str:
    return f"https://tatoeba.org/en/sentences/show/{sentence_id}"


def _phrase_query(word: str) -> str:
    """Escape ManticoreSearch syntax; @text avoids matching furigana transcriptions."""
    escaped = re.sub(r'[\\"()|\-!@~/^$=<*?&]', lambda m: "\\" + m.group(0), word)
    return f'@text "{escaped}"'


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _usable_translation(sentence: dict[str, Any]) -> dict[str, Any] | None:
    return next(
        (t for t in sentence.get("translations") or [] if t.get("license") != "PROBLEM" and t.get("text")),
        None,
    )


def _pick_sentence(word: str, sentences: list[dict[str, Any]]) -> dict[str, Any] | None:
    usable = [
        s for s in sentences
        if s.get("license") != "PROBLEM"
        and word in (s.get("text") or "")
        and _usable_translation(s) is not None
    ]
    min_chars = max(len(word) + 5, 8)
    return (
        next((s for s in usable if min_chars <= len(s["text"]) <= MAX_SENTENCE_CHARS), None)
        or next((s for s in usable if len(s["text"]) <= MAX_SENTENCE_CHARS), None)
        or (usable[0] if usable else None)
    )


def _to_example(sentence: dict[str, Any]) -> dict[str, Any]:
    translation = _usable_translation(sentence)
    furigana = next(
        (t.get("text") for t in sentence.get("transcriptions") or [] if t.get("script") == "Hrkt"),
        None,
    )
    return {
        "found": True,
        "source": "tatoeba",
        "checked_at": _now(),
        "sentence": {
            "id": sentence["id"],
            "text": sentence["text"],
            "furigana": furigana,
            "author": sentence.get("owner"),
            "license": sentence.get("license"),
            "url": _sentence_url(sentence["id"]),
        },
        "translation": {
            "id": translation["id"],
            "text": translation["text"],
            "author": translation.get("owner"),
            "license": translation.get("license"),
            "url": _sentence_url(translation["id"]),
        },
    }


def fetch_tatoeba_example(japanese: str) -> dict[str, Any]:
    """Return the found / not-found object; raise TatoebaError on network or HTTP errors."""
    params = {
        "lang": "jpn",
        "q": _phrase_query(japanese),
        "sort": "relevance",
        "limit": str(CANDIDATES),
        "trans:lang": "eng",
        "trans:is_direct": "yes",
        "showtrans": "matching",
        "is_orphan": "no",
        "is_unapproved": "no",
        "include": "transcriptions",
    }
    try:
        with httpx.Client(
            timeout=httpx.Timeout(5.0, connect=2.0),
            headers={
                "User-Agent": "JapanApp (vocabulary example sentences)",
                "Accept": "application/json",
            },
        ) as client:
            response = client.get(TATOEBA_API_URL, params=params)
            response.raise_for_status()
            sentences = response.json().get("data") or []
    except (httpx.HTTPError, ValueError, AttributeError) as exc:
        raise TatoebaError(type(exc).__name__) from exc

    sentence = _pick_sentence(japanese, sentences)
    if sentence is None:
        return {"found": False, "source": "tatoeba", "checked_at": _now()}
    return _to_example(sentence)
