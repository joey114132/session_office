# 세션 상태 판정과 transcript 읽기 (순수 함수, 외부 호출 없음)
import hashlib
import json
import os
import re

_MD = re.compile(r"[*_`#>]+")
_FENCE = re.compile(r"```.*?(```|$)", re.S)
_NOISE = ("<system-reminder", "<task-notification", "<command-", "<local-command", "[SYSTEM NOTIFICATION",
          "<cross-session-message", "Caveat:", "[Request interrupted", "This session is being continued from a previous",
          "Another Claude session sent a message", "<teammate-message", "Base directory for this skill:",
          "<local-command", "<bash-", "<user-prompt-submit-hook", "<artifact-content")


def _lines(text):
    """Non-empty prose lines, code fences removed, markdown marks stripped."""
    text = _FENCE.sub("", text or "")
    out = []
    for raw in text.splitlines():
        s = _MD.sub("", raw).strip().strip("|").strip()
        if s and not set(s) <= set("-: |"):
            out.append(s)
    return out


def looks_like_question(text):
    """True when the message ends by asking the user something (one of its last two lines ends in '?')."""
    return any(l.rstrip(" )\"'”").endswith(("?", "？")) for l in _lines(text)[-2:])


# only background launches are followed by a completion notice; a foreground agent prints an id too
_LAUNCHED = re.compile(r"Async agent launched successfully.{0,600}?agentId: ([a-z0-9]+)", re.S)
_NOTIFIED = re.compile(r"<task-id>([A-Za-z0-9_-]+)</task-id>")


def pending_agents(raw):
    """Ids of background agents started in this transcript text whose completion notice has not arrived."""
    return set(_LAUNCHED.findall(raw)) - set(_NOTIFIED.findall(raw))


_MDLINK = re.compile(r"\[([^\]\n]{1,80})\]\((https?://[!-~]+?)\)")
_URL = re.compile(r"https?://(?:(?![<>\"'`\])])[!-~])+")


def links(messages, cap=12):
    """Web links the session itself wrote, newest message first, each url once: [{url, title}].

    title is the markdown link text when the url was written as [text](url), else ''.
    """
    out = {}
    for m in reversed(messages):
        if m.get("role") != "assistant":
            continue
        titles = {u: t.strip() for t, u in _MDLINK.findall(m["text"])}
        for u in _URL.findall(m["text"]):
            u = u.rstrip(".,;:!?*")
            if u not in out:
                out[u] = {"url": u, "title": titles.get(u, "")}
    return list(out.values())[:cap]


def keep_links(kept, fresh, cap=40):
    """Links to show: the ones in the transcript tail now (fresh) first, then earlier ones that left the tail.

    A url appears once and keeps a title it had before. The oldest are dropped past cap.
    """
    had = {l["url"]: l.get("title", "") for l in kept}
    out = {l["url"]: {"url": l["url"], "title": l.get("title") or had.get(l["url"], "")} for l in fresh}
    for l in kept:
        out.setdefault(l["url"], {"url": l["url"], "title": l.get("title", "")})
    return list(out.values())[:cap]


def tail_links(raw, cap=40):
    """links() over raw transcript text (the last part of the jsonl file)."""
    return links(_parse(raw), cap)


# anchored on the tool result's own JSON key: the same sentence quoted inside another result has escaped quotes
_SHELL = re.compile(r'"(?:content|text)":"Command running in background with ID: ([a-z0-9]+)\. Output is being written')


def pending_shells(raw):
    """Ids of background shell commands started in this transcript text whose completion notice has not arrived."""
    return set(_SHELL.findall(raw)) - set(_NOTIFIED.findall(raw))


def classify(herdr_status, completion_seq, acked_seq, last_text, busy=False):
    """working | question | done | idle for one session.

    busy: the turn ended but its background agents or shells still run, so the work is not finished yet.
    """
    if herdr_status == "working":
        return "working"
    if herdr_status == "blocked":
        return "question"
    if busy:
        return "working"
    unacked = completion_seq is not None and completion_seq != acked_seq
    if unacked and looks_like_question(last_text):
        return "question"
    if unacked:
        return "done"
    return "idle"


def bubble_text(kind, last_text, limit=90):
    lines = _lines(last_text)
    if kind == "question":
        qs = [l for l in lines[-2:] if l.rstrip(" )\"'”").endswith(("?", "？"))]
        s = qs[-1] if qs else (lines[-1] if lines else "")
    elif kind == "done":
        s = lines[0] if lines else ""
    else:
        return ""
    return s if len(s) <= limit else s[: limit - 1] + "…"


def _text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    return ""


def _cap(s, n):
    s = str(s or "")
    return s if len(s) <= n else s[:n] + f"\n… ({len(s) - n}자 생략)"


def _code(lang, body):
    """A fenced block whose fence is longer than any run of backticks inside it."""
    f = "`" * max(3, 1 + max((len(m) for m in re.findall(r"`+", body)), default=0))
    return f"{f}{lang}\n{body}\n{f}"


def tool_text(name, inp):
    """What one tool call did, as markdown for the chat: the file and diff of an edit, the command of a shell run."""
    inp = inp if isinstance(inp, dict) else {}
    path = inp.get("file_path") or inp.get("notebook_path") or inp.get("path") or ""
    if name in ("Edit", "MultiEdit"):
        edits = inp.get("edits") if name == "MultiEdit" and isinstance(inp.get("edits"), list) else [inp]
        diff = "\n\n".join("\n".join(["- " + l for l in str(e.get("old_string", "")).split("\n")] +
                                     ["+ " + l for l in str(e.get("new_string", "")).split("\n")])
                           for e in edits if isinstance(e, dict))
        return f"✏️ {name} `{path}`\n" + _code("diff", _cap(diff, 6000))
    if name == "Write":
        return f"📝 Write `{path}`\n" + _code("", _cap(inp.get("content"), 6000))
    if name == "Bash":
        head = f"$ {inp['description']}" if inp.get("description") else "Bash"
        return f"💻 {head}\n" + _code("bash", _cap(inp.get("command"), 3000))
    if name in ("Read", "Glob", "Grep"):
        what = path or inp.get("pattern") or ""
        return f"🔎 {name} `{_cap(what, 300)}`"
    if name == "AskUserQuestion":  # the question the owner is asked, readable, not a JSON blob
        qs = inp.get("questions") if isinstance(inp.get("questions"), list) else []
        parts = []
        for q in qs if all(isinstance(q, dict) for q in qs) else []:
            opts = [o for o in (q.get("options") or []) if isinstance(o, dict)]
            parts.append("\n".join([_cap(q.get("question"), 1500)] + [
                f"{i}. **{_cap(o.get('label'), 200)}**" + (f" — {_cap(o.get('description'), 400)}" if o.get("description") else "")
                for i, o in enumerate(opts, 1)]))
        return "❓ 질문\n\n" + "\n\n".join(parts)
    return f"🔧 `{name}`\n" + _code("json", _cap(json.dumps(inp, ensure_ascii=False, indent=1), 1500))


def _codex_item(item, tools):
    """Chat messages of one finished item in a Codex rollout (~/.codex/sessions, seen on codex-cli 0.169 to 0.177)."""
    kind, iid = str(item.get("type")), str(item.get("id") or "")
    role = {"UserMessage": "user", "AgentMessage": "assistant"}.get(kind)
    texts = []
    if role:
        content = item.get("content") if isinstance(item.get("content"), list) else []
        text = "\n".join(str(b.get("text") or "") for b in content if isinstance(b, dict)).strip()
        return [{"role": role, "text": text, **({"id": iid} if iid else {})}] if text else []
    if not tools:
        return []
    if kind == "CommandExecution" and isinstance(item.get("command"), list) and item["command"]:
        texts = [tool_text("Bash", {"command": item["command"][-1]})]  # [shell, "-lc", command]
    elif kind == "FileChange" and isinstance(item.get("changes"), dict):
        for path, c in item["changes"].items():
            c = c if isinstance(c, dict) else {}
            if c.get("unified_diff"):  # the page colours lines that start with "+ " or "- "
                diff = re.sub(r"^([+-])", r"\1 ", str(c["unified_diff"]).rstrip("\n"), flags=re.M)
                texts.append(f"✏️ Edit `{path}`\n" + _code("diff", _cap(diff, 6000)))
            elif c.get("move_path"):
                texts.append(f"🔧 Move `{path}` to `{c['move_path']}`")
            elif c.get("type") == "delete":
                texts.append(f"🔧 Delete `{path}`")
            else:
                texts.append(tool_text("Write", {"file_path": path, "content": c.get("content")}))
    elif kind == "McpToolCall":
        texts = [tool_text(f"{item.get('server')}.{item.get('tool')}", item.get("arguments"))]
    return [{"role": "tool", "text": t, **({"id": f"{iid}:{i}"} if iid else {})} for i, t in enumerate(texts)]


def _parse(data: str, tools: bool = False) -> list[dict]:
    out = []
    for line in data.split("\n"):  # not splitlines(): U+2028 and form feed are legal inside a JSON string
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if not isinstance(d, dict):
            continue
        if d.get("type") == "event_msg":
            p = d.get("payload")
            if isinstance(p, dict) and p.get("type") == "item_completed" and isinstance(p.get("item"), dict):
                out += _codex_item(p["item"], tools)
            continue
        role, att = d.get("type"), d.get("attachment")
        if d.get("isSidechain") or d.get("isMeta"):
            continue
        if role == "attachment" and isinstance(att, dict) and att.get("type") == "queued_command":
            # a prompt the owner typed while the agent was working: Claude Code records it here, never as a user record
            if (att.get("origin") or {}).get("kind") != "human" or not isinstance(att.get("prompt"), str):
                continue
            role, text = "user", att["prompt"].strip()
        elif role in ("user", "assistant"):
            content = (d.get("message") or {}).get("content")
            if tools and role == "assistant" and isinstance(content, list):
                for i, b in enumerate(content):
                    if isinstance(b, dict) and b.get("type") == "tool_use":
                        t = {"role": "tool", "text": tool_text(b.get("name") or "", b.get("input"))}
                        if d.get("uuid"):
                            t["id"] = f"{d['uuid']}:{i}"
                        out.append(t)
            text = _text_of(content).strip()
        else:
            continue
        if not text or (role == "user" and text.lstrip().startswith(_NOISE)):
            continue
        m = {"role": role, "text": text}
        if d.get("uuid"):
            m["id"] = str(d["uuid"])  # the transcript's own id: stays the same however the window slides
        out.append(m)
    return out


def read_messages(path, tail_bytes=400_000, keep=40, max_bytes=24_000_000, tools=False):
    """Last user/assistant text messages of a Claude or Codex transcript; thinking and harness noise dropped.

    tools: also the tool calls (role "tool") between them; `keep` still counts only text messages.
    Transcripts carry large tool results, so the tail read grows until `keep` messages are found or `max_bytes` is read.
    """
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            while True:
                n = min(tail_bytes, size, max_bytes)
                f.seek(size - n)
                out = _parse(f.read(n).decode("utf-8", "replace"), tools)
                texts = [i for i, m in enumerate(out) if m["role"] != "tool"]
                if len(texts) >= keep or n >= min(size, max_bytes):
                    return out[texts[-keep]:] if len(texts) >= keep else out
                tail_bytes *= 4
    except OSError:
        return []


def with_ids(messages):
    """Copies of the messages with an id that stays the same while the window of recent messages slides."""
    seen, out = {}, []
    for m in messages:
        if m.get("id"):
            out.append(dict(m))
            continue
        h = hashlib.md5(f"{m['role']}\0{m['text']}".encode()).hexdigest()[:12]
        seen[h] = seen.get(h, 0) + 1
        out.append({**m, "id": h if seen[h] == 1 else f"{h}-{seen[h]}"})
    return out


def screen_tail(screen, n):
    """Last n non-blank lines of a terminal screen: what the agent is doing right now."""
    return "\n".join([l.rstrip() for l in (screen or "").splitlines() if l.strip()][-n:])


_MENU_HINT = re.compile(r"enter to (?:confirm|select)|esc to (?:cancel|exit)", re.I)


def menu_on_screen(screen):
    """A selection menu sits at the bottom, parsed or not: typed text plus Enter would pick its highlighted row
    (2026-12-12: the account-owner menu's first row is "Exit Claude Code", and a chat message closed the session)."""
    return bool(_MENU_HINT.search(screen_tail(screen, 2)))


# Claude Code's own notice lines start with one of its glyphs; the same words quoted in prose do not
_WEEK = re.compile(r"(?:^|\|)\s*7d\s+(\d{1,3})%(?:\s+(\d\d-\d\d))?", re.M)
_FIVE = re.compile(r"5h\s+(\d{1,3}|--)%(?:\s+(\d\d:\d\d))?")


def unsent_input(screen, text):
    """The sent text still sits in Claude Code's input box (between its two rules): the Enter became a newline."""
    parts = re.split(r"^\s*─{3,}.*$", status_body(screen), flags=re.M)  # the top rule may carry the session name
    box = re.sub(r"\s+|❯", "", parts[-2]) if len(parts) >= 3 else ""
    needle = re.sub(r"\s+", "", text or "")[:24]
    return bool(needle) and needle in box


def status_body(screen):
    """The screen without the background-agent list (● main / ◯ worker rows) Claude Code draws under its status line."""
    return re.sub(r"(?:\n[ \t]*(?:[●◯] [^\n]*)?)+\Z", "", "\n" + (screen or ""))


_LIMIT_MENU = re.compile(r"^\s*(?:❯\s*)?1\.\s+Stop and wait for limit to reset", re.M)


def limit_menu(screen):
    """True when Claude Code asks what to do about a hit limit (shown when a background agent ran out)."""
    return bool(_LIMIT_MENU.search(screen_tail(screen, 12)))


def busy_screen(screen):
    """True while the turn itself runs ("esc to interrupt" in the status line), not just background agents."""
    return "esc to interrupt" in screen_tail(status_body(screen), 4)


def parse_quota(screen):
    """Remaining subscription quota printed by the status line at the bottom of a Claude screen, or None.

    {week_left, week_reset 'MM-DD', five_left (None when unknown), five_reset 'HH:MM'}; the numbers are percent LEFT.
    Only the last few lines count: the same text quoted higher up in the conversation is not the status line.
    """
    tail = screen_tail(status_body(screen), 4)
    w = _WEEK.search(tail)
    if not w:
        return None
    f = _FIVE.search(tail)
    five = int(f.group(1)) if f and f.group(1) != "--" else None
    return {"week_left": int(w.group(1)), "week_reset": w.group(2) or "",
            "five_left": five, "five_reset": (f.group(2) or "") if f else ""}


def pick_quota(readings):
    """One reading out of [(is_working, quota or None)] from every session.

    A working session redraws its status line, so it is live. Idle screens are stale: among them the newest week
    (latest reset date) and then the lowest remaining number is the most recent, because quota only goes down.
    """
    live = [q for w, q in readings if w and q] or [q for _, q in readings if q]
    if not live:
        return None
    # shortcut: 'MM-DD' compares wrongly across New Year (12-30 vs 01-06); fix when a year is available
    return min(live, key=lambda q: ([-ord(c) for c in q["week_reset"]], q["week_left"]))


MODELS = ("mythos", "fable", "opus", "sonnet", "haiku")
_MODEL_ARG = {"mythos": "claude-mythos-5-2"}  # sent by its full id; the others are aliases Claude Code knows
EFFORTS = ("low", "medium", "high", "xhigh", "max")
_SETTING = re.compile(r"^\s*\[([a-z][a-z0-9.-]*)(?: (%s))?\](?=\s*(?:\||$))" % "|".join(EFFORTS), re.M)


def parse_setting(screen):
    """Model label and effort the status line shows at the bottom of a Claude screen: {model, effort} or None."""
    body = status_body(screen)
    parts = re.split(r"^\s*─{3,}\s*$", body, flags=re.M)  # the status line sits under the input box's bottom rule
    # a narrow pane wraps it onto eight or more lines, so read everything under the rule
    m = _SETTING.search(parts[-1] if len(parts) > 1 and parts[-1].strip() else screen_tail(body, 7))
    return {"model": m.group(1), "effort": m.group(2) or ""} if m else None


def alias_ids(settings):
    """{alias: full model id} from settings.json env; an older running Claude Code resolves a bare alias to an older model."""
    env = settings.get("env") or {}
    ids = {m: env.get(f"ANTHROPIC_DEFAULT_{m.upper()}_MODEL") for m in MODELS}
    return {m: i for m, i in ids.items() if i and re.fullmatch(r"claude-[a-z0-9-]+", i)}


def setting_command(kind, value, ids=None):
    """The slash command that changes a session's model or effort, or None for anything outside the fixed lists."""
    if kind == "model" and value in MODELS:
        return f"/model {(ids or {}).get(value) or _MODEL_ARG.get(value, value)}"
    if kind == "effort" and value in EFFORTS:
        return f"/effort {value}"
    return None


_SWITCH = re.compile(r"^\s*Switch model\?\s*$(?:\n.*){0,10}?\n\s*(?:❯\s*)?(\d)\. Yes, switch to ", re.M)


def model_switch_option(screen):
    """Digit of the "Yes, switch" row when Claude Code asks "Switch model?" after `/model x`, else None.

    It asks only when the session already has a conversation cached for the current model.
    """
    m = _SWITCH.search(screen_tail(screen, 18))  # a narrow pane wraps the question onto more lines
    return int(m.group(1)) if m else None


def same_dialog(dialog, fp):
    """True when a reply written for the dialog with fingerprint fp may go to the dialog on screen now."""
    return not dialog or dialog.get("fp") == fp


def blocked_plan(dialog, text):
    """How to deliver the owner's text to a session that is waiting in a dialog.

    Typing free text and pressing Enter would confirm whichever row is highlighted, so text is only typed through
    the dialog's own free-text row; otherwise only a digit that is on screen is accepted.
    """
    text = (text or "").strip()
    options = (dialog or {}).get("options") or []
    if text.isdigit() and int(text) in [o["n"] for o in options]:
        return ("choose", int(text))
    free = next((o["n"] for o in options if o["label"].lower().startswith(("type something", "other", "직접 입력"))), None)
    if free is not None and text and not text.isdigit():
        return ("type", free, " ".join(text.split()))
    return ("refuse",)


# the live status line ("⚠ Usage limit reached · limit resets 2am") is only there while the session is parked;
# the "●" line of the turn that hit the limit stays in the scrollback after the session has moved on
_LIMIT = re.compile(r"^\s*⚠\s+Usage limit reached(?: ·|$)", re.M)  # a narrow pane wraps right after the dot
_HIT = re.compile(r"^\s*⎿\s+You've hit your\s+[\w -]{0,24}?\s*limit", re.M)


def hit_limit(screen):
    """True when the terminal is parked on Claude Code's usage-limit notice (its own UI line, near the bottom)."""
    if _LIMIT.search(screen_tail(screen, 14)):  # a narrow pane puts up to 9 wrapped lines under the notice
        return True
    # the weekly limit (seen 2026-12-06) is no status warning: it is printed where the reply would be and stays in the
    # scrollback, so it only counts while this pane's own status line does not show a healthy quota again
    if not _HIT.search(screen_tail(screen, 30)):
        return False
    q = parse_quota(screen) or {}
    return not any((q.get(k) or 0) > 5 for k in ("week_left", "five_left"))


_OPTION = re.compile(r"^\s*(?:[❯›>]\s*)?(\d{1,2})\.\s+(\S.*?)\s*$")
_CURSOR = re.compile(r"^\s*[❯›]\s*\d{1,2}\.\s")
_HINT = re.compile(r"Enter to (select|confirm)|to navigate|Esc to cancel", re.I)
_SUBMIT = re.compile(r"^\s*(❯\s*)?(Submit|Next)\s*$")  # unnumbered last row of a checkbox list
_PREVIEW = re.compile(r"\s{2,}[\u2500-\u257f].*$")  # an option's preview box drawn to the right of the option list
_BOX = re.compile(r"^\[.\]\s*")


def parse_dialog(screen):
    """Numbered choices of the dialog a blocked terminal is showing: {question, options:[{n,label,desc}]} or None.

    Only a list that starts at 1 and has at least two entries counts; the last such list on screen is the live one.
    """
    raw = [l.rstrip() for l in (screen or "").splitlines()]
    lines = [_PREVIEW.sub("", l) for l in raw]
    runs, cur = [], None
    for i, line in enumerate(lines):
        m = _OPTION.match(line)
        if m:
            n = int(m.group(1))
            if n == 1:
                cur = {"start": i, "options": [], "live": False}
                runs.append(cur)
            if cur is not None and _CURSOR.match(line):
                cur["live"] = True  # the menu cursor sits on a numbered row: this list is the dialog, not a report
                cur["cursor"] = n
            if cur is not None and n == len(cur["options"]) + 1:
                cur["options"].append({"n": n, "label": m.group(2), "desc": ""})
            else:
                cur = None if n != 1 else cur
        elif cur is not None and cur["options"]:
            text = line.strip()
            sub = _SUBMIT.match(line)
            if sub:
                cur["submit"] = sub.group(2)
                if sub.group(1):
                    cur["live"], cur["cursor"] = True, 0  # cursor already on the Submit/Next row
                cur = None
            elif not text and raw[i].strip():
                continue  # a row with only the preview box on it
            elif not text or _HINT.search(text):
                if not text and cur["options"][-1]["desc"] == "" and i + 1 < len(lines) and _OPTION.match(lines[i + 1]):
                    continue
                cur = None
            elif line.startswith("   "):
                o = cur["options"][-1]
                o["desc"] = (o["desc"] + " " + text).strip()
            else:
                cur = None
    if not runs or len(runs[-1]["options"]) < 2 or not runs[-1]["live"]:
        run = _arrow_menu(lines)  # permission prompts draw "❯ No / Yes" without numbers (2026-12-10)
        if run is None:
            return None  # only the last list on screen can be the live dialog, and only with the cursor on it
    else:
        run = runs[-1]
    above = []
    # a question drawn as "  │ text" lines looks like a preview column to _PREVIEW: fall back to the raw line then
    for cut, line in zip(reversed(lines[:run["start"]]), reversed(raw[:run["start"]])):
        line = cut if cut.strip() else line
        text = line.strip(" │╭╰─╮╯")
        if not text:
            if above:
                break
            continue
        above.append(text)
        if len(above) == 3:
            break
    question = "\n".join(reversed(above))
    # ticking a box must not make it a different dialog, so the checkbox state stays out of the fingerprint
    fp = hashlib.md5(json.dumps([question, [(o["n"], _BOX.sub("", o["label"])) for o in run["options"]]],
                                ensure_ascii=False).encode())
    # several questions: older Claude Code draws "←  ☒ first  ☐ second  ✔ Submit  →" above the question,
    # newer (2026-12-09) draws "Ask  one ✔   many   Submit" with a "←/→ to switch" hint below
    top = next((i for i in range(run["start"] - 1, -1, -1) if raw[i].startswith("───")), max(0, run["start"] - 8))  # the dialog's top rule
    tabs = (any(l.startswith("←") and l.endswith("→") for l in lines[max(0, run["start"] - 8):run["start"]])
            or any("←/→ to switch" in l for l in lines[run["start"]:])
            or run.get("submit") == "Next"  # only a dialog with more questions ends in Next
            or bool(_TABLINE.search("\n".join(lines[top:run["start"]]))))
    # with option previews Claude Code ignores digit keys (2026-12-10): the pick is arrow keys and Enter.
    # Same when the cursor sits on the last row: that is the free-text row, which takes digits as text (2026-12-12)
    preview = (run.get("arrows") or any(_PREVIEW.search(l) for l in raw[run["start"]:run["start"] + len(run["options"]) + 12])
               or (len(run["options"]) > 2 and run.get("cursor") == run["options"][-1]["n"]))
    return {"question": question, "options": run["options"], "fp": fp.hexdigest()[:12], "tabs": tabs,
            "submit": run.get("submit"), "cursor": run.get("cursor", 1), "preview": preview}


# "Ask  영상 종류   VoiceStudio   Submit" (2026-12-12, no hint line); a narrow pane wraps it onto more lines (2026-12-22)
_TABLINE = re.compile(r"^ *Ask {2,}\S[^\n]*(?:\n +\S[^\n]*){0,3}?(?: {2,}|\n +)Submit *$", re.M)
_ARROW_ROW = re.compile(r"^(\s*)([❯›]\s|\s\s)(\S.*?)\s*$")


def _arrow_menu(lines):
    """Unnumbered menu at the bottom: rows at one indent, one with the ❯ cursor, then a blank and an 'Esc to cancel' hint."""
    tail = [i for i, l in enumerate(lines) if l.strip()][-1:]
    if not tail or "esc to cancel" not in lines[tail[0]].lower():
        return None
    end = tail[0] - 1
    while end >= 0 and not lines[end].strip():
        end -= 1
    rows = []
    i = end
    while i >= 0:
        m = _ARROW_ROW.match(lines[i])
        if not m or (rows and m.group(1) != rows[0][1]):
            break
        rows.insert(0, (i, m.group(1), m.group(2).strip() != "", m.group(3)))
        i -= 1
    cursor = [k for k, r in enumerate(rows) if r[2]]
    if len(rows) < 2 or len(cursor) != 1:
        return None
    return {"start": rows[0][0], "live": True, "arrows": True, "cursor": cursor[0] + 1,
            "options": [{"n": k + 1, "label": r[3], "desc": ""} for k, r in enumerate(rows)]}


def is_trust_dialog(screen):
    """Claude's folder trust question at startup (the hint is 'enter to confirm' in newer Claude Code, capitalised before)."""
    return "Yes, I trust this folder" in (screen or "") and "enter to confirm" in (screen or "").lower()


def pick_moves(dialog, n):
    """Down (+) or Up (-) presses that bring the cursor from where it is to option n."""
    return n - (dialog.get("cursor") or 1)


def submit_downs(dialog):
    """Down presses that bring the cursor from where it is to the unnumbered Submit/Next row under the options."""
    c = dialog.get("cursor", 1)
    return 0 if c == 0 else len(dialog["options"]) - c + 1


def last_assistant_text(messages):
    """Text the session is waiting on: its final message, or '' when the user already replied."""
    texts = [m for m in messages if m["role"] != "tool"]
    if texts and texts[-1]["role"] == "assistant":
        return texts[-1]["text"]
    return ""


SPENT_FOR = 5 * 3600   # an account that hit its limit is not switched back to for this long (the 5-hour window)
SETTLE = 180           # after any switch, wait before judging: parked sessions still show the old notice for a moment


def auto_switch_target(limited, current, saved, spent, now, last_switch):
    """The saved account to switch to when sessions are parked on the usage limit, or None.
    `spent` maps an account to the time it last ran out. Pure: the caller records and switches."""
    if not limited or not current or now - last_switch < SETTLE:
        return None
    return next((e for e in saved if e != current and now - spent.get(e, 0.0) >= SPENT_FOR), None)


def fresh_limited(limited, stale):
    """(panes newly parked, stale panes still parked). `stale` are panes whose notice was already on screen at the last
    switch: it belongs to the account that was left, so it is no evidence against the current one."""
    return [p for p in limited if p not in stale], {p for p in stale if p in limited}


_CTX = re.compile(r"(?:^|\|)\s*💬\s+(\d{1,3})%", re.M)
COMPACT_BELOW = 20   # percent of context left
COMPACT_GAP = 900    # a session is not compacted again within this many seconds (compaction itself takes minutes)


def parse_context(screen):
    """Percent of the context window LEFT, from the status line at the bottom of a Claude session's screen, or None."""
    m = _CTX.search(screen_tail(screen, 7))
    return int(m.group(1)) if m else None


def should_compact(left, status, last, now):
    """Owner, 2026-12-06: compact every session whose context drops below 20%. Only while it rests: a running turn
    or an open question is left alone and picked up at the next look."""
    return left is not None and left < COMPACT_BELOW and status in ("idle", "done") and now - last >= COMPACT_GAP
