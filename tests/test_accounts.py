# office.accounts 테스트: 임시 폴더의 가짜 자격 파일로 저장과 전환만 본다 (실제 계정 파일은 건드리지 않는다)
import json
import os
import stat
import tempfile
import unittest

from office import accounts


def write(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f)


class Accounts(unittest.TestCase):
    def setUp(self):
        d = tempfile.mkdtemp()
        self.p = accounts.Paths(os.path.join(d, "cred.json"), os.path.join(d, "conf.json"), os.path.join(d, "store"))
        write(self.p.cred, {"mcpOAuth": {"slack": 1}, "claudeAiOauth": {"accessToken": "A-tok", "accountUuid": "ua"}})
        write(self.p.conf, {"other": 7, "oauthAccount": {"emailAddress": "a@x.com", "accountUuid": "ua"}})

    def login_as_b(self):
        write(self.p.cred, {"mcpOAuth": {"slack": 2}, "claudeAiOauth": {"accessToken": "B-tok", "accountUuid": "ub"}})
        write(self.p.conf, {"other": 8, "oauthAccount": {"emailAddress": "b@x.com", "accountUuid": "ub"}})

    def test_current_and_save(self):
        self.assertEqual(accounts.current(self.p), "a@x.com")
        self.assertEqual(accounts.save_current(self.p), "a@x.com")
        self.assertEqual(accounts.saved(self.p), ["a@x.com"])
        mode = stat.S_IMODE(os.stat(os.path.join(self.p.store, "a@x.com.json")).st_mode)
        self.assertEqual(mode, 0o600)

    def test_switch_swaps_login_and_keeps_everything_else(self):
        accounts.save_current(self.p)
        self.login_as_b()
        ok, _ = accounts.switch(self.p, "a@x.com")
        self.assertTrue(ok)
        cred, conf = json.load(open(self.p.cred)), json.load(open(self.p.conf))
        self.assertEqual(cred["claudeAiOauth"]["accessToken"], "A-tok")
        self.assertEqual(cred["mcpOAuth"], {"slack": 2})
        self.assertEqual(conf["oauthAccount"]["emailAddress"], "a@x.com")
        self.assertEqual(conf["other"], 8)
        self.assertEqual(stat.S_IMODE(os.stat(self.p.cred).st_mode), 0o600)

    def test_switch_saves_the_account_it_leaves(self):
        accounts.save_current(self.p)
        self.login_as_b()
        accounts.switch(self.p, "a@x.com")
        self.assertEqual(accounts.saved(self.p), ["a@x.com", "b@x.com"])
        ok, _ = accounts.switch(self.p, "b@x.com")
        self.assertTrue(ok)
        self.assertEqual(json.load(open(self.p.cred))["claudeAiOauth"]["accessToken"], "B-tok")

    def test_unknown_or_odd_name_is_refused_and_nothing_changes(self):
        before = open(self.p.cred).read()
        for bad in ("c@x.com", "../a@x.com", "", "a@x.com/../../x"):
            ok, _ = accounts.switch(self.p, bad)
            self.assertFalse(ok, bad)
        self.assertEqual(open(self.p.cred).read(), before)

    def test_login_expiry_per_account_uses_the_live_token_for_the_current_one(self):
        write(self.p.cred, {"claudeAiOauth": {"accessToken": "A", "refreshTokenExpiresAt": 111}})
        accounts.save_current(self.p)
        write(self.p.cred, {"claudeAiOauth": {"accessToken": "A2", "refreshTokenExpiresAt": 222}})
        self.assertEqual(accounts.login_expiry(self.p), {"a@x.com": 222})

    def test_mixed_up_login_is_not_saved_over_a_good_snapshot(self):
        accounts.save_current(self.p)  # good snapshot of a@x.com (uuid ua, token A-tok)
        # the two files disagree: the tokens are B's but the config still says a@x.com
        write(self.p.cred, {"claudeAiOauth": {"accessToken": "B-tok", "accountUuid": "ub"}})
        self.assertEqual(accounts.save_current(self.p), "")
        snap = json.load(open(os.path.join(self.p.store, "a@x.com.json")))
        self.assertEqual(snap["claudeAiOauth"]["accessToken"], "A-tok")

    def test_blank_login_is_not_saved_over_a_good_snapshot(self):
        accounts.save_current(self.p)
        # Claude Code left the tokens empty (seen 2026-12-17 05:10): saving that made the account unusable
        write(self.p.cred, {"claudeAiOauth": {"accessToken": "", "refreshToken": "", "expiresAt": 0, "accountUuid": "ua"}})
        self.assertEqual(accounts.save_current(self.p), "")
        snap = json.load(open(os.path.join(self.p.store, "a@x.com.json")))
        self.assertEqual(snap["claudeAiOauth"]["accessToken"], "A-tok")

    def test_switch_falls_back_to_the_previous_snapshot(self):
        accounts.save_current(self.p)
        self.login_as_b()
        store = os.path.join(self.p.store, "a@x.com")
        os.replace(store + ".json", store + ".json.prev")
        write(store + ".json", {"claudeAiOauth": {"accessToken": "", "accountUuid": "ua"},
                                "oauthAccount": {"emailAddress": "a@x.com", "accountUuid": "ua"}})
        ok, _ = accounts.switch(self.p, "a@x.com")
        self.assertTrue(ok)
        self.assertEqual(json.load(open(self.p.cred))["claudeAiOauth"]["accessToken"], "A-tok")

    def test_previous_snapshot_is_kept(self):
        accounts.save_current(self.p)
        write(self.p.cred, {"claudeAiOauth": {"accessToken": "A-new", "accountUuid": "ua"}})
        accounts.save_current(self.p)
        prev = json.load(open(os.path.join(self.p.store, "a@x.com.json.prev")))
        self.assertEqual(prev["claudeAiOauth"]["accessToken"], "A-tok")

    def test_email_with_a_trailing_newline_is_refused(self):
        accounts.save_current(self.p)
        self.assertFalse(accounts.switch(self.p, "a@x.com\n")[0])

    def test_broken_destination_snapshot_changes_nothing(self):
        accounts.save_current(self.p)
        self.login_as_b()
        path = os.path.join(self.p.store, "a@x.com.json")
        write(path, {"claudeAiOauth": {"accessToken": "A-tok", "accountUuid": "ua"},
                     "oauthAccount": {"emailAddress": "a@x.com", "accountUuid": "SOMEONE-ELSE"}})
        before = (open(self.p.cred).read(), open(self.p.conf).read())
        self.assertFalse(accounts.switch(self.p, "a@x.com")[0])
        self.assertEqual((open(self.p.cred).read(), open(self.p.conf).read()), before)

    def test_second_write_failing_puts_the_first_back(self):
        accounts.save_current(self.p)
        self.login_as_b()
        before = json.load(open(self.p.cred))
        real = accounts._write
        def flaky(path, obj):
            if path == self.p.conf:
                raise OSError("disk full")
            real(path, obj)
        accounts._write = flaky
        try:
            ok, _ = accounts.switch(self.p, "a@x.com")
        finally:
            accounts._write = real
        self.assertFalse(ok)
        self.assertEqual(json.load(open(self.p.cred)), before)

    def test_already_current(self):
        accounts.save_current(self.p)
        ok, detail = accounts.switch(self.p, "a@x.com")
        self.assertTrue(ok)
        self.assertIn("already", detail)


if __name__ == "__main__":
    unittest.main()
