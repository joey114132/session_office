# 폰용 세션 사무실 서버: herdr 세션 상태를 내보내고 프롬프트를 받아 넣는다 (stdlib 만 사용)
import glob
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable
from urllib.parse import parse_qs, unquote, urlparse

from office import accounts, field, herdr, manage, search, state, suggest

log = logging.getLogger("session_office")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONF = os.path.expanduser("~/.config/session_office")
PORT = 8780
ORDER = {"question": 0, "done": 1, "working": 2, "idle": 3}
MAX_PROMPT = 40_000  # characters; x3 bytes of UTF-8 Korean must stay under one argv string (128 KiB)
DISK_KEEP = 20 * 1024**3  # no size limit on attachments (user 2026-12-21 "unlimit the limit"), but never fill the disk: keep 20 GB free
UPLOADS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads")


def request_ok(method: str, host: str | None, page_header: str | None, hosts: set[str]) -> bool:
    """No token (single-user tailnet). Two checks keep other web sites out of the user's browser path:
    the Host must be ours (DNS rebinding) and a POST must carry a header only our page sets (cross-site form)."""
    return host in hosts and (method != "POST" or bool(page_header))


def ack_seq(a: dict) -> int | None:
    """The number an acknowledgement is compared with: the completion counter, or for agents without one
    (codex) the state counter while they are done."""
    seq = a.get("completion_seq")
    if seq is None and a.get("agent_status") == "done":
        seq = a.get("state_change_seq")
    return seq


def seq_to_ack(current: int | None, seen, already: int | None = None) -> int | None:
    """What to record when the page says it showed completion `seen`: never more than exists, never a guess,
    and never less than what was acknowledged before (an old page on another device)."""
    if current is None:
        return None
    seq = seen if isinstance(seen, int) and not isinstance(seen, bool) and 0 <= seen <= current else current
    return max(seq, already) if isinstance(already, int) and already <= current else seq


def remember_new(agents: list[dict], acks: dict) -> None:
    """A pane seen for the first time starts acknowledged, so a server restart does not raise every hand.

    A pane first seen while working is recorded too (as None), so its first finish raises "!" instead of being taken
    as "already there". Panes missing from the list are kept: herdr drops one while its agent restarts.
    shortcut: entries of closed panes stay in acks.json (a few bytes each); prune by age if it ever grows large.
    """
    for a in agents:
        if a["pane_id"] not in acks:
            acks[a["pane_id"]] = a.get("completion_seq")  # a codex-style done seen for the first time stays raised


def busy_sessions(folder: str = os.path.expanduser("~/.claude/sessions")) -> set[str]:
    """Session ids Claude Code itself reports as still running (busy) or waiting on a background shell (shell)."""
    out = set()
    for path in glob.glob(os.path.join(folder, "*.json")):
        try:
            with open(path) as f:
                d = json.load(f)
            if d.get("status") in ("busy", "shell") and os.path.exists(f"/proc/{int(d['pid'])}"):
                out.add(d["sessionId"])
        except (OSError, ValueError, KeyError, TypeError):
            continue  # a file being rewritten, or one left by a dead session
    return out


def pane_sessions(folder: str = os.path.expanduser("~/.claude/sessions")) -> dict[str, str]:
    """pane id -> session id of the interactive Claude Code running in that herdr pane, from Claude's own pid files and
    the process's HERDR_PANE_ID. herdr's own guess can be wrong: a `claude -p` run from inside a session reports its id
    to herdr, and the pane then showed that run's transcript (2026-12-08, pane w9:pG). A claude started by another claude
    in the same pane (nested) is skipped; among the rest the newest start wins."""
    found: dict[str, list[tuple[int, int, str]]] = {}
    for path in glob.glob(os.path.join(folder, "*.json")):
        try:
            with open(path) as f:
                d = json.load(f)
            pid = int(d["pid"])
            if d.get("kind", "interactive") != "interactive" or d.get("entrypoint", "cli") != "cli":  # sdk-cli workers inherit the pane env
                continue
            with open(f"/proc/{pid}/environ", "rb") as f:
                env = dict(kv.split("=", 1) for kv in f.read().decode("utf-8", "replace").split("\0") if "=" in kv)
        except (OSError, ValueError, KeyError, TypeError):
            continue  # dead process, a file being rewritten, or another user's process
        if env.get("HERDR_PANE_ID"):
            found.setdefault(env["HERDR_PANE_ID"], []).append((pid, int(d.get("startedAt") or 0), str(d["sessionId"])))
    out = {}
    for pane, procs in found.items():
        pids = {p for p, _, _ in procs}
        top = [x for x in procs if not (ancestors(x[0]) & pids)] or procs
        out[pane] = max(top, key=lambda x: x[1])[2]
    return out


def ancestors(pid: int) -> set[int]:
    out = set()
    while pid > 1 and len(out) < 64:
        try:
            with open(f"/proc/{pid}/stat") as f:
                pid = int(f.read().rsplit(")", 1)[1].split()[1])
        except (OSError, ValueError, IndexError):
            break
        out.add(pid)
    return out


def fix_sessions(agents: list[dict], panes: dict[str, str]) -> list[dict]:
    """Agents with the session id taken from the pane's own Claude process where herdr's differs."""
    out = []
    for a in agents:
        sid = panes.get(a["pane_id"])
        if a.get("agent") == "claude" and sid and (a.get("agent_session") or {}).get("value") != sid:
            a = {**a, "agent_session": {**(a.get("agent_session") or {}), "value": sid, "source": "pid-file"}}
        out.append(a)
    return out


def mark_open_dialogs(agents: list[dict], get_screen: Callable[[str], str | None], cache: dict,
                      now: float) -> list[dict]:
    """herdr calls a one-question checkbox dialog "done" (seen 2026-12-09); a Claude pane whose screen ends in a live
    dialog is "blocked". A pane without one is read only for 15 s after each status change, so idle panes cost nothing."""
    out = []
    for a in agents:
        if a.get("agent") == "claude" and a.get("agent_status") in ("done", "idle", "working"):  # working: background work still runs while it asks
            key, e = a.get("state_change_seq"), cache.get(a["pane_id"])
            work = a["agent_status"] == "working"  # its status does not change when the question opens: keep looking, every 4 s
            if e and e[0] == key and not e[2] and (now - e[3] < 4 if work else now - e[1] > 15):
                found = False  # a pane showing a dialog is re-read each time: Esc can close it without a status change
            else:
                screen = get_screen(a["pane_id"]) or ""
                found = bool(state.parse_dialog(screen)) and "esc to cancel" in state.screen_tail(screen, 3).lower()  # lower case in newer Claude Code
                cache[a["pane_id"]] = (key, e[1] if e and e[0] == key else now, found, now)
            if found:
                a = {**a, "agent_status": "blocked"}
        out.append(a)
    return out


RESUME_TEXT = "계정을 바꿨습니다. 멈춘 곳에서 그대로 이어서 계속해 주세요."


def model_ids() -> dict[str, str]:
    """Full id each model choice stands for right now ({} when the settings cannot be read: the bare alias still works)."""
    try:
        with open(os.path.expanduser("~/.claude/settings.json")) as f:
            return {**state._MODEL_ARG, **state.alias_ids(json.load(f))}
    except (OSError, ValueError):
        return {}


def limited_panes(agents: list[dict], get_screen: Callable[[str], str | None]) -> list[str]:
    """Panes that stopped on the usage-limit notice and are waiting, i.e. the ones to nudge after an account switch.

    herdr says "working" while background agents remain, though the turn ended at the prompt; and a background agent that
    ran out opens a "Stop and wait for limit to reset" menu that herdr calls blocked (both seen 2026-12-09)."""
    out = []
    for a in agents:
        if a.get("agent") != "claude":
            continue
        screen = get_screen(a["pane_id"]) or ""
        if state.limit_menu(screen) or (still_parked(a, screen) and state.hit_limit(screen)):
            out.append(a["pane_id"])
    return out


def still_parked(a: dict, screen: str) -> bool:
    """A parked session has not moved on: no turn running and no other question open. The status line is no evidence
    here: right after a switch it already shows the new account's healthy quota."""
    if state.limit_menu(screen):
        return True
    if a.get("agent_status") == "blocked" or state.busy_screen(screen):
        return False
    # "working" counts as parked only when the status line is on screen and says no turn runs
    return a.get("agent_status") != "working" or state.parse_setting(screen) is not None


def name_key(a: dict) -> str:
    """What a name the owner gave is stored under: the session id (it survives a resume), else the pane."""
    return (a.get("agent_session") or {}).get("value") or a["pane_id"]


def clean_species(text) -> str:
    """A character id the page sent (the page checks it is a real one); anything odd means random."""
    t = str(text or "")
    return t if re.fullmatch(r"[a-z]{2,20}", t) else ""


def clean_name(text) -> str:
    """One printable line of at most 40 characters; '' means "use the terminal title again"."""
    return manage.clean_label(text, 40) if str(text or "").strip() else ""


def snapshot(agents: list[dict], acks: dict, get_text: Callable[[str], str],
             is_busy: Callable[[str], bool] = lambda sid: False,
             get_prompts: Callable[[str], list[str]] = lambda sid: [],
             get_pets: Callable[[str], int] = lambda sid: 0,
             get_shells: Callable[[str], int] = lambda sid: 0, names: dict | None = None,
             species: dict | None = None) -> list[dict]:
    out, names, species = [], names or {}, species or {}
    for a in agents:
        sid = (a.get("agent_session") or {}).get("value") or ""
        seq = ack_seq(a)
        status = a.get("agent_status") or "unknown"
        needs_text = status != "working" and (status in ("blocked", "done") or (seq is not None and seq != acks.get(a["pane_id"])))
        text = get_text(sid) if (sid and needs_text) else ""
        kind = state.classify(status, seq, acks.get(a["pane_id"]), text, busy=bool(sid) and status != "working" and is_busy(sid))
        out.append({
            "pane": a["pane_id"], "sid": sid[:8], "kind": a.get("agent") or "agent",
            "name": names.get(name_key(a)) or a.get("terminal_title_stripped") or a["pane_id"], "cwd": a.get("cwd") or "",
            "title": a.get("terminal_title_stripped") or a["pane_id"], "renamed": name_key(a) in names,
            "state": kind, "seq": seq, "bubble": state.bubble_text(kind, text),
            "pets": get_pets(sid) if sid else 0,  # background agents still running: drawn as pets around the worker
            "shells": get_shells(sid) if sid else 0,  # background shell commands still running: drawn as cats
            "species": species.get(a["pane_id"], ""),  # character picked when the page made the session; "" = hashed as before
            "field": field.guess(a.get("terminal_title_stripped") or "", a.get("cwd") or "", get_prompts(sid) if sid else []),
        })
    out.sort(key=lambda s: ORDER[s["state"]])
    return out


STATIC = os.path.join(ROOT, "static")
TYPES = {".js": "text/javascript", ".css": "text/css", ".glb": "model/gltf-binary", ".png": "image/png",
         ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json",
         ".woff2": "font/woff2", ".txt": "text/plain",
         ".apk": "application/vnd.android.package-archive", ".webmanifest": "application/manifest+json"}


def list_skills(root: str = os.path.expanduser("~/.claude/skills"), limit: int = 2000) -> list[dict]:
    """Slash 명령 고르기 창에 띄울 스킬 이름과 한 줄 설명. SKILL.md 앞머리의 name, description 만 읽는다."""
    out = []
    try:
        names = sorted(os.listdir(root))
    except OSError:
        return out
    for d in names:
        f = os.path.join(root, d, "SKILL.md")
        try:
            with open(f, encoding="utf-8", errors="replace") as fh:
                head = fh.read(4000)
        except OSError:
            continue
        if not head.startswith("---"):
            continue
        meta, lines = {}, head.split("\n")[1:]
        for i, line in enumerate(lines):
            if line.strip() == "---":
                break
            k, _, v = line.partition(":")
            v = v.strip()
            if v in (">", ">-", "|", "|-"):   # 여러 줄로 쓴 설명은 다음 들여쓴 줄을 쓴다
                v = next((x.strip() for x in lines[i + 1:i + 4] if x.startswith((" ", "\t")) and x.strip()), "")
            if k.strip() in ("name", "description") and v and not line.startswith((" ", "\t")):
                meta[k.strip()] = v.strip("\"'")
        name = meta.get("name") or d
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_:.-]{0,63}", name):
            out.append({"name": name, "desc": meta.get("description", "")[:140]})
        if len(out) >= limit:
            break
    return out


def static_path(url_path: str) -> str:
    """Real path of an existing file under static/ with a served type, or '' (nothing outside static/ is reachable)."""
    if not url_path.startswith("/static/"):
        return ""
    path = os.path.realpath(os.path.join(STATIC, unquote(url_path[len("/static/"):])))
    ok = path.startswith(STATIC + os.sep) and os.path.splitext(path)[1] in TYPES and os.path.isfile(path)
    return path if ok else ""


MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
         ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4",
         ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".ogg": "audio/ogg"}
MEDIA_ROOTS = [os.path.expanduser("~"), "/data", "/tmp/claude-1000"]


def media_path(path: str, roots: list[str] = MEDIA_ROOTS) -> str:
    """Real path of a picture, video or sound file a session mentioned, or ''. Only media types, only under the
    owner's own folders, and a link that points elsewhere is followed before the check."""
    if not path or not os.path.isabs(path) or os.path.splitext(path)[1].lower() not in MEDIA:
        return ""
    real = os.path.realpath(path)
    inside = any(real.startswith(os.path.realpath(r) + os.sep) for r in roots)
    root = next((os.path.realpath(r) for r in roots if real.startswith(os.path.realpath(r) + os.sep)), "")
    parts = real[len(root):].split(os.sep)
    hidden = any(part.startswith(".") and part != ".claude" for part in parts[:-1]) or parts[-1].startswith(".")
    ok = inside and not hidden and os.path.splitext(real)[1].lower() in MEDIA and os.path.isfile(real)
    return real if ok else ""


def byte_range(header: str | None, size: int):
    """(first, last) for a single `Range: bytes=` request, None to send the whole file, or "unsatisfiable"."""
    m = re.fullmatch(r"bytes=(\d*)-(\d*)", header or "")
    if not m or (not m.group(1) and not m.group(2)):
        return None
    if not m.group(1):
        if int(m.group(2)) == 0:
            return "unsatisfiable"
        first, last = max(0, size - int(m.group(2))), size - 1
    else:
        first, last = int(m.group(1)), min(int(m.group(2)) if m.group(2) else size - 1, size - 1)
    return (first, last) if first <= last < size else "unsatisfiable"


_STAMPS: dict = {}  # static folder -> (file times it was computed from, last stamp whose files all parse)
NODE = shutil.which("node") or next((p for p in [os.path.expanduser("~/.local/bin/node")] if os.path.exists(p)), None)


def build_stamp(static: str = STATIC) -> str:
    """Changes whenever a page file changes, so a tab left open can notice it is stale and reload itself.

    While a script file does not parse (someone is in the middle of editing it) the last good stamp is kept:
    a tab that reloaded into a broken build would stay dead, because the reload logic lives in those scripts.
    """
    scripts = sorted(glob.glob(os.path.join(static, "app", "*.js")))
    files = [os.path.join(static, "index.html")] + scripts
    key = "".join(f"{os.path.getmtime(f):.3f}" for f in files if os.path.exists(f))
    seen, good = _STAMPS.get(static, ("", ""))
    if key != seen:
        ok = True
        if NODE:
            for f in scripts:
                with open(f, "rb") as fh:
                    try:
                        ok = subprocess.run([NODE, "--input-type=module", "--check"], stdin=fh, capture_output=True,
                                            timeout=20).returncode == 0
                    except subprocess.TimeoutExpired:
                        ok = False
                if not ok:
                    break
        if ok or not good:
            good = hashlib.md5(key.encode()).hexdigest()[:10]
        _STAMPS[static] = (key, good)
    return good


def transcript_path(sid: str) -> str:
    if not sid or not all(c.isalnum() or c == "-" for c in sid):
        return ""
    hits = (glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl"))
            or glob.glob(os.path.expanduser(f"~/.codex/sessions/*/*/*/rollout-*-{sid}.jsonl")))
    return max(hits, key=os.path.getmtime) if hits else ""


def live_subagents(folder: str, now: float, window: float = 300.0) -> int:
    """Subagents of one session that wrote to their own transcript within `window` seconds (drawn as pets)."""
    try:
        with os.scandir(folder) as it:
            return sum(1 for e in it if e.name.startswith("agent-") and e.name.endswith(".jsonl")
                       and now - e.stat().st_mtime <= window)
    except OSError:
        return 0


class App:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.ack_file = os.path.join(CONF, "acks.json")
        try:
            with open(self.ack_file) as f:
                self.acks = json.load(f)
        except (OSError, ValueError):
            self.acks = {}
        self.species_file = os.path.join(CONF, "species.json")
        try:
            with open(self.species_file) as f:
                self.species = {str(k): clean_species(v) for k, v in json.load(f).items()}
        except (OSError, ValueError, AttributeError):
            self.species = {}
        self.names_file = os.path.join(CONF, "names.json")
        try:
            with open(self.names_file) as f:
                self.names = {str(k): str(v) for k, v in json.load(f).items()}
        except (OSError, ValueError, AttributeError):
            self.names = {}
        self.links_file = os.path.join(CONF, "links.json")  # links each session wrote, kept after they leave the transcript tail
        try:
            with open(self.links_file) as f:
                self.links = {str(k): [{"url": str(l["url"]), "title": str(l.get("title", ""))} for l in v] for k, v in json.load(f).items()}
        except (OSError, ValueError, AttributeError, KeyError, TypeError):
            self.links = {}
        self._cache: tuple[float, list[dict]] = (0.0, [])
        self._msgs: dict = {}
        self._busy: tuple[float, set[str]] = (0.0, set())
        self._pending: dict = {}
        self._quota: tuple = (0.0, None)
        self._setting: dict = {}
        self._history: tuple = (0.0, [])
        self.suggester = suggest.Suggester()
        self.summarizer = suggest.Suggester(suggest.ask_summary)
        self._limited: tuple[float, list[str]] = (0.0, [])
        self.search_lock = threading.Lock()
        self.switch_lock = threading.Lock()  # one switch at a time: the watcher and a manual switch must not interleave
        self.spent_file = os.path.join(CONF, "spent.json")  # when each account last ran out, and the last switch time
        try:
            with open(self.spent_file) as f:
                saved = json.load(f)
        except (OSError, ValueError):
            saved = {}
        self.spent: dict[str, float] = dict(saved.get("spent") or {})
        self.last_switch = float(saved.get("last_switch") or 0.0)
        self.compacted: dict[str, float] = {}  # pane -> when /compact was last sent
        # panes whose limit notice was already there at the last switch, or when this server started: old news
        self.stale: set[str] = set(limited_panes(herdr.list_agents(), herdr.read_screen))
        self.auto: dict | None = None  # the last automatic switch, for the page to announce
        self._dialogs: dict = {}  # pane -> (status seq, first look, dialog on screen), for mark_open_dialogs

    def agents(self) -> list[dict]:
        with self.lock:
            t, a = self._cache
            if time.time() - t > 2.0:
                a = mark_open_dialogs(fix_sessions(herdr.list_agents(), pane_sessions()), herdr.read_screen,
                                      self._dialogs, time.time())
                self._cache = (time.time(), a)
                before = dict(self.acks)
                remember_new(a, self.acks)
                if self.acks != before:
                    self._save()
            return a

    def _save(self) -> None:
        tmp = self.ack_file + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.acks, f)
        os.replace(tmp, self.ack_file)

    def messages(self, sid: str, keep: int, tools: bool = False) -> list[dict]:
        """Transcript messages, re-read only when the file changed."""
        path = transcript_path(sid)
        try:
            st = os.stat(path)
        except OSError:
            return []
        key = (path, keep, tools)
        stamp = (st.st_mtime_ns, st.st_size)
        hit = self._msgs.get(key)
        if not hit or hit[0] != stamp:
            if len(self._msgs) > 200:
                self._msgs.clear()
            hit = (stamp, state.read_messages(path, keep=keep, tools=tools))
            self._msgs[key] = hit
        return hit[1]

    def limited(self, fresh: bool = False) -> list[str]:
        t, panes = self._limited
        if fresh or time.time() - t > 5.0:
            panes = limited_panes(self.agents(), herdr.read_screen)
            self._limited = (time.time(), panes)
        return panes

    def setting(self, pane: str, screen: str = "") -> dict | None:
        """Model and effort of one Claude session as its status line shows them (screen re-read every 5 s)."""
        t, v = self._setting.get(pane, (0.0, None))
        if screen or time.time() - t > 5.0:
            v = state.parse_setting(screen or herdr.read_screen(pane))
            self._setting[pane] = (time.time(), v)
        return v

    def history(self, fresh: bool = False) -> list[dict]:
        """Closed Claude sessions that can be resumed (scan cached for a minute)."""
        t, h = self._history
        if fresh or time.time() - t > 60.0:
            live = {(a.get("agent_session") or {}).get("value") for a in self.agents()}
            h = manage.history(os.path.expanduser("~/.claude/projects"), live)
            self._history = (time.time(), h)
        return [{**x, "title": self.names.get(x["sid"], x["title"])} for x in h]  # a name the owner gave stays after closing

    def search(self, query: str) -> list[dict]:
        """Sessions, open or closed, where the words were said; `pane` is '' for a closed one. One search at a time."""
        live = {(a.get("agent_session") or {}).get("value"): a["pane_id"] for a in self.agents()}
        with self.search_lock:
            found = search.find(os.path.expanduser("~/.claude/projects"), query, self.names)
        return [{**x, "pane": live.get(x["sid"], "")} for x in found]

    def closed(self, sid) -> dict | None:
        """A closed session by id, however old (the history list holds only the newest ones)."""
        path = transcript_path(sid) if isinstance(sid, str) and manage.valid_sid(sid) else ""
        if "/.claude/projects/" not in path or any((a.get("agent_session") or {}).get("value") == sid for a in self.agents()):
            return None
        st = os.stat(path)
        d = manage.describe(path, sid, st.st_mtime, st.st_size)
        return d and {**d, "title": self.names.get(sid, d["title"])}

    def folders(self) -> list[str]:
        """Folders to offer for a new session: where sessions run now and ran lately."""
        home, seen = os.path.expanduser("~"), []
        for c in [a.get("cwd") for a in self.agents()] + [h["cwd"] for h in self.history()] + [home]:
            c = manage.valid_cwd(c, home)
            if c and c not in seen:
                seen.append(c)
        return seen[:10]

    def open_session(self, kind: str, cwd: str, name: str, resume: str = "") -> tuple[bool, str, str]:
        """New tab + agent. Returns (ok, detail, pane). The agent starts in the background; it shows up in the
        session list once herdr detects it. The folder was picked by the owner under their home, so Claude's folder
        trust question is answered yes for them."""
        args = manage.agent_args(kind, resume)
        cwd = manage.valid_cwd(cwd, os.path.expanduser("~"))
        if args is None or not cwd:
            return False, "unknown kind or folder", ""
        label = manage.clean_label(name)
        pane, err = herdr.open_pane(cwd, label)
        if not pane:
            return False, err or "could not open a tab", ""

        def start() -> None:
            for _ in range(20):  # the new tab's shell needs a moment to reach its prompt
                ok, detail = herdr.start_agent(pane, manage.agent_name(), kind, args)
                if ok or "agent_pane_busy" not in detail:
                    break
                time.sleep(1.0)
            if ok and detail == "blocked":
                for _ in range(10):  # the dialog may still be drawing when herdr first reports blocked
                    if herdr.accept_trust(pane):
                        detail = "blocked, trust answered yes"
                        break
                    time.sleep(0.5)
            elif not ok and "timeout" not in detail and not any(a["pane_id"] == pane for a in herdr.list_agents()):
                herdr.close_pane(pane)  # nothing started: do not leave an empty pane behind
            log.info("session start %s %s in %s: %s %s", kind, pane, cwd, ok, detail)
        threading.Thread(target=start, daemon=True).start()
        self._history = (0.0, [])
        return True, "starting", pane

    def quota(self) -> dict | None:
        """Remaining weekly and 5-hour quota as the sessions' own status lines show it (re-read once a minute)."""
        t, q = self._quota
        if time.time() - t > 60.0:
            q = state.pick_quota([(a.get("agent_status") == "working", state.parse_quota(herdr.read_screen(a["pane_id"])))
                                  for a in self.agents() if a.get("agent") == "claude"])
            self._quota = (time.time(), q)
        return q

    def _save_spent(self) -> None:
        tmp = self.spent_file + ".tmp"
        with open(tmp, "w") as f:
            json.dump({"spent": self.spent, "last_switch": self.last_switch}, f)
        os.replace(tmp, self.spent_file)

    def switch_account(self, email: str) -> tuple[bool, str, int]:
        """Switch the login, then tell every session that was parked on the limit to carry on where it stopped."""
        with self.switch_lock:
            return self._switch(email)

    def _switch(self, email: str) -> tuple[bool, str, int]:
        parked = self.limited(fresh=True)
        ok, msg = accounts.switch(accounts.default_paths(), email)
        resumed = 0
        if ok and "already" not in msg:
            self.last_switch = time.time()  # recorded at commit, before the nudges, so the watcher never judges mid-switch
            self._save_spent()
            for pane in parked:
                # look again right before speaking: a session that moved on by itself must not get an extra instruction
                a, screen = self.find(pane), herdr.read_screen(pane)
                if not a or not still_parked(a, screen):
                    continue
                if state.limit_menu(screen):  # Esc closes the menu (same as "stop and wait"); the prompt then carries on
                    herdr.interrupt(pane)
                    time.sleep(1.0)
                resumed += herdr.send_prompt(pane, RESUME_TEXT)[0]
            self._limited = (0.0, [])
            self._quota = (0.0, None)  # the numbers on screen belong to the account that was left
            self.stale = set(parked)  # their notices belong to the account that was left
        return ok, msg, resumed

    def auto_switch(self) -> None:
        """Owner, 2026-12-06: when the account runs out, move to the other one by itself."""
        with self.switch_lock:
            p, now = accounts.default_paths(), time.time()
            if now - self.last_switch < state.SETTLE:
                return
            fresh, self.stale = state.fresh_limited(self.limited(fresh=True), self.stale)
            cur = accounts.current(p)
            if not fresh or not cur:
                return
            self.spent[cur] = now
            to = state.auto_switch_target(len(fresh), cur, accounts.saved(p), self.spent, now, self.last_switch)
            self.last_switch = now if to else self.last_switch  # also when the switch fails: no retry every 30 s
            self._save_spent()
            if not to:  # say it once an hour, not on every look
                if not (self.auto and not self.auto["to"] and now - self.auto["at"] < 3600):
                    self.auto = {"to": "", "at": int(now), "resumed": 0}
                return
            ok, msg, resumed = self._switch(to)
            log.info("auto switch (usage limit): ok=%s %s, resumed %d", ok, msg, resumed)
            self.auto = {"to": to, "at": int(now), "resumed": resumed, "failed": "" if ok else msg}

    def auto_compact(self) -> list[str]:
        now, sent = time.time(), []
        for a in self.agents():
            pane = a["pane_id"]
            if a.get("agent") != "claude" or now - self.compacted.get(pane, 0.0) < state.COMPACT_GAP:
                continue
            screen = herdr.read_screen(pane) or ""
            sid = (a.get("agent_session") or {}).get("value") or ""
            if (state.should_compact(state.parse_context(screen), a.get("agent_status"), 0.0, now) and not state.hit_limit(screen)
                    and not (sid and self.pending_count(sid))):  # background agents still running: wait (shells and monitors run for hours)
                if herdr.send_prompt(pane, "/compact")[0]:
                    self.compacted[pane] = now
                    sent.append(pane)
                else:
                    self.compacted[pane] = now - state.COMPACT_GAP + 120  # not sent: try again in 2 min, not 15
        if sent:
            log.info("auto compact: %s", " ".join(sent))
        return sent

    def auto_switch_loop(self) -> None:
        while True:
            time.sleep(30)
            try:
                self.auto_compact()
            except Exception:
                log.exception("auto compact")
            try:
                self.auto_switch()
            except Exception:  # the watcher must outlive one bad read
                log.exception("auto switch")
                self.last_switch = time.time()  # back off for SETTLE instead of failing every 30 s

    def is_busy(self, sid: str) -> bool:
        t, live = self._busy
        if time.time() - t > 2.0:
            live = busy_sessions()
            self._busy = (time.time(), live)
        return sid in live or self.pending_count(sid) > 0

    def _tail(self, sid: str, tail: int = 2_000_000) -> tuple[float, int, list[dict], int]:
        """(mtime, running background agents, links the session wrote, running background shells) from the end of the transcript, re-read on change."""
        path = transcript_path(sid)
        try:
            st = os.stat(path)
        except OSError:
            return 0.0, 0, [], 0
        hit = self._pending.get(path)
        if not hit or hit[0] != (st.st_mtime_ns, st.st_size):
            with open(path, "rb") as f:
                f.seek(max(0, st.st_size - tail))
                raw = f.read().decode("utf-8", "replace")
            hit = ((st.st_mtime_ns, st.st_size), len(state.pending_agents(raw)), state.tail_links(raw),
                   len(state.pending_shells(raw)))
            self._pending[path] = hit
        return st.st_mtime, hit[1], hit[2], hit[3]

    def kept_links(self, sid: str) -> list[dict]:
        """Links this session wrote: once seen they stay listed (user, 2026-12-05: "Url이 한번 나오면 고정시켜줘")."""
        fresh = self._tail(sid)[2]
        with self.lock:
            old = self.links.get(sid, [])
            new = state.keep_links(old, fresh)
            if new != old:
                self.links[sid] = new
                tmp = self.links_file + ".tmp"
                with open(tmp, "w") as f:
                    json.dump(self.links, f, ensure_ascii=False)
                os.replace(tmp, self.links_file)
            return new

    def pending_count(self, sid: str, max_age: float = 7200.0) -> int:
        mtime, n = self._tail(sid)[:2]
        return n if time.time() - mtime <= max_age else 0  # an agent that died without a notice must not hide the hand forever

    def shell_count(self, sid: str, max_age: float = 7200.0) -> int:
        t = self._tail(sid)
        return t[3] if time.time() - t[0] <= max_age else 0  # a shell that was killed never reports back

    def sessions(self) -> list[dict]:
        agents = self.agents()
        return snapshot(agents, self.acks, lambda sid: state.last_assistant_text(self.messages(sid, 4)), self.is_busy,
                        lambda sid: [m["text"][:400] for m in self.messages(sid, 30) if m["role"] == "user"][-8:],
                        lambda sid: live_subagents(transcript_path(sid)[:-6] + "/subagents", time.time()),
                        self.shell_count, self.names, self.species)

    def find(self, pane: str) -> dict | None:
        return next((a for a in self.agents() if a["pane_id"] == pane), None)

    def set_species(self, pane: str, sp: str) -> None:
        """Remember the character picked for a new pane (pane ids are not reused while herdr runs)."""
        if not sp:
            return
        with self.lock:
            self.species[pane] = sp
            tmp = self.species_file + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.species, f)
            os.replace(tmp, self.species_file)

    def rename(self, pane: str, name) -> tuple[bool, str]:
        """Give a session the owner's own name ('' takes it away again). Returns (ok, the name now shown)."""
        a = self.find(pane)
        if not a:
            return False, ""
        name, key = clean_name(name), name_key(a)
        with self.lock:
            if name:
                self.names[key] = name
            else:
                self.names.pop(key, None)
            tmp = self.names_file + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.names, f, ensure_ascii=False)
            os.replace(tmp, self.names_file)
        return True, name or a.get("terminal_title_stripped") or a["pane_id"]

    def ack(self, pane: str, seen=None) -> None:
        a = self.find(pane)
        seq = seq_to_ack(ack_seq(a), seen, self.acks.get(pane)) if a else None
        if seq is not None:
            with self.lock:
                self.acks[pane] = seq
                self._save()

    def chat(self, pane: str, since: str = "") -> dict | None:
        """Recent messages of one session. `since` is the stamp of the client's copy: when nothing changed the
        messages are left out, so a fast poll stays small. None when the pane does not exist."""
        a = self.find(pane)
        if not a:
            return None
        sid = (a.get("agent_session") or {}).get("value") or ""
        status = a.get("agent_status")
        msgs = self.messages(sid, 30, tools=True) if sid else []
        raw = herdr.read_screen(pane) if (not msgs or status in ("blocked", "working")) else ""
        out = {"status": status, "screen": raw[-3000:] if (not msgs or status == "blocked") else "",
               "activity": state.screen_tail(raw, 6)[-600:] if status == "working" else ""}
        out["dialog"] = state.parse_dialog(raw) if status == "blocked" else None
        stamp = hashlib.md5(json.dumps(msgs, ensure_ascii=False).encode()).hexdigest()[:16] if msgs else "empty"
        out["stamp"] = stamp
        out["seq"] = ack_seq(a)  # which finished turn this snapshot shows: the page acks only that one
        out["links"] = self.kept_links(sid) if sid else []
        # an unreadable status line (a panel or dialog covers it) still gives the selectors, with the current value unknown
        out["setting"] = {**(self.setting(pane, raw) or {"model": "", "effort": ""}), "ids": model_ids()} if a.get("agent") == "claude" else None
        ided = state.with_ids(msgs)
        # replies fitted to what the session said last; only when it is the owner's turn
        texts = [m for m in ided if m["role"] != "tool"]
        waiting = bool(texts) and texts[-1]["role"] == "assistant" and status != "working"
        out["suggest"] = self.suggester.get(f"{sid}:{texts[-1]['id']}", texts[-1]["text"]) if waiting else []
        # a few lines to read first, for the newest long replies (filled in by a later poll, like suggest)
        out["summaries"] = {m["id"]: s for m in suggest.to_summarize(ided)
                            if (s := self.summarizer.get(f"{sid}:{m['id']}", m["text"]))}
        if stamp != since:
            out["messages"] = ided
        return out


class Handler(BaseHTTPRequestHandler):
    app: App
    hosts: set[str]
    server_version = "session-office"
    timeout = 15  # an idle connection must not hold a thread forever

    def log_message(self, fmt: str, *args) -> None:
        log.debug("%s %s", self.address_string(), args[1] if len(args) > 1 else "")

    def _json(self, code: int, obj) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _authed(self) -> bool:
        if request_ok(self.command, self.headers.get("Host"), self.headers.get("X-Office"), self.hosts):
            return True
        self._json(403, {"error": "forbidden"})
        return False

    def do_GET(self) -> None:
        u = urlparse(self.path)
        q = parse_qs(u.query)
        try:
            if u.path in ("/", "/index.html"):
                if not self._authed():
                    return
                with open(os.path.join(ROOT, "static", "index.html"), "rb") as f:
                    # the page learns which build it IS, so an old tab cannot mistake the server's build for its own
                    body = f.read().replace(b"__BUILD__", build_stamp().encode())
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Referrer-Policy", "no-referrer")
                self.send_header("X-Frame-Options", "DENY")
                self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'")
                self.end_headers()
                self.wfile.write(body)
            elif u.path.startswith("/static/"):
                path = static_path(u.path) if self._authed() else None
                if path is None:
                    return
                if not path:
                    return self._json(404, {"error": "not found"})
                st = os.stat(path)
                tag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
                if self.headers.get("If-None-Match") == tag:  # the phone keeps models and fonts; only changes travel
                    self.send_response(304)
                    self.send_header("ETag", tag)
                    self.end_headers()
                    return
                with open(path, "rb") as f:
                    body = f.read()
                self.send_response(200)
                self.send_header("Content-Type", TYPES[os.path.splitext(path)[1]])
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-cache")
                self.send_header("ETag", tag)
                self.end_headers()
                self.wfile.write(body)
            elif u.path == "/api/file":
                path = media_path(q.get("path", [""])[0]) if self._authed() else None
                if path is None:
                    return
                if not path:
                    return self._json(404, {"error": "not found"})
                size = os.path.getsize(path)
                rng = byte_range(self.headers.get("Range"), size)
                if rng == "unsatisfiable":
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                first, last = rng or (0, size - 1)
                self.send_response(206 if rng else 200)
                self.send_header("Content-Type", MEDIA[os.path.splitext(path)[1].lower()])
                self.send_header("Content-Length", str(last - first + 1))
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Cache-Control", "private, max-age=300")
                if rng:
                    self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
                self.end_headers()
                with open(path, "rb") as f:
                    f.seek(first)
                    left = last - first + 1
                    while left > 0:
                        chunk = f.read(min(262144, left))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        left -= len(chunk)
            elif u.path == "/api/state":
                if self._authed():
                    p = accounts.default_paths()
                    self._json(200, {"sessions": self.app.sessions(), "now": int(time.time()),
                                     "limited": self.app.limited(), "build": build_stamp(), "quota": self.app.quota(), "auto": self.app.auto,
                                     "account": {"current": accounts.current(p), "saved": accounts.saved(p),
                                                 "expires": accounts.login_expiry(p)}})
            elif u.path == "/api/history":
                if self._authed():
                    self._json(200, {"history": self.app.history(), "folders": self.app.folders(), "kinds": list(manage.KINDS)})
            elif u.path == "/api/search":
                if self._authed():
                    self._json(200, {"sessions": self.app.search(q.get("q", [""])[0])})
            elif u.path == "/api/commands":
                if self._authed():
                    self._json(200, {"skills": list_skills()})
            elif u.path == "/api/chat":
                if self._authed():
                    d = self.app.chat(q.get("pane", [""])[0], q.get("since", [""])[0])
                    self._json(200, d) if d is not None else self._json(404, {"error": "no such session"})
            else:
                self._json(404, {"error": "not found"})
        except (BrokenPipeError, ConnectionResetError):
            return  # the phone stopped a video download; nothing to answer
        except (RuntimeError, subprocess.TimeoutExpired, OSError, ValueError) as e:
            log.exception("GET %s failed", u.path)
            self._json(502, {"error": str(e)[:200]})

    def do_POST(self) -> None:
        u = urlparse(self.path)
        if not self._authed():
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if u.path == "/api/upload":  # the body is the file itself; its name on disk is made here, never taken from the sender
                name = manage.upload_name(self.headers.get("Content-Type"), time.strftime("%Y%m%d-%H%M%S"), os.urandom(3).hex(),
                                           unquote(self.headers.get("X-Name") or ""))
                if n <= 0:
                    return self._json(400, {"ok": False, "detail": "빈 파일입니다"})
                if shutil.disk_usage(os.path.dirname(UPLOADS)).free - n < DISK_KEEP:
                    return self._json(507, {"ok": False, "detail": "디스크 여유가 모자랍니다 (20 GB는 남겨 둡니다)"})
                os.makedirs(UPLOADS, exist_ok=True)
                path, left = os.path.join(UPLOADS, name), n
                with open(path + ".part", "wb") as f:
                    while left:
                        chunk = self.rfile.read(min(left, 1 << 20))
                        if not chunk:
                            break
                        f.write(chunk)
                        left -= len(chunk)
                if left:  # the phone dropped the connection: keep nothing half-written
                    os.remove(path + ".part")
                    return self._json(400, {"ok": False, "detail": "올리다가 끊겼습니다"})
                os.replace(path + ".part", path)
                log.info("upload %s (%d bytes)", name, n)
                return self._json(200, {"ok": True, "path": path})
            if n < 0 or n > MAX_PROMPT * 4 + 1000:
                return self._json(413, {"ok": False, "detail": f"글이 너무 깁니다 (최대 {MAX_PROMPT:,}자)"})
            data = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(data, dict):
                return self._json(400, {"error": "object expected"})
            if u.path == "/api/upload-local":  # a file copied in the file manager pastes as a file:// path, not as file data
                import mimetypes
                out, bad = [], ""
                for ref in (data.get("paths") or [])[:10]:
                    src = manage.local_upload_source(ref, os.path.expanduser("~"))
                    ctype = (mimetypes.guess_type(src)[0] or "") if src else ""
                    name = src and manage.upload_name(ctype, time.strftime("%Y%m%d-%H%M%S"), os.urandom(3).hex(), src)
                    if not src:
                        bad = "다운로드, 사진, 바탕화면 폴더의 파일만 붙여 넣을 수 있습니다"
                    else:
                        os.makedirs(UPLOADS, exist_ok=True)
                        dst = os.path.join(UPLOADS, name)
                        try:
                            os.link(src, dst)  # same disk: a hard link takes no extra space and is instant even for huge files
                        except OSError:
                            if shutil.disk_usage(UPLOADS).free - os.path.getsize(src) < DISK_KEEP:
                                bad = "디스크 여유가 모자랍니다 (20 GB는 남겨 둡니다)"
                                continue
                            shutil.copyfile(src, dst)
                        out.append({"path": os.path.join(UPLOADS, name), "type": ctype, "name": os.path.basename(src)})
                        log.info("upload-local %s -> %s", src, name)
                if bad:
                    log.info("upload-local refused: %s", bad)
                return self._json(200 if out else 400, {"ok": bool(out), "files": out, "detail": bad})
            if u.path == "/api/account":
                ok, msg, resumed = self.app.switch_account(str(data.get("email") or ""))
                log.info("account switch: %s, resumed %d", msg if ok else "refused: " + msg, resumed)
                return self._json(200 if ok else 409, {"ok": ok, "detail": msg, "resumed": resumed})
            if u.path == "/api/rename":
                ok, name = self.app.rename(str(data.get("pane") or ""), data.get("name"))
                return self._json(200 if ok else 404, {"ok": ok, "name": name})
            if u.path == "/api/session":
                act = data.get("action")
                if act == "new":
                    ok, detail, pane = self.app.open_session(str(data.get("kind") or ""), str(data.get("cwd") or ""), str(data.get("name") or ""))
                    if ok:
                        self.app.set_species(pane, clean_species(data.get("species")))
                    return self._json(200 if ok else 400, {"ok": ok, "detail": detail, "pane": pane})
                if act == "resume":
                    h = self.app.closed(data.get("sid"))
                    if not h:
                        return self._json(404, {"ok": False, "detail": "no such closed session"})
                    cwd = manage.valid_cwd(h["cwd"], os.path.expanduser("~"))  # Claude finds a session only from its own folder
                    if not cwd:
                        return self._json(409, {"ok": False, "detail": "그 세션의 폴더가 없어졌습니다"})
                    ok, detail, pane = self.app.open_session("claude", cwd, h["title"], h["sid"])
                    return self._json(200 if ok else 400, {"ok": ok, "detail": detail, "pane": pane})
                if act == "close":
                    self.app._cache = (0.0, [])  # closing cannot be undone: decide on the status as it is now
                    a = self.app.find(str(data.get("pane") or ""))
                    if not a:
                        return self._json(404, {"ok": False, "detail": "no such session"})
                    sid = (a.get("agent_session") or {}).get("value") or ""
                    # the same "still busy" the office shows: herdr says idle while background agents still run
                    if (a.get("agent_status") == "working" or (sid and self.app.is_busy(sid))) and not data.get("force"):
                        return self._json(409, {"ok": False, "detail": "working"})
                    ok = herdr.close_pane(a["pane_id"])
                    self.app._history = (0.0, [])
                    log.info("session close %s: %s", a["pane_id"], ok)
                    return self._json(200 if ok else 409, {"ok": ok})
                return self._json(400, {"ok": False, "detail": "unknown action"})
            pane = str(data.get("pane") or "")
            if not self.app.find(pane):
                return self._json(404, {"error": "no such session"})
            if u.path == "/api/ack":
                self.app.ack(pane, data.get("seq"))
                return self._json(200, {"ok": True})
            if u.path == "/api/choose":
                d = state.parse_dialog(herdr.read_screen(pane)) if self.app.find(pane).get("agent_status") == "blocked" else None
                n = data.get("n")
                if data.get("step") in ("next", "prev"):  # several questions: checkboxes only toggle, this moves on
                    if not d or data.get("fp") != d["fp"] or not d["tabs"]:
                        return self._json(409, {"ok": False, "detail": "that choice is not on screen any more"})
                    ok = herdr.dialog_step(pane, data["step"] == "next")
                    log.info("choose %s: step %s %s", pane, data["step"], ok)
                    return self._json(200 if ok else 409, {"ok": ok})
                if data.get("step") == "submit":  # one checkbox question: digits only toggle, its Submit row sends
                    if not d or data.get("fp") != d["fp"] or d["tabs"] or d["submit"] != "Submit":
                        return self._json(409, {"ok": False, "detail": "that choice is not on screen any more"})
                    ok = herdr.dialog_submit(pane, state.submit_downs(d))
                    if ok:
                        self.app.ack(pane)
                    log.info("choose %s: submit %s", pane, ok)
                    return self._json(200 if ok else 409, {"ok": ok})
                # the page says which dialog its button belonged to: a button left over from another session or
                # an earlier question must never answer the dialog that is on screen now
                if not d or data.get("fp") != d["fp"] or not isinstance(n, int) or n not in [o["n"] for o in d["options"]]:
                    return self._json(409, {"ok": False, "detail": "that choice is not on screen any more"})
                ok = herdr.dialog_pick(pane, state.pick_moves(d, n)) if d["preview"] else herdr.choose(pane, n)
                if ok:
                    self.app.ack(pane)
                log.info("choose %s: option %d %s%s", pane, n, ok, " (arrows)" if d["preview"] else "")
                return self._json(200 if ok else 409, {"ok": ok})
            if u.path == "/api/interrupt":
                if self.app.find(pane).get("agent_status") != "working":
                    return self._json(409, {"ok": False, "detail": "not working"})
                ok = herdr.interrupt(pane)
                log.info("interrupt %s: %s", pane, ok)
                return self._json(200 if ok else 409, {"ok": ok})
            if u.path == "/api/setting":
                cmd = state.setting_command(data.get("kind"), data.get("value"), model_ids())
                a = self.app.find(pane)
                if not cmd or a.get("agent") != "claude":
                    return self._json(400, {"ok": False, "detail": "unknown setting"})
                if a.get("agent_status") == "blocked":  # a slash command typed now would land in the open dialog
                    return self._json(409, {"ok": False, "detail": "busy"})
                # both commands apply at once even while the agent works; the running turn goes on (checked 2026-12-05)
                ok, detail = herdr.send_prompt(pane, cmd)
                if ok and data.get("kind") == "model":
                    for _ in range(8):  # the owner already chose: answer Claude's "Switch model?" question when it comes up
                        time.sleep(0.5)
                        n = state.model_switch_option(herdr.read_screen(pane))
                        if n:
                            detail = "sent, switch confirmed" if herdr.choose(pane, n) else "sent, but the switch question is still open"
                            break
                self.app._setting.pop(pane, None)
                log.info("setting %s %s: %s", pane, cmd, detail)
                return self._json(200 if ok else 409, {"ok": ok, "detail": detail})
            if u.path == "/api/prompt":
                text = str(data.get("text") or "").strip()
                if not text or len(text) > MAX_PROMPT:  # "ok" in the reply: the page shows this instead of waiting
                    return self._json(400, {"ok": False, "detail": f"글이 너무 깁니다 ({len(text):,}자, 최대 {MAX_PROMPT:,}자)"
                                            if text else "보낼 글이 없습니다"})
                if self.app.find(pane).get("agent_status") == "blocked":
                    d = state.parse_dialog(herdr.read_screen(pane))
                    plan = state.blocked_plan(d, text)
                    if not state.same_dialog(d, data.get("fp")):  # the page drew another question (or none) when this was typed
                        ok, msg = False, "질문이 바뀌었습니다. 새 질문을 확인하고 다시 보내 주세요."
                    elif plan[0] == "choose":
                        ok, msg = herdr.choose(pane, plan[1]), "chose option"
                    elif plan[0] == "type":
                        ok, msg = herdr.type_answer(pane, plan[1], plan[2])
                    else:
                        ok, msg = False, "선택 창이 떠 있습니다. 선택지를 누르거나, 화면에 있는 번호를 보내 주세요."
                elif data.get("fp"):  # typed as the answer to a question that is gone: never deliver it as an instruction
                    ok, msg = False, "질문 창이 닫혔습니다. 쓰던 답은 보내지 않았습니다. 지시로 보내려면 다시 보내 주세요."
                elif state.menu_on_screen(herdr.read_screen(pane)):  # herdr calls some menus idle; Enter would pick a row
                    ok, msg = False, "터미널에 선택 창이 떠 있어 보내지 않았습니다. 터미널에서 먼저 골라 주세요."
                else:
                    ok, msg = herdr.send_prompt(pane, text)
                if ok:
                    self.app.ack(pane)
                log.info("prompt to %s: %s (%d chars)", pane, msg, len(text))
                return self._json(200 if ok else 409, {"ok": ok, "detail": msg})
            self._json(404, {"error": "not found"})
        except (RuntimeError, subprocess.TimeoutExpired, OSError, ValueError, KeyError) as e:
            log.exception("POST %s failed", u.path)
            self._json(502, {"error": str(e)[:200]})


def tailscale_names() -> list[str]:
    """This machine's tailscale IPv4 address first, then its DNS names."""
    p = subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, timeout=5)
    me = json.loads(p.stdout)["Self"] if p.returncode == 0 else {}
    ip = next((a for a in me.get("TailscaleIPs", []) if a.startswith("100.")), "")
    if not ip:
        raise SystemExit("no tailscale address; refusing to listen on a public interface")
    dns = (me.get("DNSName") or "").rstrip(".")
    return [ip] + ([dns, dns.split(".")[0]] if dns else [])


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    os.makedirs(CONF, mode=0o700, exist_ok=True)
    Handler.app = App()
    threading.Thread(target=Handler.app.auto_switch_loop, daemon=True).start()
    names = ["127.0.0.1", "localhost"] if os.environ.get("SESSION_OFFICE_LOCAL") else tailscale_names()
    host = names[0]
    Handler.hosts = {f"{n}:{PORT}" for n in names}
    srv = ThreadingHTTPServer((host, PORT), Handler)
    log.info("listening on http://%s:%d/", host, PORT)
    srv.serve_forever()


if __name__ == "__main__":
    main()
