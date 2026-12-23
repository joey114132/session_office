# 세션 만들기, 닫기, 재개에 쓰는 순수 함수: 닫힌 세션 목록, 폴더 검사, 에이전트 시작 인자
import json
import os
import re

from office.state import _NOISE

# how the owner starts these agents by hand (shell function `claude`, alias `codex`)
KINDS = {"claude": ["--dangerously-skip-permissions"], "codex": ["--yolo"]}
# new sessions only: /model in any session rewrites the saved default (user 2026-12-11: "새세션 ... 오푸스에 미디움으로")
NEW = {"claude": ["--model", "opus", "--effort", "medium"]}
_SID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_TITLE = re.compile(r'"type":"ai-title","aiTitle":("(?:[^"\\]|\\.)*")')
_CUSTOM = re.compile(r'"type":"custom-title","customTitle":("(?:[^"\\]|\\.)*")')  # a branched session has only this
_ENTRY = re.compile(r'"entrypoint":"([a-z-]+)"')
_CWD = re.compile(r'"cwd":("(?:[^"\\]|\\.)*")')


# what the chat composer may attach: declared type -> extension of the stored file (all of them can be shown back by /api/file)
UPLOAD_EXT = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif",
              "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
              "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/mp4": ".m4a", "audio/ogg": ".ogg"}




def upload_name(content_type, stamp: str, rand: str, filename: str = "") -> str:
    """File name for an attachment, or '' for a kind we do not take. Only the extension of `filename` is ever used."""
    ctype = str(content_type or "").split(";")[0].strip().lower()
    ext = UPLOAD_EXT.get(ctype) or (".pdf" if ctype == "application/pdf" else "")
    if not ext:  # any other file is taken too (user 2026-12-21); only a short alphanumeric extension of the name survives
        tail = os.path.splitext(str(filename or "").replace("\\", "/").rsplit("/", 1)[-1])[1].lower()
        ext = tail if re.fullmatch(r"\.[a-z0-9]{1,12}", tail) else ".bin"
    return f"{stamp}-{rand}{ext}"


# folders a file copied in the file manager may be pasted from (user 2026-12-21: "다운로드 폴더에서 세션 채팅들로 복붙")
LOCAL_DIRS = ("Downloads", "다운로드", "Pictures", "사진", "Desktop", "바탕화면")


def local_upload_source(ref: str, home: str) -> str:
    """Real path of a pasted file:// URI or absolute path when it is a regular file inside LOCAL_DIRS, else ''."""
    from urllib.parse import unquote, urlparse
    ref = str(ref or "").strip()
    if ref.startswith("file://"):
        ref = unquote(urlparse(ref).path)
    if not ref.startswith("/"):
        return ""
    real = os.path.realpath(ref)  # symlinks and ".." resolved before the folder check
    roots = [os.path.realpath(os.path.join(home, d)) for d in LOCAL_DIRS]
    if not any(real.startswith(r + os.sep) for r in roots) or not os.path.isfile(real):
        return ""
    return real


def valid_sid(sid) -> bool:
    return isinstance(sid, str) and bool(_SID.fullmatch(sid))


def valid_cwd(path, home: str) -> str:
    """Real path of an existing folder at or under `home`, or '' (a link that leads outside does not count)."""
    if not isinstance(path, str) or not path:
        return ""
    real, base = os.path.realpath(path), os.path.realpath(home)
    return real if os.path.isdir(real) and (real == base or real.startswith(base + os.sep)) else ""


def agent_args(kind, resume: str = ""):
    """Arguments for `herdr agent start ... -- <args>`; None for an unknown kind or a session id that is not one."""
    if kind not in KINDS or (resume and (kind != "claude" or not valid_sid(resume))):
        return None
    return KINDS[kind] + (["--resume", resume] if resume else NEW.get(kind, []))


def agent_name() -> str:
    """A fresh name herdr accepts for an agent (lowercase letters, digits, '-', '_'; the tab label carries the real name)."""
    return "office-" + os.urandom(4).hex()


def clean_label(text, limit: int = 40) -> str:
    """One printable line for a tab label."""
    s = " ".join("".join(c if c.isprintable() else " " for c in str(text or "")).split())
    return s[:limit] or "세션"


def _first_user_text(head: str) -> str:
    for line in head.split("\n"):
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if isinstance(d, dict) and d.get("type") == "user" and not d.get("isMeta"):
            c = (d.get("message") or {}).get("content")
            if isinstance(c, list):
                c = " ".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
            if isinstance(c, str) and c.strip() and not c.lstrip().startswith(("<", "●") + _NOISE):  # harness notices are not the owner's words
                return c.strip()
    return ""


def describe(path: str, sid: str, mtime: float, size: int) -> dict | None:
    """{sid, title, cwd, mtime, kb} of one transcript, or None when it is not a session the owner can reopen."""
    try:
        with open(path, "rb") as fh:
            head = fh.read(200_000).decode("utf-8", "replace")
            entry = _ENTRY.search(head)
            if entry and entry.group(1) != "cli":
                return None
            fh.seek(max(0, size - 400_000))
            tail = fh.read().decode("utf-8", "replace")
    except OSError:
        return None
    titles = _TITLE.findall(tail) or _TITLE.findall(head) or _CUSTOM.findall(tail) or _CUSTOM.findall(head)
    cwd = _CWD.search(head) or _CWD.search(tail)
    title = json.loads(titles[-1]) if titles else _first_user_text(head)
    if not title:
        return None  # nothing was ever said in it
    cwd = json.loads(cwd.group(1)) if cwd else ""
    if not cwd or any(part.startswith(".") for part in cwd.split("/")):
        return None  # a session can only be resumed from its own folder; hidden folders belong to tools
    return {"sid": sid, "title": clean_label(title, 60), "cwd": cwd, "mtime": int(mtime), "kb": size // 1024}


def history(root: str, live: set, limit: int = 30, min_bytes: int = 20_000) -> list[dict]:
    """Closed Claude sessions under `root` (~/.claude/projects), newest first: [{sid, title, cwd, mtime, kb}].

    Only top-level transcripts count (subagent transcripts live one folder deeper). Sessions with next to nothing
    in them are left out, and so are sessions a program started (entrypoint other than "cli": summarizers, observers).
    The title is the last one Claude gave the session, else its first prompt.
    """
    found = []
    try:
        projects = list(os.scandir(root))
    except OSError:
        return []
    for proj in projects:
        if not proj.is_dir():
            continue
        try:
            files = list(os.scandir(proj.path))
        except OSError:
            continue
        for f in files:
            sid = f.name[:-6]
            if not f.name.endswith(".jsonl") or not valid_sid(sid) or sid in live:
                continue
            st = f.stat()
            if st.st_size >= min_bytes:
                found.append((st.st_mtime, st.st_size, sid, f.path))
    out = []
    for mtime, size, sid, path in sorted(found, reverse=True):
        if len(out) >= limit:
            break
        h = describe(path, sid, mtime, size)
        if h:
            out.append(h)
    return out
