# 대화 기록 키워드 검색: ripgrep 으로 줄을 고른 뒤 사용자와 Claude 가 한 말만 남긴다
import json
import os
import re
import subprocess
import threading
import unicodedata
from datetime import datetime

from office import manage, state

MIN_CHARS = 2
TIMEOUT = 40
MAX_LINE = 100_000
_SPACE = re.compile(r"\s+")


def words_of(query: str) -> list[str]:
    q = unicodedata.normalize("NFC", str(query or "")).strip()[:100]
    return q.lower().split() if len(q) >= MIN_CHARS else []


def snippet(text: str, words: list[str], width: int = 200) -> str:
    """The part of a message around the first word found, on one line."""
    t = _SPACE.sub(" ", text).strip()
    at = max(0, min((i for i in (t.lower().find(w) for w in words) if i >= 0), default=0) - width // 3)
    return ("…" if at else "") + t[at:at + width] + ("…" if at + width < len(t) else "")


def _lines(root: str, word: str):
    """(path, line) of transcript lines holding `word`, streamed. Subagent transcripts lie deeper and are not read."""
    raw = json.dumps(word, ensure_ascii=False)[1:-1]  # as it is written inside the JSON
    # shortcut: a single message over MAX_LINE is not searched; those lines are images and tool data (13 GB of transcripts), raise it if a long paste is missed
    p = subprocess.Popen(["rg", "-a", "-i", "-F", "-0", "-H", "-N", "--no-heading", "--no-messages", "--no-config", "--no-ignore", "--max-depth", "2",
                          "-j", "4", "-M", str(MAX_LINE), "-g", "*.jsonl", "-e", raw, "--", root], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    stop = threading.Timer(TIMEOUT, p.kill)
    stop.start()
    try:
        for line in p.stdout:
            path, sep, body = line.partition(b"\0")
            # tool calls, their output and harness attachments are most of the bytes: drop them before parsing
            if not sep or b'"tool_use_id":' in body or b'"type":"tool_use"' in body or b'"type":"thinking"' in body:
                continue
            if b'"type":"attachment"' in body and b'"type":"queued_command"' not in body:
                continue
            yield os.fsdecode(path), body.decode("utf-8", "replace")
        if p.wait() < 0:  # killed by the timer: half a result must not read as "not found"
            raise TimeoutError("search took too long")
    finally:
        stop.cancel()
        p.kill()
        p.stdout.close()
        p.wait()


def _ts(value) -> int:
    try:
        return int(datetime.fromisoformat(value).timestamp())
    except (TypeError, ValueError):
        return 0


def find(root: str, query: str, names: dict | None = None, limit: int = 40, per: int = 3) -> list[dict]:
    """Sessions where every word was said in one message, or stands in the title; newest match first.

    [{sid, title, cwd, mtime, kb, count, hits: [{role, ts, id, text}]}]; hits are the newest `per` of `count`.
    `names` are the owner's own session names by session id.
    """
    words, names = words_of(query), names or {}
    if not words:
        return []
    has = lambda text: all(w in text.lower() for w in words)
    hits, count, titled = {}, {}, set()
    for path, line in _lines(root, max(words, key=len)):
        if '"type":"ai-title"' in line[:300] or '"type":"custom-title"' in line[:300]:
            titled.add(path)
            continue
        for m in state._parse(line):
            if has(m["text"]):
                ts = _ts(json.loads(line).get("timestamp"))
                count[path] = count.get(path, 0) + 1
                hits[path] = sorted(hits.get(path, []) + [{"role": m["role"], "ts": ts, "id": m.get("id", ""), "text": snippet(m["text"], words)}],
                                    key=lambda h: h["ts"], reverse=True)[:per]
    named = {s for s, n in names.items() if has(n) and manage.valid_sid(s)}
    if named:
        for proj in os.scandir(root):
            titled |= {p for p in (os.path.join(proj.path, s + ".jsonl") for s in named) if os.path.isfile(p)}
    newest = {p: max((h["ts"] for h in hits.get(p, [])), default=0) or os.path.getmtime(p) for p in titled | set(hits) if os.path.exists(p)}
    out = []
    for path in sorted(newest, key=newest.get, reverse=True):
        if len(out) >= limit:
            break
        sid, st = os.path.basename(path)[:-6], os.stat(path)
        d = manage.describe(path, sid, st.st_mtime, st.st_size) if manage.valid_sid(sid) else None
        if not d:
            continue
        d["title"] = names.get(sid, d["title"])
        if path in hits or has(d["title"]):  # an older title of the session may have matched
            out.append({**d, "count": count.get(path, 0), "hits": hits.get(path, [])})
    return out
