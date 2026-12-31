#!/usr/bin/env python3
"""MIG-04: runs backend/import/legacy_import.py on a LOCAL scratch database against the demo seed plus a fixture with the awkward rows a real dump has
(CV and avatar data URLs of every kind, a bad blob, NFD text, an NFD category, a zero date, a one-time code).

    python3 backend/import/test_legacy_import.py            (needs mariadb and node; skips without a local MariaDB; drops only `jobhot_import_check`)
"""
import base64, hashlib, io, json, os, subprocess, sys, tempfile, unicodedata, unittest, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SEED = ROOT / "backend" / "db" / "seed" / "jobhot.sql"
IMPORTER = HERE / "legacy_import.py"
DB = "jobhot_import_check"
CLI = os.environ.get("IMPORT_CHECK_CLI", "mariadb -uroot")
sys.path.insert(0, str(HERE))
import legacy_import as li  # noqa: E402


def mdb(sql, db=None):
    args = CLI.split() + ["--default-character-set=utf8mb4", "-N", "-B"] + ([db] if db else [])
    p = subprocess.run(args, input=sql.encode(), capture_output=True)
    if p.returncode:
        raise RuntimeError(p.stderr.decode()[-300:])
    return [l.split("\t") for l in p.stdout.decode().splitlines()]


def available():
    try:
        mdb("select 1")
        return subprocess.run(["node", "--version"], capture_output=True).returncode == 0
    except Exception:
        return False


def data_url(mime, raw):
    return "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode())


PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")
JPEG = bytes([0xFF, 0xD8, 0xFF, 0xE0]) + b"\x00" * 40
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w") as z:
    z.writestr("[Content_Types].xml", "<Types/>")
    z.writestr("word/document.xml", "<w:document/>")
DOCX = buf.getvalue()
NFD_NAME = unicodedata.normalize("NFD", "Nguyễn Văn Ơn")
NFD_CV_NAME = unicodedata.normalize("NFD", "Hồ sơ Đào Tạo.pdf")
NFD_CATEGORY = unicodedata.normalize("NFD", "Giáo dục / Đào tạo")


def fixture_sql():
    def q(s):
        return "'" + s.replace("\\", "\\\\").replace("'", "''") + "'"
    lines = [
        "SET SESSION sql_mode = '';",
        "UPDATE users SET created_at = '2024-03-01 07:00:00' WHERE id = 6;",
        "UPDATE users SET cv_data = %s, cv_name = %s, avatar = %s WHERE id = 6;" % (q(data_url("application/pdf", PDF)), q(NFD_CV_NAME), q(data_url("image/png", PNG))),
        "UPDATE users SET cv_data = %s, avatar = %s WHERE id = 7;" % (q(data_url("application/vnd.openxmlformats-officedocument.wordprocessingml.document", DOCX)), q(data_url("image/jpeg", JPEG))),
        "UPDATE users SET cv_data = %s, avatar = %s WHERE id = 8;" % (q(data_url("text/html", b"<script>alert(1)</script>")), q(data_url("image/png", b"not a png at all"))),
        "UPDATE users SET cv_data = %s WHERE id = 9;" % q("data:application/pdf;base64,@@@not base64@@@"),
        "UPDATE users SET cv_data = %s WHERE id = 10;" % q(data_url("application/octet-stream", PNG)),  # allowed header, wrong bytes for a CV
        "UPDATE users SET full_name = %s WHERE id = 11;" % q(NFD_NAME),
        "UPDATE categories SET name = %s WHERE id = 6;" % q(NFD_CATEGORY),
        "UPDATE saved_jobs SET saved_at = '0000-00-00 00:00:00' WHERE id = (SELECT m FROM (SELECT MIN(id) m FROM saved_jobs) t);",
        "INSERT INTO otp_tokens (email, otp, expires_at, used) SELECT 'x@example.com', '123456', '2026-05-01 10:00:00', 0 FROM DUAL;",
    ]
    return "\n".join(lines) + "\n"


@unittest.skipUnless(available(), "needs a local MariaDB (bash scripts/bootstrap-container.sh) and node")
class LegacyImport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        t = Path(cls.tmp.name)
        cls.dump = t / "dump.sql"
        cls.dump.write_text(SEED.read_text(encoding="utf-8") + "\n" + fixture_sql(), encoding="utf-8")
        cls.files = t / "files"
        cls.report = t / "report.json"
        mdb("DROP DATABASE IF EXISTS %s; CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" % (DB, DB))
        cls.first = cls.run_importer(["--report", str(cls.report)])

    @classmethod
    def tearDownClass(cls):
        mdb("DROP DATABASE IF EXISTS %s" % DB)
        cls.tmp.cleanup()

    @classmethod
    def run_importer(cls, extra, dump=None, db=DB, files=None):
        return subprocess.run(
            [sys.executable, str(IMPORTER), "--dump", str(dump or cls.dump), "--database", db, "--files-dir", str(files or cls.files), "--source-utc-offset", "+07:00",
             "--allow-demo-data", "--mysql-cli", CLI] + extra, capture_output=True, text=True)

    def q(self, sql):
        return mdb(sql, DB)

    def test_00_run_succeeded(self):
        self.assertEqual(self.first.returncode, 0, self.first.stdout + self.first.stderr)
        self.assertIn(">> verified", self.first.stdout)

    def test_row_counts_survive(self):
        r = json.loads(self.report.read_text())
        self.assertEqual({k: r["final_rows"][k] for k in ("users", "jobs", "applications", "saved_jobs")}, {k: r["source_rows"][k] for k in ("users", "jobs", "applications", "saved_jobs")})
        self.assertEqual(r["final_rows"]["users"], 14)
        self.assertEqual(r["final_rows"]["employers"], 4)
        self.assertLess(r["final_rows"]["categories"], r["source_rows"]["categories"], "duplicate categories merged (BUG-13)")
        self.assertEqual(r["problems"], [])

    def test_times_moved_to_utc(self):
        self.assertEqual(self.q("SELECT created_at FROM users WHERE id = 6"), [["2024-03-01 00:00:00"]])
        self.assertEqual(self.q("SELECT created_at FROM employers WHERE user_id = 4")[0][0], self.q("SELECT created_at FROM users WHERE id = 4")[0][0], "the employers copy follows")
        self.assertEqual(self.q("SELECT MIN(created_at) FROM users WHERE id <> 6"), [["2026-04-15 03:00:00"]])
        self.assertEqual(self.q("SELECT COUNT(*) FROM saved_jobs WHERE saved_at < '1000-01-02'"), [["1"]], "a zero date is left alone, not turned into a wrong one")

    def test_blobs_became_files(self):
        rows = self.q("SELECT owner_user_id, kind, original_name, content_type, size_bytes, sha256, storage_key FROM stored_files ORDER BY owner_user_id, kind")
        got = {(int(r[0]), r[1]): r for r in rows}
        self.assertEqual(set(got), {(6, "avatar"), (6, "cv"), (7, "avatar"), (7, "cv")})
        for (uid, kind), expected in {(6, "cv"): PDF, (6, "avatar"): PNG, (7, "cv"): DOCX, (7, "avatar"): JPEG}.items():
            r = got[(uid, kind)]
            self.assertEqual(r[5], hashlib.sha256(expected).hexdigest())
            self.assertEqual(int(r[4]), len(expected))
            path = self.files / r[6][:2] / r[6]
            self.assertEqual(path.read_bytes(), expected)
            self.assertRegex(r[6], r"^[0-9a-f]{32}$")
        self.assertEqual(got[(6, "cv")][3], "application/pdf")
        self.assertEqual(got[(7, "cv")][3], li.detect_document(DOCX)[0])
        self.assertEqual(got[(7, "cv")][2], "cv.docx")
        self.assertEqual(got[(6, "avatar")][2], "avatar.png")
        self.assertEqual(got[(6, "cv")][2], unicodedata.normalize("NFC", NFD_CV_NAME), "the CV name is stored as NFC")

    def test_bad_blobs_are_skipped_and_reported(self):
        r = json.loads(self.report.read_text())
        skipped = {(s["user_id"], s["kind"]): s["reason"] for s in r["files"]["skipped"]}
        self.assertEqual(set(skipped), {(8, "cv"), (8, "avatar"), (9, "cv"), (10, "cv")})
        self.assertEqual(skipped[(9, "cv")], "not valid base64")
        self.assertEqual(self.q("SELECT COUNT(*) FROM users WHERE id IN (8,9,10) AND (cv_file_id IS NOT NULL OR avatar_file_id IS NOT NULL)"), [["0"]])
        self.assertEqual(self.q("SELECT COUNT(*) FROM users WHERE id = 8 AND cv_data IS NOT NULL"), [["1"]], "legacy columns are kept")
        on_disk = sum(1 for p in self.files.rglob("*") if p.is_file())
        self.assertEqual(on_disk, 4, "no stray or temporary file")

    def test_contract_patch_waits_for_skipped_blobs(self):
        self.assertEqual(json.loads(self.report.read_text())["contract_patch"], "deferred")
        self.assertIn("NOT applied", self.first.stdout)

    def test_contract_patch_refuses_then_applies(self):
        db4 = DB + "_e"
        mdb("DROP DATABASE IF EXISTS %s; CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" % (db4, db4))
        try:
            p = self.run_importer([], db=db4, files=Path(self.tmp.name) / "files4")
            self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
            patch = (IMPORTER.parents[1] / "db" / li.CONTRACT_PATCH).read_text(encoding="utf-8")
            db = li.Db(CLI, db4)
            with self.assertRaises(li.Refused):
                db.script(patch)
            self.assertEqual(self.columns(db4), 7, "a refusal drops nothing")
            db.script("UPDATE users SET cv_data = NULL WHERE cv_file_id IS NULL; UPDATE users SET avatar = NULL WHERE avatar_file_id IS NULL;")
            db.script(patch)
            db.script(patch)  # every deploy runs it again
            for name in sorted((IMPORTER.parents[1] / "db").glob("*.sql")):
                db.source(name)  # and every earlier patch too
            self.assertEqual(self.columns(db4), 0)
        finally:
            mdb("DROP DATABASE IF EXISTS %s" % db4)

    def test_clean_dump_gets_the_contract_patch(self):
        db5 = DB + "_f"
        clean = Path(self.tmp.name) / "clean.sql"
        clean.write_text(SEED.read_text(encoding="utf-8"), encoding="utf-8")
        mdb("DROP DATABASE IF EXISTS %s; CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" % (db5, db5))
        try:
            p = self.run_importer([], dump=clean, db=db5, files=Path(self.tmp.name) / "files5")
            self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
            self.assertEqual(self.columns(db5), 0)
            self.assertEqual(mdb("SELECT COUNT(*) FROM users WHERE role = 'employer' AND (bio IS NOT NULL OR address IS NOT NULL)", db5), [["0"]])
            self.assertEqual(mdb("SELECT COUNT(*) FROM jobs WHERE company_id IS NULL", db5), [["0"]])
        finally:
            mdb("DROP DATABASE IF EXISTS %s" % db5)

    def columns(self, database):
        return int(mdb(
            "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND ((table_name = 'users' AND column_name IN "
            "('company','website','company_size','cv_data','cv_name','avatar')) OR (table_name = 'jobs' AND column_name = 'employer_id'))", database)[0][0])

    def test_application_gets_the_cv_snapshot(self):
        self.assertEqual(self.q("SELECT COUNT(*) FROM applications a JOIN users u ON u.id = a.user_id WHERE a.cv_file_id IS NOT NULL AND a.cv_file_id = u.cv_file_id"), [["2"]])
        self.assertEqual(self.q("SELECT COUNT(*) FROM applications WHERE cv_file_id IS NOT NULL"), [["2"]])

    def test_text_is_nfc(self):
        self.assertEqual(self.q("SELECT HEX(full_name) FROM users WHERE id = 11")[0][0], unicodedata.normalize("NFC", NFD_NAME).encode().hex().upper())
        self.assertEqual(self.q("SELECT COUNT(*) FROM categories WHERE name = %s COLLATE utf8mb4_bin" % ("'" + unicodedata.normalize("NFC", NFD_CATEGORY) + "'")), [["1"]])

    def test_passwords_kept_and_codes_gone(self):
        self.assertEqual(self.q("SELECT COUNT(*) FROM users WHERE password REGEXP '^\\\\$2y\\\\$'"), [["14"]])
        self.assertEqual(self.q("SELECT COUNT(*) FROM otp_tokens"), [["0"]])

    def test_marker_and_second_run_refused(self):
        self.assertEqual(self.q("SELECT version FROM schema_migrations WHERE version = 'import-001'"), [["import-001"]])
        again = self.run_importer([])
        self.assertEqual(again.returncode, 1)
        self.assertIn("is not empty", again.stderr)

    def test_report_holds_no_personal_data(self):
        text = self.report.read_text()
        for needle in ("@email.com", "@example.com", "$2y$", "JVBERi"):
            self.assertNotIn(needle, text)
        self.assertNotIn("$2y$", self.first.stdout + self.first.stderr)

    def test_refusals_change_nothing(self):
        # the demo guard
        mdb("DROP DATABASE IF EXISTS %s_b; CREATE DATABASE %s_b CHARACTER SET utf8mb4" % (DB, DB))
        try:
            p = subprocess.run([sys.executable, str(IMPORTER), "--dump", str(self.dump), "--database", DB + "_b", "--files-dir", str(self.files), "--source-utc-offset", "+07:00", "--mysql-cli", CLI], capture_output=True, text=True)
            self.assertEqual(p.returncode, 1)
            self.assertIn("demo seed", p.stderr)
            self.assertEqual(mdb("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '%s_b'" % DB), [["0"]])
            # offset is required and validated
            p = subprocess.run([sys.executable, str(IMPORTER), "--dump", str(self.dump), "--database", DB + "_b", "--files-dir", str(self.files), "--source-utc-offset", "7", "--allow-demo-data", "--mysql-cli", CLI], capture_output=True, text=True)
            self.assertEqual(p.returncode, 1)
            self.assertIn("+07:00", p.stderr)
            # a missing database is not created
            p = subprocess.run([sys.executable, str(IMPORTER), "--dump", str(self.dump), "--database", DB + "_nope", "--files-dir", str(self.files), "--source-utc-offset", "+07:00", "--allow-demo-data", "--mysql-cli", CLI], capture_output=True, text=True)
            self.assertEqual(p.returncode, 1)
            self.assertEqual(mdb("SHOW DATABASES LIKE '%s_nope'" % DB), [])
        finally:
            mdb("DROP DATABASE IF EXISTS %s_b" % DB)

    def test_reset_policy_and_clear_blobs(self):
        db2 = DB + "_c"
        files2 = Path(self.tmp.name) / "files2"
        mdb("DROP DATABASE IF EXISTS %s; CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" % (db2, db2))
        try:
            p = self.run_importer(["--passwords", "reset", "--clear-legacy-blobs"], db=db2, files=files2)
            self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
            self.assertEqual(mdb("SELECT COUNT(*) FROM users WHERE password = '%s'" % li.RESET_MARKER, db2), [["14"]])
            self.assertEqual(mdb("SELECT COUNT(*) FROM users WHERE cv_data IS NOT NULL AND cv_file_id IS NOT NULL", db2), [["0"]])
            self.assertEqual(mdb("SELECT COUNT(*) FROM users WHERE id = 8 AND cv_data IS NOT NULL", db2), [["1"]], "an unconverted blob is never cleared")
        finally:
            mdb("DROP DATABASE IF EXISTS %s" % db2)

    def test_failure_removes_written_files(self):
        db3 = DB + "_d"
        files3 = Path(self.tmp.name) / "files3"
        bad = Path(self.tmp.name) / "bad.sql"
        # a trigger that refuses the last UPDATE of the transaction (the CV snapshot on applications), after the files were written
        bad.write_text(self.dump.read_text(encoding="utf-8") + "\nCREATE TRIGGER t_fail BEFORE UPDATE ON applications FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'refused';\n", encoding="utf-8")
        mdb("DROP DATABASE IF EXISTS %s; CREATE DATABASE %s CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" % (db3, db3))
        try:
            p = self.run_importer([], dump=bad, db=db3, files=files3)
            self.assertEqual(p.returncode, 1, p.stdout + p.stderr)
            self.assertIn("refused", p.stderr)
            self.assertEqual(mdb("SELECT COUNT(*) FROM users WHERE cv_file_id IS NOT NULL", db3), [["0"]], "the transaction rolled back")
            self.assertEqual(sum(1 for f in files3.rglob("*") if f.is_file()) if files3.exists() else 0, 0, "files of a failed run are removed")
        finally:
            mdb("DROP DATABASE IF EXISTS %s" % db3)


class Sniffing(unittest.TestCase):
    def test_same_rules_as_the_api(self):
        self.assertEqual(li.decode_data_url("cv", data_url("application/pdf", PDF))[1:], ("application/pdf", "pdf"))
        self.assertIsNone(li.decode_data_url("cv", data_url("application/pdf", PNG))[0])
        self.assertIsNone(li.decode_data_url("avatar", data_url("image/svg+xml", b"<svg/>"))[0])
        self.assertEqual(li.decode_data_url("avatar", data_url("image/png", PNG))[2], "png")
        webp = b"RIFF\x00\x00\x00\x00WEBPVP8 "
        self.assertEqual(li.decode_data_url("avatar", data_url("image/webp", webp))[1], "image/webp")
        self.assertEqual(li.decode_data_url("avatar", "data:image/png;base64," + "A" * 2_800_000)[1], "too large")
        zip_without_word = io.BytesIO()
        with zipfile.ZipFile(zip_without_word, "w") as z:
            z.writestr("a.txt", "x")
        self.assertIsNone(li.decode_data_url("cv", data_url("application/octet-stream", zip_without_word.getvalue()))[0], "a bare zip is not a DOCX")

    def test_offsets(self):
        self.assertEqual(li.parse_offset("+07:00"), 420)
        self.assertEqual(li.parse_offset("-03:30"), -210)
        for bad in ("7", "+7:00", "+15:00", "+07:60", "UTC"):
            with self.assertRaises(li.Refused):
                li.parse_offset(bad)


if __name__ == "__main__":
    unittest.main(verbosity=2)
