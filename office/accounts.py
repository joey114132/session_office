# Claude 계정 저장과 전환: 로그인 정보(claudeAiOauth, oauthAccount)만 계정별로 보관했다가 바꿔 끼운다
import fcntl
import json
import os
import re
import subprocess
import sys
from typing import NamedTuple

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")


class Paths(NamedTuple):
    cred: str   # ~/.claude/.credentials.json  (tokens; also holds MCP logins, which are left alone)
    conf: str   # ~/.claude.json               (oauthAccount = who is logged in)
    store: str  # one <email>.json per saved account, mode 600


def default_paths() -> Paths:
    home = os.path.expanduser("~")
    return Paths(os.path.join(home, ".claude", ".credentials.json"), os.path.join(home, ".claude.json"),
                 os.path.join(home, ".config", "session_office", "accounts"))


def _read(path: str) -> dict:
    with open(path) as f:
        return json.load(f)


def _write(path: str, obj: dict) -> None:
    tmp = f"{path}.so-tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(obj, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def current(p: Paths) -> str:
    try:
        return (_read(p.conf).get("oauthAccount") or {}).get("emailAddress") or ""
    except (OSError, ValueError):
        return ""


def saved(p: Paths) -> list[str]:
    try:
        names = [n[:-5] for n in os.listdir(p.store) if n.endswith(".json")]
    except OSError:
        return []
    return sorted(n for n in names if _EMAIL.fullmatch(n))


def login_expiry(p: Paths) -> dict[str, int]:
    """When each saved login stops working unless renewed (refresh token expiry, epoch ms). No token leaves here."""
    out = {}
    for email in saved(p):
        try:
            src = _read(p.cred) if email == current(p) else _read(os.path.join(p.store, f"{email}.json"))
            out[email] = int(src["claudeAiOauth"]["refreshTokenExpiresAt"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return out


def save_current(p: Paths) -> str:
    """Store the login that is active now under its email. Returns the email, or '' when nobody is logged in."""
    email = current(p)
    oauth = _read(p.cred).get("claudeAiOauth")
    account = _read(p.conf).get("oauthAccount") or {}
    if not _EMAIL.fullmatch(email) or not oauth or not (oauth.get("accessToken") or oauth.get("refreshToken")):
        return ""  # a blank login (Claude Code empties the tokens when a refresh fails) never replaces a saved one
    a, b = oauth.get("accountUuid"), account.get("accountUuid")
    if a and b and a != b:
        return ""  # the two files disagree about who is logged in: never store one account's tokens under the other's name
    os.makedirs(p.store, mode=0o700, exist_ok=True)
    path = os.path.join(p.store, f"{email}.json")
    if os.path.exists(path):
        _write(path + ".prev", _read(path))  # a copy: the primary snapshot is never missing, even for a moment
    _write(path, {"claudeAiOauth": oauth, "oauthAccount": account})
    return email


def _usable(snap: dict, email: str) -> bool:
    """A snapshot that really is that account: both halves present and agreeing with each other and the name."""
    oauth, account = snap.get("claudeAiOauth") or {}, snap.get("oauthAccount") or {}
    a, b = oauth.get("accountUuid"), account.get("accountUuid")
    return bool(oauth.get("accessToken")) and account.get("emailAddress") == email and not (a and b and a != b)


def switch(p: Paths, email: str) -> tuple[bool, str]:
    """Make a saved account the active login. The account being left is saved first, so its newest tokens are kept."""
    if not _EMAIL.fullmatch(email or "") or email not in saved(p):
        return False, "no such saved account"
    os.makedirs(p.store, mode=0o700, exist_ok=True)
    with open(os.path.join(p.store, ".lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if current(p) == email:
            return True, "already on this account"
        snap = None
        for name in (f"{email}.json", f"{email}.json.prev"):  # .prev: the snapshot before the last save
            try:
                cand = _read(os.path.join(p.store, name))
            except (OSError, ValueError):
                continue
            if _usable(cand, email):
                snap = cand
                break
        if snap is None:
            return False, f"{email} 저장된 로그인이 비어 있거나 깨졌습니다. 그 계정으로 다시 로그인하세요 (./account.sh add)"
        save_current(p)
        before = _read(p.cred)
        _write(p.cred, {**before, "claudeAiOauth": snap["claudeAiOauth"]})
        try:
            conf = _read(p.conf)  # read as late as possible: running sessions rewrite this file often
            conf["oauthAccount"] = snap["oauthAccount"]
            _write(p.conf, conf)
        except (OSError, ValueError) as e:
            _write(p.cred, before)  # never leave one account's tokens with the other account's name
            return False, f"switch failed and was undone: {e}"
    return True, f"switched to {email}"


def locked_save(p: Paths) -> str:
    """save_current under the same lock as switch, for the command line."""
    os.makedirs(p.store, mode=0o700, exist_ok=True)
    with open(os.path.join(p.store, ".lock"), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return save_current(p)


def main(argv: list[str]) -> int:
    p = default_paths()
    cmd = argv[1] if len(argv) > 1 else "list"
    if cmd == "list":
        for e in saved(p):
            print(("* " if e == current(p) else "  ") + e)
        print(f"current: {current(p) or '(none)'}")
    elif cmd == "save":
        print(f"saved: {locked_save(p) or '(nobody logged in)'}")
    elif cmd == "add":
        print(f"saved: {locked_save(p) or '(nobody logged in)'}; now log in with the other account")
        subprocess.run(["claude", "auth", "login"], check=False)
        print(f"saved: {locked_save(p) or '(login did not finish)'}")
    elif cmd == "use" and len(argv) > 2:
        ok, detail = switch(p, argv[2])
        print(detail)
        return 0 if ok else 1
    else:
        print("usage: account.sh list | save | add | use <email>")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
