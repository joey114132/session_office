# office.state.links 테스트: 세션이 한 말에서 열어 볼 링크를 뽑는다
import unittest
from office import state


def a(text):
    return {"role": "assistant", "text": text}


class Links(unittest.TestCase):
    def test_newest_message_first_without_duplicates(self):
        msgs = [a("보세요 https://a.example/x 그리고 http://100.1.2.3:8780/."), a("다시 https://a.example/x, 새로 https://b.example/y")]
        self.assertEqual([l["url"] for l in state.links(msgs)],
                         ["https://a.example/x", "https://b.example/y", "http://100.1.2.3:8780/"])

    def test_markdown_title_is_kept_and_korean_after_the_url_is_not_part_of_it(self):
        out = state.links([a("[대시보드](https://claude.ai/artifact/abc-1) 와 https://c.example/page를 보세요")])
        self.assertEqual(out, [{"url": "https://claude.ai/artifact/abc-1", "title": "대시보드"},
                               {"url": "https://c.example/page", "title": ""}])

    def test_only_what_the_session_said_and_only_http(self):
        msgs = [{"role": "user", "text": "https://user.example/"}, a("javascript:alert(1) ftp://x.example/ `https://code.example/q`")]
        self.assertEqual([l["url"] for l in state.links(msgs)], ["https://code.example/q"])

    def test_capped(self):
        msgs = [a(" ".join(f"https://x.example/{i}" for i in range(40)))]
        self.assertEqual(len(state.links(msgs, cap=12)), 12)
        self.assertEqual(state.links(msgs, cap=12)[0]["url"], "https://x.example/0")


class Shells(unittest.TestCase):
    START = '{"type":"tool_result","content":"Command running in background with ID: %s. Output is being written to: /tmp/x/%s.output."}'

    def test_started_and_not_yet_reported_shells_are_pending(self):
        raw = self.START % ("bab1", "bab1") + "\n" + self.START % ("bcd2", "bcd2") + "\n<task-notification>\n<task-id>bab1</task-id>"
        self.assertEqual(state.pending_shells(raw), {"bcd2"})

    def test_the_phrase_alone_is_not_a_shell(self):
        self.assertEqual(state.pending_shells("grep 'running in background with ID: [a-z]*' log"), set())

    def test_a_quoted_copy_of_the_start_line_inside_another_result_is_not_a_shell(self):
        quoted = self.START % ("bzz9", "bzz9")
        self.assertEqual(state.pending_shells('{"content":' + __import__("json").dumps("saw: " + quoted) + "}"), set())


if __name__ == "__main__":
    unittest.main()


class KeepLinks(unittest.TestCase):
    """한 번 나온 링크는 기록 끝에서 밀려나도 남는다."""

    def test_link_that_left_the_tail_stays_after_the_new_ones(self):
        kept = [{"url": "https://old.example/a", "title": "대시보드"}]
        fresh = [{"url": "https://new.example/b", "title": ""}]
        self.assertEqual([l["url"] for l in state.keep_links(kept, fresh)], ["https://new.example/b", "https://old.example/a"])
        self.assertEqual(state.keep_links(kept, [])[0]["title"], "대시보드")

    def test_same_url_once_and_keeps_a_title_it_had(self):
        kept = [{"url": "https://a.example/x", "title": "보고서"}]
        out = state.keep_links(kept, [{"url": "https://a.example/x", "title": ""}])
        self.assertEqual(out, [{"url": "https://a.example/x", "title": "보고서"}])

    def test_cap_drops_the_oldest(self):
        kept = [{"url": f"https://k.example/{i}", "title": ""} for i in range(40)]
        out = state.keep_links(kept, [{"url": "https://n.example/0", "title": ""}], cap=40)
        self.assertEqual(len(out), 40)
        self.assertEqual(out[0]["url"], "https://n.example/0")
        self.assertNotIn("https://k.example/39", [l["url"] for l in out])


class DialogTabs(unittest.TestCase):
    """질문이 여러 개인 선택 창(위에 ← … → 줄)은 다음 질문으로 넘길 수 있어야 한다."""

    def test_multi_question_dialog_reports_tabs(self):
        import os
        with open(os.path.join(os.path.dirname(__file__), "fixtures", "dialog_multi_tabs.txt")) as f:
            d = state.parse_dialog(f.read())
        self.assertTrue(d["tabs"])
        self.assertEqual(len(d["options"]), 5)
        self.assertTrue(d["options"][0]["label"].startswith("[✔]"))

    def test_plain_dialog_has_no_tabs(self):
        d = state.parse_dialog("Do you want to proceed?\n❯ 1. Yes\n  2. No\n\nEsc to cancel\n")
        self.assertFalse(d["tabs"])
        self.assertIsNone(d["submit"])


def _fx(name):
    import os
    with open(os.path.join(os.path.dirname(__file__), "fixtures", name)) as f:
        return f.read()


class MultiSelectDialog(unittest.TestCase):
    """질문 1개짜리 복수 선택 창(2026-12-09 수화 세션): 숫자는 체크만 켜고 끄므로 Submit 줄로 내려 Enter 를 눌러야 한다."""

    def test_single_question_multiselect_has_a_submit_row(self):
        d = state.parse_dialog(_fx("dialog_multiselect_single.txt"))
        self.assertFalse(d["tabs"])
        self.assertEqual(d["submit"], "Submit")
        self.assertEqual([o["n"] for o in d["options"]], [1, 2, 3, 4])
        self.assertEqual(d["options"][3]["desc"], "")  # the Submit row is not the last option's description
        self.assertEqual(state.submit_downs(d), 4)

    def test_cursor_on_submit_row_is_still_the_live_dialog(self):
        d = state.parse_dialog(_fx("dialog_multiselect_at_submit.txt"))
        self.assertIsNotNone(d)
        self.assertEqual(state.submit_downs(d), 0)

    def test_toggling_a_box_keeps_the_dialog_fingerprint(self):
        a = state.parse_dialog(_fx("dialog_multiselect_single.txt"))
        b = state.parse_dialog(_fx("dialog_multiselect_single.txt").replace("[✔] beta", "[ ] beta"))
        self.assertEqual(a["fp"], b["fp"])

    def test_new_tab_line_is_a_multi_question_dialog(self):
        for name in ("dialog_tabs_v2_single.txt", "dialog_tabs_v2_multi.txt", "dialog_tabs_v2_submit.txt"):
            self.assertTrue(state.parse_dialog(_fx(name))["tabs"], name)
        self.assertEqual(state.parse_dialog(_fx("dialog_tabs_v2_multi.txt"))["submit"], "Next")

    def test_narrow_pane_wraps_the_tab_line(self):
        """2026-12-22 w9:p3J, 39 columns: no "다음" button, so three ticked boxes could not be sent."""
        s = _fx("dialog_tabs_narrow.txt")
        self.assertTrue(state.parse_dialog(s)["tabs"])
        self.assertTrue(state.parse_dialog(s.replace("       Next\n", ""))["tabs"])  # a one-choice question has no Next row
        self.assertTrue(state.parse_dialog(s.replace("받아쓴 글   Submit", ""))["tabs"])  # tab line scrolled off: Next is enough
        self.assertTrue(state.parse_dialog(_fx("dialog_tabs_narrow_submit.txt"))["tabs"])  # "Submit" alone on the second line
        long = s.replace("       Next\n", "").replace("  │ 선택 가능)", "  │ 선택 가능)\n" + "  │ 긴 질문\n" * 20)
        self.assertTrue(state.parse_dialog(long)["tabs"])
        chat = "  Ask  questions\n  - one\n  then  Submit\n"  # the same words in the chat above must not hide 제출
        self.assertFalse(state.parse_dialog(chat + _fx("dialog_multiselect_single.txt"))["tabs"])


class PreviewDialog(unittest.TestCase):
    """미리보기 상자가 옆에 붙은 질문 창(2026-12-10 joey-c0): 숫자 '1' 을 19번 보내도 안 골라졌다. 화살표로 옮겨 Enter."""

    def test_preview_column_is_cut_from_labels(self):
        d = state.parse_dialog(_fx("dialog_preview_side.txt"))
        self.assertTrue(d["preview"])
        self.assertEqual([o["label"] for o in d["options"]], ["위에 버튼 + 아래 검색", "지금 자리 유지", "먼저 그림 둘 다 보고"])
        self.assertEqual(d["options"][0]["desc"], "(Recommended)")
        self.assertEqual(d["options"][2]["desc"], "결정")
        self.assertEqual(d["cursor"], 1)

    def test_plain_dialog_is_not_preview(self):
        self.assertFalse(state.parse_dialog("질문?\n❯ 1. 가\n  2. 나\n")["preview"])

    def test_pick_moves_from_cursor(self):
        d = state.parse_dialog(_fx("dialog_preview_side.txt"))
        self.assertEqual([state.pick_moves(d, n) for n in (1, 2, 3)], [0, 1, 2])
        self.assertEqual(state.pick_moves(dict(d, cursor=3), 1), -2)


class FreeTextCursor(unittest.TestCase):
    """YouTube 세션(2026-12-12): 채팅 글이 질문의 '직접 입력' 칸에 들어가 커서가 거기 남았고, 그 뒤 숫자 1·4 가 글자로 쌓였다."""

    def test_cursor_on_free_text_row_picks_with_arrows(self):
        d = state.parse_dialog(_fx("dialog_freetext_cursor.txt"))
        self.assertEqual(d["cursor"], 4)
        self.assertTrue(d["preview"])
        self.assertEqual(state.pick_moves(d, 1), -3)

    def test_question_and_tabs_of_new_tab_line(self):
        d = state.parse_dialog(_fx("dialog_freetext_cursor.txt"))
        self.assertTrue(d["tabs"])
        self.assertTrue(d["question"].startswith("My Video Channel"))

    def test_cursor_on_first_row_still_uses_digits(self):
        self.assertFalse(state.parse_dialog("질문?\n❯ 1. 가\n  2. 나\n  3. Type something\n")["preview"])


class MenuOnScreen(unittest.TestCase):
    """Unity 세션(2026-12-12): 계정 선택 창('❯ Exit Claude Code')이 떠 있는데 채팅 글이 보통 프롬프트로 가서 Enter 가 Exit 를 눌렀다."""

    def test_account_owner_menu_blocks_prompts(self):
        self.assertTrue(state.menu_on_screen(_fx("account_owner_menu.txt")))

    def test_normal_prompt_screen_is_not_a_menu(self):
        self.assertFalse(state.menu_on_screen("● 끝났습니다.\n────\n❯ \n────\n  [opus-5-5 medium] | 📁 joey\n  ⏵⏵ bypass permissions on\n"))
        self.assertFalse(state.menu_on_screen("✻ Working… (esc to interrupt)\n"))


class ArrowMenuDialog(unittest.TestCase):
    """번호 없는 권한 질문(2026-12-10 joey-c0 '❯ No / Yes'): 카드가 '터미널에서 답해 주세요'만 띄웠다."""

    def test_unnumbered_menu_becomes_options(self):
        d = state.parse_dialog(_fx("dialog_arrow_permission.txt"))
        self.assertEqual([(o["n"], o["label"]) for o in d["options"]], [(1, "No"), (2, "Yes")])
        self.assertEqual(d["question"].splitlines()[-1], "Do you want to proceed?")
        self.assertTrue(d["preview"])  # digits do nothing here: picked with arrows and Enter
        self.assertEqual(d["cursor"], 1)
        self.assertEqual(state.pick_moves(d, 2), 1)

    def test_cursor_on_second_row(self):
        d = state.parse_dialog("Proceed?\n   No\n ❯ Yes\n\n Esc to cancel\n")
        self.assertEqual(d["cursor"], 2)

    def test_input_prompt_is_not_a_menu(self):
        self.assertIsNone(state.parse_dialog("● done\n\n❯ hello\n  world\n\n? for shortcuts\n"))


class DialogReplyGuards(unittest.TestCase):
    def test_typed_reply_must_come_from_the_dialog_on_screen(self):
        d = {"fp": "abc", "options": [{"n": 1, "label": "Yes", "desc": ""}, {"n": 2, "label": "No", "desc": ""}]}
        self.assertTrue(state.same_dialog(d, "abc"))
        self.assertFalse(state.same_dialog(d, "old"))     # the page still shows the previous question
        self.assertFalse(state.same_dialog(d, None))      # the page has not drawn the dialog yet
        self.assertTrue(state.same_dialog(None, None))    # an arrow-key menu has no fingerprint: other rules refuse it

    def test_tail_keeps_as_many_links_as_the_sticky_list(self):
        raw = "\n".join('{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"https://x.example/%d"}]}}' % i for i in range(20))
        self.assertEqual(len(state.tail_links(raw)), 20)


class NarrowPaneSetting(unittest.TestCase):
    def test_status_line_wrapped_in_a_narrow_pane_is_still_read(self):
        screen = ("❯\n────────────────────────────────────────\n  [opus-5-5 medium] | 📁 work\n  💬    38%     620k\n"
                  "  ⏳ 5h    --%\n  7d     8%     12-09\n  ⏵⏵ bypass permissions on · 4\n")
        self.assertEqual(state.parse_setting(screen), {"model": "opus-5-5", "effort": "medium"})


class MythosModel(unittest.TestCase):
    def test_mythos_can_be_chosen_and_is_sent_by_its_full_id(self):
        self.assertIn("mythos", state.MODELS)
        self.assertEqual(state.setting_command("model", "mythos"), "/model claude-mythos-5-2")
        self.assertEqual(state.setting_command("model", "opus"), "/model opus")

    def test_alias_is_sent_as_the_id_the_settings_point_at(self):
        # 2026-12-22: an already running older Claude Code turned "/model opus" into the previous Opus
        ids = state.alias_ids({"env": {"ANTHROPIC_DEFAULT_OPUS_MODEL": "claude-opus-5-6", "ANTHROPIC_DEFAULT_HAIKU_MODEL": "x; rm"}})
        self.assertEqual(state.setting_command("model", "opus", ids), "/model claude-opus-5-6")
        self.assertEqual(state.setting_command("model", "haiku", ids), "/model haiku")
        self.assertEqual(state.setting_command("model", "mythos", ids), "/model claude-mythos-5-2")


class NarrowSwitchQuestion(unittest.TestCase):
    def test_switch_model_question_wrapped_in_a_narrow_pane(self):
        screen = ("✢ Polishing…\n▔▔▔▔▔▔▔▔▔▔\n  Switch model?\n  Your next response will be slower\n  and use more tokens\n\n"
                  "  This conversation is cached for the\n  current model. Switching to Mythos\n  5.2 means the full history gets\n  re-read.\n\n"
                  "  ❯ 1. Yes, switch to Mythos 5.2\n    2. No, go back\n\n  Enter to confirm · Esc to cancel\n")
        self.assertEqual(state.model_switch_option(screen), 1)


class TrustDialog(unittest.TestCase):
    """새 세션의 폴더 신뢰 질문(2026-12-10): 새 Claude Code 는 'enter to confirm' 을 소문자로 써서 자동 Yes 가 안 눌렸다."""

    HOME = (" Accessing workspace:\n\n /home/you\n\n Claude Code'll be able to read, edit, and execute files here. This is your\n"
            " home folder, so Yes lasts for this session only.\n\n Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n"
            " enter to confirm · esc to cancel\n")

    def test_lowercase_hint_is_the_trust_dialog(self):
        self.assertTrue(state.is_trust_dialog(self.HOME))
        self.assertTrue(state.is_trust_dialog(self.HOME.replace("enter to confirm", "Enter to confirm")))

    def test_other_screens_are_not(self):
        self.assertFalse(state.is_trust_dialog("Yes, I trust this folder 라고 대화에 적었을 뿐\n"))
        self.assertFalse(state.is_trust_dialog(""))


class AskToolText(unittest.TestCase):
    """AskUserQuestion 호출이 채팅에 JSON 덩어리로 보였다(2026-12-10 "왜 이런식으로 나오냐"). 질문과 번호 선택지로 보인다."""

    def test_question_and_numbered_options(self):
        t = state.tool_text("AskUserQuestion", {"questions": [{"question": "어떻게 올릴까요?", "header": "공개 범위", "options": [
            {"label": "그대로 공개", "description": "누구나 열 수 있는 링크."}, {"label": "올리지 않음", "description": ""}]}]})
        self.assertTrue(t.startswith("❓"))
        self.assertNotIn("{", t)
        self.assertIn("어떻게 올릴까요?", t)
        self.assertIn("1. **그대로 공개** — 누구나 열 수 있는 링크.", t)
        self.assertIn("2. **올리지 않음**", t)

    def test_bad_input_does_not_crash(self):
        self.assertTrue(state.tool_text("AskUserQuestion", {"questions": "x"}).startswith("❓"))
