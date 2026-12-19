# office.suggest 테스트: 모델 출력 해석과 캐시 동작 (모델 호출은 가짜로 바꾼다)
import unittest

from office import suggest


class Parse(unittest.TestCase):
    def test_json_array(self):
        self.assertEqual(suggest.parse('["브랜치 먼저", "바로 push 해"]'), ["브랜치 먼저", "바로 push 해"])

    def test_array_inside_prose_or_fence(self):
        self.assertEqual(suggest.parse('여기 있습니다:\n```json\n["ㅇㅋ", "잠깐"]\n```'), ["ㅇㅋ", "잠깐"])

    def test_junk_gives_nothing(self):
        for bad in ("", "모르겠습니다", '{"a":1}', "[1, 2]", '["", "   "]'):
            self.assertEqual(suggest.parse(bad), [], bad)

    def test_trimmed_deduped_capped(self):
        out = suggest.parse('["  a ", "a", "b", "c", "d", "e", "' + "x" * 200 + '"]')
        self.assertEqual(out[:3], ["a", "b", "c"])
        self.assertEqual(len(out), 4)

    def test_long_reply_is_cut_not_dropped(self):
        self.assertEqual(len(suggest.parse('["' + "가" * 200 + '"]')[0]), 80)


class Cache(unittest.TestCase):
    def test_first_call_starts_work_and_later_calls_return_it(self):
        calls = []
        s = suggest.Suggester(lambda text: calls.append(text) or ["네", "아니요"], run_inline=True)
        self.assertEqual(s.get("m1", "할까요?"), ["네", "아니요"])
        self.assertEqual(s.get("m1", "할까요?"), ["네", "아니요"])
        self.assertEqual(len(calls), 1)

    def test_failure_is_not_retried_forever(self):
        calls = []
        def boom(text):
            calls.append(1)
            raise RuntimeError("x")
        s = suggest.Suggester(boom, run_inline=True)
        self.assertEqual(s.get("m1", "q"), [])
        self.assertEqual(s.get("m1", "q"), [])
        self.assertEqual(len(calls), 1)

    def test_failure_is_tried_again_later_but_not_forever(self):
        calls, clock = [], [0.0]
        s = suggest.Suggester(lambda text: calls.append(1) or [], run_inline=True, now=lambda: clock[0])
        s.get("m1", "q")
        clock[0] = 30.0
        s.get("m1", "q")
        self.assertEqual(len(calls), 1)
        for t in (100.0, 200.0, 300.0, 400.0):
            clock[0] = t
            s.get("m1", "q")
        self.assertEqual(len(calls), 3)

    def test_message_starting_with_a_dash_is_not_read_as_an_option(self):
        argv = suggest.command("- 첫째\n- 둘째\n어느 쪽으로 할까요?")
        self.assertEqual(argv[-2], "--")
        self.assertTrue(argv[-1].startswith("- 첫째"))

    def test_summary_prompt_keeps_both_ends(self):
        p = suggest.summary_prompt("결론 먼저. " + "중간 " * 5000 + "마지막 할 일.")
        self.assertTrue(p.startswith("결론 먼저."))
        self.assertTrue(p.endswith("마지막 할 일."))
        self.assertLess(len(p), 6200)

    def test_which_messages_get_a_summary(self):
        m = [{"id": "a", "role": "assistant", "text": "x" * 900}, {"id": "u", "role": "user", "text": "y" * 900},
             {"id": "b", "role": "assistant", "text": "짧음"}, {"id": "c", "role": "assistant", "text": "x" * 800},
             {"id": "d", "role": "assistant", "text": "x" * 800}, {"id": "e", "role": "assistant", "text": "x" * 800}]
        self.assertEqual([x["id"] for x in suggest.to_summarize(m)], ["c", "d", "e"])

    def test_summary_lines_may_be_longer_than_reply_chips(self):
        out = suggest.parse('["' + "가" * 150 + '"]', cap=4, width=120)
        self.assertEqual(len(out[0]), 120)

    def test_prompt_keeps_the_end_of_a_long_message(self):
        p = suggest.build_prompt("앞" * 5000 + "마지막 질문?")
        self.assertIn("마지막 질문?", p)
        self.assertLess(len(p), 4500)


if __name__ == "__main__":
    unittest.main()
