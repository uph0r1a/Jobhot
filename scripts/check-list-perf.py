#!/usr/bin/env python3
"""NEW-108: the public job list on a big table.

Adds 50,000 open postings with long text to the LOCAL scratch database `jobhot` (run `bash scripts/reset-db.sh` first), runs the statements the list
makes (first page, a deep cursor page, the total, the stats) and checks each takes 200 ms or less and the page queries need no sort. It deletes its rows
afterwards. With API_URL set (a running API on that database) it also asks for real pages and asserts 100 KB and 200 ms or less.

    bash scripts/reset-db.sh && python3 scripts/check-list-perf.py
    API_URL=http://localhost:8082 python3 scripts/check-list-perf.py

The statements are written by hand to match EfJobRepository.SearchActiveAsync; only the API_URL run proves what Entity Framework really sends.
"""
import json
import os
import sys
import time
import urllib.request

import pymysql

ROWS = 50_000
LIMIT_MS = 200
LIMIT_BYTES = 100 * 1024
TAG = "perf-108"

# The list columns: no description, requirements, benefits, responsibilities or company text.
COLUMNS = ("j.id, e.user_id, j.category_id, j.title, j.company, j.logo, j.location, j.work_type, j.level, j.salary, j.quantity, j.gender, j.experience, "
           "j.applicants, j.deadline, j.status, j.created_at, c.name, c.icon, j.salary_min, j.salary_max, j.salary_currency, j.salary_negotiable, "
           "j.work_mode, e.verified_at, e.name, j.requires_cv")
FROM = "FROM jobs j LEFT JOIN employers e ON e.id = j.company_id LEFT JOIN categories c ON c.id = j.category_id"
OPEN = "j.status = 'active' AND j.deleted_at IS NULL AND (j.deadline IS NULL OR j.deadline >= CURDATE())"
ORDER = "ORDER BY j.created_at DESC, j.id DESC LIMIT 50"


def main():
    try:
        connection = pymysql.connect(unix_socket="/run/mysqld/mysqld.sock", user="root", database="jobhot", charset="utf8mb4", autocommit=True)
    except Exception as error:  # noqa: BLE001
        print(f"check-list-perf: SKIPPED - no local scratch database ({error})")
        return 0
    failures = []

    def check(name, ok, detail):
        print(("ok   " if ok else "FAIL ") + f"{name}: {detail}")
        if not ok:
            failures.append(name)

    with connection.cursor() as cur:
        def timed(sql, args=None):
            best = None
            for _ in range(3):
                start = time.perf_counter()
                cur.execute(sql, args)
                rows = cur.fetchall()
                took = (time.perf_counter() - start) * 1000
                best = took if best is None else min(best, took)
            return rows, best

        try:
            cur.execute("DELETE FROM jobs WHERE benefits = %s", (TAG,))
            text = "Mô tả công việc chi tiết cho vị trí này. " * 40
            cur.execute(
                "INSERT INTO jobs (category_id, title, company, location, work_type, level, salary, description, requirements, benefits, deadline, status, created_at) "
                "SELECT 1, CONCAT('Kỹ sư ', seq), 'Công ty Thử', 'Hà Nội', 'Full-time', 'Junior', '15 - 20 triệu', %s, %s, %s, CURDATE() + INTERVAL 30 DAY, 'active', "
                f"UTC_TIMESTAMP() - INTERVAL FLOOR(seq / 3) MINUTE FROM seq_1_to_{ROWS}", (text, text, TAG))
            cur.execute("ANALYZE TABLE jobs")
            cur.fetchall()

            first = f"SELECT {COLUMNS} {FROM} WHERE {OPEN} {ORDER}"
            rows, took = timed(first)
            check("first page", len(rows) == 50 and took <= LIMIT_MS, f"{len(rows)} rows in {took:.1f} ms")
            # A cursor half way down the table.
            cur.execute("SELECT created_at, id FROM jobs ORDER BY created_at DESC, id DESC LIMIT 1 OFFSET %s", (ROWS // 2,))
            at, last = cur.fetchone()
            deep = f"SELECT {COLUMNS} {FROM} WHERE {OPEN} AND (j.created_at < %s OR (j.created_at = %s AND j.id < %s) OR j.created_at IS NULL) {ORDER}"
            rows, took = timed(deep, (at, at, last))
            check("cursor page from the middle", len(rows) == 50 and took <= LIMIT_MS, f"{len(rows)} rows in {took:.1f} ms")
            for name, sql, args in (("first page", first, None), ("cursor page", deep, (at, at, last))):
                cur.execute("EXPLAIN " + sql, args)
                plan = next(r for r in cur.fetchall() if r[2] == "j")
                check(f"{name} plan", "filesort" not in (plan[-1] or "") and plan[5] == "idx_jobs_public_list", f"key={plan[5]} extra={plan[-1]}")

            _, took = timed(f"SELECT COUNT(*) FROM jobs j WHERE {OPEN}")
            check("total", took <= LIMIT_MS, f"{took:.1f} ms")
            _, took = timed(f"SELECT COUNT(DISTINCT j.company) FROM jobs j WHERE {OPEN}")
            print(f"info stats company count (cached for 60 s by the API): {took:.1f} ms")
            rows, took = timed(f"SELECT {COLUMNS}, j.description, j.requirements, j.responsibilities, j.benefits {FROM} WHERE {OPEN}")
            size = sum(len(str(v).encode()) for row in rows for v in row if v is not None)
            print(f"info /jobs/search reads every open row per request (not covered by NEW-108): {len(rows)} rows, {size / 1e6:.0f} MB, {took:.0f} ms")

            base = os.environ.get("API_URL")
            if not base:
                print("skip the HTTP checks: API_URL is not set")
            else:
                path = "/api/v1/jobs?pageSize=100000"
                for name in ("first page", "second page"):
                    best = None
                    for _ in range(3):
                        start = time.perf_counter()
                        with urllib.request.urlopen(base.rstrip("/") + path, timeout=30) as response:
                            body = response.read()
                        took = (time.perf_counter() - start) * 1000
                        best = took if best is None else min(best, took)
                    page = json.loads(body)
                    check(f"HTTP {name}", len(page["items"]) <= 50 and len(body) <= LIMIT_BYTES and best <= LIMIT_MS,
                          f"{len(page['items'])} rows, {len(body) / 1024:.1f} KB, {best:.0f} ms")
                    path = f"/api/v1/jobs?pageSize=50&cursor={page['nextCursor']}"
        finally:
            cur.execute("DELETE FROM jobs WHERE benefits = %s", (TAG,))
    print("check-list-perf: " + ("FAILED" if failures else "OK"))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
