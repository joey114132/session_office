# office.server.snapshot 테스트: herdr 목록 + ack + 마지막 메시지 → 화면용 세션 목록
import unittest
from office import server


def agent(pane, status, seq, title="t", sid="s1", kind="claude"):
    return {"pane_id": pane, "agent_status": status, "completion_seq": seq, "agent": kind,
            "terminal_title_stripped": title, "cwd": "/home/you",
            "agent_session": {"value": sid} if sid else None}


class Snapshot(unittest.TestCase):
    def test_states_and_bubbles(self):
        agents = [agent("p1", "working", None, "A", "a"), agent("p2", "idle", 7, "B", "b"),
                  agent("p3", "idle", 3, "C", "c"), agent("p4", "blocked", 2, "D", "d")]
        texts = {"a": "x", "b": "끝났습니다.", "c": "어느 쪽으로 할까요?", "d": ""}
        out = server.snapshot(agents, {"p2": 6, "p3": 3, "p4": 2}, lambda sid: texts[sid])
        by = {s["pane"]: s for s in out}
        self.assertEqual([by[p]["state"] for p in ("p1", "p2", "p3", "p4")], ["working", "done", "idle", "question"])
        self.assertEqual(by["p2"]["bubble"], "끝났습니다.")
        self.assertEqual(by["p1"]["bubble"], "")
        self.assertEqual(by["p2"]["name"], "B")

    def test_attention_first_then_working_then_idle(self):
        agents = [agent("p1", "idle", 1), agent("p2", "working", None), agent("p3", "idle", 9), agent("p4", "blocked", 1)]
        out = server.snapshot(agents, {"p1": 1, "p3": 8, "p4": 1}, lambda sid: "")
        self.assertEqual([s["state"] for s in out], ["question", "done", "working", "idle"])

    def test_agent_without_session_or_seq(self):
        out = server.snapshot([agent("p9", "idle", None, "codex", None, "codex")], {}, lambda sid: 1 / 0)
        self.assertEqual(out[0]["state"], "idle")
        self.assertEqual(out[0]["kind"], "codex")

    def test_first_sight_acks_current_seq(self):
        acks = {}
        server.remember_new([agent("p1", "idle", 5), agent("p2", "working", None)], acks)
        self.assertEqual(acks, {"p1": 5, "p2": None})
        server.remember_new([agent("p1", "idle", 6)], acks)
        self.assertEqual(acks, {"p1": 5, "p2": None})

    def test_pane_first_seen_working_raises_its_first_done(self):
        # new or resumed session: herdr has no completion yet while it works; its first finish must not be auto-read
        acks = {}
        server.remember_new([agent("p2", "working", None)], acks)
        a = agent("p2", "done", 7)
        server.remember_new([a], acks)
        self.assertEqual(server.snapshot([a], acks, lambda sid: "끝났습니다.")[0]["state"], "done")


class Guard(unittest.TestCase):
    HOSTS = {"100.1.2.3:8780"}

    def test_page_and_reads_need_only_our_host(self):
        self.assertTrue(server.request_ok("GET", "100.1.2.3:8780", None, self.HOSTS))

    def test_other_host_name_is_refused(self):
        # DNS rebinding: an outside name pointed at our address
        self.assertFalse(server.request_ok("GET", "evil.example:8780", None, self.HOSTS))
        self.assertFalse(server.request_ok("GET", None, None, self.HOSTS))

    def test_post_needs_the_page_header(self):
        # a form on another site cannot set a custom header
        self.assertFalse(server.request_ok("POST", "100.1.2.3:8780", None, self.HOSTS))
        self.assertTrue(server.request_ok("POST", "100.1.2.3:8780", "1", self.HOSTS))


if __name__ == "__main__":
    unittest.main()



class Busy(unittest.TestCase):
    def test_background_work_hides_the_raised_hand(self):
        a = [agent("p1", "idle", 6)]
        a[0]["agent_session"] = {"value": "sid-1"}
        out = server.snapshot(a, {"p1": 5}, lambda sid: "끝났습니다.", lambda sid: True)
        self.assertEqual(out[0]["state"], "working")
        out = server.snapshot(a, {"p1": 5}, lambda sid: "끝났습니다.", lambda sid: False)
        self.assertEqual(out[0]["state"], "done")

    def test_live_status_files(self):
        import json, os, tempfile
        d = tempfile.mkdtemp()
        rows = [(os.getpid(), "s-shell", "shell"), (os.getpid(), "s-idle", "idle"), (2 ** 22 + 12345, "s-dead", "busy")]
        for n, (pid, sid, st) in enumerate(rows):
            with open(os.path.join(d, f"{n}.json"), "w") as f:
                json.dump({"pid": pid, "sessionId": sid, "status": st}, f)
        self.assertEqual(server.busy_sessions(d), {"s-shell"})



class Static(unittest.TestCase):
    def test_known_file_types_under_static(self):
        self.assertTrue(server.static_path("/static/vendor/three.module.min.js").endswith("/static/vendor/three.module.min.js"))

    def test_escape_and_unknown_types_are_refused(self):
        for bad in ("/static/../office/server.py", "/static/%2e%2e/intent.md", "/static/vendor/x.py", "/static/", "/static/nope.js"):
            self.assertEqual(server.static_path(bad), "", bad)



class Media(unittest.TestCase):
    def setUp(self):
        import os, tempfile
        self.root = os.path.realpath(tempfile.mkdtemp())
        for n in ("a.png", "clip.mp4", "notes.txt", "key.pem"):
            open(os.path.join(self.root, n), "wb").write(b"0123456789")
        os.symlink("/etc/passwd", os.path.join(self.root, "sneaky.png"))

    def test_pictures_and_videos_under_an_allowed_root(self):
        import os
        for n in ("a.png", "clip.mp4"):
            self.assertEqual(server.media_path(os.path.join(self.root, n), [self.root]), os.path.join(self.root, n))

    def test_everything_else_is_refused(self):
        import os
        r = self.root
        for bad in (os.path.join(r, "notes.txt"), os.path.join(r, "key.pem"), os.path.join(r, "missing.png"),
                    os.path.join(r, "sneaky.png"), os.path.join(r, "..", "a.png"), "a.png", "", "/etc/passwd"):
            self.assertEqual(server.media_path(bad, [r]), "", bad)
        self.assertEqual(server.media_path(os.path.join(r, "a.png"), ["/nonexistent"]), "")

    def test_hidden_file_name_is_refused(self):
        import os
        open(os.path.join(self.root, ".hidden.png"), "wb").write(b"x")
        self.assertEqual(server.media_path(os.path.join(self.root, ".hidden.png"), [self.root]), "")

    def test_hidden_folder_directly_under_a_root_is_refused(self):
        import os
        os.mkdir(os.path.join(self.root, ".secret"))
        open(os.path.join(self.root, ".secret", "a.png"), "wb").write(b"x")
        self.assertEqual(server.media_path(os.path.join(self.root, ".secret", "a.png"), [self.root]), "")

    def test_byte_ranges(self):
        self.assertEqual(server.byte_range("bytes=0-3", 10), (0, 3))
        self.assertEqual(server.byte_range("bytes=4-", 10), (4, 9))
        self.assertEqual(server.byte_range("bytes=-3", 10), (7, 9))
        self.assertEqual(server.byte_range("bytes=2-99", 10), (2, 9))
        for bad in (None, "", "items=0-1", "bytes=a-b", "bytes=0-1,3-4"):
            self.assertIsNone(server.byte_range(bad, 10), bad)
        for unsat in ("bytes=9-2", "bytes=10-", "bytes=-0"):
            self.assertEqual(server.byte_range(unsat, 10), "unsatisfiable", unsat)



class SeenDone(unittest.TestCase):
    def test_agent_without_completion_counter_can_be_acknowledged(self):
        a = agent("p1", "done", None, kind="codex")
        a["state_change_seq"] = 212
        self.assertEqual(server.snapshot([a], {}, lambda sid: "")[0]["state"], "done")
        self.assertEqual(server.ack_seq(a), 212)
        self.assertEqual(server.snapshot([a], {"p1": 212}, lambda sid: "")[0]["state"], "idle")



class Resume(unittest.TestCase):
    def test_only_parked_sessions_are_nudged(self):
        agents = [agent("p1", "idle", 1), agent("p2", "idle", 1), agent("p3", "working", None)]
        screens = {"p1": Limit_STUCK, "p2": "❯ ", "p3": Limit_STUCK}
        self.assertEqual(server.limited_panes(agents, screens.get), ["p1"])

    def test_a_session_waiting_in_a_dialog_is_never_nudged(self):
        self.assertEqual(server.limited_panes([agent("p1", "blocked", 1)], {"p1": Limit_STUCK}.get), [])


Limit_STUCK = "  ⚠ Usage limit reached · limit resets 2am\n    Continuing automatically at 2am · Esc to cancel"



class AckSeq(unittest.TestCase):
    def test_ack_covers_only_what_the_owner_saw(self):
        # the page rendered completion 5; a new turn finished (6) before the ack arrived: the hand must stay up
        self.assertEqual(server.seq_to_ack(6, 5), 5)
        self.assertEqual(server.seq_to_ack(6, None), 6)
        self.assertEqual(server.seq_to_ack(6, 99), 6)
        self.assertEqual(server.seq_to_ack(6, "x"), 6)
        self.assertIsNone(server.seq_to_ack(None, 5))

    def test_ack_never_moves_backwards(self):
        # a second device with an older page must not bring back a hand the owner already put down
        self.assertEqual(server.seq_to_ack(6, 3, already=5), 5)
        self.assertEqual(server.seq_to_ack(6, 6, already=5), 6)


class Prune(unittest.TestCase):
    def test_pane_missing_for_a_moment_keeps_its_ack(self):
        # herdr drops a pane from `agent list` while the agent restarts; its next finish must still raise "!"
        acks = {"p1": 5, "p2": 3}
        server.remember_new([agent("p1", "idle", 6)], acks)
        server.remember_new([agent("p1", "idle", 6), agent("p2", "done", 8)], acks)
        self.assertEqual(acks, {"p1": 5, "p2": 3})

    def test_empty_list_keeps_acks(self):
        # herdr 가 잠깐 빈 목록을 내도 기록을 날리지 않는다
        acks = {"p1": 5}
        server.remember_new([], acks)
        self.assertEqual(acks, {"p1": 5})


class Pets(unittest.TestCase):
    def test_each_session_carries_its_running_subagent_count(self):
        agents = [agent("p1", "working", None, "A", "a"), agent("p2", "idle", 1, "B", "b"), agent("p3", "idle", 1, "C", "")]
        out = server.snapshot(agents, {"p2": 1, "p3": 1}, lambda sid: "", get_pets=lambda sid: {"a": 3}.get(sid, 0))
        self.assertEqual({s["pane"]: s["pets"] for s in out}, {"p1": 3, "p2": 0, "p3": 0})

    def test_each_session_carries_its_running_background_shell_count(self):
        agents = [agent("p1", "working", None, "A", "a"), agent("p3", "idle", 1, "C", "")]
        out = server.snapshot(agents, {"p3": 1}, lambda sid: "", get_shells=lambda sid: 2)
        self.assertEqual({s["pane"]: s["shells"] for s in out}, {"p1": 2, "p3": 0})


if __name__ == "__main__":
    unittest.main()


class Names(unittest.TestCase):
    """A name the owner gave a session wins over the terminal title; the title is kept for the rename box."""

    def test_custom_name_by_session_id(self):
        a = [agent("p1", "idle", 1, "제목 A", "sid-aaaa"), agent("p2", "idle", 1, "제목 B", "sid-bbbb")]
        out = {s["pane"]: s for s in server.snapshot(a, {"p1": 1, "p2": 1}, lambda sid: "", names={"sid-aaaa": "수어 본진"})}
        self.assertEqual(out["p1"]["name"], "수어 본진")
        self.assertTrue(out["p1"]["renamed"])
        self.assertFalse(out["p2"]["renamed"])
        self.assertEqual(out["p2"]["name"], "제목 B")
        self.assertEqual(out["p1"]["title"], "제목 A")

    def test_session_without_an_id_is_keyed_by_pane(self):
        a = [agent("p9", "idle", None, "codex", None, "codex")]
        self.assertEqual(server.snapshot(a, {}, lambda sid: "", names={"p9": "코덱스 일꾼"})[0]["name"], "코덱스 일꾼")

    def test_species_chosen_at_creation_is_keyed_by_pane(self):
        a = [agent("p1", "idle", None), agent("p2", "idle", None, sid="s2")]
        out = {s["pane"]: s for s in server.snapshot(a, {}, lambda sid: "", species={"p1": "komi"})}
        self.assertEqual(out["p1"]["species"], "komi")
        self.assertEqual(out["p2"]["species"], "")   # random: the page hashes the pane id as before

    def test_clean_species(self):
        self.assertEqual(server.clean_species("kinoko"), "kinoko")
        self.assertEqual(server.clean_species(""), "")
        self.assertEqual(server.clean_species("../x"), "")
        self.assertEqual(server.clean_species("A" * 40), "")

    def test_rename_key_and_cleaning(self):
        self.assertEqual(server.name_key({"pane_id": "p1", "agent_session": {"value": "sid-x"}}), "sid-x")
        self.assertEqual(server.name_key({"pane_id": "p1"}), "p1")
        self.assertEqual(server.clean_name("  새\n이름\t "), "새 이름")
        self.assertEqual(server.clean_name("   "), "")
        self.assertEqual(len(server.clean_name("가" * 100)), 40)


class FixSessions(unittest.TestCase):
    def test_pid_file_session_wins_over_herdr_guess(self):
        from office.server import fix_sessions
        a = [{"pane_id": "p1", "agent": "claude", "agent_session": {"value": "wrong", "kind": "id"}},
             {"pane_id": "p2", "agent": "claude", "agent_session": {"value": "same"}},
             {"pane_id": "p3", "agent": "codex", "agent_session": {"value": "c"}}]
        got = fix_sessions(a, {"p1": "right", "p2": "same", "p3": "x"})
        self.assertEqual([g["agent_session"]["value"] for g in got], ["right", "same", "c"])
        self.assertEqual(got[0]["agent_session"]["kind"], "id")
        self.assertEqual(a[0]["agent_session"]["value"], "wrong")  # input not changed


class OpenDialogIsBlocked(unittest.TestCase):
    """herdr 는 체크박스 하나짜리 질문 창을 done 으로 본다(2026-12-09 실측): 화면에 선택 창이 떠 있으면 blocked 로 바로잡는다."""

    def setUp(self):
        import os
        with open(os.path.join(os.path.dirname(__file__), "fixtures", "dialog_multiselect_single.txt")) as f:
            self.dialog = f.read()

    def test_done_pane_showing_a_dialog_becomes_blocked(self):
        a = [agent("p1", "done", 5), agent("p2", "done", 6), agent("p3", "working", None)]
        screens = {"p1": self.dialog, "p2": "● 끝났습니다.\n\n❯ \n  [opus-5-5 high] | 📁 x\n"}
        out = server.mark_open_dialogs(a, screens.get, {}, now=0.0)
        self.assertEqual([x["agent_status"] for x in out], ["blocked", "done", "working"])

    def test_screen_is_read_once_per_status_change(self):
        reads, cache = [], {}
        get = lambda p: reads.append(p) or "nothing"
        a = [dict(agent("p1", "done", 5), state_change_seq=9)]
        server.mark_open_dialogs(a, get, cache, now=0.0)
        server.mark_open_dialogs(a, get, cache, now=5.0)  # the dialog may draw a moment after the status change
        server.mark_open_dialogs(a, get, cache, now=20.0)  # no dialog after 15 s: stop looking until the status changes
        server.mark_open_dialogs(a, get, cache, now=30.0)
        self.assertEqual(len(reads), 2)

    def test_lowercase_hint_and_working_pane(self):
        # 2026-12-10: newer Claude Code writes "esc to cancel"; a session with background work is "working" while it asks
        low = self.dialog.replace("Esc to cancel", "esc to cancel")
        a = [agent("p1", "done", 5), agent("p2", "working", 6), agent("p3", "working", 7)]
        screens = {"p1": low, "p2": low, "p3": "● 일하는 중\n\n  esc to interrupt\n"}
        out = server.mark_open_dialogs(a, screens.get, {}, now=0.0)
        self.assertEqual([x["agent_status"] for x in out], ["blocked", "blocked", "working"])

    def test_working_pane_is_reread_every_few_seconds(self):
        reads, cache = [], {}
        get = lambda p: reads.append(p) or "nothing"
        a = [dict(agent("p1", "working", 5), state_change_seq=9)]
        for t in (0.0, 1.0, 2.0, 5.0, 6.0, 30.0):
            server.mark_open_dialogs(a, get, cache, now=t)
        self.assertEqual(len(reads), 3)  # 0, 5 and 30 s: a question opened late is still found

    def test_closed_dialog_is_noticed_without_a_status_change(self):
        cache, screen = {}, {"p1": self.dialog}
        a = [dict(agent("p1", "done", 5), state_change_seq=9)]
        self.assertEqual(server.mark_open_dialogs(a, screen.get, cache, now=0.0)[0]["agent_status"], "blocked")
        screen["p1"] = "❯ \n"  # Esc in the terminal: herdr keeps saying done
        self.assertEqual(server.mark_open_dialogs(a, screen.get, cache, now=60.0)[0]["agent_status"], "done")


class PromptLimit(unittest.TestCase):
    """긴 글(2026-12-09: 8000자에서 조용히 막혔다). herdr 는 3만 2천 자도 넘긴다: 한도는 argv 한 칸(128 KiB) 안이면 된다."""

    def test_limit_is_long_but_fits_one_argv_string(self):
        self.assertGreaterEqual(server.MAX_PROMPT, 30_000)
        self.assertLess(server.MAX_PROMPT * 3 + 1000, 131_072)  # 한글은 UTF-8 로 한 글자 3바이트


class ParkedOnLimit(unittest.TestCase):
    """2026-12-09 18:58 전환에서 resumed 0: 백그라운드 에이전트가 남은 세션(working)과 한도 선택 창(blocked)이 빠졌다."""

    QUIET = ("● 작업 중 한도에 걸렸습니다\n  ⎿  You've hit your weekly limit · resets Dec 12, 2am · out of usage credits\n\n❯ \n"
             "  [opus-5-5 high]\n  💬    24%     236k\n  ⏳ 5h    --%\n  7d     0%    12-12\n  ⏵⏵ bypass permissions on · 12\n"
             "  ● main\n  ◯ general-purpose  waiting on 1 sh…\n  ◯ general-purpose 4h 40m 13s\n")

    def setUp(self):
        import os
        with open(os.path.join(os.path.dirname(__file__), "fixtures", "limit_menu.txt")) as f:
            self.menu = f.read()

    def test_working_only_because_of_background_agents_counts(self):
        a = [agent("p1", "working", None), agent("p2", "blocked", None), agent("p3", "working", None)]
        busy = self.QUIET.replace("bypass permissions on · 12", "bypass permissions on · esc to interrupt")
        screens = {"p1": self.QUIET, "p2": self.menu, "p3": busy}
        self.assertEqual(server.limited_panes(a, screens.get), ["p1", "p2"])

    def test_quota_is_read_under_the_agent_list(self):
        from office import state
        self.assertEqual(state.parse_quota(self.QUIET)["week_left"], 0)

    def test_still_parked_ignores_the_new_accounts_healthy_status_line(self):
        after = self.QUIET.replace("7d     0%    12-12", "7d    100%    12-16")
        self.assertTrue(server.still_parked(agent("p1", "working", None), after))
        self.assertTrue(server.still_parked(agent("p2", "blocked", None), self.menu))
        busy = after.replace("bypass permissions on · 12", "bypass permissions on · esc to interrupt")
        self.assertFalse(server.still_parked(agent("p1", "working", None), busy))
