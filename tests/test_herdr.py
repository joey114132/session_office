# office.herdr.send_prompt 테스트: herdr CLI 를 가짜로 바꿔 분기만 본다
import subprocess
import unittest
from unittest import mock

from office import herdr


def cp(rc, out="", err=""):
    return subprocess.CompletedProcess([], rc, out, err)


class SendPrompt(unittest.TestCase):
    def test_plain_send(self):
        with mock.patch.object(herdr, "_run", return_value=cp(0)) as r:
            self.assertEqual(herdr.send_prompt("p1", "hi"), (True, "sent"))
        self.assertEqual(r.call_args_list[0].args[0], ["agent", "prompt", "p1", "hi"])

    def test_unsent_text_in_box_gets_enter(self):
        screen = "answer\n───── Branched session (Branch) ─\n❯ well try to search\n  on google\n────────\n  [opus-5-5 medium]\n"
        runs = [cp(0), cp(0, screen), cp(0)]
        with mock.patch.object(herdr, "_run", side_effect=runs) as r, mock.patch.object(herdr.time, "sleep"):
            self.assertEqual(herdr.send_prompt("p1", "well try to search on google"), (True, "sent (Enter pressed again)"))
        self.assertEqual(r.call_args_list[2].args[0], ["pane", "send-keys", "p1", "Enter"])

    def test_empty_box_no_extra_enter(self):
        screen = "well try to search on google\n────────\n❯ \n────────\n  [opus-5-5 medium]\n"
        with mock.patch.object(herdr, "_run", side_effect=[cp(0), cp(0, screen)]) as r, mock.patch.object(herdr.time, "sleep"):
            self.assertEqual(herdr.send_prompt("p1", "well try to search on google"), (True, "sent"))
        self.assertEqual(len(r.call_args_list), 2)

    def test_blocked_is_reported_not_typed_blindly(self):
        with mock.patch.object(herdr, "_run", return_value=cp(1, err='{"error":{"code":"agent_blocked"}}')) as r:
            self.assertEqual(herdr.send_prompt("p1", "아무 말"), (False, "blocked"))
        self.assertEqual(len(r.call_args_list), 1)

    def test_free_text_answer_goes_digit_text_enter(self):
        with mock.patch.object(herdr, "_run", return_value=cp(0)) as r:
            ok, _ = herdr.type_answer("p1", 3, "다른 방법")
        self.assertTrue(ok)
        self.assertEqual([c.args[0] for c in r.call_args_list],
                         [["pane", "send-text", "p1", "3"], ["pane", "send-text", "p1", "다른 방법"], ["pane", "send-keys", "p1", "Enter"]])

    def test_typed_but_enter_failed_is_not_retried_by_caller(self):
        with mock.patch.object(herdr, "_run", side_effect=[cp(0), cp(0), cp(1, err="boom")]):
            ok, detail = herdr.type_answer("p1", 3, "x")
        self.assertTrue(ok)
        self.assertIn("Enter", detail)

    def test_other_error(self):
        with mock.patch.object(herdr, "_run", return_value=cp(1, err="agent_not_found")):
            self.assertEqual(herdr.send_prompt("p1", "x"), (False, "agent_not_found"))

    def test_timeout_says_it_may_have_arrived(self):
        with mock.patch.object(herdr, "_run", side_effect=subprocess.TimeoutExpired("herdr", 15)):
            ok, detail = herdr.send_prompt("p1", "x")
        self.assertFalse(ok)
        self.assertIn("may have", detail)



class Interrupt(unittest.TestCase):
    def test_sends_escape_only(self):
        with mock.patch.object(herdr, "_run", return_value=cp(0)) as r:
            self.assertTrue(herdr.interrupt("p1"))
        self.assertEqual(r.call_args.args[0], ["pane", "send-keys", "p1", "esc"])



class Choose(unittest.TestCase):
    def test_types_the_digit_without_enter(self):
        with mock.patch.object(herdr, "_run", return_value=cp(0)) as r:
            self.assertTrue(herdr.choose("p1", 3))
        self.assertEqual([c.args[0] for c in r.call_args_list], [["pane", "send-text", "p1", "3"]])


class DialogSubmit(unittest.TestCase):
    def test_moves_down_to_submit_then_enter(self):
        with mock.patch.object(herdr, "_run", return_value=cp(0)) as r:
            self.assertTrue(herdr.dialog_submit("p1", 2))
        self.assertEqual([c.args[0] for c in r.call_args_list],
                         [["pane", "send-keys", "p1", "Down"], ["pane", "send-keys", "p1", "Down"], ["pane", "send-keys", "p1", "Enter"]])

    def test_stops_before_enter_when_a_move_fails(self):
        with mock.patch.object(herdr, "_run", side_effect=[cp(1)]) as r:
            self.assertFalse(herdr.dialog_submit("p1", 3))
        self.assertEqual(len(r.call_args_list), 1)


class Pack(unittest.TestCase):
    def test_moves_single_into_fullest_then_stops(self):
        import json
        state = {"w9:t1": ["w9:p1", "w9:p2", "w9:p3"], "w9:t2": ["w9:p4"], "w9:t3": ["w9:p5", "w9:p6", "w9:p7", "w9:p8"]}

        def run(args, timeout=8.0):
            if args[:2] == ["tab", "list"]:
                return cp(0, json.dumps({"result": {"tabs": [{"tab_id": t, "number": i, "pane_count": len(v), "workspace_id": "w9"}
                                                            for i, (t, v) in enumerate(state.items()) if v]}}))
            if args[:2] == ["pane", "list"]:
                return cp(0, json.dumps({"result": {"panes": [{"pane_id": p, "tab_id": t} for t, v in state.items() for p in v]}}))
            if args[:2] == ["pane", "layout"]:
                return cp(0, json.dumps({"result": {"layout": {"panes": [{"pane_id": args[3], "rect": {"width": 82, "height": 44}}]}}}))
            if args[:2] == ["pane", "move"]:
                for v in state.values():
                    if args[2] in v:
                        v.remove(args[2])
                state[args[4]].append(args[2])
            return cp(0)
        with mock.patch.object(herdr, "_run", side_effect=run):
            self.assertEqual(herdr.pack("w9"), 1)
        self.assertEqual(state["w9:t1"], ["w9:p1", "w9:p2", "w9:p3", "w9:p4"])
        self.assertEqual(state["w9:t2"], [])


class OpenPane(unittest.TestCase):
    """새 세션은 마지막 탭에 칸이 남아 있으면 그 탭을 나누고, 4칸이 차면 새 탭을 연다."""

    def fake(self, count, rects):
        import json
        tabs = {"result": {"tabs": [{"tab_id": "w9:t1", "number": 1, "pane_count": 4, "workspace_id": "w9"},
                                    {"tab_id": "w9:t2", "number": 2, "pane_count": count, "workspace_id": "w9"}]}}
        panes = {"result": {"panes": [{"pane_id": "w9:p9", "tab_id": "w9:t1"}, {"pane_id": "w9:pA", "tab_id": "w9:t2"}]}}
        layout = {"result": {"layout": {"panes": [{"pane_id": p, "rect": {"width": w, "height": h}} for p, w, h in rects]}}}
        replies = {"tab": json.dumps(tabs), "pane list": json.dumps(panes), "pane layout": json.dumps(layout),
                   "pane split": json.dumps({"result": {"pane": {"pane_id": "w9:pN"}}}),
                   "tab create": json.dumps({"result": {"root_pane": {"pane_id": "w9:pT"}}})}

        def run(args, timeout=8.0):
            key = "tab create" if args[:2] == ["tab", "create"] else "tab" if args[0] == "tab" else " ".join(args[:2])
            return cp(0, replies.get(key, ""))
        return run

    def calls(self, count, rects):
        with mock.patch.object(herdr, "_run", side_effect=self.fake(count, rects)) as r:
            pane, err = herdr.open_pane("/home/you", "새 세션")
        return pane, [c.args[0] for c in r.call_args_list]

    def test_one_pane_splits_right(self):
        pane, calls = self.calls(1, [("w9:pA", 164, 44)])
        self.assertEqual(pane, "w9:pN")
        self.assertIn(["pane", "split", "w9:pA", "--direction", "right", "--cwd", "/home/you", "--no-focus"], calls)
        self.assertIn(["pane", "rename", "w9:pN", "새 세션"], calls)

    def test_largest_pane_split_down_when_not_wide(self):
        pane, calls = self.calls(3, [("w9:pA", 82, 22), ("w9:pB", 82, 44), ("w9:pC", 82, 22)])
        self.assertIn(["pane", "split", "w9:pB", "--direction", "down", "--cwd", "/home/you", "--no-focus"], calls)

    def test_full_tab_opens_new_tab(self):
        pane, calls = self.calls(4, [])
        self.assertEqual(pane, "w9:pT")
        self.assertFalse(any(c[:2] == ["pane", "split"] for c in calls))


if __name__ == "__main__":
    unittest.main()
