# office.state 의 상태 판정과 transcript 읽기 테스트
import json, os, tempfile, unittest
from office import state


class LooksLikeQuestion(unittest.TestCase):
    def test_last_line_question(self):
        self.assertTrue(state.looks_like_question("다 만들었습니다.\n\n이대로 1번부터 시작할까요?"))

    def test_question_with_markdown_tail(self):
        self.assertTrue(state.looks_like_question("Which one do you want?**"))

    def test_plain_report_is_not_question(self):
        self.assertFalse(state.looks_like_question("전송이 끝났습니다. 차이는 0건입니다."))

    def test_question_early_but_report_at_end(self):
        self.assertFalse(state.looks_like_question("왜 느릴까요? WiFi 때문입니다.\n\n" + "유선으로 바꿨습니다.\n" * 4))

    def test_question_inside_code_block_ignored(self):
        self.assertFalse(state.looks_like_question("끝났습니다.\n```bash\necho what?\n```"))

    def test_empty(self):
        self.assertFalse(state.looks_like_question(""))


class Classify(unittest.TestCase):
    def test_working_never_raises(self):
        self.assertEqual(state.classify("working", 5, 1, "할까요?"), "working")

    def test_blocked_is_question(self):
        self.assertEqual(state.classify("blocked", 5, 5, ""), "question")

    def test_unacked_completion_is_done(self):
        self.assertEqual(state.classify("idle", 6, 5, "끝났습니다."), "done")

    def test_seen_done_goes_quiet(self):
        # the owner opened and closed the chat: the hand comes down even though herdr still says done
        self.assertEqual(state.classify("done", 5, 5, "끝났습니다."), "idle")
        self.assertEqual(state.classify("done", 6, 5, "끝났습니다."), "done")

    def test_unacked_question_text_is_question(self):
        self.assertEqual(state.classify("idle", 6, 5, "어느 쪽으로 할까요?"), "question")

    def test_acked_is_idle_even_with_question_text(self):
        self.assertEqual(state.classify("idle", 5, 5, "어느 쪽으로 할까요?"), "idle")

    def test_no_seq_is_idle(self):
        self.assertEqual(state.classify("idle", None, None, ""), "idle")

    def test_unknown_status(self):
        self.assertEqual(state.classify("unknown", 1, 1, ""), "idle")


class Bubble(unittest.TestCase):
    def test_question_bubble_takes_last_question_line(self):
        self.assertEqual(state.bubble_text("question", "작업 끝.\n\n이대로 시작할까요?"), "이대로 시작할까요?")

    def test_bubble_is_truncated(self):
        self.assertLessEqual(len(state.bubble_text("question", "가" * 500 + "?")), 90)

    def test_done_bubble_first_line(self):
        self.assertEqual(state.bubble_text("done", "**전송이 끝났습니다.** 차이 0건.\n\n표"), "전송이 끝났습니다. 차이 0건.")

    def test_working_has_no_bubble(self):
        self.assertEqual(state.bubble_text("working", "x"), "")


class Transcript(unittest.TestCase):
    def _write(self, rows):
        f = tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False)
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.write('{"broken json\n')
        f.close()
        self.addCleanup(os.unlink, f.name)
        return f.name

    def test_messages_keep_user_text_and_assistant_text_only(self):
        p = self._write([
            {"type": "user", "message": {"content": "안녕"}},
            {"type": "assistant", "message": {"content": [{"type": "thinking", "thinking": "x"}]}},
            {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Bash", "input": {}}]}},
            {"type": "user", "message": {"content": [{"type": "tool_result", "content": "out"}]}},
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "네, 했습니다."}]}},
            {"type": "user", "isMeta": True, "message": {"content": "meta"}},
            {"type": "user", "message": {"content": [{"type": "text", "text": "<system-reminder>x</system-reminder>"}]}},
            {"type": "assistant", "isSidechain": True, "message": {"content": [{"type": "text", "text": "sub"}]}},
        ])
        self.assertEqual(state.read_messages(p), [
            {"role": "user", "text": "안녕"}, {"role": "assistant", "text": "네, 했습니다."}])

    def test_tools_shows_code_changes_and_commands(self):
        p = self._write([
            {"type": "user", "message": {"content": "고쳐"}},
            {"type": "assistant", "uuid": "u1", "message": {"content": [{"type": "tool_use", "name": "Edit",
             "input": {"file_path": "/a/b.py", "old_string": "x = 1\ny = 2", "new_string": "x = 3"}}]}},
            {"type": "assistant", "uuid": "u2", "message": {"content": [{"type": "tool_use", "name": "Bash",
             "input": {"command": "ls -la", "description": "List"}}]}},
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "끝"}]}},
        ])
        got = state.read_messages(p, tools=True)
        self.assertEqual([m["role"] for m in got], ["user", "tool", "tool", "assistant"])
        self.assertEqual(got[1]["id"], "u1:0")
        self.assertIn("/a/b.py", got[1]["text"])
        self.assertIn("- x = 1\n- y = 2\n+ x = 3", got[1]["text"])
        self.assertIn("ls -la", got[2]["text"])
        self.assertEqual(state.last_assistant_text(got), "끝")
        self.assertEqual([m["role"] for m in state.read_messages(p)], ["user", "assistant"])  # default stays text only

    def test_tools_do_not_use_up_keep(self):
        tool = {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": "/f"}}]}}
        p = self._write([{"type": "user", "message": {"content": "q0"}}, tool, tool,
                         {"type": "user", "message": {"content": "q1"}}, tool])
        got = state.read_messages(p, keep=1, tools=True)
        self.assertEqual([m["role"] for m in got], ["user", "tool"])

    def test_last_assistant_text(self):
        p = self._write([
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "첫째"}]}},
            {"type": "user", "message": {"content": "다음"}},
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "둘째?"}]}},
        ])
        self.assertEqual(state.last_assistant_text(state.read_messages(p)), "둘째?")

    def test_user_after_assistant_means_no_pending_text(self):
        p = self._write([
            {"type": "assistant", "message": {"content": [{"type": "text", "text": "할까요?"}]}},
            {"type": "user", "message": {"content": "응"}},
        ])
        self.assertEqual(state.last_assistant_text(state.read_messages(p)), "")

    def test_bulky_lines_do_not_hide_messages(self):
        # 스크린샷이나 tool 결과처럼 큰 줄이 사이에 끼어도 최근 대화를 찾아 올라간다
        filler = {"type": "attachment", "blob": "x" * 30_000}
        rows = []
        for i in range(6):
            rows += [{"type": "user", "message": {"content": f"q{i}"}}, filler, filler,
                     {"type": "assistant", "message": {"content": [{"type": "text", "text": f"a{i}"}]}}, filler]
        p = self._write(rows)
        got = state.read_messages(p, tail_bytes=20_000, keep=8)
        self.assertEqual([m["text"] for m in got], ["q2", "a2", "q3", "a3", "q4", "a4", "q5", "a5"])

    def test_tail_growth_is_capped(self):
        filler = {"type": "attachment", "blob": "x" * 30_000}
        p = self._write([{"type": "user", "message": {"content": "old"}}] + [filler] * 10)
        self.assertEqual(state.read_messages(p, tail_bytes=10_000, max_bytes=40_000), [])

    def test_line_separator_inside_text_does_not_split_the_record(self):
        p = self._write([])
        with open(p, "w", encoding="utf-8") as f:
            f.write('{"type":"assistant","message":{"content":[{"type":"text","text":"a\u2028b\u0085c?"}]}}\n')
        self.assertEqual(state.read_messages(p), [{"role": "assistant", "text": "a\u2028b\u0085c?"}])

    def test_non_object_json_line_is_skipped(self):
        p = self._write([])
        with open(p, "w") as f:
            f.write('[1,2]\n"x"\n{"type":"user","message":{"content":"ok"}}\n')
        self.assertEqual(state.read_messages(p), [{"role": "user", "text": "ok"}])

    def test_harness_text_in_the_user_role_is_not_shown_as_the_owner_speaking(self):
        p = self._write([])
        noise = ["This session is being continued from a previous conversation that ran out of context. Summary...",
                 "Another Claude session sent a message:\n<teammate-message teammate_id=\"x\">hi</teammate-message>",
                 "<teammate-message teammate_id=\"x\">hi</teammate-message>", "Base directory for this skill: /x\n# Skill",
                 "[Request interrupted by user]", "<system-reminder>\nx</system-reminder>"]
        import json as _j
        with open(p, "w", encoding="utf-8") as f:
            for t in noise + ["진짜 내 말"]:
                f.write(_j.dumps({"type": "user", "message": {"content": t}}, ensure_ascii=False) + "\n")
        self.assertEqual(state.read_messages(p), [{"role": "user", "text": "진짜 내 말"}])

    def test_missing_file(self):
        self.assertEqual(state.read_messages("/nonexistent/x.jsonl"), [])



class Background(unittest.TestCase):
    def test_agent_without_notification_is_pending(self):
        launched = "Async agent " + "launched successfully. (internal)\\nagentId: "  # split so this file is not itself a match
        raw = f'x {launched}a1b2c3 (internal) y {launched}ffff00 z <task-id>ffff00</task-id>'
        self.assertEqual(state.pending_agents(raw), {"a1b2c3"})

    def test_foreground_agent_result_is_not_pending(self):
        # a finished foreground agent also prints an id, but nothing will ever notify for it
        self.assertEqual(state.pending_agents("done.\\nagentId: abc123 (use SendMessage with to: ...)"), set())

    def test_all_notified(self):
        self.assertEqual(state.pending_agents("Async agent " + 'launched successfully. agentId: a1 ... <task-id>a1</task-id>'), set())

    def test_turn_ended_but_work_still_running_is_working(self):
        self.assertEqual(state.classify("idle", 5, 4, "끝났습니다.", busy=True), "working")
        self.assertEqual(state.classify("done", 5, 4, "끝났습니다.", busy=True), "working")

    def test_dialog_still_asks_even_when_busy(self):
        self.assertEqual(state.classify("blocked", 5, 4, "", busy=True), "question")



class ChatHelpers(unittest.TestCase):
    def test_ids_are_stable_and_unique(self):
        m = [{"role": "user", "text": "ㅇㅋ"}, {"role": "assistant", "text": "네"}, {"role": "user", "text": "ㅇㅋ"}]
        a, b = state.with_ids(m), state.with_ids(m[1:])
        self.assertEqual(len({x["id"] for x in a}), 3)
        self.assertEqual(a[1]["id"], b[0]["id"])  # the same message keeps its id when the window slides

    def test_transcript_uuid_is_the_id_when_present(self):
        m = [{"role": "user", "text": "ㅇㅋ", "id": "u-1"}, {"role": "assistant", "text": "네"}, {"role": "user", "text": "ㅇㅋ", "id": "u-2"}]
        self.assertEqual([x["id"] for x in state.with_ids(m)][::2], ["u-1", "u-2"])
        self.assertEqual(state.with_ids(m[2:])[0]["id"], "u-2")  # the later copy keeps its id when the first slides out

    def test_screen_tail_drops_blank_lines_and_keeps_the_last_ones(self):
        self.assertEqual(state.screen_tail("a\n\n  \nb\nc\n\n", 2), "b\nc")
        self.assertEqual(state.screen_tail("", 5), "")



class Limit(unittest.TestCase):
    STUCK = """● Usage limit reached · set to continue automatically at 2am
❯
  ⚠ Usage limit reached · limit resets 2am
    Continuing automatically at 2am · Esc to cancel
  ⏵⏵ auto mode on (shift+tab to cycle)"""

    def test_session_parked_on_the_limit_notice(self):
        self.assertTrue(state.hit_limit(self.STUCK))
        self.assertTrue(state.hit_limit("  ⎿  You've hit your weekly limit · resets 2am\n❯ \n  ⚠ Usage limit reached · limit resets 2am\n"))

    def test_old_notice_above_a_newer_finished_turn_is_not_parked(self):
        s = "● Usage limit reached · set to continue automatically at 2am\n❯ 이어서 해\n● 다 했습니다.\n✻ Sautéed for 1s\n❯ \n  ⏵⏵ auto mode on"
        self.assertFalse(state.hit_limit(s))

    def test_quoting_the_notice_in_prose_is_not_being_limited(self):
        self.assertFalse(state.hit_limit('그때 화면에 "Usage limit reached · set to continue" 가 떴습니다.\n❯ '))
        self.assertFalse(state.hit_limit("  the text You've hit your weekly limit · resets 2am was shown\n❯ "))

    def test_talking_about_limits_is_not_being_limited(self):
        self.assertFalse(state.hit_limit("한도(weekly limit)가 찬 계정으로 바꾸면 멈춥니다.\n❯ "))
        self.assertFalse(state.hit_limit(""))

    def test_old_notice_scrolled_away_does_not_count(self):
        self.assertFalse(state.hit_limit(self.STUCK + "\n" + "\n".join(f"line {i}" for i in range(20))))



class Dialog(unittest.TestCase):
    ASK = """● 확인이 필요합니다.

 ☐ 밖에서 접속

Tailscale을 직접 켜지 않고도 열고 싶다고 하셨습니다.
어떤 방식으로 할까요?

❯ 1. Tailscale 항상 켜두기 (Recommended)
     폰 Tailscale 앱의 항상 연결을 켭니다.
  2. 공개 주소 + Google 로그인
     Cloudflare Tunnel 로 공개 주소를 만듭니다.
  3. 공개 주소 + 비밀번호
  4. Type something.

Enter to select · ↑/↓ to navigate · Esc to cancel
"""

    def test_numbered_options_with_descriptions(self):
        d = state.parse_dialog(self.ASK)
        self.assertEqual([o["n"] for o in d["options"]], [1, 2, 3, 4])
        self.assertEqual(d["options"][0]["label"], "Tailscale 항상 켜두기 (Recommended)")
        self.assertEqual(d["options"][0]["desc"], "폰 Tailscale 앱의 항상 연결을 켭니다.")
        self.assertEqual(d["options"][2]["desc"], "")
        self.assertIn("어떤 방식으로 할까요?", d["question"])

    def test_permission_prompt(self):
        d = state.parse_dialog("Do you want to proceed?\n❯ 1. Yes\n  2. Yes, and don't ask again\n  3. No, and tell Claude what to do differently (esc)\n")
        self.assertEqual(len(d["options"]), 3)
        self.assertEqual(d["question"], "Do you want to proceed?")

    def test_old_numbered_report_above_an_arrow_menu_is_not_a_dialog(self):
        s = "결과입니다.\n1. 서버를 고쳤습니다\n2. 테스트를 돌렸습니다\n\n계속할까요?\n❯ No, exit\n  Yes, I trust this folder\nEnter to confirm · Esc to cancel\n"
        d = state.parse_dialog(s)  # the arrow menu is read since 2026-12-10, never the report above it
        self.assertEqual([o["label"] for o in d["options"]], ["No, exit", "Yes, I trust this folder"])
        self.assertTrue(d["preview"])

    def test_fingerprint_changes_with_the_dialog(self):
        a = state.parse_dialog("질문 A?\n❯ 1. 가\n  2. 나\n")
        b = state.parse_dialog("질문 B?\n❯ 1. 가\n  2. 나\n")
        self.assertTrue(a["fp"] and a["fp"] != b["fp"])
        self.assertEqual(a["fp"], state.parse_dialog("질문 A?\n  1. 가\n❯ 2. 나\n")["fp"])  # moving the cursor is the same dialog

    def test_no_dialog(self):
        for s in ("", "그냥 글입니다.\n1. 하나만 있는 목록\n", "3. 중간부터\n4. 시작\n", "❯ No, exit\n  Yes, I trust this folder\n"):
            self.assertIsNone(state.parse_dialog(s), s)

    def test_only_the_last_dialog_on_screen_counts(self):
        d = state.parse_dialog("1. 옛날\n2. 목록\n\n글\n\n질문?\n❯ 1. 가\n  2. 나\n")
        self.assertEqual([o["label"] for o in d["options"]], ["가", "나"])



class BlockedAnswer(unittest.TestCase):
    D = {"question": "q", "options": [{"n": 1, "label": "Yes", "desc": ""}, {"n": 2, "label": "No", "desc": ""},
                                      {"n": 3, "label": "Type something.", "desc": ""}]}

    def test_a_digit_on_screen_picks_that_option(self):
        self.assertEqual(state.blocked_plan(self.D, " 2 "), ("choose", 2))

    def test_free_text_goes_through_the_free_text_row(self):
        self.assertEqual(state.blocked_plan(self.D, "다른 방법으로 해줘"), ("type", 3, "다른 방법으로 해줘"))

    def test_free_text_is_refused_when_enter_would_confirm_a_listed_choice(self):
        d = {"question": "q", "options": self.D["options"][:2]}
        self.assertEqual(state.blocked_plan(d, "다른 방법으로 해줘"), ("refuse",))
        self.assertEqual(state.blocked_plan(None, "아무 말"), ("refuse",))
        self.assertEqual(state.blocked_plan(d, "7"), ("refuse",))


if __name__ == "__main__":
    unittest.main()


class QueuedPrompt(unittest.TestCase):
    """A prompt typed while the agent works is recorded as a queued_command attachment, not as a user record."""

    def _att(self, prompt, kind="human", mode="prompt"):
        return json.dumps({"type": "attachment", "uuid": "u-" + prompt[:4], "attachment": {
            "type": "queued_command", "prompt": prompt, "commandMode": mode, "origin": {"kind": kind}}})

    def test_owner_prompt_sent_mid_turn_is_a_user_message(self):
        out = state._parse(self._att("고쳐줘 지금"))
        self.assertEqual(out, [{"role": "user", "text": "고쳐줘 지금", "id": "u-고쳐줘 "}])

    def test_notices_and_other_sessions_are_not_the_owner(self):
        data = "\n".join([self._att("<task-notification>x</task-notification>", "task-notification", "task-notification"),
                          self._att("hello from a peer", "peer"),
                          json.dumps({"type": "attachment", "attachment": {"type": "file", "prompt": "x"}})])
        self.assertEqual(state._parse(data), [])
