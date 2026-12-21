# 파일 관리자에서 복사한 파일(경로)을 붙여넣을 때 받아 줄 경로를 고르는 규칙
import os
import tempfile
import unittest
from office import manage


class LocalUploadSource(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp()
        self.dl = os.path.join(self.home, "Downloads")
        os.makedirs(self.dl)
        self.f = os.path.join(self.dl, "a.pdf")
        open(self.f, "wb").write(b"x")

    def test_file_in_downloads_is_taken(self):
        self.assertEqual(manage.local_upload_source("file://" + self.f, self.home), self.f)
        self.assertEqual(manage.local_upload_source(self.f, self.home), self.f)

    def test_percent_encoded_uri(self):
        g = os.path.join(self.dl, "한 글.pdf")
        open(g, "wb").write(b"x")
        uri = "file://" + self.dl + "/%ED%95%9C%20%EA%B8%80.pdf"
        self.assertEqual(manage.local_upload_source(uri, self.home), g)

    def test_outside_allowed_folders_is_refused(self):
        other = os.path.join(self.home, ".ssh")
        os.makedirs(other)
        key = os.path.join(other, "id")
        open(key, "w").write("k")
        self.assertEqual(manage.local_upload_source(key, self.home), "")
        self.assertEqual(manage.local_upload_source(self.dl + "/../.ssh/id", self.home), "")

    def test_symlink_out_of_downloads_is_refused(self):
        secret = os.path.join(self.home, "secret.txt")
        open(secret, "w").write("s")
        link = os.path.join(self.dl, "s.txt")
        os.symlink(secret, link)
        self.assertEqual(manage.local_upload_source(link, self.home), "")

    def test_missing_or_directory_is_refused(self):
        self.assertEqual(manage.local_upload_source(os.path.join(self.dl, "none.pdf"), self.home), "")
        self.assertEqual(manage.local_upload_source(self.dl, self.home), "")
        self.assertEqual(manage.local_upload_source("http://x/a.pdf", self.home), "")


if __name__ == "__main__":
    unittest.main()
