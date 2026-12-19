"""Scenario checks that need the API started with DIFFERENT settings (backend/tests/run-e2e.sh starts one harness per scenario).

Covers NEW-133 (trusted proxies by address), NEW-135 (trusted by shared secret, the Vercel /api proxy of VER-03) and the Cors flags of NEW-136.

How the client address is observed: every per-IP rate limit is a bucket keyed by the address the API believes the client has. Each instance
allows 3 requests per bucket, so "the 4th request gets 429" means those requests were counted as ONE client, and "none gets 429" means they were
counted as different clients. Three independent probes (sign-in, contact form, rating form) have separate buckets, so one scenario can run
several checks on a fresh bucket each. Needs only python3 and the ports run-e2e.sh passes in the environment."""
import os, sys, urllib.error, urllib.request

fails = []
n = 0
SECRET = os.environ['SECRET']  # what the secret-mode instances were started with


def check(name, cond, info=''):
    global n
    n += 1
    print(('ok   ' if cond else 'FAIL ') + name + ('' if cond else f'   <- {info}'))
    if not cond:
        fails.append(name)


def send(port, method, path, headers=None, body=b'{}'):
    req = urllib.request.Request(f'http://127.0.0.1:{port}{path}', method=method, data=body if method not in ('GET', 'OPTIONS') else None,
                                 headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers


# The three probes. The body is empty on purpose: the request is rejected as invalid AFTER the limiter has counted it, which is all we need.
PROBES = {'signin': '/api/v1/auth/login', 'contact': '/api/v1/contact', 'rating': '/api/v1/ratings'}


def burst(port, probe, xffs, extra=None, count=4):
    """`count` requests to one probe; xffs is a list of X-Forwarded-For values (cycled), or [None]. Returns the status codes."""
    codes = []
    for i in range(count):
        headers = dict(extra or {})
        xff = xffs[i % len(xffs)]
        if xff is not None:
            headers['X-Forwarded-For'] = xff
        codes.append(send(port, 'POST', PROBES[probe], headers)[0])
    return codes


def one_client(codes):  # 3 allowed, then limited
    return 429 not in codes[:3] and codes[3] == 429


def many_clients(codes):
    return 429 not in codes


P = {k[5:].lower(): int(v) for k, v in os.environ.items() if k.startswith('PORT_')}
distinct = lambda base: [f'{base}.{i}' for i in range(1, 5)]  # four different "visitors"

# ---- forwarding off (the default): a visitor-supplied X-Forwarded-For must never choose the address.
check('forwarding off: forged X-Forwarded-For does not split the rate limit (4 "visitors" are one client)', one_client(burst(P['off'], 'signin', distinct('198.51.100'))))

# ---- NEW-135: trusted by shared secret (Vercel proxy).
t = P['secret']
good = {'x-origin-secret': SECRET}
check('secret: with the right secret, X-Forwarded-For is the client address (4 visitors are 4 clients)', many_clients(burst(t, 'signin', distinct('203.0.113'), good)))
check('secret: ...and one visitor is still limited (same X-Forwarded-For, 4th request is 429)', one_client(burst(t, 'contact', ['203.0.113.77'], good)))
codes = burst(t, 'rating', ['203.0.113.80', '203.0.113.81'], good, count=2) + burst(t, 'rating', ['203.0.113.80'], good, count=1)
check('secret: two different visitors keep separate buckets', many_clients(codes), codes)
# Anything that is not exactly the secret must fall back to the peer's own address. Each case gets a fresh instance (a fresh bucket).
e = P['secret_edge']
check('secret: with a WRONG secret the header is ignored (4 "visitors" are one client)', one_client(burst(e, 'signin', distinct('198.51.100'), {'x-origin-secret': 'x' * 40})))
check('secret: with NO secret the header is ignored (4 "visitors" are one client)', one_client(burst(e, 'contact', distinct('198.51.100'))))
check('secret: a prefix of the secret is not accepted', one_client(burst(e, 'rating', distinct('198.51.100'), {'x-origin-secret': SECRET[:-1]})))
e = P['secret_edge2']
check('secret: the secret plus extra characters is not accepted', one_client(burst(e, 'signin', distinct('198.51.100'), {'x-origin-secret': SECRET + 'x'})))
check('secret: a comma-joined (repeated) secret header is not accepted', one_client(burst(e, 'contact', distinct('198.51.100'), {'x-origin-secret': f'{SECRET}, {SECRET}'})))
check('secret: the right secret with the wrong header name is not accepted', one_client(burst(e, 'rating', distinct('198.51.100'), {'x-origin-secrets': SECRET})))

# ---- NEW-135: refuse everything that did not come through the proxy.
r = P['require']
check('require: a request without the secret is refused (403)', send(r, 'POST', PROBES['signin'])[0] == 403)
check('require: a wrong secret is refused (403)', send(r, 'POST', PROBES['signin'], {'x-origin-secret': 'x' * 40})[0] == 403)
check('require: a forged X-Forwarded-For without the secret is refused too', send(r, 'GET', '/api/v1/categories', {'X-Forwarded-For': '203.0.113.9'})[0] == 403)
c, raw, _ = send(r, 'GET', '/api/v1/categories', {'x-origin-secret': SECRET, 'X-Forwarded-For': '203.0.113.9'})
check('require: with the secret the request is served', c == 200, (c, raw[:80]))
check('require: the probes stay open without the secret (/health/live, /health/ready)', send(r, 'GET', '/health/live')[0] == 200 and send(r, 'GET', '/health/ready')[0] in (200, 503))
c, raw, _ = send(r, 'GET', '/api/v1/categories')
check('require: the refusal does not reveal why (no mention of the secret or the header)', c == 403 and b'secret' not in raw.lower() and b'origin' not in raw.lower(), raw)

# ---- NEW-133: trusted by address.
check('networks: a peer OUTSIDE KnownNetworks is not believed (4 "visitors" are one client)', one_client(burst(P['net_untrusted'], 'signin', distinct('198.51.100'))))
check('networks: a peer INSIDE KnownNetworks is believed (4 visitors are 4 clients)', many_clients(burst(P['net_trusted'], 'signin', distinct('203.0.113'))))
check('proxies: KnownProxies lists the peer, so it is believed', many_clients(burst(P['proxy_trusted'], 'signin', distinct('203.0.113'))))
check('proxies: a KnownProxies list that does not include the peer is not believed', one_client(burst(P['proxy_untrusted'], 'signin', distinct('198.51.100'))))
# ForwardLimit counts entries from the right, and ASP.NET steps past a hop only if that hop is trusted too: the limit2 instance trusts loopback
# (the last hop) AND 192.0.2.0/24 (the middle hop, 192.0.2.50 below), so the visitor is the entry before them.
chain = lambda visitor: f'{visitor}, 192.0.2.50'
exhaust = burst(P['limit1'], 'signin', [chain('203.0.113.1')])
other = burst(P['limit1'], 'signin', [chain('203.0.113.2')], count=1)
check('ForwardLimit=1: only the rightmost entry counts (different visitors behind the same last hop share a bucket)', one_client(exhaust) and other == [429], (exhaust, other))
exhaust = burst(P['limit2'], 'signin', [chain('203.0.113.1')])
other = burst(P['limit2'], 'signin', [chain('203.0.113.2')], count=1)
check('ForwardLimit=2: the entry before the last hop is the client (a different visitor has a fresh bucket)', one_client(exhaust) and other != [429], (exhaust, other))

# ---- NEW-136: CORS flags.
def preflight(port, origin):
    return send(port, 'OPTIONS', '/api/v1/categories', {'Origin': origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization'})[2]


h = preflight(P['creds'], 'https://app.jobhot.test')
check('Cors:AllowCredentials=true: the preflight allows credentials for the listed origin, not "*"', h.get('Access-Control-Allow-Credentials') == 'true' and h.get('Access-Control-Allow-Origin') == 'https://app.jobhot.test', dict(h))
check('Cors: with several listed origins the answer varies by Origin (a shared cache must not mix them)', 'origin' in (h.get('Vary') or '').lower(), dict(h))
c, _, _ = send(P['open'], 'POST', PROBES['signin'], {'Origin': 'https://evil.test'})
check('Cors:RejectUnlistedOrigins=false: the origin gate is off (an unlisted origin reaches the endpoint)', c != 403, c)

print(f'\n{n - len(fails)}/{n} passed')
if fails:
    print('FAILED:', *fails, sep='\n  ')
    sys.exit(1)
