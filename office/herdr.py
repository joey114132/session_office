# herdr CLI 호출 (세션 목록, 화면 읽기, 프롬프트 전송). 인자는 항상 argv 목록으로 넘긴다.
import json
import shutil
import subprocess
import time

from office import state

HERDR = shutil.which("herdr") or "/home/you/.local/bin/herdr"


def _run(args: list[str], timeout: float = 8.0) -> subprocess.CompletedProcess:
    return subprocess.run([HERDR, *args], capture_output=True, text=True, timeout=timeout)


def list_agents() -> list[dict]:
    p = _run(["agent", "list"])
    if p.returncode != 0:
        raise RuntimeError(f"herdr agent list failed: {p.stderr.strip()[:200]}")
    d = json.loads(p.stdout)
    return d.get("result", d).get("agents", [])


def read_screen(pane_id: str) -> str:
    p = _run(["agent", "read", pane_id, "--source", "visible"])
    return p.stdout if p.returncode == 0 else ""


def interrupt(pane_id: str) -> bool:
    """Press Escape in the pane: stops the agent's current turn without ending the session."""
    return _run(["pane", "send-keys", pane_id, "esc"]).returncode == 0


def choose(pane_id: str, n: int) -> bool:
    """Pick option n of the dialog on screen by typing its digit, as on the keyboard (no Enter)."""
    return _run(["pane", "send-text", pane_id, str(int(n))]).returncode == 0


def dialog_step(pane_id: str, forward: bool) -> bool:
    """Move to the next (Tab) or previous (Left) question of a dialog that has several questions."""
    return _run(["pane", "send-keys", pane_id, "Tab" if forward else "Left"]).returncode == 0


def dialog_submit(pane_id: str, downs: int) -> bool:
    """Submit a checkbox dialog: Down to its unnumbered Submit row, then Enter (a digit there only toggles a box)."""
    for _ in range(downs):
        if _run(["pane", "send-keys", pane_id, "Down"]).returncode != 0:
            return False  # never press Enter on whatever row the cursor stopped at
    return _run(["pane", "send-keys", pane_id, "Enter"]).returncode == 0


def dialog_pick(pane_id: str, moves: int) -> bool:
    """Pick an option by moving the cursor (Down for +, Up for -) and pressing Enter: dialogs with previews ignore digits."""
    for _ in range(abs(moves)):
        if _run(["pane", "send-keys", pane_id, "Down" if moves > 0 else "Up"]).returncode != 0:
            return False  # never press Enter on whatever row the cursor stopped at
    return _run(["pane", "send-keys", pane_id, "Enter"]).returncode == 0


SUBMIT_CHECK_S = 1.2


def send_prompt(pane_id: str, text: str) -> tuple[bool, str]:
    """Submit text as a prompt. A blocked agent rejects prompts, so the text is typed into its dialog instead."""
    try:
        p = _run(["agent", "prompt", pane_id, text], timeout=15.0)
    except subprocess.TimeoutExpired:
        return False, "herdr timed out; the prompt may have arrived, check the chat before resending"
    if p.returncode == 0:
        # 2026-12-17: a fast burst can turn the Enter into a newline, leaving the text unsent in the box
        time.sleep(SUBMIT_CHECK_S)
        if state.unsent_input(read_screen(pane_id), text) and _run(["pane", "send-keys", pane_id, "Enter"]).returncode == 0:
            return True, "sent (Enter pressed again)"
        return True, "sent"
    err = (p.stderr or p.stdout).strip()
    return False, ("blocked" if "agent_blocked" in err else err[:300])


def type_answer(pane_id: str, n: int, text: str) -> tuple[bool, str]:
    """Answer a dialog with free text: pick its free-text row by digit, type one line, press Enter."""
    if not choose(pane_id, n) or _run(["pane", "send-text", pane_id, text]).returncode != 0:
        return False, "could not type into the dialog"
    b = _run(["pane", "send-keys", pane_id, "Enter"])
    # the text is already in the dialog, so this is reported as delivered: a retry would type it twice
    return True, "typed into dialog" if b.returncode == 0 else "typed into dialog, but Enter was not pressed"


PANES_PER_TAB = 4


def _json(args: list[str]) -> dict:
    p = _run(args)
    return json.loads(p.stdout).get("result", {}) if p.returncode == 0 and p.stdout else {}


def _slot(tab_id: str) -> tuple[str, str]:
    """Where the next pane goes in a tab: its largest pane, split right when wide (cells are ~2:1), else down."""
    anchor = next((p["pane_id"] for p in _json(["pane", "list"]).get("panes", []) if p.get("tab_id") == tab_id), "")
    rects = _json(["pane", "layout", "--pane", anchor]).get("layout", {}).get("panes", []) if anchor else []
    if not rects:
        return "", ""
    big = max(rects, key=lambda p: p["rect"]["width"] * p["rect"]["height"])
    return big["pane_id"], "right" if big["rect"]["width"] >= 2 * big["rect"]["height"] else "down"


def _open_tabs(ws: str) -> list[dict]:
    """Tabs of workspace `ws` with room, fullest first (newest first on ties)."""
    tabs = [t for t in _json(["tab", "list"]).get("tabs", []) if t.get("workspace_id") == ws and t.get("pane_count", PANES_PER_TAB) < PANES_PER_TAB]
    return sorted(tabs, key=lambda t: (-t.get("pane_count", 0), -t.get("number", 0)))


def _split_last_tab(cwd: str, label: str) -> str:
    """Split the fullest tab with room in the newest tab's workspace (user 2026-12-17: four sessions per tab)."""
    tabs = _json(["tab", "list"]).get("tabs", [])
    last = max(tabs, key=lambda t: t.get("number", 0), default=None)
    room = _open_tabs(last.get("workspace_id", "")) if last else []
    big, way = _slot(room[0]["tab_id"]) if room else ("", "")
    if not big:
        return ""
    pane = _json(["pane", "split", big, "--direction", way, "--cwd", cwd, "--no-focus"]).get("pane", {}).get("pane_id", "")
    if pane:
        _run(["pane", "rename", pane, label])
    return pane


def pack(ws: str) -> int:
    """Move panes from the emptiest tab with room into the fullest one until at most one tab of `ws` is not full.
    The pane (and its agent) moves as it is; herdr closes the tab it left. Returns the number of panes moved."""
    moved = 0
    for _ in range(64):
        room = _open_tabs(ws)
        if len(room) < 2:
            break
        dst, src = room[0], room[-1]
        pane = next((p["pane_id"] for p in _json(["pane", "list"]).get("panes", []) if p.get("tab_id") == src["tab_id"]), "")
        big, way = _slot(dst["tab_id"])
        if not pane or not big or _run(["pane", "move", pane, "--tab", dst["tab_id"], "--target-pane", big, "--split", way]).returncode != 0:
            break
        moved += 1
    return moved


def open_pane(cwd: str, label: str) -> tuple[str, str]:
    """A shell pane in `cwd` for a new session: a free slot in the newest tab, or a new tab once it holds 4 panes.
    Returns (pane_id, '') or ('', error)."""
    try:
        pane = _split_last_tab(cwd, label)
    except (ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
        pane = ""  # layout unreadable: a new tab still works
    return (pane, "") if pane else new_tab(cwd, label)


def new_tab(cwd: str, label: str) -> tuple[str, str]:
    """Open a new tab with one shell pane in `cwd`. Returns (pane_id, '') or ('', error)."""
    p = _run(["tab", "create", "--cwd", cwd, "--label", label, "--no-focus"], timeout=15.0)
    try:
        return json.loads(p.stdout)["result"]["root_pane"]["pane_id"], ""
    except (ValueError, KeyError, TypeError):
        return "", (p.stderr or p.stdout).strip()[:300]


def start_agent(pane_id: str, name: str, kind: str, args: list[str]) -> tuple[bool, str]:
    """Start an agent in a pane that sits at its shell prompt. An agent that came up but waits on a startup
    question (the folder trust dialog) counts as started: ('blocked')."""
    try:
        p = _run(["agent", "start", name, "--kind", kind, "--pane", pane_id, "--timeout", "45000", "--", *args], timeout=60.0)
    except subprocess.TimeoutExpired:
        return False, "herdr timed out"
    out = p.stdout + p.stderr
    if "agent_not_ready" in out and "blocked" in out:
        return True, "blocked"
    return ('"error"' not in out and p.returncode == 0), out.strip()[:300]


def accept_trust(pane_id: str) -> bool:
    """Answer Claude's folder trust dialog with yes (second row). Only when that dialog is what the screen shows."""
    if not state.is_trust_dialog(read_screen(pane_id)):
        return False
    return _run(["pane", "send-keys", pane_id, "Down"]).returncode == 0 and _run(["pane", "send-keys", pane_id, "Enter"]).returncode == 0


def close_pane(pane_id: str) -> bool:
    return _run(["pane", "close", pane_id]).returncode == 0
