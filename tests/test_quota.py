# office.state 의 사용량 읽기 테스트: 터미널 맨 아래 상태줄의 "7d NN% MM-DD" (남은 비율)
import unittest
from office import state

WIDE = "some reply text\n\n  ctx 40% | ⏳ 5h    82%     03:00 | 7d    36%     12-09\n  ▸▸ bypass permissions on"
NARROW = "reply\n  ⏳ 5h    --%\n  7d    41%     12-09\n  ▸▸ bypass permissions on · esc to interrupt"


class ParseQuota(unittest.TestCase):
    def test_wide_status_line(self):
        self.assertEqual(state.parse_quota(WIDE), {"week_left": 36, "week_reset": "12-09", "five_left": 82, "five_reset": "03:00"})

    def test_wrapped_status_line_and_unknown_five_hour(self):
        self.assertEqual(state.parse_quota(NARROW), {"week_left": 41, "week_reset": "12-09", "five_left": None, "five_reset": ""})

    def test_no_status_line_is_none(self):
        self.assertIsNone(state.parse_quota("codex> hello\n"))

    def test_numbers_quoted_in_the_conversation_above_are_ignored(self):
        screen = "상태줄에 7d 37% 12-09 가 보입니다\n" + "\n".join(f"line {i}" for i in range(8)) + "\n  ▸▸ bypass"
        self.assertIsNone(state.parse_quota(screen))


class PickQuota(unittest.TestCase):
    def q(self, left, reset="12-09"):
        return {"week_left": left, "week_reset": reset, "five_left": None, "five_reset": ""}

    def test_a_working_session_is_the_live_reading(self):
        self.assertEqual(state.pick_quota([(False, self.q(30)), (True, self.q(36)), (False, None)])["week_left"], 36)

    def test_without_a_working_session_the_lowest_of_the_newest_week_wins(self):
        got = state.pick_quota([(False, self.q(54)), (False, self.q(38)), (False, self.q(5, "12-02"))])
        self.assertEqual((got["week_left"], got["week_reset"]), (38, "12-09"))

    def test_nothing_to_read(self):
        self.assertIsNone(state.pick_quota([(True, None)]))


if __name__ == "__main__":
    unittest.main()


class AutoSwitch(unittest.TestCase):
    """한도에 걸린 세션이 있으면 아직 한도에 안 걸린 다른 저장 계정을 고른다."""
    A, B = "a@example.com", "b@example.com"

    def pick(self, limited, spent=None, now=100000.0, last=0.0):
        return state.auto_switch_target(limited, self.A, [self.A, self.B], spent or {}, now, last)

    def test_switches_to_the_other_account_when_a_session_is_parked(self):
        self.assertEqual(self.pick(1), self.B)

    def test_nothing_parked_means_no_switch(self):
        self.assertIsNone(self.pick(0))

    def test_never_bounces_back_to_an_account_that_ran_out_within_five_hours(self):
        self.assertIsNone(self.pick(1, {self.B: 100000.0 - 3600}))
        self.assertEqual(self.pick(1, {self.B: 100000.0 - 6 * 3600}), self.B)

    def test_waits_after_any_switch_so_old_notices_do_not_count_against_the_new_account(self):
        self.assertIsNone(self.pick(1, last=100000.0 - 60))

    def test_no_other_account_or_unknown_current_account(self):
        self.assertIsNone(state.auto_switch_target(1, self.A, [self.A], {}, 100000.0, 0.0))
        self.assertIsNone(state.auto_switch_target(1, "", [self.A, self.B], {}, 100000.0, 0.0))


class LimitNoticeInNarrowPane(unittest.TestCase):
    # 좁은 창 모양은 실제 캡처가 아니라 넓은 창 안내문과 좁은 창 상태줄(실측 6줄)을 합쳐 만든 것이다
    NARROW = ("● 작업 중이었습니다\n  ⚠ Usage limit reached ·\n  limit resets 2am\n    Continuing automatically at 2am · Esc\n    to cancel\n"
              "❯ \n────────\n  [opus-5-5 medium]\n  📁 proj\n  💬    31%     576k\n  ⏳ 5h    --%\n  7d     0%     12-09\n  ⏵⏵ bypass permissions on · 5\n")

    def test_notice_wrapped_and_followed_by_a_six_line_status_block(self):
        self.assertTrue(state.hit_limit(self.NARROW))

    def test_only_claude_sessions_count(self):
        from office import server
        agents = [{"pane_id": "c", "agent": "codex", "agent_status": "idle"}, {"pane_id": "k", "agent": "claude", "agent_status": "idle"}]
        self.assertEqual(server.limited_panes(agents, lambda p: self.NARROW), ["k"])


class AutoSwitchStale(unittest.TestCase):
    def test_notices_left_over_from_before_the_switch_are_not_new_evidence(self):
        self.assertEqual(state.fresh_limited(["p1", "p2"], {"p1"}), (["p2"], {"p1"}))
        self.assertEqual(state.fresh_limited(["p2"], {"p1"}), (["p2"], set()))   # p1 moved on: forget it


class AutoCompact(unittest.TestCase):
    """남은 문맥(상태줄의 💬 NN%)이 20% 아래로 떨어진 쉬는 세션에 /compact 를 보낸다."""
    def test_reads_remaining_context_from_wide_and_narrow_status_lines(self):
        self.assertEqual(state.parse_context("reply\n  [opus-5-5 medium] | 📁 x | 💬 18% 180k | ⏳ 5h 82%\n  ⏵⏵ bypass"), 18)
        self.assertEqual(state.parse_context("reply\n  [opus-5-5 medium]\n  📁 x\n  💬    31%     576k\n  ⏳ 5h    --%\n  7d     7%     12-09\n  ⏵⏵ bypass"), 31)
        self.assertIsNone(state.parse_context('본문에 "💬 5%" 라고 적었습니다\n' + "줄\n" * 9 + "❯ "))
        self.assertIsNone(state.parse_context(""))

    def test_compacts_only_below_twenty_when_resting_and_not_twice_in_a_row(self):
        ok = lambda left, status="idle", last=0.0: state.should_compact(left, status, last, 10000.0)
        self.assertTrue(ok(19)); self.assertTrue(ok(5, "done"))
        self.assertFalse(ok(20)); self.assertFalse(ok(None))
        self.assertFalse(ok(10, "working")); self.assertFalse(ok(10, "blocked")); self.assertFalse(ok(10, "unknown"))
        self.assertFalse(ok(10, last=10000.0 - 300)); self.assertTrue(ok(10, last=10000.0 - 1000))


class WeeklyLimitNotice(unittest.TestCase):
    """2026-12-06 실제 화면: 주간 한도는 상태줄 경고가 아니라 답 자리에 '⎿ You've hit your weekly limit' 로 뜬다."""
    STATUS = "❯ \n────\n  [mythos-5-2 medium] | 📁 x\n  💬    13%     461k\n  ⏳ 5h    --%\n  7d     {w}%     12-09\n  ⏵⏵ bypass permissions on · 5\n"
    NOTICE = "● 작업을 이어갑니다\n  ⎿ \xa0You've hit your weekly limit ·\n     resets Dec 9, 2pm (Asia/Seoul) ·\n     out of usage credits\n     /usage-credits to finish what\n     you started\n"

    def test_weekly_notice_counts_as_parked(self):
        self.assertTrue(state.hit_limit(self.NOTICE + self.STATUS.format(w=0)))

    def test_old_notice_above_a_healthy_status_line_does_not(self):
        self.assertFalse(state.hit_limit(self.NOTICE + self.STATUS.format(w=62)))   # 다른 계정으로 한 턴 돈 뒤

    def test_the_same_words_quoted_in_a_reply_do_not(self):
        self.assertFalse(state.hit_limit("● 화면에 You've hit your weekly limit 이 떴습니다\n" + self.STATUS.format(w=0)))
