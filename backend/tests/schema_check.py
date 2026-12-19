#!/usr/bin/env python3
"""Checks `backend/db/*.sql` and the EF Core mapping against a REAL MariaDB (the local scratch `jobhot` database).

What it proves (nothing here needs the .NET SDK or NuGet):
  1. The patches are idempotent: a second run of 004 leaves every table byte-for-byte the same (CHECKSUM TABLE).
  2. 004 migrates the seed: categories merged, employers + jobs.company_id backfilled, structured salary filled.
  3. 004 migrates DIRTY data: duplicate categories re-appear and are merged again (jobs + users.industry follow), a duplicate is NOT
     removed when the row it merges into is missing, every salary shape in the table below is parsed as stated, new employers are
     backfilled, an unlinked job is linked.
  4. The constraints bite: unknown application status, inverted salary range, unknown currency, unknown file kind are rejected;
     `interview` / `hired` / `withdrawn` are accepted.
  5. Defaults are UTC whatever the session time zone is.
  6. The indexes are used (EXPLAIN on 20,000 jobs): the public list needs no filesort, the category filter and an employer's list use theirs.
  7. Every property of every EF entity in `Entities.cs` has a column of that name (snake_case rule + explicit HasColumnName) in the table
     the DbContext maps it to, and a non-nullable CLR property never sits on a nullable column.

LOCAL SCRATCH ONLY: it changes the `jobhot` database and ends with `bash scripts/reset-db.sh`.
Usage:  bash scripts/reset-db.sh && python3 backend/tests/schema_check.py
"""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DB = "jobhot"
MDB = ["mariadb", "-uroot", "--default-character-set=utf8mb4", "-N", "-B"]
passed = failed = 0


def run(args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(args, input=stdin, capture_output=True, text=True, encoding="utf-8")


def sql(query: str, expect_error: bool = False) -> list[list[str]]:
    result = run(MDB + [DB, "-e", query])
    if expect_error:
        return [["ERROR", result.stderr.strip()]] if result.returncode != 0 else [["OK"]]
    if result.returncode != 0:
        raise SystemExit(f"SQL failed: {query[:200]}\n{result.stderr}")
    return [line.split("\t") for line in result.stdout.splitlines() if line != ""]


def one(query: str) -> str:
    rows = sql(query)
    return rows[0][0] if rows else ""


def apply_patch(name: str) -> None:
    text = (ROOT / "backend" / "db" / name).read_text(encoding="utf-8")
    result = run(MDB + [DB], stdin=text)
    if result.returncode != 0:
        raise SystemExit(f"{name} failed:\n{result.stderr}")


def check(name: str, condition: bool, detail: str = "") -> None:
    global passed, failed
    if condition:
        passed += 1
        print(f"  ok   {name}")
    else:
        failed += 1
        print(f"  FAIL {name}  {detail}")


def checksum(*tables: str) -> dict[str, str]:
    return {t: sql(f"CHECKSUM TABLE `{t}`")[0][1] for t in tables}


# ---- 1/2: idempotency and the seed ----------------------------------------------------------------------------------
print("1. idempotency + seed")
before = checksum("categories", "jobs", "users", "employers", "applications", "stored_files", "schema_migrations")
apply_patch("004_schema_redesign.sql")
after = checksum("categories", "jobs", "users", "employers", "applications", "stored_files", "schema_migrations")
check("a second run of 004 changes no table", before == after, f"{before} != {after}")
check("004 is recorded once in schema_migrations", one("select count(*) from schema_migrations where version='004'") == "1")
check("categories: 16 seeded -> 12 after the merge", one("select count(*) from categories") == "12")
check("categories: no English duplicate is left", one("select count(*) from categories where name in ('IT & Software','Marketing','Finance','Healthcare')") == "0")
check("categories: no job lost its category", one("select count(*) from jobs where category_id is null") == "0")
check("categories: 'Government' (no Vietnamese twin) is kept", one("select count(*) from categories where name='Government'") == "1")
check("employers: one row per employer user (4)", one("select count(*) from employers") == "4" and one("select count(*) from users u where role='employer' and not exists (select 1 from employers e where e.user_id=u.id)") == "0")
check("employers: the name is the legacy users.company", one("select count(*) from employers e join users u on u.id=e.user_id where e.name <=> u.company") == "4")
check("jobs: every job with an employer is linked to its company", one("select count(*) from jobs j where j.employer_id is not null and (j.company_id is null or j.company_id <> (select e.id from employers e where e.user_id=j.employer_id))") == "0")
check("jobs: all 10 seeded 'N-M triệu' salaries are structured", one("select count(*) from jobs where salary_min is not null and salary_max is not null and salary_currency='VND'") == "10")
check("jobs: 15-20 triệu = 15,000,000 - 20,000,000 VND", sql("select salary_min, salary_max from jobs where id=1") == [["15000000", "20000000"]])
check("jobs: status now defaults to 'pending' (NEW-44)", "DEFAULT 'pending'" in "".join(r[1] for r in sql("show create table jobs")).replace("\\n", " ") or "'pending'" in one("select column_default from information_schema.columns where table_schema='jobhot' and table_name='jobs' and column_name='status'"))

# ---- 3: dirty data ----------------------------------------------------------------------------------------------------
print("3. dirty data")
sql("update employers set name='Tmp rename' where name='Marketing / PR'")  # no-op guard: employers have no such name
cats = {r[1]: r[0] for r in sql("select id, name from categories")}
sql("insert into categories (name, icon) values ('IT & Software', 'x'), ('Healthcare', 'x'), ('Finance', 'x')")
dup_it = one("select id from categories where name='IT & Software'")
dup_hc = one("select id from categories where name='Healthcare'")
sql(f"insert into jobs (title, company, location, work_type, level, category_id, status) values ('dup-it', 'c', 'l', 'Full-time', 'Junior', {dup_it}, 'active'), ('dup-hc', 'c', 'l', 'Full-time', 'Junior', {dup_hc}, 'active')")
sql("insert into users (full_name, email, password, industry) values ('Ind One', 'ind1@x.vn', 'x', 'Finance'), ('Ind Two', 'ind2@x.vn', 'x', 'Marketing')")
# the surviving row for "Marketing" is missing: its duplicate must survive the patch
marketing_pr = cats["Marketing / PR"]
sql(f"update categories set name='Marketing / PR (renamed)' where id={marketing_pr}")
sql("insert into categories (name, icon) values ('Marketing', 'x')")
# a new employer user without an employers row, and a job linked to the user only
sql("insert into users (full_name, email, password, role, company, website, industry) values ('New Emp', 'newemp@x.vn', 'x', 'employer', 'New Co', 'https://new.example', 'Healthcare')")
new_emp_user = one("select id from users where email='newemp@x.vn'")
sql(f"insert into jobs (employer_id, title, company, location, work_type, level, status) values ({new_emp_user}, 'unlinked', 'New Co', 'l', 'Full-time', 'Junior', 'pending')")

SALARIES = [  # salary text -> (min, max, currency, negotiable)
    ("Thoả thuận", None, None, "VND", 1), ("Thỏa thuận", None, None, "VND", 1), ("thoa thuan", None, None, "VND", 1),
    ("Thương lượng", None, None, "VND", 1), ("Negotiable", None, None, "VND", 1),
    ("10-15 triệu", 10_000_000, 15_000_000, "VND", 0), ("10 - 15 triệu/tháng", 10_000_000, 15_000_000, "VND", 0),
    ("15.5-20 triệu", 15_500_000, 20_000_000, "VND", 0), ("15,5 – 20 tr", 15_500_000, 20_000_000, "VND", 0),
    ("15 triệu - 20 triệu", 15_000_000, 20_000_000, "VND", 0), ("10-15 trieu", 10_000_000, 15_000_000, "VND", 0),
    ("Từ 20 triệu", 20_000_000, None, "VND", 0), ("Trên 20 triệu", 20_000_000, None, "VND", 0),
    ("Tới 30 triệu", None, 30_000_000, "VND", 0), ("Up to 30 triệu", None, 30_000_000, "VND", 0),
    ("20 triệu", 20_000_000, 20_000_000, "VND", 0), ("20 triệu/tháng", 20_000_000, 20_000_000, "VND", 0),
    ("$1000", 1000, 1000, "USD", 0), ("$1,000 - $2,000", 1000, 2000, "USD", 0), ("$1000-$2000", 1000, 2000, "USD", 0),
    ("1000-2000 USD", 1000, 2000, "USD", 0), ("1000 USD", 1000, 1000, "USD", 0),
    ("Từ $1,000", 1000, None, "USD", 0), ("Tới $2,000", None, 2000, "USD", 0), ("from 1000 USD", 1000, None, "USD", 0),
    ("20 triệu - 30 triệu và thưởng", 20_000_000, 30_000_000, "VND", 0),
    # never guessed: left alone
    ("Cạnh tranh", None, None, "VND", 0), ("15-20", None, None, "VND", 0), ("Từ 10 đến 15 triệu", None, None, "VND", 0), ("20 triệu + thưởng", None, None, "VND", 0), ("", None, None, "VND", 0),
]
for index, (text, *_rest) in enumerate(SALARIES):
    escaped = text.replace("'", "''")
    sql(f"insert into jobs (title, company, location, work_type, level, salary, status) values ('sal-{index}', 'c', 'l', 'Full-time', 'Junior', '{escaped}', 'pending')")

apply_patch("004_schema_redesign.sql")

check("dedupe: the duplicates 'IT & Software', 'Healthcare', 'Finance' are gone", one("select count(*) from categories where name in ('IT & Software','Healthcare','Finance')") == "0")
check("dedupe: a duplicate's job moved to the surviving category", one(f"select category_id from jobs where title='dup-it'") == cats["Công nghệ thông tin"] and one("select category_id from jobs where title='dup-hc'") == cats["Y tế / Sức khoẻ"])
check("dedupe: users.industry follows the merge", one("select industry from users where email='ind1@x.vn'") == "Tài chính / Kế toán")
check("dedupe: a duplicate is kept when its surviving row does not exist", one("select count(*) from categories where name='Marketing'") == "1" and one("select industry from users where email='ind2@x.vn'") == "Marketing")
sql(f"delete from categories where name='Marketing'; update categories set name='Marketing / PR' where id={marketing_pr}")
check("employers: a new employer user gets a row with the legacy fields (industry merged too)", sql(f"select name, website, industry from employers where user_id={new_emp_user}") == [["New Co", "https://new.example", "Y tế / Sức khoẻ"]])
check("employers: an unlinked job is linked on the next run", one("select count(*) from jobs j join employers e on e.id=j.company_id where j.title='unlinked' and e.name='New Co'") == "1")

bad = []
for index, (text, lo, hi, cur, neg) in enumerate(SALARIES):
    row = sql(f"select ifnull(salary_min,'NULL'), ifnull(salary_max,'NULL'), salary_currency, salary_negotiable from jobs where title='sal-{index}'")[0]
    expected = [str(lo) if lo is not None else "NULL", str(hi) if hi is not None else "NULL", cur, str(neg)]
    if row != expected:
        bad.append(f"{text!r}: got {row}, want {expected}")
check(f"salary: all {len(SALARIES)} shapes are parsed as stated (and the unparseable ones left alone)", not bad, "; ".join(bad))

# ---- 4: constraints -----------------------------------------------------------------------------------------------------
print("4. constraints")
job = one("select id from jobs where status='active' limit 1")
user = one("select id from users where role='user' limit 1")
def app(status: str) -> str:
    return sql(f"insert into applications (job_id, user_id, status) values ({job}, {user}, '{status}')", expect_error=True)[0][0]
check("applications.status rejects an unknown value", app("bogus") == "ERROR")
for status in ("interview", "hired", "withdrawn"):
    result = app(status)
    check(f"applications.status accepts '{status}'", result == "OK")
    sql(f"delete from applications where job_id={job} and user_id={user} and status='{status}'")
check("jobs: salary_min > salary_max is rejected", sql(f"update jobs set salary_min=10, salary_max=5 where id={job}", expect_error=True)[0][0] == "ERROR")
check("jobs: an unknown salary currency is rejected", sql(f"update jobs set salary_currency='EUR' where id={job}", expect_error=True)[0][0] == "ERROR")
check("stored_files: an unknown kind is rejected", sql("insert into stored_files (kind, storage_key, original_name, content_type, size_bytes, sha256) values ('exe','k','a','b',1,'0')", expect_error=True)[0][0] == "ERROR")
check("stored_files: storage_key is unique", sql("insert into stored_files (kind, storage_key, original_name, content_type, size_bytes, sha256) values ('cv','k1','a.pdf','application/pdf',1,'0'),('cv','k1','b.pdf','application/pdf',1,'0')", expect_error=True)[0][0] == "ERROR")
check("employers: one row per user (user_id unique)", sql(f"insert into employers (user_id) values ({new_emp_user})", expect_error=True)[0][0] == "ERROR")
sql("delete from stored_files")

# ---- 5: UTC -----------------------------------------------------------------------------------------------------------------------
print("5. UTC")
out = sql("set time_zone='+07:00'; insert into users (full_name, email, password) values ('Utc Probe', 'utc@x.vn', 'x'); select timestampdiff(second, created_at, utc_timestamp()) from users where email='utc@x.vn'; set time_zone='SYSTEM';")
check("created_at defaults to UTC even when the session zone is +07:00", out and abs(int(out[-1][0])) <= 2, str(out))

# ---- 6: indexes ----------------------------------------------------------------------------------------------------------------------
print("6. indexes (EXPLAIN on 20,000 jobs)")
sql("insert into jobs (company_id, category_id, title, company, location, work_type, level, status, created_at) "
    "select if(seq % 1000 = 0, 1, null), 1 + (seq % 10), concat('bulk ', seq), 'c', 'l', 'Full-time', 'Junior', elt(1 + seq % 3, 'active', 'pending', 'closed'), date_add('2026-01-01', interval seq minute) from seq_1_to_20000")
sql("analyze table jobs")
def explain(query: str) -> tuple[str, str]:
    rows = sql("explain " + query)
    return rows[0][5], rows[0][-1]
key, extra = explain("select id from jobs where status='active' and deleted_at is null order by created_at desc, id desc limit 20")
check("public list uses idx_jobs_public_list with no filesort", key == "idx_jobs_public_list" and "filesort" not in extra, f"key={key} extra={extra}")
key, extra = explain("select count(*) from jobs where category_id=3 and status='active' and deleted_at is null")
check("category filter/count uses idx_jobs_category_status", key == "idx_jobs_category_status", f"key={key} extra={extra}")
key, extra = explain("select id from jobs where company_id=1 and status='pending' order by created_at desc")
check("an employer's list by status uses idx_jobs_company", key == "idx_jobs_company", f"key={key} extra={extra}")
key, extra = explain("select id from users where role='employer' and status='active' and deleted_at is null")
check("users by role uses idx_users_role", key == "idx_users_role", f"key={key} extra={extra}")

# ---- 7: entity <-> column mapping ---------------------------------------------------------------------------------------------------
print("7. EF entities map to real columns")
persistence = ROOT / "backend" / "src" / "JobHot.Infrastructure" / "Persistence"
entities_src = (persistence / "Entities.cs").read_text(encoding="utf-8")
context_src = (persistence / "JobHotDbContext.cs").read_text(encoding="utf-8")

def snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()

tables: dict[str, str] = {}
explicit_columns: dict[tuple[str, str], str] = {}
for entity, body in re.findall(r"modelBuilder\.Entity<(\w+)>\(e =>\s*\{(.*?)\n        \}\);", context_src, re.S):
    table = re.search(r'ToTable\("(\w+)"\)', body)
    if table:
        tables[entity] = table.group(1)
    for prop, column in re.findall(r'e\.Property\(x => x\.(\w+)\)\.HasColumnName\("(\w+)"\)', body):
        explicit_columns[(entity, prop)] = column

known = set(re.findall(r"internal sealed class (\w+)", entities_src))
columns = {}
for table, column, nullable in sql(f"select table_name, column_name, is_nullable from information_schema.columns where table_schema='{DB}'"):
    columns[(table, column)] = nullable == "YES"

problems = []
for entity, body in re.findall(r"internal sealed class (\w+)\s*\{(.*?)\n\}", entities_src, re.S):
    table = tables.get(entity)
    if table is None:
        problems.append(f"{entity}: no ToTable(...) in JobHotDbContext")
        continue
    for ctype, prop in re.findall(r"public ([\w<>?\[\]]+) (\w+) \{ get; set; \}", body):
        bare = ctype.rstrip("?")
        if bare in known or bare.startswith("List<"):
            continue  # navigation property
        column = explicit_columns.get((entity, prop), snake(prop))
        if (table, column) not in columns:
            problems.append(f"{entity}.{prop}: column {table}.{column} does not exist")
        elif columns[(table, column)] and not ctype.endswith("?") and bare != "string":
            problems.append(f"{entity}.{prop}: non-nullable {ctype} on nullable column {table}.{column}")
        elif columns[(table, column)] and bare == "string" and not ctype.endswith("?"):
            problems.append(f"{entity}.{prop}: non-nullable string on nullable column {table}.{column}")
check(f"{len(tables)} entities: every property has a column and nullability agrees", not problems, "; ".join(problems))
unmapped = sorted(t for (t, _c) in columns if t not in set(tables.values()) | {"otp_tokens", "talent_pool", "refresh_tokens", "email_verifications", "schema_migrations", "stored_files"})
check("no mapped table is missing from the database", all(t in {tt for (tt, _c) in columns} for t in tables.values()))

print("\nrestoring the scratch database ...")
subprocess.run(["bash", str(ROOT / "scripts" / "reset-db.sh")], check=True, capture_output=True)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
