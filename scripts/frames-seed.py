#!/usr/bin/env python3
"""The three public screens on the REAL seed data (DES-06): Home, Jobs and Job detail, the filter sheet and the empty / error / loading states.

scripts/frames-check.py runs on the stub of dark-check.py (eight invented jobs whose deadlines are in 2099). This one serves the jobs and categories that
`bash scripts/reset-db.sh` loads into the local MariaDB (backend/db/seed/jobhot.sql) through the same REST shapes, so the screens are photographed with the
Vietnamese titles, salaries, levels and deadlines a visitor would see. Two clocks, because the seed's deadlines are in May-June 2026:
  today      the real date: the ten seed jobs are public
Needs `bash scripts/reset-db.sh` first (localhost MariaDB, unix socket), `pip install pymysql playwright` with a Chromium, and `npm run build`.
  FRAMES_SEED_SHOTS=dir   where the pictures go (default test-results/frames-seed)
Prints one line per problem (horizontal scroll, broken image, a card without its salary, an unreadable "Còn -N ngày") and exits 1 if there are any.
"""
import json
import os
import sys
import threading
import time
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PORT = 18102
SHOTS = Path(os.environ.get("FRAMES_SEED_SHOTS", ROOT / "test-results" / "frames-seed"))
WIDTHS = {"360": (360, 740, True), "768": (768, 1024, True), "1024": (1024, 768, False), "1440": (1440, 900, False)}
CLOCKS = {"today": None}  # NEW-107: the seed's deadlines count from the day of the import, so today shows its postings
CONSENT = "localStorage.setItem('jobhot.consent', JSON.stringify({v: 1, diagnostics: false, at: '2026-01-01T00:00:00.000Z'}));"
TODAY = {"value": date.today()}


def db():
    import pymysql

    return pymysql.connect(unix_socket="/run/mysqld/mysqld.sock", user="root", database="jobhot", charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor)


def job_dto(row):
    return {
        "id": row["id"], "title": row["title"], "company": row["company"], "logo": row["logo"], "location": row["location"], "workType": row["work_type"],
        "level": row["level"], "salary": row["salary"], "description": row["description"], "requirements": row["requirements"], "benefits": row["benefits"],
        "responsibilities": row["responsibilities"], "quantity": row["quantity"], "gender": row["gender"], "experience": row["experience"],
        "companyInfo": {"website": row["company_website"], "size": row["company_size"], "field": row["company_field"], "address": row["company_address"], "description": row["company_description"]},
        "categoryName": row["category_name"], "deadline": row["deadline"].isoformat() if row["deadline"] else None, "status": row["status"],
        "createdAt": row["created_at"].isoformat() + "Z" if row["created_at"] else None,
        "companyVerified": False, "requiresCv": False, "categoryId": None, "categoryIcon": None, "applicants": None, "salaryMin": row.get("salary_min"), "salaryMax": row.get("salary_max"),
        "salaryCurrency": "VND", "salaryNegotiable": False, "workMode": None,
        # NEW-107: the same rule as the API (`JobCalendar.IsOpen`).
        "daysLeft": None if row["deadline"] is None else max(0, (row["deadline"] - TODAY["value"]).days + 1),
        "isOpen": row["status"] == "active" and (row["deadline"] is None or row["deadline"] >= TODAY["value"]),
    }


def public_jobs():
    with db().cursor() as cur:
        cur.execute("SELECT j.*, c.name AS category_name FROM jobs j LEFT JOIN categories c ON c.id = j.category_id WHERE j.status = 'active' AND j.deleted_at IS NULL "
                    "AND (j.deadline IS NULL OR j.deadline >= %s) ORDER BY j.created_at DESC, j.id DESC", (TODAY["value"],))
        return cur.fetchall()


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        path, query = url.path, parse_qs(url.query)
        if path.startswith("/api/v1/"):
            if self.headers.get("X-Hold"):  # the loading state: the answer comes late
                time.sleep(2.5)
            body = self.rest(path[len("/api/v1"):], query)
            return self._send(200 if body is not None else 204, "application/json", b"" if body is None else json.dumps(body, ensure_ascii=False).encode())
        target = (DIST / path.lstrip("/")).resolve()
        if path != "/" and target.is_file() and DIST in target.parents:
            kind = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".json": "application/json"}.get(target.suffix, "application/octet-stream")
            return self._send(200, kind, target.read_bytes())
        self._send(200, "text/html", (DIST / "app-shell.html").read_bytes())

    do_POST = do_GET

    def rest(self, route, query):
        jobs = public_jobs()
        if route in ("/jobs", "/jobs/search"):
            kw = (query.get("keyword") or [""])[0].lower()
            loc = (query.get("location") or [""])[0].lower()
            jobs = [j for j in jobs if kw in (j["title"] + " " + j["company"]).lower() and loc in (j["location"] or "").lower()]
            size = int((query.get("pageSize") or ["12"])[0])
            page = int((query.get("page") or ["1"])[0])
            body = {"items": [job_dto(j) for j in jobs[(page - 1) * size: page * size]], "page": page, "pageSize": size, "total": len(jobs)}
            if route == "/jobs/search":  # FEAT-07: the list page reads this; facets are left empty, the pictures are of the cards
                body.update(featuredIds=[], words=[], facets={key: [] for key in ("type", "level", "category", "mode", "experience", "company")})
            return body
        if route.startswith("/jobs/") and route[6:].isdigit():
            found = [j for j in jobs if j["id"] == int(route[6:])]
            if not found:
                return None
            related = [{"id": j["id"], "title": j["title"], "company": j["company"], "salary": j["salary"], "location": j["location"]} for j in jobs if j["id"] != found[0]["id"]][:3]
            return {"job": job_dto(found[0]), "relatedJobs": related}
        if route == "/categories":
            counts = {}
            for j in jobs:
                counts[j["category_name"]] = counts.get(j["category_name"], 0) + 1
            with db().cursor() as cur:
                cur.execute("SELECT id, name, icon FROM categories")
                items = [{"id": c["id"], "name": c["name"], "icon": c["icon"], "jobCount": counts.get(c["name"], 0)} for c in cur.fetchall()]
                return {"items": items, "page": 1, "pageSize": 50, "total": len(items)}
        return None

    def _send(self, status, kind, body):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):  # the page was closed while a held answer was on its way
            pass

    def log_message(self, *args):
        pass


FACTS = r"""() => {
  const vw = document.documentElement.clientWidth;
  const wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > vw + 1;
  const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));
  const cards = [...document.querySelectorAll('article')].map((a) => (a.innerText || '').replace(/\s+/g, ' ').trim());
  return { wide, broken, cards, text: (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 4000) };
}"""


def main():
    if not (DIST / "index.html").is_file():
        print("frames-seed: SKIPPED - dist/ is missing (npm run build)")
        return
    try:
        from playwright.sync_api import sync_playwright
        db().close()
    except Exception as error:  # noqa: BLE001
        print(f"frames-seed: SKIPPED - {error}")
        return
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{PORT}"
    SHOTS.mkdir(parents=True, exist_ok=True)
    problems = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for clock, stamp in CLOCKS.items():
            TODAY["value"] = date.fromisoformat(stamp[:10]) if stamp else date.today()
            for width, (w, h, touch) in WIDTHS.items():
                def page_at(route, setup=None):
                    ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch and w < 500, locale="vi-VN", timezone_id="Asia/Ho_Chi_Minh")
                    ctx.add_init_script(CONSENT)
                    page = ctx.new_page()
                    if stamp:
                        page.clock.install(time=stamp + "+07:00")
                    if setup:
                        setup(page)
                    page.goto(base + route)
                    page.wait_for_load_state("networkidle")
                    page.wait_for_timeout(500)
                    return ctx, page

                def look(name, route, setup=None, act=None):
                    ctx, page = page_at(route, setup)
                    if act:
                        act(page)
                        page.wait_for_timeout(350)
                    f = page.evaluate(FACTS)
                    page.screenshot(path=str(SHOTS / f"{clock}-{width}-{name}.png"), full_page=True)
                    ctx.close()
                    where = f"{clock} {width}px {name}"
                    # A rejected stub answer shows the error card, which would otherwise pass every check below.
                    if "error" not in name and "Phản hồi không hợp lệ" in f["text"]:
                        problems.append(f"{where}: the app rejected a stub answer")
                    if name == "jobs" and not f["cards"]:
                        problems.append(f"{where}: no job cards")
                    if f["wide"]:
                        problems.append(f"{where}: horizontal scroll")
                    if f["broken"]:
                        problems.append(f"{where}: broken image {f['broken']}")
                    for card in f["cards"]:
                        if "triệu" not in card and "Thỏa thuận" not in card and "Thương lượng" not in card:
                            problems.append(f"{where}: a card shows no salary: {card[:90]}")
                        if "Còn -" in card:
                            problems.append(f"{where}: negative deadline text: {card[:90]}")
                    return f

                look("home", "/")
                look("jobs", "/jobs")
                look("detail", "/jobs/5")
                look("empty", "/jobs?keyword=zzzzzz")
                look("error", "/jobs", setup=lambda pg: pg.route("**/api/v1/jobs**", lambda r: r.fulfill(status=500, content_type="application/json", body="{}")))
                look("home-error", "/", setup=lambda pg: pg.route("**/api/v1/jobs**", lambda r: r.fulfill(status=500, content_type="application/json", body="{}")))
                if touch and w < 500:
                    look("filters", "/jobs", act=lambda pg: pg.locator("button:has-text('Lọc'):visible").first.click())
                # loading: the answer is held back by the stub, so the skeletons are what is on screen
                ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch and w < 500, locale="vi-VN", extra_http_headers={"X-Hold": "1"})
                ctx.add_init_script(CONSENT)
                pg = ctx.new_page()
                pg.goto(base + "/jobs", wait_until="commit")
                pg.wait_for_timeout(900)
                pg.screenshot(path=str(SHOTS / f"{clock}-{width}-loading.png"), full_page=True)
                ctx.close()
        browser.close()
    server.shutdown()
    if problems:
        print(f"frames-seed: {len(problems)} problem(s)")
        for line in problems:
            print("  -", line)
        sys.exit(1)
    print(f"frames-seed: OK - pictures in {SHOTS}")


if __name__ == "__main__":
    main()
