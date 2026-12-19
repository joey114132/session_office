# office.server.live_subagents 테스트: 최근에 기록이 늘어난 서브에이전트 transcript 수
import os
import tempfile
import unittest
from office import server


class LiveSubagents(unittest.TestCase):
    def test_counts_only_agent_transcripts_written_recently(self):
        with tempfile.TemporaryDirectory() as d:
            sub = os.path.join(d, "subagents")
            os.mkdir(sub)
            for name, age in (("agent-a1.jsonl", 10), ("agent-b2.jsonl", 200), ("agent-old.jsonl", 4000),
                              ("agent-a1.meta.json", 5), ("notes.txt", 5)):
                p = os.path.join(sub, name)
                open(p, "w").close()
                os.utime(p, (1000 - age, 1000 - age))
            self.assertEqual(server.live_subagents(sub, now=1000), 2)

    def test_missing_folder_is_zero(self):
        self.assertEqual(server.live_subagents("/nonexistent/subagents", now=1000), 0)


if __name__ == "__main__":
    unittest.main()
