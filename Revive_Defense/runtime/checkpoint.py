"""Offline Linux release check. Hold both writer locks throughout this command.

Use absolute, physical paths after shutdown and WAL checkpointing. Compare all
four fields across an ownership transfer, before starting either service.
Startup patrol can modify activity, runs and traffic, so these are excluded.
An agent restart can prune blocks and retention after 24 h. A later count or
digest change needs reconciliation against the frozen pre-start data, never a
waiver based on the count alone. This tool does not alter or restore either DB.
"""

import hashlib
import json
import os
from pathlib import Path
import sqlite3
import stat
import struct
import sys
from contextlib import closing


# Fixed live schema. The first column identifies a row except for favorites.
BUSINESS = {
    "users": "id name role salt hash",
    "sessions": "digest uid expires",
    "products": "id name cents stock active version",
    "orders": "id product name cents uid at status reason",
    "favorites": "uid product",
    "return_checks": "order_id at level findings",
    "ai_settings": "id revision model enabled secret",
    "inspections": "id at kind level engine findings",
    "versions": "id at uid action name data results",
    "proposals": "name base at results",
}
HISTORY = {
    "blocks": "id at kind category status version",
    "retention": "id lost_at",
    "sqlite_sequence": "name seq",
}


def require(condition):
    if not condition:
        raise ValueError("invalid checkpoint")


def fingerprint(path, expected):
    require(path.is_absolute() and path.name == expected and ".." not in path.parts)
    for parent in path.parents:
        require(stat.S_ISDIR(parent.lstat().st_mode))
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size > 0)
    require(stat.S_IMODE(info.st_mode) in (0o400, 0o600))
    for suffix in ("-wal", "-shm", "-journal"):
        try:
            path.with_name(expected + suffix).lstat()
        except FileNotFoundError:
            continue
        raise ValueError("sidecar present")
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def checked_digest(path, tables):
    # as_uri escapes '?' and '#' in a directory name. Never accept a caller URI.
    uri = path.as_uri() + "?mode=ro&immutable=1"
    digest = hashlib.sha256()
    with closing(sqlite3.connect(uri, uri=True, isolation_level=None)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        require(db.execute("PRAGMA quick_check").fetchmany(2) == [("ok",)])
        require(db.execute("PRAGMA foreign_key_check").fetchone() is None)
        physical = {row[1] for row in db.execute("PRAGMA main.table_list")
                    if row[0] == "main" and row[2] == "table"}
        require(tables.keys() <= physical)
        if tables is BUSINESS:
            # Older shops have no operation index. Include it when present so
            # losing the ability to match a committed order changes the digest.
            if "order_operations" in physical:
                tables = {**tables, "order_operations": "order_id uid operation_id product_version"}
                require(db.execute("""
                    SELECT 1 FROM order_operations r LEFT JOIN orders o ON o.id=r.order_id
                    WHERE o.uid IS NOT r.uid OR o.id IS NULL OR r.product_version < 1 LIMIT 1
                """).fetchone() is None)
            # Check the live product and paid-price invariants explicitly.
            # A passing quick_check alone did not flag negative stock on the
            # deployment host's SQLite build with the non-STRICT fixture.
            require(db.execute("""
                SELECT 1 FROM products
                WHERE typeof(stock) <> 'integer' OR stock < 0
                   OR typeof(cents) <> 'integer' OR cents NOT BETWEEN 1 AND 100000000
                UNION ALL
                SELECT 1 FROM orders
                WHERE typeof(cents) <> 'integer' OR cents NOT BETWEEN 1 AND 100000000
                LIMIT 1
            """).fetchone() is None)
        for table, columns in tables.items():
            # Only constants above reach these identifiers and predicates.
            predicate = " WHERE name='blocks'" if table == "sqlite_sequence" else ""
            order = "1,2" if table == "favorites" else "1"
            rows = db.execute(f'SELECT * FROM main."{table}"{predicate} ORDER BY {order}')
            require([column[0] for column in rows.description] == columns.split())
            digest.update(b"T" + table.encode("ascii") + b"\0" + columns.encode("ascii") + b"\0")
            for row in rows:
                digest.update(b"R")
                for value in row:
                    # Preserve null, integer, real, text and BLOB boundaries
                    # without exporting rows or creating a plaintext dump.
                    if value is None:
                        digest.update(b"N")
                    elif isinstance(value, int):
                        digest.update(b"I" + struct.pack(">q", value))
                    elif isinstance(value, float):
                        digest.update(b"F" + struct.pack(">d", value))
                    else:
                        blob = isinstance(value, bytes)
                        raw = value if blob else value.encode("utf-8")
                        digest.update((b"B" if blob else b"S") + struct.pack(">Q", len(raw)))
                        digest.update(raw)
        if tables is HISTORY:
            maximum, count = db.execute("SELECT coalesce(max(id),0),count(*) FROM blocks").fetchone()
            require(type(maximum) is int and maximum >= 0)
            return {"history": digest.hexdigest(), "maxId": maximum, "events": count}
        return {"business": digest.hexdigest()}


def checkpoint(store, history):
    def files():
        return fingerprint(store, "store.sqlite"), fingerprint(history, "defense.sqlite")

    before = files()
    result = checked_digest(store, BUSINESS)
    result.update(checked_digest(history, HISTORY))
    require(files() == before)
    return result


if __name__ == "__main__":
    try:
        require(sys.platform == "linux" and len(sys.argv) == 3)
        result = checkpoint(Path(sys.argv[1]), Path(sys.argv[2]))
    except Exception:
        # Paths, SQLite errors, failed constraints and row contents are private.
        print('{"error":"checkpoint_failed"}', file=sys.stderr)
        sys.exit(1)
    print(json.dumps(result, separators=(",", ":")))
