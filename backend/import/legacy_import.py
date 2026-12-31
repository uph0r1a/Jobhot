#!/usr/bin/env python3
"""MIG-04: the one-off import of the legacy (PHP era) MariaDB dump into the schema the .NET API runs on.

    python3 backend/import/legacy_import.py --dump <dump.sql[.gz]> --database <empty database> --files-dir <storage root> \
        --source-utc-offset +07:00 [--passwords keep|reset] [--clear-legacy-blobs] [--report report.json] [--mysql-cli "mariadb -uroot"]

What it does, in this order (docs/legacy-import.md has the runbook):

  1. Preflight: the target database exists and has NO tables; the dump holds no demo-seed account (`node scripts/production-schema.ts test-user-query`
     lists them: e-mails and the one password hash they share), unless --allow-demo-data.
  2. Loads the dump into the target database (CREATE DATABASE / USE lines are dropped, so the dump lands where you point it).
  3. Normalises the category names and `users.industry` to NFC (the patches merge duplicate categories by name).
  4. Applies backend/db/*.sql in file-name order, the same patches `deploy/migrate/migrate.sh` and `scripts/reset-db.sh` apply.
  4b. patch 010 (drops the legacy columns) is held back until after step 5, and left out if any blob was skipped.
  5. ONE transaction: legacy times to UTC (only this import knows the zone of its source dump: --source-utc-offset is required), free text to NFC,
     the password policy, one-time codes deleted, `users.cv_data` / `users.avatar` data URLs into files + `stored_files` rows (+ `cv_file_id` on the
     applications), and a `schema_migrations` row `import-001` that makes a second run refuse.
  6. Verifies what it did (row counts against the dump, every file on disk with its SHA-256, every datetime column accounted for) and prints a report.

It never drops or truncates anything, never prints a password hash, e-mail address or file content, and never reads the PHP application source (it holds credentials, SEC-03).
A failed run is cleared by dropping the target database and the files it wrote and starting again: the transaction in step 5 is all or nothing,
and the files it wrote are removed when it fails.

Exit codes: 0 done, 1 refused before changing anything or a step failed, 2 the verification found a difference (the report says which).
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
import re
import secrets
import shlex
import subprocess
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PATCH_DIR = ROOT / "backend" / "db"
MARKER = "import-001"
# Drops the columns the blob step reads, so it runs after that step, and only when no blob was left unconverted.
CONTRACT_PATCH = "010_contract_drop_legacy_columns.sql"

# Legacy DATETIME columns (the PHP schema, plus the `employers` copy that patch 004 makes of users.created_at).
LEGACY_UTC_COLUMNS = [
    ("users", "created_at"),
    ("categories", "created_at"),
    ("jobs", "created_at"),
    ("applications", "applied_at"),
    ("saved_jobs", "saved_at"),
    ("site_ratings", "created_at"),
    ("talent_pool", "created_at"),
    ("employers", "created_at"),
]
# Tables that hold nothing at import time. A row in one of them would be a datetime nobody converted.
EMPTY_AT_IMPORT = ["otp_tokens", "password_resets", "contact_messages", "admin_audit_log", "refresh_tokens", "email_verifications", "application_messages", "billing_orders", "billing_features", "saved_searches", "company_follows", "application_interviews", "saved_job_lists", "job_reports", "notifications", "reminders_sent", "seeker_contacts", "seeker_open", "push_subscriptions", "user_totp", "user_recovery_codes", "external_logins"]
# Columns the patches add that the legacy schema never filled: all NULL after the import.
NULL_AT_IMPORT = [("users", "deleted_at"), ("users", "email_verified_at"), ("users", "consent_at"), ("users", "password_changed_at"), ("jobs", "deleted_at"), ("stored_files", "deleted_at"), ("employers", "verified_at"), ("application_notes", "updated_at"), ("application_events", "created_at"), ("application_events", "seen_at")]
# Written by the import itself, in UTC (database defaults).
WRITTEN_BY_IMPORT = [("employers", "updated_at"), ("stored_files", "created_at"), ("schema_migrations", "applied_at")]

NFC_TABLES = ["users", "jobs", "categories", "site_ratings", "talent_pool", "employers"]
NFC_SKIP = {("users", "email"), ("users", "password"), ("users", "avatar"), ("users", "cv_data")}
RESET_MARKER = "!password-reset-required"  # not a bcrypt shape: BCryptPasswordService.Verify answers "wrong password" for it, never an error
BCRYPT = re.compile(r"^\$2[abxy]\$\d\d\$[./A-Za-z0-9]{53}$")
MAX_AVATAR_LENGTH = 2_800_000  # caps on the legacy data: URL text. Larger than the API's upload limits on purpose, so no existing file is dropped
MAX_CV_LENGTH = 14_000_000
AVATAR_HEADER = re.compile(r"^data:image/(png|jpe?g|webp|gif);base64,")
CV_HEADER = re.compile(
    r"^data:(application/pdf|application/msword|application/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application/octet-stream);base64,"
)


class Refused(Exception):
    """Stop before (or while) changing anything, with a message for the operator."""


# ---------------------------------------------------------------------------------------------------------------- file sniffing
def detect_document(b: bytes):
    """Port of FileSniffer.DetectDocument."""
    if b.startswith(b"%PDF-"):
        return "application/pdf", "pdf"
    if b.startswith(bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])):
        return "application/msword", "doc"
    if b.startswith(b"PK\x03\x04") and b"[Content_Types].xml" in b and b"word/" in b:
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"
    return None


def detect_image(b: bytes):
    """Port of FileSniffer.DetectImage (no SVG: it can carry script)."""
    if b.startswith(bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])):
        return "image/png", "png"
    if b.startswith(bytes([0xFF, 0xD8, 0xFF])):
        return "image/jpeg", "jpg"
    if b.startswith(b"GIF87a") or b.startswith(b"GIF89a"):
        return "image/gif", "gif"
    if len(b) >= 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp", "webp"
    return None


def clean(text: str | None) -> str:
    return unicodedata.normalize("NFC", text or "").strip()


def decode_data_url(kind: str, value: str):
    """(bytes, content_type, extension) or (None, reason, None). Mirrors FileStore.Prepare: header gate, size cap, base64, magic bytes."""
    is_cv = kind == "cv"
    if len(value) > (MAX_CV_LENGTH if is_cv else MAX_AVATAR_LENGTH):
        return None, "too large", None
    if not (CV_HEADER if is_cv else AVATAR_HEADER).match(value[:120]):
        return None, "header not allowed", None
    payload = value[value.index(";base64,") + len(";base64,"):]
    try:
        content = base64.b64decode(re.sub(r"\s+", "", payload), validate=True)
    except ValueError:
        return None, "not valid base64", None
    found = detect_document(content) if is_cv else detect_image(content)
    if found is None:
        return None, "bytes are not a " + ("PDF/DOC/DOCX" if is_cv else "PNG/JPEG/GIF/WebP"), None
    return content, found[0], found[1]


# ---------------------------------------------------------------------------------------------------------------- the database
class Db:
    """The `mariadb` command line client: no driver to install, same tool the other scripts use. The password, if any, comes from MYSQL_PWD."""

    def __init__(self, cli: str, database: str):
        self.cli = shlex.split(cli) + ["--default-character-set=utf8mb4"]
        self.database = database

    def _run(self, args, sql=None, stdin=None):
        proc = subprocess.run(self.cli + args, input=sql.encode() if sql is not None else None, stdin=stdin, capture_output=True)
        if proc.returncode != 0:
            raise Refused("mariadb failed: " + proc.stderr.decode(errors="replace").strip().splitlines()[-1][:300] if proc.stderr else "mariadb failed")
        return proc.stdout.decode()

    def rows(self, sql: str, database: bool = True):
        out = self._run((["-N", "-B"] + ([self.database] if database else [])), sql=sql)
        return [line.split("\t") for line in out.splitlines()] if out.strip() else []

    def one(self, sql: str):
        r = self.rows(sql)
        return r[0][0] if r else None

    def script(self, sql: str):
        self._run([self.database], sql=sql)

    def source(self, path: Path):
        with open(path, "rb") as handle:
            self._run([self.database], stdin=handle)


def lit(text: str | None) -> str:
    """A SQL string literal that no character can break: the bytes travel as base64 and the server decodes them."""
    if text is None:
        return "NULL"
    return "CONVERT(FROM_BASE64('%s') USING utf8mb4)" % base64.b64encode(text.encode()).decode()


def hexdecode(value: str) -> str | None:
    return None if value == "NULL" else bytes.fromhex(value).decode("utf-8", errors="replace")


# ---------------------------------------------------------------------------------------------------------------- steps
def parse_offset(text: str) -> int:
    m = re.fullmatch(r"([+-])(\d{2}):(\d{2})", text)
    if not m or int(m.group(3)) > 59 or int(m.group(2)) > 14:
        raise Refused("--source-utc-offset must look like +07:00 (the offset from UTC of the server that wrote the dump)")
    minutes = int(m.group(2)) * 60 + int(m.group(3))
    return minutes if m.group(1) == "+" else -minutes


def open_dump(path: Path):
    return gzip.open(path, "rb") if path.suffix == ".gz" else open(path, "rb")


def demo_markers() -> tuple[list[bytes], list[bytes]]:
    """The accounts of backend/db/seed/jobhot.sql, from the same query scripts/check-no-test-users.sh runs."""
    query = subprocess.run(["node", str(ROOT / "scripts" / "production-schema.ts"), "test-user-query"], capture_output=True, text=True, cwd=ROOT)
    if query.returncode != 0:
        raise Refused("could not derive the demo accounts (node scripts/production-schema.ts test-user-query failed); install node or pass --allow-demo-data")
    emails = [e.lower().encode() for e in re.findall(r"'([^']+@[^']+)'", query.stdout)]
    hashes = [h.encode() for h in re.findall(r"'(\$2[aby]\$[^']+)'", query.stdout)]
    return emails, hashes


def check_not_demo(dump: Path) -> None:
    emails, hashes = demo_markers()
    found_emails, found_hash = set(), False
    with open_dump(dump) as handle:
        for line in handle:
            low = line.lower()
            for e in emails:
                if e in low:
                    found_emails.add(e)
            if any(h in line for h in hashes):
                found_hash = True
    if found_emails or found_hash:
        raise Refused(
            "the dump holds accounts from the demo seed (%d of its e-mail addresses%s). Production must never get them (SEC-21, GO-06). "
            "If this really is a scratch run on the seed, pass --allow-demo-data." % (len(found_emails), " and the password hash they share" if found_hash else "")
        )


def load_dump(db: Db, dump: Path) -> None:
    """Streams the dump into the target database with its CREATE DATABASE and USE lines removed."""
    drop = re.compile(rb"^\s*(CREATE\s+DATABASE\b|USE\s+`?\w+`?\s*;)", re.IGNORECASE)
    proc = subprocess.Popen(db.cli + [db.database], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    try:
        with open_dump(dump) as handle:
            for line in handle:
                if not drop.match(line):
                    proc.stdin.write(line)
    except BrokenPipeError:
        pass
    finally:
        try:
            proc.stdin.close()
        except BrokenPipeError:
            pass
        proc.stdin = None  # closed above; communicate() would otherwise flush the closed pipe and raise ValueError (Python 3.12)
    _, err = proc.communicate()
    if proc.returncode != 0:
        raise Refused("loading the dump failed: " + (err.decode(errors="replace").strip().splitlines() or ["?"])[-1][:300])


def apply_patches(db: Db) -> list[str]:
    applied = []
    for patch in sorted(PATCH_DIR.glob("*.sql")):
        if patch.name == CONTRACT_PATCH:
            continue
        db.source(patch)
        applied.append(patch.name)
    return applied


def nfc_updates(db: Db, tables_columns: dict[str, list[str]]) -> tuple[list[str], dict[str, int]]:
    """UPDATE statements for every value that is not in NFC, and how many values changed per column."""
    statements, counts = [], {}
    for table, columns in tables_columns.items():
        if not columns:
            continue
        select = ", ".join("IFNULL(HEX(`%s`), 'NULL')" % c for c in columns)
        for row in db.rows("SELECT id, %s FROM `%s`" % (select, table)):
            changes = []
            for column, value in zip(columns, row[1:]):
                text = hexdecode(value)
                if text is not None and unicodedata.normalize("NFC", text) != text:
                    changes.append("`%s` = %s" % (column, lit(unicodedata.normalize("NFC", text))))
                    counts["%s.%s" % (table, column)] = counts.get("%s.%s" % (table, column), 0) + 1
            if changes:
                statements.append("UPDATE `%s` SET %s WHERE id = %s;" % (table, ", ".join(changes), int(row[0])))
    return statements, counts


def text_columns(db: Db) -> dict[str, list[str]]:
    wanted = ", ".join("'%s'" % t for t in NFC_TABLES)
    out: dict[str, list[str]] = {t: [] for t in NFC_TABLES}
    for table, column in db.rows(
        "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN (%s) "
        "AND data_type IN ('char','varchar','tinytext','text','mediumtext','longtext') ORDER BY table_name, ordinal_position" % wanted
    ):
        if (table, column) not in NFC_SKIP:
            out[table].append(column)
    return out


def preflight(args) -> tuple[Db, int]:
    dump = Path(args.dump)
    if not dump.is_file():
        raise Refused("--dump %s is not a file" % dump)
    offset = parse_offset(args.source_utc_offset)
    if not re.fullmatch(r"[A-Za-z0-9_]+", args.database):
        raise Refused("--database must be a plain name")
    db = Db(args.mysql_cli, args.database)
    if db.rows("SHOW DATABASES LIKE '%s'" % args.database, database=False) == []:
        raise Refused("database `%s` does not exist: create it empty first (CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci)" % (args.database, args.database))
    if int(db.one("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()") or 0) != 0:
        raise Refused("database `%s` is not empty. The import builds the whole schema itself; it never drops or overwrites anything. Use a new, empty database." % args.database)
    files = Path(args.files_dir)
    if files.exists() and not files.is_dir():
        raise Refused("--files-dir is not a directory")
    if not args.allow_demo_data:
        check_not_demo(dump)
    return db, offset


def passwords_plan(db: Db, policy: str) -> tuple[list[str], dict]:
    rows = db.rows("SELECT id, IFNULL(HEX(password), 'NULL') FROM users")
    stats = {"policy": policy, "kept_bcrypt": 0, "unusable": 0, "bcrypt_cost": {}, "shared_hash_groups": 0}
    statements, seen = [], {}
    for uid, hexed in rows:
        value = hexdecode(hexed) or ""
        seen[value] = seen.get(value, 0) + 1
        if policy == "keep" and BCRYPT.match(value):
            stats["kept_bcrypt"] += 1
            cost = value[4:6]
            stats["bcrypt_cost"][cost] = stats["bcrypt_cost"].get(cost, 0) + 1
        else:
            stats["unusable"] += 1
            statements.append("UPDATE users SET password = %s WHERE id = %d;" % (lit(RESET_MARKER), int(uid)))
    stats["shared_hash_groups"] = sum(1 for v, n in seen.items() if n > 1 and BCRYPT.match(v))
    return statements, stats


def blob_plan(db: Db, files_dir: Path, clear: bool):
    """Reads each legacy blob one row at a time, writes the file, and returns the SQL that records it. Files written are returned so a failure can remove them."""
    statements, written, report = [], [], {"cv": 0, "avatar": 0, "bytes": 0, "skipped": []}
    cvs = {}
    for kind, column in (("cv", "cv_data"), ("avatar", "avatar")):
        ids = [int(r[0]) for r in db.rows("SELECT id FROM users WHERE `%s` IS NOT NULL AND `%s` <> '' ORDER BY id" % (column, column))]
        for uid in ids:
            row = db.rows("SELECT HEX(`%s`), IFNULL(HEX(cv_name), 'NULL') FROM users WHERE id = %d" % (column, uid))[0]
            data_url = bytes.fromhex(row[0]).decode("utf-8", errors="replace")
            content, ctype, ext = decode_data_url(kind, data_url)
            if content is None:
                report["skipped"].append({"user_id": uid, "kind": kind, "reason": ctype})
                continue
            name = clean(hexdecode(row[1]) if kind == "cv" else None) or ("cv." + ext if kind == "cv" else "avatar." + ext)
            if len(name) > 255:
                name = "cv." + ext
            key = secrets.token_hex(16)
            path = files_dir / key[:2] / key
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_name(key + ".tmp")
            tmp.write_bytes(content)
            os.chmod(tmp, 0o640)
            tmp.rename(path)
            written.append(path)
            sha = hashlib.sha256(content).hexdigest()
            statements.append(
                "INSERT INTO stored_files (owner_user_id, kind, storage_key, original_name, content_type, size_bytes, sha256) VALUES (%d, '%s', '%s', %s, '%s', %d, '%s');"
                % (uid, kind, key, lit(name), ctype, len(content), sha)
            )
            statements.append("UPDATE users SET %s = LAST_INSERT_ID()%s WHERE id = %d;" % ("cv_file_id" if kind == "cv" else "avatar_file_id", (", `%s` = NULL" % column) if clear else "", uid))
            report[kind] += 1
            report["bytes"] += len(content)
            cvs[(kind, uid)] = (key, sha, len(content))
    statements.append("UPDATE applications a JOIN users u ON u.id = a.user_id SET a.cv_file_id = u.cv_file_id WHERE a.cv_file_id IS NULL AND u.cv_file_id IS NOT NULL;")
    return statements, written, report, cvs


def verify(db: Db, source_counts: dict, files_dir: Path, written: dict, offset: int, passwords: dict) -> list[str]:
    problems = []
    for table in ("users", "jobs", "applications", "saved_jobs"):
        now = int(db.one("SELECT COUNT(*) FROM `%s`" % table) or 0)
        if now != source_counts[table]:
            problems.append("%s: %d rows in the dump, %d after the import" % (table, source_counts[table], now))
    orphans = {
        "applications without a job": "SELECT COUNT(*) FROM applications a LEFT JOIN jobs j ON j.id = a.job_id WHERE j.id IS NULL",
        "applications without a user": "SELECT COUNT(*) FROM applications a LEFT JOIN users u ON u.id = a.user_id WHERE u.id IS NULL",
        "saved jobs without a job": "SELECT COUNT(*) FROM saved_jobs s LEFT JOIN jobs j ON j.id = s.job_id WHERE j.id IS NULL",
        "saved jobs without a user": "SELECT COUNT(*) FROM saved_jobs s LEFT JOIN users u ON u.id = s.user_id WHERE u.id IS NULL",
        "jobs without a category row": "SELECT COUNT(*) FROM jobs j LEFT JOIN categories c ON c.id = j.category_id WHERE j.category_id IS NOT NULL AND c.id IS NULL",
        "employers without a user": "SELECT COUNT(*) FROM employers e LEFT JOIN users u ON u.id = e.user_id WHERE u.id IS NULL",
        "employer accounts without a company row": "SELECT COUNT(*) FROM users u LEFT JOIN employers e ON e.user_id = u.id WHERE u.role = 'employer' AND e.id IS NULL",
    }
    for label, sql in orphans.items():
        n = int(db.one(sql) or 0)
        if n:
            problems.append("%d %s" % (n, label))
    for (kind, uid), (key, sha, size) in written.items():
        path = files_dir / key[:2] / key
        if not path.is_file() or path.stat().st_size != size or hashlib.sha256(path.read_bytes()).hexdigest() != sha:
            problems.append("file of user %d (%s) is missing or differs on disk" % (uid, kind))
        column = "cv_file_id" if kind == "cv" else "avatar_file_id"
        if db.one("SELECT COUNT(*) FROM users u JOIN stored_files f ON f.id = u.%s WHERE u.id = %d AND f.storage_key = '%s' AND f.sha256 = '%s' AND f.size_bytes = %d" % (column, uid, key, sha, size)) != "1":
            problems.append("user %d: %s does not point at its stored_files row" % (uid, column))
    if passwords["policy"] == "keep":
        bad = int(db.one("SELECT COUNT(*) FROM users WHERE password NOT REGEXP '^\\\\$2[abxy]\\\\$[0-9]{2}\\\\$' AND password <> '%s'" % RESET_MARKER) or 0)
        if bad:
            problems.append("%d password values are neither bcrypt nor the reset marker" % bad)
    # every datetime column is accounted for: converted, empty, or written by the import itself
    handled = set(LEGACY_UTC_COLUMNS) | set(NULL_AT_IMPORT) | set(WRITTEN_BY_IMPORT)
    for table, column in db.rows("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND data_type IN ('datetime','timestamp') ORDER BY 1, 2"):
        if table in EMPTY_AT_IMPORT:
            if int(db.one("SELECT COUNT(*) FROM `%s`" % table) or 0):
                problems.append("%s should be empty after the import but holds rows (their %s was not converted)" % (table, column))
        elif (table, column) in handled:
            if (table, column) in NULL_AT_IMPORT and int(db.one("SELECT COUNT(*) FROM `%s` WHERE `%s` IS NOT NULL" % (table, column)) or 0):
                problems.append("%s.%s should be NULL after the import" % (table, column))
        else:
            problems.append("datetime column %s.%s is not classified in legacy_import.py (convert it, or say why it needs no conversion)" % (table, column))
    return problems


def run(args) -> int:
    db, offset = preflight(args)
    files_dir = Path(args.files_dir).resolve()
    report: dict = {"source_utc_offset": args.source_utc_offset, "dump": Path(args.dump).name, "database": args.database}

    print(">> loading %s into `%s`" % (Path(args.dump).name, args.database))
    load_dump(db, Path(args.dump))
    source_counts = {t: int(db.one("SELECT COUNT(*) FROM `%s`" % t) or 0) for t in ("users", "jobs", "applications", "saved_jobs", "categories")}
    for t in ("users", "jobs", "applications"):
        if source_counts[t] == 0 and not args.allow_empty:
            raise Refused("the dump loaded but `%s` has no rows: is it the right file? (--allow-empty if that is expected)" % t)
    report["source_rows"] = source_counts

    pre, _ = nfc_updates(db, {"categories": ["name"], "users": ["industry"]})
    if pre:
        db.script("START TRANSACTION;\n" + "\n".join(pre) + "\nCOMMIT;")
    print(">> applying the patches in backend/db")
    report["patches"] = apply_patches(db)

    print(">> converting, normalising, moving files (one transaction)")
    nfc, nfc_counts = nfc_updates(db, text_columns(db))
    pw_statements, pw_stats = passwords_plan(db, args.passwords)
    otp = int(db.one("SELECT COUNT(*) FROM otp_tokens") or 0)
    zero_dates = {}
    utc_sql = []
    for table, column in LEGACY_UTC_COLUMNS:
        n_zero = int(db.one("SELECT COUNT(*) FROM `%s` WHERE `%s` IS NOT NULL AND `%s` < '1000-01-02'" % (table, column, column)) or 0)
        if n_zero:
            zero_dates["%s.%s" % (table, column)] = n_zero
        utc_sql.append("UPDATE `%s` SET `%s` = DATE_SUB(`%s`, INTERVAL %d MINUTE) WHERE `%s` IS NOT NULL AND `%s` >= '1000-01-02';" % (table, column, column, offset, column, column))
    span = {}
    for table, column in LEGACY_UTC_COLUMNS:
        lo, hi = db.rows("SELECT MIN(`%s`), MAX(`%s`) FROM `%s`" % (column, column, table))[0]
        span["%s.%s" % (table, column)] = {"before": [lo, hi]}

    written_files: list[Path] = []
    try:
        blob_sql, written_files, blobs, written = blob_plan(db, files_dir, args.clear_legacy_blobs)
        tx = ["START TRANSACTION;"] + utc_sql + nfc + pw_statements + ["DELETE FROM otp_tokens;"] + blob_sql
        tx.append("INSERT INTO schema_migrations (version, description) VALUES ('%s', %s);" % (MARKER, lit("MIG-04 legacy import, source offset %s" % args.source_utc_offset)))
        tx.append("COMMIT;")
        db.script("\n".join(tx))
    except BaseException:
        for path in written_files:
            path.unlink(missing_ok=True)
        raise

    if not blobs["skipped"]:
        db.source(PATCH_DIR / CONTRACT_PATCH)
        report["patches"].append(CONTRACT_PATCH)
    report["contract_patch"] = "deferred" if blobs["skipped"] else "applied"

    for table, column in LEGACY_UTC_COLUMNS:
        lo, hi = db.rows("SELECT MIN(`%s`), MAX(`%s`) FROM `%s`" % (column, column, table))[0]
        span["%s.%s" % (table, column)]["after"] = [lo, hi]
    report.update(
        {
            "utc": {"offset_minutes_subtracted": offset, "columns": span, "zero_or_invalid_dates_left_alone": zero_dates},
            "nfc_values_changed": nfc_counts,
            "passwords": pw_stats,
            "otp_codes_deleted": otp,
            "files": {k: v for k, v in blobs.items()},
            "final_rows": {t: int(db.one("SELECT COUNT(*) FROM `%s`" % t) or 0) for t in ("users", "employers", "jobs", "applications", "saved_jobs", "categories", "stored_files")},
            "applications_with_cv_snapshot": int(db.one("SELECT COUNT(*) FROM applications WHERE cv_file_id IS NOT NULL") or 0),
        }
    )
    problems = verify(db, source_counts, files_dir, written, offset, pw_stats)
    report["problems"] = problems
    if args.report:
        Path(args.report).write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    summary(report)
    if problems:
        print("VERIFICATION FAILED:", file=sys.stderr)
        for p in problems:
            print("  - " + p, file=sys.stderr)
        return 2
    print(">> verified")
    return 0


def summary(r: dict) -> None:
    f = r["final_rows"]
    print(">> rows: " + ", ".join("%s %d" % (k, v) for k, v in f.items()))
    print(">> categories: %d in the dump, %d after merging duplicates" % (r["source_rows"]["categories"], f["categories"]))
    print(">> times: legacy columns moved by -%d minutes to UTC (%d columns)" % (r["utc"]["offset_minutes_subtracted"], len(r["utc"]["columns"])))
    p = r["passwords"]
    print(">> passwords (%s): %d bcrypt kept, %d made unusable, %d group(s) of accounts share one hash" % (p["policy"], p["kept_bcrypt"], p["unusable"], p["shared_hash_groups"]))
    fl = r["files"]
    print(">> files: %d CV, %d avatar, %d bytes; %d blob(s) skipped; %d application(s) now point at a CV" % (fl["cv"], fl["avatar"], fl["bytes"], len(fl["skipped"]), r["applications_with_cv_snapshot"]))
    for s in fl["skipped"]:
        print("   skipped user %d %s: %s" % (s["user_id"], s["kind"], s["reason"]))
    if r["contract_patch"] == "deferred":
        print(">> %s NOT applied: the skipped blobs are still only in `users`, and the API deploy will stop on that patch. See docs/legacy-import.md." % CONTRACT_PATCH)
    if r["nfc_values_changed"]:
        print(">> text re-normalised to NFC: " + ", ".join("%s %d" % kv for kv in sorted(r["nfc_values_changed"].items())))
    print(">> one-time codes deleted: %d" % r["otp_codes_deleted"])


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="MIG-04 one-off import of the legacy dump (docs/legacy-import.md)")
    p.add_argument("--dump", required=True, help="the mysqldump of the PHP-era database (.sql or .sql.gz)")
    p.add_argument("--database", required=True, help="an EMPTY database that already exists; the schema is built inside it")
    p.add_argument("--files-dir", required=True, help="the file storage root of the API (Storage__Path); CVs and avatars are written under it")
    p.add_argument("--source-utc-offset", required=True, help="offset from UTC of the server that wrote the dump's times, e.g. +07:00 (no default: a wrong guess shifts every date)")
    p.add_argument("--passwords", choices=["keep", "reset"], default="keep", help="keep: bcrypt hashes stay and are upgraded at next login; reset: every account must use 'forgot password'")
    p.add_argument("--clear-legacy-blobs", action="store_true", help="NULL users.cv_data / users.avatar once their file is stored (only matters when patch 010 is deferred)")
    p.add_argument("--allow-demo-data", action="store_true", help="scratch runs on backend/db/seed/jobhot.sql only")
    p.add_argument("--allow-empty", action="store_true")
    p.add_argument("--mysql-cli", default="mariadb -uroot", help="the client command, with host and user; the password goes in MYSQL_PWD")
    p.add_argument("--report", help="write the report as JSON (counts only: no e-mail, hash or file content)")
    args = p.parse_args(argv)
    try:
        return run(args)
    except Refused as e:
        print("import refused: %s" % e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
