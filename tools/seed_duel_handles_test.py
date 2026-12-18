"""Unit tests use fixtures. Only member_smoke.py explicitly calls check_emulator()."""

import http.client
import io
import json
import os
import secrets
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch
from urllib.parse import urlsplit

from tools import roster_report, seed_duel_handles as migration
from tools.seed_duel_handles import GAME, ROOT

ONE = "a" * 26 + "012345"
TWO = "b" * 26 + "abcdef"
THREE = "c" * 26 + "fedcba"
TOKEN = "test-private-token"


def member(accepts=True):
    return {"accepts": {"booleanValue": accepts}, "nickname": {"stringValue": "미공개회원"}}


def arena(*players):
    return {"players": {"arrayValue": {"values": [{"stringValue": uid} for uid in players]}},
            "to": {"stringValue": "onlyInvited"}}


class FakeStore:
    def __init__(self):
        self.docs = {f"{GAME}/members/{uid}": member(uid != "host") for uid in [
            "solo", "host", "seat", "onlyInvited", "inactive", "listed", "mapped", "existingOwner"
        ]}
        for uid in ("solo", "listed", "mapped", "existingOwner"):
            self.docs[f"{GAME}/saves/{uid}"] = {"data": {"stringValue": "saved-content"}}
        self.docs.update({
            f"{GAME}/golfers/listed": {},
            f"{GAME}/duelKeys/mapped": {"handle": {"stringValue": ONE}},
            f"{GAME}/duelOwners/{ONE}": {"uid": {"stringValue": "existingOwner"}},
            f"{GAME}/arena/a": arena("host", "solo", "guest"),
            f"{ROOT}/golfRooms/r": {"players": {"mapValue": {"fields": {"seat": {}, "solo": {}}}}},
        })
        self.calls = []
        self.queries = []

    def documents(self, collection, field):
        self.queries.append((collection, field))
        prefix = (ROOT if collection == "golfRooms" else GAME) + "/" + collection + "/"
        for path, fields in self.docs.items():
            if path.startswith(prefix):
                yield path[len(prefix):], {k: v for k, v in fields.items() if k == field}

    def call(self, method, body):
        self.calls.append((method, body))
        if method == "beginTransaction":
            assert body == {"options": {"readWrite": {}}}
            return {"transaction": "tx"}
        assert body["transaction"] == "tx"
        if method == "batchGet":
            projected = body["mask"]["fieldPaths"]
            result = []
            for name in reversed(body["documents"]):
                if name in self.docs:
                    fields = {k: v for k, v in self.docs[name].items() if k in projected}
                    result.append({"found": {"name": name, "fields": fields}})
                else:
                    result.append({"missing": name})
            return result
        if method == "rollback":
            return {}
        assert method == "commit"
        updates = body["writes"]
        assert len(updates) == 3
        for write in updates:
            assert write["currentDocument"] == {"exists": False}
            assert write["update"]["name"] not in self.docs
        for write in updates:
            self.docs[write["update"]["name"]] = write["update"]["fields"]
        return {"commitTime": "now", "writeResults": [{}, {}, {}]}


def check_emulator():
    """Exercise the migration through Firestore REST, isolated from game fixtures."""
    site = urlsplit(os.getenv("GOLFER_URL", ""))
    if (os.getenv("GOLFER_EMULATOR") != "1" or os.getenv("GCLOUD_PROJECT") != "demo-golfer-maker"
            or os.getenv("FIRESTORE_EMULATOR_HOST") != "127.0.0.1:8080"
            or site.scheme != "http" or site.hostname not in ("localhost", "127.0.0.1")):
        raise ValueError("Duel handle migration requires the local demo-golfer-maker emulator")

    database = "projects/demo-golfer-maker/databases/(default)/documents"
    root = database + "/seedTests/" + secrets.token_hex(16)
    game = root + "/services/golfer-maker"

    class Loopback(http.client.HTTPConnection):
        def __init__(self, host, timeout):
            if host != "firestore.googleapis.com":
                raise ValueError("Unexpected test host")
            super().__init__("127.0.0.1", 8080, timeout=timeout)

        def request(self, method, url, body, headers):
            if method != "POST" or headers.get("Authorization") != "Bearer owner":
                raise ValueError("Synthetic credentials required")
            if url not in (f"/v1/{root}:runQuery", f"/v1/{game}:runQuery"):
                # Document names and query parents stay in our random subtree.
                # Firestore transaction endpoints always use the database root.
                action = url.rsplit(":", 1)[-1]
                if action not in {"beginTransaction", "batchGet", "commit", "rollback"} or (
                        url != f"/v1/{root}:{action}"):
                    raise ValueError("Unexpected test endpoint")
                url = f"/v1/{database}:{action}"
            super().request(method, url, body, headers)

    with patch.multiple(migration, ROOT=root, GAME=game), patch.multiple(roster_report, ROOT=root, GAME=game), \
            patch.object(http.client, "HTTPSConnection", Loopback):
        def call(method, body):
            return migration.post("owner", method, body)

        create = migration.create
        call("commit", {"writes": [
            *(create(f"{game}/members/{uid}", member(uid != "host"))
              for uid in ("saved", "host", "short", "onlyInvited")),
            create(f"{game}/saves/saved", {"rev": {"integerValue": "1"}}),
            create(f"{game}/arena/round", arena("host")),
            create(f"{root}/golfRooms/room", {"players": {"mapValue": {"fields": {
                "short": {"mapValue": {"fields": {}}}}}}}),
        ]})
        # roster_report takes a consistent snapshot three seconds in the past.
        time.sleep(3.1)
        proof, reserved = migration.candidates(migration.reader("owner"))
        assert set(proof) == {"saved", "short", "host"}, "Incorrect migration eligibility"
        assert migration.seed(proof, reserved, call) == 3, "Expected three new handles"

        def read_cards():
            paths = [f"{game}/duelKeys/{uid}" for uid in proof]
            keys = migration.read_batch(call("batchGet", {"documents": paths}), paths)
            handles = {uid: keys[f"{game}/duelKeys/{uid}"]["handle"]["stringValue"] for uid in proof}
            paths = [f"{game}/{collection}/{h}" for h in handles.values()
                     for collection in ("duelHandles", "duelOwners")]
            cards = migration.read_batch(call("batchGet", {"documents": paths}), paths)
            for uid, h in handles.items():
                assert cards[f"{game}/duelOwners/{h}"] == {"uid": {"stringValue": uid}}
                assert cards[f"{game}/duelHandles/{h}"] == {
                    "nickname": {"stringValue": "버디" + h[-6:]}, "accepts": {"booleanValue": uid != "host"},
                }
            return handles

        original = read_cards()
        # Even a second operator with the same stale candidate snapshot must
        # recheck ownership before writing and roll back the unused transactions.
        assert migration.seed(proof, reserved, call) == 0, "Repeated migration wrote more cards"
        assert read_cards() == original, "Repeated migration changed an alias"
    print("PASS isolated historical save, 3/18-hole seats, invite settings and idempotent migration", flush=True)


class SeedTests(unittest.TestCase):
    def setUp(self):
        self.store = FakeStore()

    def test_emulator_refuses_nonlocal_or_live_settings(self):
        local = {"GOLFER_EMULATOR": "1", "GCLOUD_PROJECT": "demo-golfer-maker",
                 "FIRESTORE_EMULATOR_HOST": "127.0.0.1:8080", "GOLFER_URL": "http://127.0.0.1:8029/"}
        for key, value in [("GOLFER_EMULATOR", ""), ("GCLOUD_PROJECT", "golfer-maker-mvp"),
                           ("FIRESTORE_EMULATOR_HOST", "firestore.googleapis.com"),
                           ("GOLFER_URL", "https://crazydann.github.io/golfer_maker/")]:
            with patch.dict(os.environ, {**local, key: value}), patch.object(migration, "post") as send:
                with self.assertRaises(ValueError):
                    check_emulator()
                send.assert_not_called()

    def test_select_accounts_with_proof_only(self):
        proof, reserved = migration.candidates(self.store.documents)
        self.assertEqual(proof, {"solo": f"{GAME}/saves/solo", "host": f"{GAME}/arena/a",
                                 "seat": f"{ROOT}/golfRooms/r"})
        self.assertEqual(reserved, {ONE[-6:]})
        self.assertTrue(all(field in ["players", "uid", "__name__"] for _, field in self.store.queries))

    def test_create_only_three_fields_sets_per_account_and_repeat(self):
        proof, reserved = migration.candidates(self.store.documents)
        original = dict(self.store.docs)
        self.assertEqual(migration.seed(proof, reserved, self.store.call), 3)
        self.assertEqual(len(original) + 9, len(self.store.docs))
        for path, fields in original.items():
            self.assertEqual(self.store.docs[path], fields)
        for uid in proof:
            handle = self.store.docs[f"{GAME}/duelKeys/{uid}"]["handle"]["stringValue"]
            self.assertRegex(handle, "^[a-f0-9]{32}$")
            self.assertEqual(self.store.docs[f"{GAME}/duelOwners/{handle}"], {"uid": {"stringValue": uid}})
            self.assertEqual(self.store.docs[f"{GAME}/duelHandles/{handle}"], {
                "nickname": {"stringValue": "버디" + handle[-6:]},
                "accepts": {"booleanValue": uid != "host"},
            })
        current, _ = migration.candidates(self.store.documents)
        self.assertFalse(current)
        self.assertEqual(migration.seed(proof, reserved, self.store.call), 0)
        self.assertEqual(sum(method == "commit" for method, _ in self.store.calls), 3)

    def test_race_excludes_newly_public_mapped_removed_and_departed(self):
        for path, value, uid in [
            (f"{GAME}/golfers/solo", {}, "solo"),
            (f"{GAME}/duelKeys/solo", {}, "solo"),
            (f"{GAME}/saves/solo", None, "solo"),
            (f"{GAME}/members/solo", None, "solo"),
            (f"{GAME}/arena/a", arena("another"), "host"),
            (f"{ROOT}/golfRooms/r", {"players": {"mapValue": {}}}, "seat"),
        ]:
            with self.subTest(path=path):
                store = FakeStore()
                proof, _ = migration.candidates(store.documents)
                if value is None:
                    del store.docs[path]
                else:
                    store.docs[path] = value
                self.assertFalse(migration.enroll(store.call, uid, proof[uid], TWO))
                self.assertEqual([method for method, _ in store.calls], ["beginTransaction", "batchGet", "rollback"])

    def test_name_collision_with_handle_and_registered_nickname(self):
        proof, reserved = migration.candidates(self.store.documents)
        self.store.docs[f"{GAME}/takenNames/버디abcdef"] = {"taken": {"booleanValue": True}}
        with patch.object(migration.time, "sleep"), patch.object(migration.secrets, "token_hex",
                                                               side_effect=[ONE, TWO, THREE]):
            self.assertEqual(migration.seed({"solo": proof["solo"]}, reserved, self.store.call), 1)
        self.assertIn(f"{GAME}/duelHandles/{THREE}", self.store.docs)
        self.assertNotIn(f"{GAME}/duelHandles/{TWO}", self.store.docs)

    def test_unexpected_result_does_not_allow_writes(self):
        for response in [
            [], [{"missing": "one"}, {"missing": "one"}],
            [{"missing": "two"}], [{"missing": "one"}, {"missing": "unexpected"}],
        ]:
            with self.subTest(response=response), self.assertRaises(ValueError):
                migration.read_batch(response, ["one"])
        self.store.docs[f"{GAME}/members/solo"] = member(1)
        with self.assertRaises(ValueError):
            migration.enroll(self.store.call, "solo", f"{GAME}/saves/solo", TWO)
        self.assertNotIn("commit", [method for method, _ in self.store.calls])

    def test_cli_defaults_to_preview_and_never_prints_identifiers(self):
        for flags, writes in [([], 0), (["--apply"], 3)]:
            with self.subTest(flags=flags), patch.object(migration, "gcloud", side_effect=[migration.PROJECT, TOKEN]), \
                    patch.object(migration, "reader", return_value=self.store.documents), \
                    patch.object(migration, "post", side_effect=lambda token, m, b: self.store.call(m, b)), \
                    redirect_stdout(io.StringIO()) as out:
                self.assertEqual(migration.main(flags), 0)
                self.assertIn("3명", out.getvalue())
                self.assertEqual(sum(m == "commit" for m, _ in self.store.calls), writes)
                for private in ["solo", "미공개회원", TOKEN, "saved-content", ONE]:
                    self.assertNotIn(private, out.getvalue())
                if not flags:
                    self.assertFalse(self.store.calls)

    def test_interruption_and_wrong_project_fail_closed(self):
        with patch.object(migration, "reader") as read, redirect_stderr(io.StringIO()) as err:
            with patch.object(migration, "gcloud", return_value="another-project"):
                self.assertEqual(migration.main(["--apply"]), 1)
                read.assert_not_called()
            with patch.object(migration, "gcloud", side_effect=[migration.PROJECT, TOKEN]):
                read.side_effect = ValueError(TOKEN)
                self.assertEqual(migration.main(["--apply"]), 1)
            self.assertNotIn(TOKEN, err.getvalue())

    @patch.object(migration.http.client, "HTTPSConnection")
    def test_no_redirect_or_credentials_in_path(self, connection):
        conn = connection.return_value
        conn.getresponse.return_value.status = 302
        with self.assertRaises(ValueError):
            migration.post(TOKEN, "beginTransaction", {})
        connection.assert_called_once_with("firestore.googleapis.com", timeout=45)
        conn.request.assert_called_once()
        verb, path, body, headers = conn.request.call_args.args
        self.assertEqual((verb, path), ("POST", "/v1/" + ROOT + ":beginTransaction"))
        self.assertEqual(json.loads(body), {})
        self.assertEqual(headers["Authorization"], "Bearer " + TOKEN)
        conn.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
