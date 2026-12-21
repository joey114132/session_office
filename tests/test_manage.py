# office.manage 테스트: 닫힌 세션 목록(히스토리), 새 세션을 만들 폴더 검사, 에이전트 시작 인자
import json
import os
import tempfile
import unittest
from office import manage


def write(path, records, pad=0):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")  # transcripts are written without spaces
        f.write(" " * pad)


def user(text, cwd="/home/you/proj"):
    return {"type": "user", "entrypoint": "cli", "cwd": cwd, "message": {"content": text}}


class History(unittest.TestCase):
    def test_closed_sessions_newest_first_with_title_and_folder(self):
        with tempfile.TemporaryDirectory() as root:
            a = os.path.join(root, "-home-joey", "aaaa1111-0000-0000-0000-000000000001.jsonl")
            b = os.path.join(root, "-home-joey-proj", "bbbb2222-0000-0000-0000-000000000002.jsonl")
            live = os.path.join(root, "-home-joey", "cccc3333-0000-0000-0000-000000000003.jsonl")
            write(a, [user("첫 질문입니다", "/home/you"), {"type": "ai-title", "aiTitle": "옛 제목"}, {"type": "ai-title", "aiTitle": "로봇 캘리브레이션"}], pad=30000)
            write(b, [user("This session is being continued from a previous conversation"), user("● Teammate @x finished"), user("제목 없는 세션의 첫 말이 제목이 된다")], pad=30000)
            write(live, [user("x")], pad=30000)
            write(os.path.join(root, "-home-joey", "aaaa1111-0000-0000-0000-000000000001", "subagents", "agent-a1.jsonl"), [user("sub")], pad=30000)
            write(os.path.join(root, "-home-joey", "dddd4444-0000-0000-0000-000000000004.jsonl"), [user("너무 짧음")])
            write(os.path.join(root, "-home-joey", "ffff6666-0000-0000-0000-000000000006.jsonl"), [{"type": "mode", "entrypoint": "cli"}], pad=30000)  # opened and closed without a word
            hidden = os.path.join(root, "-home-joey--tool", "99990000-0000-0000-0000-000000000009.jsonl")
            write(hidden, [user("a tool's own session", "/home/you/.tool/observer")], pad=30000)  # runs in a hidden folder: not the owner's work
            auto = os.path.join(root, "-home-joey", "eeee5555-0000-0000-0000-000000000005.jsonl")
            write(auto, [{"type": "user", "entrypoint": "sdk-cli", "cwd": "/home/you", "message": {"content": "Condense the tool payload"}}], pad=30000)
            os.utime(a, (2000, 2000)); os.utime(b, (1000, 1000)); os.utime(auto, (3000, 3000))
            out = manage.history(root, {"cccc3333-0000-0000-0000-000000000003"})
            self.assertEqual([(h["sid"][:8], h["title"], h["cwd"]) for h in out],
                             [("aaaa1111", "로봇 캘리브레이션", "/home/you"), ("bbbb2222", "제목 없는 세션의 첫 말이 제목이 된다", "/home/you/proj")])
            self.assertEqual(out[0]["mtime"], 2000)

    def test_branched_session_with_only_a_custom_title(self):
        # 2026-12-12 Unity 세션: branch 로 만든 세션은 ai-title 이 없어 목록에서 빠졌고 resume 할 수 없었다
        with tempfile.TemporaryDirectory() as root:
            p = os.path.join(root, "-home-joey", "05e057a1-0000-0000-0000-000000000001.jsonl")
            write(p, [user("This session is being continued from a previous conversation", "/home/you/unity"),
                      {"type": "custom-title", "customTitle": "Branched session (Branch)"}], pad=30000)
            self.assertEqual([(h["title"], h["cwd"]) for h in manage.history(root, set())],
                             [("Branched session (Branch)", "/home/you/unity")])

    def test_limit(self):
        with tempfile.TemporaryDirectory() as root:
            for i in range(5):
                write(os.path.join(root, "p", f"0000000{i}-0000-0000-0000-000000000000.jsonl"), [user(f"m{i}")], pad=30000)
            self.assertEqual(len(manage.history(root, set(), limit=3)), 3)


class Folder(unittest.TestCase):
    def test_only_real_folders_under_home(self):
        with tempfile.TemporaryDirectory() as home:
            os.mkdir(os.path.join(home, "work"))
            open(os.path.join(home, "file.txt"), "w").close()
            os.symlink("/etc", os.path.join(home, "out"))
            self.assertEqual(manage.valid_cwd(os.path.join(home, "work") + "/", home), os.path.realpath(os.path.join(home, "work")))
            self.assertEqual(manage.valid_cwd(home, home), os.path.realpath(home))
            for bad in ("/etc", os.path.join(home, "file.txt"), os.path.join(home, "missing"), os.path.join(home, "out"), os.path.join(home, "work", "..", ".."), "", None):
                self.assertEqual(manage.valid_cwd(bad, home), "", bad)


class Args(unittest.TestCase):
    def test_agent_arguments_are_fixed_per_kind(self):
        # a new Claude session always starts on opus at medium, whatever /model last saved as the default
        self.assertEqual(manage.agent_args("claude"), ["--dangerously-skip-permissions", "--model", "opus", "--effort", "medium"])
        self.assertEqual(manage.agent_args("claude", "aaaa1111-0000-0000-0000-000000000001"),
                         ["--dangerously-skip-permissions", "--resume", "aaaa1111-0000-0000-0000-000000000001"])
        self.assertEqual(manage.agent_args("codex"), ["--yolo"])

    def test_unknown_kind_or_bad_session_id_is_refused(self):
        self.assertIsNone(manage.agent_args("bash"))
        self.assertIsNone(manage.agent_args("claude", "x; rm -rf ~"))
        self.assertIsNone(manage.agent_args("codex", "aaaa1111-0000-0000-0000-000000000001"))

    def test_agent_name_is_what_herdr_accepts(self):
        import re
        names = {manage.agent_name() for _ in range(20)}
        self.assertEqual(len(names), 20)
        for n in names:
            self.assertRegex(n, r"^[a-z][a-z0-9_-]{0,31}$")

    def test_label(self):
        self.assertEqual(manage.clean_label("  새 작업\n이름 \x1b[31m  "), "새 작업 이름 [31m")
        self.assertEqual(manage.clean_label(""), "세션")
        self.assertEqual(len(manage.clean_label("가" * 100)), 40)


if __name__ == "__main__":
    unittest.main()


class UploadName(unittest.TestCase):
    """The file name is made here from the declared type only: nothing the sender typed reaches the disk path."""

    def test_known_types_get_a_safe_name(self):
        self.assertEqual(manage.upload_name("image/jpeg", "20261205-104512", "ab12cd"), "20261205-104512-ab12cd.jpg")
        self.assertEqual(manage.upload_name("video/mp4; codecs=avc1", "s", "r"), "s-r.mp4")
        self.assertEqual(manage.upload_name("AUDIO/MPEG", "s", "r"), "s-r.mp3")

    def test_any_kind_is_taken_and_keeps_only_a_safe_extension(self):
        # user 2026-12-21 "문서 파일 말고 아예 파일 그자체 가능하게": every file is taken; nothing in uploads/ is served as a web page
        self.assertEqual(manage.upload_name("application/octet-stream", "s", "r", "part.STL"), "s-r.stl")
        self.assertEqual(manage.upload_name("application/zip", "s", "r", "a.tar.gz"), "s-r.gz")
        self.assertEqual(manage.upload_name("", "s", "r", "noext"), "s-r.bin")
        self.assertEqual(manage.upload_name(None, "s", "r"), "s-r.bin")

    def test_documents_are_taken_by_the_extension_of_their_name(self):
        # phones often send documents as application/octet-stream, so the extension decides; the rest of the name is dropped
        self.assertEqual(manage.upload_name("application/pdf", "s", "r"), "s-r.pdf")
        self.assertEqual(manage.upload_name("application/octet-stream", "s", "r", "../../보고서 최종.HWP"), "s-r.hwp")
        self.assertEqual(manage.upload_name("", "s", "r", "notes.md"), "s-r.md")
        self.assertEqual(manage.upload_name("text/plain", "s", "r", "a.csv"), "s-r.csv")

    def test_a_name_cannot_reach_the_disk_path(self):
        for n in (".pdf/../../x", "../../etc/passwd", "a.p/df", "x.\\..\\y", "a.ex e", "a." + "x" * 40):
            got = manage.upload_name("application/octet-stream", "s", "r", n)
            self.assertRegex(got, r"^s-r\.[a-z0-9]{1,12}$", n)

    def test_a_declared_media_type_wins_over_the_name(self):
        self.assertEqual(manage.upload_name("image/jpeg", "s", "r", "IMG_0001.HEIC"), "s-r.jpg")
