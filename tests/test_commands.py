# 명령어 고르기 창의 스킬 목록: SKILL.md 앞머리에서 이름과 설명만 읽고, 이상한 이름은 뺀다
import os, tempfile, unittest
from office.server import list_skills


class Skills(unittest.TestCase):
    def test_reads_frontmatter_and_skips_bad(self):
        with tempfile.TemporaryDirectory() as d:
            def mk(dirname, body):
                os.makedirs(os.path.join(d, dirname)); open(os.path.join(d, dirname, 'SKILL.md'), 'w').write(body)
            mk('a', '---\nname: watch\ndescription: "Watch a video"\n---\nbody')
            mk('b', '---\nname: bad name; rm\n---\n')
            mk('c', 'no frontmatter')
            mk('d', '---\ndescription: dir name is used\n---\n')
            mk('e', '---\nname: folded\ndescription: >-\n  First line of a folded text\n  second\n---\n')
            got = list_skills(d)
        self.assertEqual(got, [{'name': 'watch', 'desc': 'Watch a video'}, {'name': 'd', 'desc': 'dir name is used'}, {'name': 'folded', 'desc': 'First line of a folded text'}])

    def test_missing_root(self):
        self.assertEqual(list_skills('/nonexistent/x'), [])


if __name__ == '__main__':
    unittest.main()
