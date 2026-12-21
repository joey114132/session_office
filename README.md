# session_office

A phone page for the Claude Code sessions running on your computer. Each session is a character sitting at a desk in a small 3D office. When a session finishes a turn, its character raises a hand with a "!". When it is waiting for your answer, it shows a "?" with the question. Tap a character to open a chat with that session and reply from your phone.

Session state comes from [herdr](https://github.com/herdrdev/herdr), and the page is served only on your [Tailscale](https://tailscale.com) address. The interface text is in Korean.

![The office: sessions as characters at their desks, the camera flying in to two of them](docs/office.gif)

| The office on a desktop | Chatting with a session | Answering a question on a phone |
|---|---|---|
| ![Office overview with "?" and "!" bubbles over the desks](docs/office_desktop.png) | ![Chat panel beside the office, with suggested replies](docs/chat_desktop.png) | ![A multiple-choice question answered with buttons](docs/question_phone.png) |

All screenshots use made-up sessions; no real project is shown.

## What the characters tell you

| On screen | Meaning |
|---|---|
| Pink **?** bubble, worker standing | The session asked you something and is waiting. Tap it to answer; choices become buttons. |
| Yellow **!** bubble, hand raised | The session finished a turn you have not read yet, including its background work. |
| Green dot, typing at the desk | The session is working. |
| Grey dot, wandering or asleep | The session is idle. |
| Dog or cat next to the desk | A subagent (dog) or a background shell command (cat) is still running. |

## How it fits together

```mermaid
flowchart LR
    phone["Phone or laptop browser"] -- "Tailscale (private network)" --> server["session_office server<br/>python3 -m office.server :8780"]
    server -- "herdr agent list / pane read" --> herdr["herdr server"]
    server -- "herdr agent prompt" --> herdr
    herdr --> panes["Claude Code and Codex sessions<br/>in herdr panes"]
    server -. "reads" .-> files["~/.claude session files<br/>and transcripts"]
```

The server polls herdr for each pane's state and reads Claude Code's own transcript to show the conversation. A message you send from the page is typed into that pane through herdr, exactly as if you had typed it at the keyboard. Nothing is sent to any outside service.

## Requirements

- A Linux machine (developed on Ubuntu 24.04)
- Python 3.12 or newer. Only the standard library is used, so there is nothing to `pip install`.
- herdr, the terminal workspace the sessions run in
- Tailscale, the private network between the computer and the phone
- Claude Code (`claude`). Codex sessions also appear, but the chat view reads Claude transcripts.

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

## 4. Using it

Tap a character or a card at the bottom to open that session's chat. A message you send arrives in its pane as if you had typed it there. When a session shows a multiple-choice question, the options appear as buttons in the chat.

To close a session, press and hold its character for half a second and drag it onto the trash pill at the bottom. The menu above the chat creates a new session or resumes an old one; the folder must be inside your home folder. The paperclip, a paste or a drag-and-drop onto the chat attaches any kind of file: it is saved in `uploads/` and its path is put in front of your prompt so the session can read it.

### Several Claude accounts (optional)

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

The four characters (Pocketbot, Kinoko, Mongle and Komi) are original designs, prebuilt into `static/models/worker.glb`.

## Licenses

- three.js: MIT (`static/vendor/THREE-LICENSE.txt`)
- Pretendard font: SIL Open Font License 1.1 (`static/fonts/LICENSE.txt`)
