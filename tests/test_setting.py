# office.state 의 모델과 effort 테스트: 상태줄에서 현재 값을 읽고, 바꿀 때 보낼 슬래시 명령을 만든다
import unittest
from office import state

SCREEN = "reply\n❯ \n  [fable-5-2 high] | 📁 joey | 💬    --%     1.0m | 7d    36%     12-09\n  ⏵⏵ auto mode on"


class ParseSetting(unittest.TestCase):
    def test_model_and_effort_from_the_status_line(self):
        self.assertEqual(state.parse_setting(SCREEN), {"model": "fable-5-2", "effort": "high"})

    def test_model_without_effort(self):
        self.assertEqual(state.parse_setting("x\n  [haiku-5-5] | 📁 joey\n"), {"model": "haiku-5-5", "effort": ""})

    def test_background_agent_rows_below_the_status_line(self):
        screen = ("❯\n─────\n  [opus-5-5 high]\n  📁 desk\n  💬     9%     95k | ⏳ 5h    --%\n  7d    24%     12-12\n"
                  "  ⏵⏵ bypass permissions on · 14\n\n  ● main\n" + "  ◯ general-purpose  waiting on 1 sh…\n" * 5)
        self.assertEqual(state.parse_setting(screen), {"model": "opus-5-5", "effort": "high"})

    def test_narrow_pane_wraps_the_status_line_onto_eight_lines(self):
        screen = ("reply\n─────\n❯\n─────\n  [opus-5-5 medium]\n  📁 DEUX_leader-testprune\n  🌿 chore/x\n  💬    70%     697k\n"
                  "  ⏳ 5h    --%\n  7d     4%     12-16\n  📊 today 4.8M (cache 2.8B)\n  ⏵⏵ bypass permissions on · ← 2 age…\n")
        self.assertEqual(state.parse_setting(screen), {"model": "opus-5-5", "effort": "medium"})

    def test_brackets_in_the_conversation_are_not_the_status_line(self):
        self.assertIsNone(state.parse_setting("[opus-5-5 max] 라고 적었습니다\n" + "\n".join("l%d" % i for i in range(8))))
        self.assertIsNone(state.parse_setting("  see [link text] | here\n"))


class SettingCommand(unittest.TestCase):
    def test_known_values_become_slash_commands(self):
        self.assertEqual(state.setting_command("model", "sonnet"), "/model sonnet")
        self.assertEqual(state.setting_command("effort", "xhigh"), "/effort xhigh")

    def test_anything_else_is_refused(self):
        for kind, value in (("model", "sonnet; rm -rf ~"), ("model", "gpt"), ("effort", "ultra"), ("clear", ""), ("model", None)):
            self.assertIsNone(state.setting_command(kind, value))


if __name__ == "__main__":
    unittest.main()


class ModelSwitchDialog(unittest.TestCase):
    """`/model x` in a session that already has a conversation asks "Switch model?" before it applies."""

    ASK = ("  의자는 이제 기본 장비가 되었습니다.\n▔▔▔▔\n  Switch model?\n  Your next response will be slower and use more tokens\n"
           "  ❯ 1. Yes, switch to Sonnet 5.5\n    2. No, go back\n  Enter to confirm · Esc to cancel\n")

    def test_finds_the_yes_option(self):
        self.assertEqual(state.model_switch_option(self.ASK), 1)

    def test_nothing_to_confirm(self):
        self.assertIsNone(state.model_switch_option("❯ /model opus\n  ⎿  Set model to Opus 5.5\n❯ \n  [opus-5-5 medium] | x\n"))
        self.assertIsNone(state.model_switch_option(""))

    def test_the_words_quoted_in_a_reply_are_not_a_dialog(self):
        self.assertIsNone(state.model_switch_option("● 화면에 Switch model? 이 뜨면 1. Yes, switch to Sonnet 을 고르세요\n❯ \n"))
