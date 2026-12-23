# office.search 테스트: 대화 기록 키워드 검색(누가 언제 한 말인지, 도구 출력 제외, 여러 낱말)
import os
import tempfile
import unittest

from office import search
from tests.test_manage import user, write

A, B, C = ("%s-0000-0000-0000-000000000001" % x for x in ("aaaa1111", "bbbb2222", "cccc3333"))


def said(role, text, ts):
    return {"type": role, "entrypoint": "cli", "cwd": "/home/you", "timestamp": ts, "uuid": ts, "message": {"content": [{"type": "text", "text": text}]}}


class Search(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = self.tmp.name

    def put(self, sid, records):
        write(os.path.join(self.root, "-home-joey", sid + ".jsonl"), records)

    def test_finds_what_was_said_newest_session_first(self):
        self.put(A, [said("user", "로봇 팔 그리퍼 고쳐줘", "2026-12-01T01:00:00.000Z"), said("assistant", "그리퍼를 고쳤습니다", "2026-12-01T01:05:00.000Z")])
        self.put(B, [said("user", "그리퍼 색 바꿔", "2026-12-05T01:00:00.000Z")])
        self.put(C, [said("user", "상관없는 말", "2026-12-06T01:00:00.000Z")])
        out = search.find(self.root, "그리퍼")
        self.assertEqual([(r["sid"], r["count"]) for r in out], [(B, 1), (A, 2)])
        self.assertEqual([(h["role"], h["ts"]) for h in out[1]["hits"]], [("assistant", 1796087100), ("user", 1796086800)])

    def test_all_words_in_one_message_any_case(self):
        self.put(A, [said("user", "Vive Tracker 연결", "2026-12-01T01:00:00.000Z"), said("user", "tracker 만", "2026-12-01T02:00:00.000Z")])
        self.assertEqual(search.find(self.root, "TRACKER vive")[0]["count"], 1)

    def test_quotes_and_backslashes_are_plain_text(self):
        self.put(A, [said("user", 'say "hi" C:\\x (.*)', "2026-12-01T01:00:00.000Z")])
        for q in ('"hi"', "C:\\x", "(.*)"):
            self.assertEqual(len(search.find(self.root, q)), 1, q)
        self.assertEqual(search.find(self.root, "--version"), [])

    def test_tool_output_harness_notes_and_program_sessions_are_left_out(self):
        tool = {"type": "user", "entrypoint": "cli", "cwd": "/home/you", "message": {"content": [{"type": "tool_result", "tool_use_id": "t", "content": "비밀낱말"}]}}
        self.put(A, [user("안녕"), tool, user("<system-reminder>비밀낱말</system-reminder>")])
        self.put(B, [{**user("비밀낱말"), "entrypoint": "sdk-cli"}])
        self.assertEqual(search.find(self.root, "비밀낱말"), [])

    def test_zero_bytes_in_a_transcript_do_not_hide_it(self):
        self.put(A, [said("user", "찾는말 앞", "2026-12-01T01:00:00.000Z")])
        with open(os.path.join(self.root, "-home-joey", A + ".jsonl"), "ab") as f:  # a freeze leaves a run of them
            f.write(b"\0" * 64 + b"\n")
        self.assertEqual(len(search.find(self.root, "찾는말")), 1)

    def test_title_match(self):
        self.put(A, [said("user", "안녕", "2026-12-01T01:00:00.000Z"), {"type": "ai-title", "aiTitle": "수화 데모"}])
        self.put(B, [said("user", "안녕", "2026-12-02T01:00:00.000Z")])
        out = search.find(self.root, "수화", {B: "내가 붙인 수화 이름"})
        self.assertEqual({(r["sid"], r["title"], r["count"]) for r in out}, {(A, "수화 데모", 0), (B, "내가 붙인 수화 이름", 0)})

    def test_snippet_keeps_the_word_in_view(self):
        s = search.snippet("가" * 500 + " 찾는말 " + "나" * 500, ["찾는말"])
        self.assertIn("찾는말", s)
        self.assertLess(len(s), 240)
        self.assertTrue(s.startswith("…") and s.endswith("…"))

    def test_too_short(self):
        self.assertEqual(search.find(self.root, " a "), [])


if __name__ == "__main__":
    unittest.main()
