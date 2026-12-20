#!/usr/bin/env python3
"""Offline or OSS restic backup. Run as the private backup service, never from HTTP."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

SOURCE = Path(os.getenv("XIAOBU_SOURCE", "/var/lib/private/xiaobu-assistant"))
WORK = Path(os.getenv("XIAOBU_WORK", "/var/backups/xiaobu-oss"))
DATABASES = ("accounts.sqlite", "learning/homework.sqlite", "reading/reading.sqlite")
FOLDERS = ("learning/originals", "learning/pages", "learning/practice", "learning/previews", "reading/images")
FILES = ("state.json", "learning/.room-password-v1.key")
TAG = "xiaobu-data"


def verify(root):
    for name in DATABASES:
        with contextlib.closing(sqlite3.connect((root / name).as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("pragma integrity_check").fetchall() != [("ok",)]:
                raise RuntimeError("SQLite integrity check failed")
    if not isinstance(json.loads((root / "state.json").read_bytes()), dict):
        raise RuntimeError("Invalid application state")
    for name in FOLDERS:
        if not (root / name).is_dir():
            raise RuntimeError("Missing attachment folder")
    key = root / FILES[1]
    if key.exists() and key.stat().st_size != 32:
        raise RuntimeError("Invalid room key")


def inventory():
    files = {}
    for name in FOLDERS:
        folder = SOURCE / name
        if not folder.is_dir() or folder.is_symlink():
            raise RuntimeError("Expected a real attachment directory")
        for current, dirs, names in os.walk(folder, onerror=raise_error):
            for child in dirs + names:
                path = Path(current) / child
                if path.is_symlink():
                    raise RuntimeError("Unexpected symlink in backup source")
            for child in names:
                path = Path(current) / child
                files[path.relative_to(SOURCE)] = signature(path)
    for name in FILES:
        path = SOURCE / name
        if name == "state.json" or path.exists():
            files[Path(name)] = signature(path)
    return files


def raise_error(exc):
    raise exc


def signature(path):
    if path.is_symlink() or not path.is_file():
        raise RuntimeError("Expected a regular file")
    stat = path.stat()
    return stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns


def snapshot(root):
    # Reject a mixed snapshot if another connection writes to any database
    # or the attachment set changes during the copy. Never copy WAL files.
    with contextlib.ExitStack() as stack:
        dbs = {}
        for name in DATABASES:
            path = SOURCE / name
            signature(path)
            dbs[name] = stack.enter_context(contextlib.closing(
                sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)))
        def versions():
            return [db.execute("pragma data_version").fetchone()[0] for db in dbs.values()]
        before = versions()
        files = inventory()
        for name in FOLDERS:
            (root / name).mkdir(parents=True, exist_ok=True)
        for rel in files:
            dst = root / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(SOURCE / rel, dst)
        for name, db in dbs.items():
            with contextlib.closing(sqlite3.connect(root / name)) as target:
                db.backup(target, pages=256)
        if files != inventory() or before != versions():
            return False
    verify(root)
    return True


def restic(*args, cwd=None):
    subprocess.run(["restic", *args], cwd=cwd, check=True)


def run(mode):
    os.umask(0o077)
    if not os.environ.get("RESTIC_REPOSITORY") or not os.environ.get("RESTIC_PASSWORD_FILE"):
        raise RuntimeError("Set repository and private password file explicitly")
    WORK.mkdir(mode=0o700, parents=True, exist_ok=True)
    if WORK.stat().st_mode & 0o077 or WORK.resolve().is_relative_to(SOURCE.resolve()):
        raise RuntimeError("Work directory must be private and outside live data")
    with (WORK / "job.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if mode == "restore-test":
            with tempfile.TemporaryDirectory(dir=WORK) as temp:
                restic("restore", "latest", "--tag", TAG, "--target", temp, "--verify")
                verify(Path(temp))
                print("Restore and three database integrity checks passed")
            return
        if mode != "backup":
            raise SystemExit("Expected backup or restore-test")
        for attempt in range(4):
            with tempfile.TemporaryDirectory(dir=WORK) as temp:
                try:
                    stable = snapshot(Path(temp))
                except FileNotFoundError:
                    stable = False
                if stable:
                    restic("backup", "--tag", TAG, "--host", "xiaobu", "--group-by", "host,tags", "--quiet", ".", cwd=temp)
                    print("Encrypted snapshot completed")
                    return
            time.sleep(3 * (attempt + 1))
        raise RuntimeError("No stable snapshot window, retry later")


if __name__ == "__main__":
    run(sys.argv[1])
