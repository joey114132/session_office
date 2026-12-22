"""Codex 세션 기록(~/.codex/sessions rollout)을 채팅 메시지로 읽는지 확인한다."""
import json
import os
import tempfile
import unittest
from unittest import mock

from office import server, state


def _item(**item):
    return json.dumps({"type": "event_msg", "payload": {"type": "item_completed", "item": item}})


ROLLOUT = "\n".join([
    json.dumps({"type": "session_meta", "payload": {"id": "x"}}),
    json.dumps({"type": "response_item", "payload": {"type": "message", "role": "user",
                                                     "content": [{"type": "input_text", "text": "# AGENTS.md instructions"}]}}),
    _item(type="UserMessage", id="u1", content=[{"type": "text", "text": "fix it"}]),
    _item(type="Reasoning", id="r1", summary_text=[], raw_content=[]),
    _item(type="CommandExecution", id="c1", command=["/usr/bin/zsh", "-lc", "ls -la"]),
    _item(type="FileChange", id="f1", changes={"/a.py": {"type": "update", "unified_diff": "@@ -1 +1 @@\n-old\n+new\n"},
                                               "/b.py": {"type": "add", "content": "hello"}}),
    _item(type="AgentMessage", id="a1", content=[{"type": "Text", "text": "Done."}]),
])


class CodexChat(unittest.TestCase):
    def test_rollout_becomes_chat_messages(self):
        self.assertEqual([(m["role"], m["text"], m["id"]) for m in state._parse(ROLLOUT)],
                         [("user", "fix it", "u1"), ("assistant", "Done.", "a1")])

    def test_tools(self):
        tools = [m for m in state._parse(ROLLOUT, tools=True) if m["role"] == "tool"]
        self.assertEqual([m["id"] for m in tools], ["c1:0", "f1:0", "f1:1"])
        self.assertIn("```bash\nls -la\n```", tools[0]["text"])
        self.assertIn("`/a.py`", tools[1]["text"])
        self.assertIn("- old\n+ new", tools[1]["text"])
        self.assertIn("hello", tools[2]["text"])

    def test_code_blocks_start_on_their_own_line_and_survive_fences_inside(self):
        t = state.tool_text("Bash", {"command": "cat <<E\n```\nE"})
        self.assertTrue(t.startswith("💻 Bash\n````bash\n"), t)
        self.assertTrue(t.endswith("\n````"), t)

    def test_moved_file_names_both_paths(self):
        m = state._parse(_item(type="FileChange", id="f", changes={"/a": {"type": "update", "unified_diff": "", "move_path": "/b"}}), tools=True)
        self.assertEqual(m[0]["text"], "🔧 Move `/a` to `/b`")

    def test_malformed_items_are_skipped(self):
        bad = "\n".join([json.dumps({"type": "event_msg", "payload": None}), _item(type="FileChange", changes=None),
                         _item(type="CommandExecution", command=None), _item(type=["x"]), json.dumps({"type": "event_msg", "payload": {"type": "item_completed"}})])
        self.assertEqual([m for m in state._parse(bad, tools=True) if m["role"] != "tool"], [])

    def test_transcript_path_finds_a_codex_rollout(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home}):
            d = os.path.join(home, ".codex/sessions/2026/12/22")
            os.makedirs(d)
            f = os.path.join(d, "rollout-2026-12-22T12-02-10-01a2-bb.jsonl")
            open(f, "w").close()
            self.assertEqual(server.transcript_path("01a2-bb"), f)
            self.assertEqual(server.transcript_path("../x"), "")


if __name__ == "__main__":
    unittest.main()
