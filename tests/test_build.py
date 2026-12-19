# office.server.build_stamp 테스트: 깨진 화면 파일이 있는 동안에는 열려 있는 탭을 새로고침시키지 않는다
import os
import shutil
import tempfile
import unittest
from office import server


@unittest.skipUnless(shutil.which("node"), "node is needed to check the page files")
class BuildStamp(unittest.TestCase):
    def test_a_broken_page_file_keeps_the_last_good_stamp(self):
        with tempfile.TemporaryDirectory() as st:
            os.mkdir(os.path.join(st, "app"))
            open(os.path.join(st, "index.html"), "w").write("<html></html>")
            js = os.path.join(st, "app", "a.js")

            def write(text, t):
                open(js, "w").write(text)
                os.utime(js, (t, t))
            write("export const a = 1;\n", 1000)
            good = server.build_stamp(st)
            write("export const a = { // 닫지 않은 괄호\n", 2000)
            self.assertEqual(server.build_stamp(st), good)
            write("export const a = 2;\n", 3000)
            fixed = server.build_stamp(st)
            self.assertNotEqual(fixed, good)
            self.assertEqual(server.build_stamp(st), fixed)


if __name__ == "__main__":
    unittest.main()
