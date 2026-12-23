<p align="center">
  <img src="docs/banner.png" alt="session_office: every AI coding session becomes a little character in an office you can check from your phone" width="100%">
</p>

<p align="center">
  <img alt="Python 3.12+" src="https://img.shields.io/badge/python-3.12%2B-f2a65a?style=flat-square&labelColor=1b1520">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-stdlib%20only-f2a65a?style=flat-square&labelColor=1b1520">
  <img alt="three.js" src="https://img.shields.io/badge/3D-three.js-f2a65a?style=flat-square&labelColor=1b1520">
  <img alt="Tailscale only" src="https://img.shields.io/badge/network-Tailscale%20only-f2a65a?style=flat-square&labelColor=1b1520">
</p>

<p align="center"><b>Run a dozen Claude Code sessions at once and see, from your phone, which one is done and which one is waiting for you.</b></p>

<p align="center">
  <img src="docs/office.gif" alt="The office: sessions as characters at their desks, the camera flying in to two of them" width="88%">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#controls">Controls</a> ·
  <a href="#1-install-and-use-herdr">Install</a> ·
  <a href="#development">Development</a>
</p>

## Quick start

Already have herdr, Tailscale and Claude Code? Three commands:

```bash
git clone https://github.com/joey114132/session_office.git ~/session_office
cd ~/session_office && python3 -m office.server
./link.sh   # open the printed address on your phone
```

New to herdr or Tailscale? Follow [the install steps](#1-install-and-use-herdr) below; it takes about ten minutes.

## Why

When many agent sessions run in parallel, finding the one that finished or got stuck on a question means opening every terminal tab. session_office puts them all in one room. A session that finished raises its hand, a session that needs you holds up a question, and you answer it with a tap, wherever you are.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/office_desktop.png" alt="Office overview with ? and ! bubbles over the desks"><br><b>See everything at once</b><br>Each desk is a session. Bubbles show which ones are done or waiting.</td>
    <td width="33%" valign="top"><img src="docs/chat_desktop.png" alt="Chat panel beside the office with suggested replies"><br><b>Chat with any session</b><br>Read the conversation and reply. What you send is typed into that terminal.</td>
    <td width="33%" valign="top"><img src="docs/question_phone.png" alt="A multiple-choice question answered with buttons"><br><b>Answer with a tap</b><br>Multiple-choice questions become buttons on your phone.</td>
  </tr>
</table>

<sub>All screenshots use made-up sessions; no real project is shown. The interface is available in English and Korean.</sub>

<p align="center"><img src="docs/chars.png" alt="The four characters: Pocketbot, Kinoko, Mongle and Komi" width="100%"></p>

## What the characters tell you

| On screen | Meaning |
|---|---|
| Pink **?** bubble, worker standing | The session asked you something and is waiting. Tap it to answer; choices become buttons. |
| Yellow **!** bubble, hand raised | The session finished a turn you have not read yet, including its background work. |
| Green dot, typing at the desk | The session is working. |
| Grey dot, wandering or asleep | The session is idle. |
| Dog or cat next to the desk | A subagent (dog) or a background shell command (cat) is still running. |

<p align="center"><img src="docs/arch.png" alt="Your phone, over Tailscale, to the session_office server, to herdr, to your Claude Code and Codex sessions" width="100%"></p>

The server polls [herdr](https://github.com/herdrdev/herdr) for each pane's state and reads Claude Code's own transcript to show the conversation. A message you send from the page is typed into that pane through herdr, exactly as if you had typed it at the keyboard. The page is served only on your [Tailscale](https://tailscale.com) address. The one thing that goes out is the optional suggested replies and summaries, which call `claude -p` on your own Claude login, the same account your sessions already use.

## Features

**The office**
- One character per session, with a status bubble: **?** waiting for you, **!** finished, typing while it works.
- A dog next to the desk for each running subagent, a cat for each background shell command.
- Tap the **?** or **!** counter at the top to jump to the next session in that state.
- The header shows how much of your weekly and 5-hour Claude usage is left.
- **Search past chats** at the top finds words you or Claude said in any Claude session, open or closed. Tap a result to open that session; a closed one is started again.
- English or Korean UI, light or dark theme: open **Settings** with the gear button (top bar on wide screens, above the zoom buttons on phones). The language follows your browser until you pick one.

**The chat**
- The whole conversation, including each tool call: diffs, commands and file reads, folded to one line until you tap them.
- Suggested replies under the last answer; tap one to put it in the text box.
- Questions with choices become buttons, including multi-question and checkbox dialogs.
- Switch the session's model and effort from the chat header.
- Attach any file with the paperclip, a paste or drag-and-drop. Code blocks have a copy button.
- Type `/` for a picker of built-in commands and your skills. The "링크" button lists every URL the session wrote.

**Sessions**
- Start a new Claude Code or Codex session in any folder under your home with the **+** button, or resume a past one. Pick its character, or leave it on Random.
- Rename a session by tapping its name in the chat header.
- Close one by holding its character and dropping it on the trash.

**Hands-off helpers**
- When a session hits its usage limit, the page can switch to another saved Claude account and tell the parked sessions to carry on.
- Sessions that drop below 20% context left get `/compact` while they are idle.
- New sessions started from the page answer Claude's folder-trust question for you.

## Controls

| Do this | Mouse and keyboard | Touch |
|---|---|---|
| Open a session's chat | Click a character, its desk or its card | Tap it |
| Move around the office | Drag | Drag with one finger |
| Zoom | Mouse wheel, or the + and − buttons | Pinch |
| Fit the whole office | Double-click empty floor, or the "전체" button | Double-tap empty floor |
| Next / previous session | `Ctrl` + `↓` / `↑` (also `→` / `←` when not typing) | Swipe the card strip |
| Jump to the next waiting or finished session | Click the **?** or **!** counter | Tap it |
| Send a message | `Enter` (`Shift`+`Enter` for a new line) | Send button (`Enter` adds a line) |
| Pick a command | Type `/`, then `↑` `↓` and `Tab` or `Enter` | Type `/` and tap |
| Rename or close from the card strip | Right-click a card | Hold a card for half a second |
| Close a session | Hold a character for half a second, drag it to the trash | Same |
| Close the chat, a menu or a picker | `Esc` | Tap outside it |

## Requirements

- A Linux machine (developed on Ubuntu 24.04)
- Python 3.12 or newer. Only the standard library is used, so there is nothing to `pip install`.
- herdr, the terminal workspace the sessions run in
- [ripgrep](https://github.com/BurntSushi/ripgrep) (`rg`), for searching past chats. Everything else works without it.
- Tailscale, the private network between the computer and the phone
- Claude Code (`claude`). Codex (`codex`, signed in with ChatGPT) works too: start it from **+**, read its replies, commands and file edits, and send it prompts. The usage meter, model picker and account switch are Claude only.

## 1. Install and use herdr

herdr is a terminal workspace manager for AI coding agents. This page only sees sessions started inside herdr.

```bash
curl -fsSL https://herdr.dev/install.sh | sh
herdr --version
```

This is the install command from the herdr README; `brew install herdr` also works.

Open herdr in a project folder and start Claude Code in one of its panes as usual:

```bash
cd ~/my-project
herdr
# then, inside a herdr pane
claude
```

The sessions live in the herdr server, so closing the herdr window does not stop them. `herdr status` shows the server, and a session appears on the page once it is listed by `herdr agent list`.

New sessions created from the page go into herdr tabs, up to four panes per tab.

## 2. Install and connect Tailscale

The server listens only on the machine's Tailscale address. It refuses to start on a public interface.

On the computer:

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale ip -4      # prints a 100.x.y.z address when connected
```

On the phone, install the Tailscale app from the app store and sign in with **the same account** as the computer. Both devices should then appear under Machines in the Tailscale admin console.

**Security.** The page has no password. Any device on your tailnet can open it and send prompts to your sessions, and if those sessions run with permission prompts skipped, that is a remote shell on your computer. Keep the tailnet to yourself and do not share it. Colleagues should each run their own copy on their own computer and tailnet. Requests from other websites through your browser are blocked by a Host check and an `X-Office` header on every POST.

## 3. Run

```bash
git clone https://github.com/joey114132/session_office.git ~/session_office
cd ~/session_office
python3 -m office.server
./link.sh            # prints the address to open on the phone, e.g. http://100.x.y.z:8780/
```

Open that address in the phone's browser. The port is 8780.

To start it automatically, install it as a systemd user service. `session-office.service` assumes the repository is at `~/session_office`; edit `WorkingDirectory` if it is somewhere else.

```bash
mkdir -p ~/.config/systemd/user
cp session-office.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now session-office
systemctl --user status session-office
loginctl enable-linger "$USER"   # keep it running after you log out
```

## Several Claude accounts (optional)

If you use more than one Claude account, you can switch between them from the page. Login data is stored only in `~/.config/session_office/accounts/`, and the browser only ever receives email addresses.

```bash
./account.sh save        # save the account you are logged in with now
./account.sh add         # log in with another account and save it
./account.sh list
```

## Development

```bash
python3 -m unittest discover -s tests -v
for f in static/app/*.js; do node --input-type=module --check < "$f"; done
```

| Path | What it is |
|---|---|
| `office/state.py` | Pure functions that read session state from terminal screens (tested) |
| `office/herdr.py` | Calls to the herdr CLI |
| `office/server.py` | Standard-library HTTP server |
| `static/` | The whole UI, no build step; 3D uses three.js from `static/vendor/` |

The four characters (Pocketbot, Kinoko, Mongle and Komi) are original designs, prebuilt into `static/models/worker.glb`. Body, arms and legs are rigged as separate pieces, so a moving limb never drags the body. The toon outline is pushed slightly away from the camera near the joints (`static/app/toon.js`), which removes seam lines where the arms, legs and head meet the body while the limb edges stay crisp.

## Licenses

- three.js: MIT (`static/vendor/THREE-LICENSE.txt`)
- Pretendard font: SIL Open Font License 1.1 (`static/fonts/LICENSE.txt`)
