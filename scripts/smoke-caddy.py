#!/usr/bin/env python3
"""Run deploy/Caddyfile for real against the built front end and a stub API, and assert the routing (DEP-17).

Needs: the `caddy` binary (PATH, or CADDY_BIN=/path/to/caddy) and a build in dist/ (`npm run build`).
Starts a throw-away upstream on 127.0.0.1 that records every request it receives, starts Caddy on 127.0.0.1:18080 with the
same Caddyfile production uses, checks the answers, and stops both. Nothing is written outside a temp folder. Exit 1 on any failure.
"""
import gzip
import http.client
import json
import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
CADDYFILE = ROOT / "deploy" / "Caddyfile"
CADDY_PORT, UPSTREAM_PORT, ADMIN_PORT = 18080, 18081, 18082
HSTS_HTTP_PORT, HSTS_HTTPS_PORT, HSTS_ADMIN_PORT = 18083, 18084, 18085
CSP_PORT, CSP_ADMIN_PORT = 18086, 18087
CONF_PORT, CONF_ADMIN_PORT = 18093, 18094

import tempfile
MAINT = Path(tempfile.mkdtemp(prefix="jobhot-maint-"))  # the folder Caddy is told to look in for the maintenance flag file `on` (DEP-10)

seen = []  # (method, path-with-query, headers, body bytes actually received)


class Upstream(BaseHTTPRequestHandler):
    def _answer(self):
        length = int(self.headers.get("Content-Length") or 0)
        received = 0
        try:
            while received < length:
                chunk = self.rfile.read(min(length - received, 1 << 20))
                if not chunk:
                    break
                received += len(chunk)
            seen.append((self.command, self.path, dict(self.headers), received))
            body = json.dumps({"upstream": True, "path": self.path}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            if "/own-policy" in self.path:
                self.send_header("Content-Security-Policy", "sandbox")  # an API response that carries its own policy, like a CV download (SEC-28)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            seen.append((self.command, self.path, dict(self.headers), received))  # the proxy cut the request off

    do_GET = do_POST = do_PUT = do_DELETE = _answer

    def log_message(self, *args):
        pass


failures = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  -> {detail}"))
    if not ok:
        failures.append(name)


def request(method, path, headers=None, body=None, port=CADDY_PORT, https=False):
    if https:  # Caddy's own local CA signs the certificate of an IP address: not trusted here, and not what is being tested
        connection = http.client.HTTPSConnection("127.0.0.1", port, timeout=30, context=ssl._create_unverified_context())
    else:
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    try:
        connection.request(method, path, body=body, headers=headers or {})
    except (BrokenPipeError, ConnectionResetError):
        pass  # the server answered (413) and hung up before the whole body was sent; its answer is still readable
    response = connection.getresponse()
    data = response.read()
    result = (response.status, {k.lower(): ", ".join(response.headers.get_all(k)) for k, _ in response.getheaders()}, data)
    connection.close()
    return result


def conf_phase(caddy):
    """DEP-04: optional site snippets (CADDY_CONF_DIR) and the slow-client timeouts.

    The same Caddyfile has to run on stock Caddy (no snippets, so no `rate_limit`) and on the custom image (deploy/caddy/), which only adds
    a file to the imported folder. This proves the plumbing with a harmless snippet; the `rate_limit` text itself needs the custom build.
    """
    with tempfile.TemporaryDirectory() as empty, tempfile.TemporaryDirectory() as with_snippet:
        (Path(with_snippet) / "plumbing.caddy").write_text("header X-Conf-Snippet loaded\n")
        cases = [("an empty snippet folder (stock Caddy)", empty, None), ("a missing snippet folder (stock Caddy)", empty + "/does-not-exist", None), ("a snippet in the folder", with_snippet, "loaded")]
        for name, folder, expected in cases:
            env = dict(os.environ, SITE_ADDRESS=f"http://127.0.0.1:{CONF_PORT}", API_UPSTREAM="127.0.0.1:1", WEB_ROOT=str(DIST), CADDY_ADMIN=f"127.0.0.1:{CONF_ADMIN_PORT}", CADDY_CONF_DIR=folder)
            log = tempfile.TemporaryFile()
            proc = subprocess.Popen([caddy, "run", "--config", str(CADDYFILE), "--adapter", "caddyfile"], env=env, stdout=log, stderr=log)
            try:
                answer = None
                for _ in range(100):
                    try:
                        answer = request("GET", "/", port=CONF_PORT)
                        break
                    except OSError:
                        if proc.poll() is not None:
                            log.seek(0)
                            sys.exit("caddy exited early:\n" + log.read().decode(errors="replace")[-2000:])
                        time.sleep(0.2)
                if answer is None:
                    check(f"{name}: caddy starts and serves", False, "no answer")
                    continue
                status, headers, _ = answer
                check(f"{name}: caddy starts and serves", status == 200, status)
                check(f"{name}: the snippet is {'imported' if expected else 'absent, nothing else changes'}", headers.get("x-conf-snippet") == expected, headers.get("x-conf-snippet"))
                if expected is None and folder == empty:
                    config = json.loads(urllib_get(f"http://127.0.0.1:{CONF_ADMIN_PORT}/config/apps/http/servers"))
                    server = next(iter(config.values()))
                    check("slow clients are cut: 10 s for request headers, 2 min idle", server.get("read_header_timeout") == 10_000_000_000 and server.get("idle_timeout") == 120_000_000_000, {k: server.get(k) for k in ("read_header_timeout", "idle_timeout")})
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()


def urllib_get(url):
    import urllib.request

    return urllib.request.urlopen(url, timeout=10).read().decode()



def hsts_phase(caddy):
    """DEP-11: Strict-Transport-Security is off by default, set from HSTS_VALUE, and never sent over plain http."""
    cases = [
        ("no HSTS over http even when HSTS_VALUE is set", f"http://127.0.0.1:{HSTS_HTTP_PORT}", {"HSTS_VALUE": "max-age=300"}, HSTS_HTTP_PORT, False, None),
        ("no HSTS over https while HSTS_VALUE is unset", f"https://127.0.0.1:{HSTS_HTTPS_PORT}", {}, HSTS_HTTPS_PORT, True, None),
        ("HSTS over https exactly as HSTS_VALUE says", f"https://127.0.0.1:{HSTS_HTTPS_PORT}", {"HSTS_VALUE": "max-age=300; includeSubDomains"}, HSTS_HTTPS_PORT, True, "max-age=300; includeSubDomains"),
    ]
    for name, site, extra, port, https, expected in cases:
        env = dict(os.environ, SITE_ADDRESS=site, API_UPSTREAM="127.0.0.1:1", WEB_ROOT=str(DIST), CADDY_ADMIN=f"127.0.0.1:{HSTS_ADMIN_PORT}")
        env.pop("HSTS_VALUE", None)
        env.update(extra)
        log = tempfile.TemporaryFile()
        proc = subprocess.Popen([caddy, "run", "--config", str(CADDYFILE), "--adapter", "caddyfile"], env=env, stdout=log, stderr=log)
        try:
            answer = None
            for _ in range(150):  # the first https start also creates Caddy's local CA, give it time
                try:
                    answer = request("GET", "/", port=port, https=https)
                    break
                except (OSError, ssl.SSLError):
                    if proc.poll() is not None:
                        log.seek(0)
                        sys.exit("caddy exited early:\n" + log.read().decode(errors="replace")[-2000:])
                    time.sleep(0.2)
            if answer is None:
                check(name, False, "caddy did not answer")
                continue
            status, headers, _ = answer
            got = headers.get("strict-transport-security")
            check(name, status == 200 and got == expected, (status, got))
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()


def csp_phase(caddy):
    """CSP_REPORT_ONLY switches to the report-only header; CSP_CONNECT_SRC widens connect-src (API on another origin)."""
    cases = [
        ("report-only mode sends only the report-only header", {"CSP_REPORT_ONLY": "1"}, lambda h: "content-security-policy-report-only" in h and "content-security-policy" not in h and h["content-security-policy-report-only"].startswith("default-src 'self'")),
        ("CSP_CONNECT_SRC adds the API origin to connect-src", {"CSP_CONNECT_SRC": "https://api.jobhot.example"}, lambda h: "connect-src 'self' https://api.jobhot.example;" in h.get("content-security-policy", "")),
    ]
    for name, extra, ok in cases:
        env = dict(os.environ, SITE_ADDRESS=f"http://127.0.0.1:{CSP_PORT}", API_UPSTREAM="127.0.0.1:1", WEB_ROOT=str(DIST), CADDY_ADMIN=f"127.0.0.1:{CSP_ADMIN_PORT}")
        env.pop("CSP_REPORT_ONLY", None)
        env.pop("CSP_CONNECT_SRC", None)
        env.update(extra)
        log = tempfile.TemporaryFile()
        proc = subprocess.Popen([caddy, "run", "--config", str(CADDYFILE), "--adapter", "caddyfile"], env=env, stdout=log, stderr=log)
        try:
            answer = None
            for _ in range(100):
                try:
                    answer = request("GET", "/", port=CSP_PORT)
                    break
                except OSError:
                    if proc.poll() is not None:
                        log.seek(0)
                        sys.exit("caddy exited early:\n" + log.read().decode(errors="replace")[-2000:])
                    time.sleep(0.2)
            if answer is None:
                check(name, False, "caddy did not answer")
                continue
            check(name, answer[0] == 200 and ok(answer[1]), answer[1])
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()


def main():
    caddy = os.environ.get("CADDY_BIN") or shutil.which("caddy")
    if not caddy:
        sys.exit("caddy binary not found: install Caddy or set CADDY_BIN")
    index = DIST / "app-shell.html"
    if not index.exists():
        sys.exit("dist/app-shell.html is missing: run `npm run build` first")
    assets = sorted((DIST / "assets").glob("*.js"))
    if not assets:
        sys.exit("dist/assets has no .js file: run `npm run build` first")
    shell = index.read_bytes()

    upstream = ThreadingHTTPServer(("127.0.0.1", UPSTREAM_PORT), Upstream)
    threading.Thread(target=upstream.serve_forever, daemon=True).start()

    env = dict(os.environ, SITE_ADDRESS=f"http://127.0.0.1:{CADDY_PORT}", API_UPSTREAM=f"127.0.0.1:{UPSTREAM_PORT}", WEB_ROOT=str(DIST), CADDY_ADMIN=f"127.0.0.1:{ADMIN_PORT}", MAINTENANCE_DIR=str(MAINT), MAINTENANCE_PAGE_DIR=str(ROOT / "deploy"))
    log = tempfile.TemporaryFile()
    proc = subprocess.Popen([caddy, "run", "--config", str(CADDYFILE), "--adapter", "caddyfile"], env=env, stdout=log, stderr=log)
    try:
        for _ in range(100):
            try:
                request("GET", "/")
                break
            except OSError:
                if proc.poll() is not None:
                    log.seek(0)
                    sys.exit("caddy exited early:\n" + log.read().decode(errors="replace")[-2000:])
                time.sleep(0.1)
        else:
            sys.exit("caddy did not start")

        # --- SPA fallback and shell caching
        for path in ("/jobs/12", "/jobs/12?keyword=dao%20tao", "/employer", "/admin", "/forgot-password", "/jobs/12/", "/privacy/"):
            status, headers, body = request("GET", path)
            check(f"GET {path} serves the app shell", status == 200 and body == shell and "text/html" in headers.get("content-type", ""), (status, headers.get("content-type"), len(body)))
            check(f"GET {path} revalidates", headers.get("cache-control") == "public, max-age=0, must-revalidate", headers.get("cache-control"))
        # FEAT-33/35: prerendered files, bots to the API's job page, people (Zalo's in-app browser too) to the app, sitemaps to the API
        for path, file in (("/", "index.html"), ("/jobs", "jobs/index.html"), ("/about/", "about/index.html"), ("/companies", "companies/index.html"), ("/contact", "contact/index.html")):
            status, headers, body = request("GET", path)
            check(f"GET {path} serves its prerendered file", status == 200 and body == (DIST / file).read_bytes(), (status, len(body)))
        for agent, path in (("facebookexternalhit/1.1", "/jobs/12"), ("Mozilla/5.0 (compatible; Googlebot/2.1)", "/viec-lam/ky-su-12"), ("ZaloBot", "/viec-lam/12")):
            seen.clear()
            status, headers, body = request("GET", path, headers={"User-Agent": agent})
            check(f"bot {agent.split('/')[0]} {path} is answered by /seo/jobs/12", "/seo/jobs/12" in str(seen) and body != shell, (status, seen))
        seen.clear()
        status, headers, body = request("GET", "/viec-lam/ky-su-12", headers={"User-Agent": "Mozilla/5.0 Mobile Safari/537.36 Zalo android/12100752"})
        check("Zalo's in-app browser gets the app", body == shell and not seen and "User-Agent" in headers.get("vary", ""), (status, seen, body == shell, headers.get("vary")))
        for path in ("/sitemap.xml", "/sitemap-pages.xml", "/sitemap-jobs.xml"):
            seen.clear()
            request("GET", path)
            check(f"{path} comes from the API", path in str(seen), seen)

        # UI-14: an unknown address is a real 404 that still carries the app (it draws the 404 page); API and asset errors stay plain
        for path in ("/some/deep/client/route", "/jobz", "/jobs/12/extra/segments"):
            status, headers, body = request("GET", path)
            check(f"GET {path} is a 404 with the app shell", status == 404 and body == (DIST / "404.html").read_bytes() and "text/html" in headers.get("content-type", ""), (status, headers.get("content-type"), len(body)))
            check(f"GET {path} revalidates", headers.get("cache-control") == "public, max-age=0, must-revalidate", headers.get("cache-control"))
            # GO-09: handle_errors is its own route and does not inherit the site's headers; the 404 shell runs the app, so it needs the same CSP and hardening headers.
            check(f"GET {path} (404) carries the CSP, nosniff and frame headers", bool(headers.get("content-security-policy")) and headers.get("x-content-type-options") == "nosniff" and headers.get("x-frame-options") == "DENY" and "server" not in headers, {k: v for k, v in headers.items() if k.lower() in ("content-security-policy", "x-content-type-options", "x-frame-options", "server")})
        status, headers, body = request("GET", "/robots.txt")
        check("a real root file (robots.txt) is served as itself, not as the shell", status == 200 and body != shell, (status, len(body)))
        status, headers, _ = request("GET", "/jobs/12")
        check("nosniff and no Server header", headers.get("x-content-type-options") == "nosniff" and "server" not in headers, headers)

        # --- fingerprinted assets
        name = assets[0].name
        status, headers, body = request("GET", f"/assets/{name}")
        check("an asset is served as itself", status == 200 and body == assets[0].read_bytes() and "javascript" in headers.get("content-type", ""), (status, headers.get("content-type")))
        check("an asset is cached for a year, immutable", headers.get("cache-control") == "public, max-age=31536000, immutable", headers.get("cache-control"))
        status, headers, body = request("GET", "/assets/does-not-exist-abc123.js")
        check("a missing asset is a 404, never the HTML shell", status == 404 and body != shell, (status, len(body)))
        status, headers, body = request("GET", f"/assets/{name}", {"Accept-Encoding": "gzip"})
        check("assets are compressed", headers.get("content-encoding") == "gzip" and gzip.decompress(body) == assets[0].read_bytes(), headers.get("content-encoding"))

        # --- API routing
        seen.clear()
        status, headers, body = request("GET", "/api/v1/jobs?keyword=dao%20tao&page=2", {"X-Forwarded-For": "6.6.6.6"})
        entry = seen[-1] if seen else None
        check("/api/* reaches the API with its query string", status == 200 and entry is not None and entry[1] == "/api/v1/jobs?keyword=dao%20tao&page=2", (status, entry and entry[1]))
        check("the proxy sets X-Forwarded-For to the real client, not the one the client claimed", entry is not None and entry[2].get("X-Forwarded-For") == "127.0.0.1", entry and entry[2].get("X-Forwarded-For"))
        check("/api/* answers are not given a front-end cache header", "immutable" not in headers.get("cache-control", ""), headers.get("cache-control"))

        seen.clear()
        for path in ("/server/index.php", "/server/other.php", "/server/", "/health/ready", "/health/live"):
            status, _, _ = request("GET", path)
            check(f"{path} is a 404 and never forwarded", status == 404 and not seen, (status, seen))

        # --- the one public health URL (DEP-10): /healthz is the API's /health/ready; the real /health/* stays hidden
        seen.clear()
        status, headers, _ = request("GET", "/healthz")
        check("/healthz reaches the API as /health/ready", status == 200 and bool(seen) and seen[-1][1] == "/health/ready", (status, seen and seen[-1][1]))
        check("/healthz is never cached", "no-store" in headers.get("cache-control", ""), headers.get("cache-control"))

        # --- maintenance mode (DEP-10): a file called `on` in the folder switches the 503 page on for everything, no restart; removing it switches it off
        seen.clear()
        status, _, _ = request("GET", "/")
        check("maintenance is off while there is no flag file", status == 200, status)
        (MAINT / "on").write_text("")
        for path in ("/", "/jobs/12", "/api/v1/jobs", "/healthz"):
            seen.clear()
            status, headers, body = request("GET", path)
            check(f"maintenance on: {path} answers 503 and is not forwarded", status == 503 and not seen, (status, seen))
        status, headers, body = request("GET", "/")
        check("the 503 page is the maintenance page, in Vietnamese", "bảo trì".encode() in body, body[:80])
        check("it says when to retry and is never cached", headers.get("retry-after") == "900" and "no-store" in headers.get("cache-control", ""), (headers.get("retry-after"), headers.get("cache-control")))
        csp = headers.get("content-security-policy", "")
        check("it carries its own narrow CSP (inline style only, nothing else)", "default-src 'none'" in csp and "style-src 'unsafe-inline'" in csp and "script-src" not in csp, csp)
        (MAINT / "on").unlink()
        status, _, _ = request("GET", "/")
        check("removing the flag file switches it off again, without a restart", status == 200, status)

        # --- body limits for the two file uploads (API-06): the CV 6 MB, the avatar and sign-up 3 MB
        MB = 1024 * 1024
        for label, method, path, allowed in (("the CV upload", "PUT", "/api/v1/me/cv", 6), ("the avatar upload", "PUT", "/api/v1/me/avatar", 3), ("sign-up", "POST", "/api/v1/auth/register", 3)):
            seen.clear()
            size = allowed * MB - 1024
            status, _, _ = request(method, path, {"Content-Type": "multipart/form-data; boundary=x"}, b"x" * size)
            check(f"a body just under {allowed} MB to {label} is allowed through", status == 200 and bool(seen) and seen[-1][3] == size, (status, seen and seen[-1][3]))
            seen.clear()
            size = (allowed + 1) * MB
            status, _, _ = request(method, path, {"Content-Type": "multipart/form-data; boundary=x"}, b"x" * size)
            time.sleep(0.5)
            check(f"a {allowed + 1} MB body to {label} is refused with 413 and the API never receives the whole body", status == 413 and all(entry[3] < size for entry in seen), (status, [entry[3] for entry in seen]))

        # --- request-size limits match the API's own (NEW-15): 1 MB everywhere else
        two_mb = b"x" * (2 * 1024 * 1024)
        for label, method, path in (("an ordinary API route", "POST", "/api/v1/jobs/1/applications"), ("the profile (JSON only since API-06)", "PUT", "/api/v1/me/profile"), ("the sign-in route", "POST", "/api/v1/auth/login")):
            seen.clear()
            status, _, _ = request(method, path, {"Content-Type": "application/json"}, two_mb)
            time.sleep(0.3)
            check(f"a 2 MB body to {label} is refused with 413", status == 413 and all(entry[3] < len(two_mb) for entry in seen), (status, [entry[3] for entry in seen]))
        seen.clear()
        status, _, _ = request("POST", "/api/v1/auth/login", {"Content-Type": "application/json"}, b'{"email":"a@b.c","password":"x"}')
        check("a normal small request is unaffected by the limits", status == 200 and bool(seen), status)

        # --- security headers (SEC-18, DEP-04)
        status, headers, _ = request("GET", "/jobs/12")
        csp = headers.get("content-security-policy", "")
        directives = {part.strip().split(" ")[0]: part.strip() for part in csp.split(";") if part.strip()}
        check("the page carries an enforcing Content-Security-Policy", status == 200 and "script-src 'self'" in directives.values() and "content-security-policy-report-only" not in headers, csp)
        check("the CSP has no unsafe-inline or unsafe-eval", "unsafe-inline" not in csp and "unsafe-eval" not in csp, csp)
        check("the CSP closes plugins, base tags, foreign forms and framing", all(want in directives.values() for want in ("object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'")), csp)
        check("the CSP frames only the contact page's map and in-memory files (CV preview)", directives.get("frame-src") == "frame-src https://www.google.com/maps/ blob:", directives.get("frame-src"))
        check("the CSP keeps connections same-origin by default", directives.get("connect-src", "").split() == ["connect-src", "'self'"], directives.get("connect-src"))
        check("Permissions-Policy, COOP and X-Frame-Options are set", "camera=()" in headers.get("permissions-policy", "") and headers.get("cross-origin-opener-policy") == "same-origin" and headers.get("x-frame-options") == "DENY", headers)
        status, headers, _ = request("GET", "/api/v1/jobs")
        check("API responses get the default CSP too", headers.get("content-security-policy", "").startswith("default-src 'self'"), headers.get("content-security-policy"))
        status, headers, _ = request("GET", "/api/v1/me/own-policy")
        check("an API response's own CSP is kept, not replaced", headers.get("content-security-policy") == "sandbox", headers.get("content-security-policy"))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        upstream.shutdown()

    hsts_phase(caddy)
    csp_phase(caddy)
    conf_phase(caddy)

    print(f"\n{len(failures)} failure(s)" if failures else "\nall checks passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
