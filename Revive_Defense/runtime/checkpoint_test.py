"""Linux, Python 3 with SQLite >= 3.37. Only disposable synthetic fixtures."""

from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().with_name("checkpoint.py")
STORE = """
CREATE TABLE users(id INTEGER PRIMARY KEY,name,role,salt,hash);
CREATE TABLE sessions(digest TEXT PRIMARY KEY,uid REFERENCES users(id),expires);
CREATE TABLE products(id INTEGER PRIMARY KEY,name,cents,stock CHECK(stock>=0),active,version);
CREATE TABLE orders(id INTEGER PRIMARY KEY,product REFERENCES products(id),name,cents,uid,at,status,reason);
CREATE TABLE favorites(uid,product,PRIMARY KEY(uid,product));
CREATE TABLE return_checks(order_id INTEGER PRIMARY KEY REFERENCES orders(id),at,level,findings);
CREATE TABLE ai_settings(id INTEGER PRIMARY KEY,revision,model,enabled,secret);
CREATE TABLE inspections(id INTEGER PRIMARY KEY,at,kind,level,engine,findings);
CREATE TABLE versions(id INTEGER PRIMARY KEY,at,uid,action,name,data,results);
CREATE TABLE proposals(name TEXT PRIMARY KEY,base,at,results);
CREATE TABLE runs(id);
CREATE TABLE traffic(at);
CREATE TABLE activity(id);
INSERT INTO users VALUES(1,'private-fixture','owner','fake',X'CAFE01');
INSERT INTO sessions VALUES('fake-session',1,10000);
INSERT INTO products VALUES(1,'fixture product',16900,2,1,2);
INSERT INTO orders VALUES(1,1,'fixture product',12900,1,1000,'requested','fixture reason');
INSERT INTO favorites VALUES(1,1),(1,2);
INSERT INTO return_checks VALUES(1,1010,'pass','[]');
INSERT INTO ai_settings VALUES(1,1,'test model',0,X'C001AB');
INSERT INTO inspections VALUES(1,1100,'check','pass','test','[]');
INSERT INTO versions VALUES(1,1200,1,'init','',NULL,'[]');
INSERT INTO proposals VALUES('demo',1,1210,'[]');
"""
EVENTS = """
CREATE TABLE blocks(id INTEGER PRIMARY KEY AUTOINCREMENT,at,kind,category,status,version);
CREATE TABLE retention(id INTEGER PRIMARY KEY,lost_at);
INSERT INTO blocks VALUES(5,100,'request','invalid',400,1),(7,101,'request','invalid',403,1);
"""


def write_fixture(path, sql):
    with closing(sqlite3.connect(path)) as db:
        db.executescript(sql)
    path.chmod(0o600)


@unittest.skipUnless(sys.platform == "linux", "requires Linux permissions")
class CheckpointTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="checkpoint private #? ")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.shop = self.root / "store.sqlite"
        self.history = self.root / "defense.sqlite"
        write_fixture(self.shop, STORE)
        write_fixture(self.history, EVENTS)

    def invoke(self, *paths, fails=False):
        result = subprocess.run(
            [sys.executable, "-IB", str(SCRIPT), *(paths or [self.shop, self.history])],
            cwd=self.root, capture_output=True, timeout=10, check=False)
        if fails:
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, b"")
            self.assertEqual(result.stderr, b'{"error":"checkpoint_failed"}\n')
            return
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stderr, b"")
        self.assertEqual(len(result.stdout.splitlines()), 1)
        output = json.loads(result.stdout)
        self.assertEqual(set(output), {"business", "history", "maxId", "events"})
        for field in ("business", "history"):
            self.assertRegex(output[field], r"^[0-9a-f]{64}$")
        return output

    def test_read_only_and_patrol(self):
        for path in (self.shop, self.history):
            write_fixture(path, "PRAGMA journal_mode=WAL;")
            path.chmod(0o400)
        def state():
            return {p.name: (p.stat().st_mtime_ns, p.read_bytes()) for p in self.root.iterdir()}
        before = state()
        original = self.invoke()
        self.assertEqual(state(), before)
        self.assertEqual((original["events"], original["maxId"]), (2, 7))
        self.shop.chmod(0o600)
        write_fixture(self.shop, """
            INSERT INTO runs VALUES(1); INSERT INTO activity VALUES(1); INSERT INTO traffic VALUES(1);
            DELETE FROM favorites; INSERT INTO favorites VALUES(1,2),(1,1);
        """)
        self.assertEqual(self.invoke(), original)

    def test_order_operations_and_legacy_stores(self):
        original = self.invoke()
        write_fixture(self.shop, """
            CREATE TABLE order_operations(order_id INTEGER PRIMARY KEY,uid,operation_id,product_version);
            INSERT INTO order_operations VALUES(1,1,'00000000-0000-4000-8000-000000000001',1);
        """)
        saved = self.invoke()
        self.assertNotEqual(original["business"], saved["business"])
        write_fixture(self.shop, "UPDATE order_operations SET product_version=2")
        self.assertNotEqual(self.invoke()["business"], saved["business"])
        write_fixture(self.shop, "UPDATE order_operations SET uid=2")
        self.invoke(fails=True)

    def test_stable_business_tables(self):
        previous = self.invoke()
        for change in ("products SET stock=1", "products SET cents=17000", "orders SET cents=100",
                       "orders SET status='returned'", "favorites SET product=3 WHERE product=2",
                       "users SET hash=X'0022'", "sessions SET expires=5000",
                       "ai_settings SET secret=X'ABCD'", "inspections SET level='review'",
                       "versions SET data='null'", "proposals SET base=2", "return_checks SET at=1050"):
            write_fixture(self.shop, "UPDATE " + change + ";")
            current = self.invoke()
            self.assertNotEqual(previous["business"], current["business"])
            self.assertEqual(previous["history"], current["history"])
            previous = current

    def test_event_content_expiry_and_empty_sequence(self):
        previous = self.invoke()
        for sql, count, maximum in [
            ("UPDATE blocks SET status=405 WHERE id=5;", 2, 7),
            ("INSERT INTO retention VALUES(1,100);", 2, 7),
            ("DELETE FROM blocks WHERE at<101;", 1, 7),
            ("DELETE FROM blocks;", 0, 0),
            ("UPDATE sqlite_sequence SET seq=10 WHERE name='blocks';", 0, 0),
        ]:
            write_fixture(self.history, sql)
            current = self.invoke()
            self.assertEqual((current["events"], current["maxId"]), (count, maximum))
            self.assertEqual(previous["business"], current["business"])
            self.assertNotEqual(previous["history"], current["history"])
            previous = current

    def test_paths_permissions_and_sidecars(self):
        self.invoke(self.shop.name, self.history, fails=True)
        self.invoke(self.history, self.shop, fails=True)
        self.invoke(self.shop, fails=True)
        alias = self.root / "alias"
        alias.symlink_to(self.root)
        self.invoke(alias / self.shop.name, self.history, fails=True)
        for path in (self.shop, self.history):
            path.chmod(0o640)
            self.invoke(fails=True)
            path.chmod(0o600)
            for suffix in ("-shm", "-wal", "-journal"):
                sidecar = self.root / (path.name + suffix)
                sidecar.symlink_to(self.root / "missing")
                self.invoke(fails=True)
                sidecar.unlink()
            copy = self.root / "second-name"
            os.link(path, copy)
            self.invoke(fails=True)
            path.unlink()
            path.symlink_to(copy)
            self.invoke(fails=True)
            path.unlink()
            copy.rename(path)

    def test_integrity_and_schema_failure(self):
        write_fixture(self.shop, "PRAGMA foreign_keys=OFF; UPDATE sessions SET uid=99;")
        self.invoke(fails=True)
        write_fixture(self.shop, "UPDATE sessions SET uid=1; PRAGMA ignore_check_constraints=ON; UPDATE products SET stock=-1;")
        self.invoke(fails=True)
        write_fixture(self.shop, "UPDATE products SET stock=1; UPDATE orders SET cents=0;")
        self.invoke(fails=True)
        write_fixture(self.shop, "UPDATE orders SET cents=12900;")
        self.invoke()
        write_fixture(self.history, "DROP TABLE retention;")
        self.invoke(fails=True)
        self.history.write_bytes(b"private-fixture not a database")
        self.invoke(fails=True)


if __name__ == "__main__":
    unittest.main()
