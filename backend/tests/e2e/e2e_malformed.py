"""NEW-99 / NEW-43: the forged and malformed requests that broke the PHP build, replayed against the API.

(a) a self-made administrator JWT, (b) wrong-typed JSON, on every route that takes a body, as every role, (c) CORS for an origin nobody configured.
The routes come from /openapi/v1.json, so a new route is covered without editing this file. run-e2e.sh starts an instance with high rate limits for it.
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.request

B = os.environ.get('BASE', 'http://127.0.0.1:5099')
n, fails = 0, []


def check(name, ok, detail=None):
    global n
    n += 1
    if ok:
        print('ok  ', name)
    else:
        fails.append(name)
        print('FAIL', name, '' if detail is None else f'({detail})')


def send(method, path, raw=None, headers=None):
    req = urllib.request.Request(B + path, method=method, data=raw, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers


def code_of(raw):
    try:
        return json.loads(raw).get('code')
    except (ValueError, AttributeError):
        return None


JSON_TYPE = {'Content-Type': 'application/json'}


def login(email, password):
    status, raw, _ = send('POST', '/api/v1/auth/login', json.dumps({'email': email, 'password': password}).encode(), JSON_TYPE)
    assert status == 200, (email, status, raw)
    return json.loads(raw)['accessToken']


tokens = {
    'anonymous': None,
    'seeker': login('seeker@jobhot.test', 'Seeker#12345'),  # pragma: allowlist secret
    'employer': login('emp@jobhot.test', 'Employer#123'),  # pragma: allowlist secret
    'admin': login('admin@jobhot.test', 'Admin#12345'),  # pragma: allowlist secret
}

# ---- (a) a token anyone can make up
b64 = lambda text: base64.urlsafe_b64encode(text.encode()).decode().rstrip('=')
payload = b64('{"id":1,"role":"admin"}')
forged = [f'{b64(json.dumps({"alg": "none"}))}.{payload}.', f'{b64(json.dumps({"alg": "HS256", "typ": "JWT"}))}.{payload}.{b64("not-the-key")}', payload]
for path in ('/api/v1/admin/stats', '/api/v1/admin/users'):
    answers = [send('GET', path, headers={'Authorization': 'Bearer ' + t})[0] for t in forged]
    check(f'NEW-99a: a made-up administrator token is refused on {path}', answers == [401] * len(forged), answers)

# ---- (b) wrong-typed and broken JSON
for path in ('/api/v1/auth/login', '/api/v1/auth/password-reset'):
    status, raw, _ = send('POST', path, b'{"email":[],"password":"x"}', JSON_TYPE)
    check(f'NEW-99b: {{"email":[]}} on {path} is a 400 with a code', status == 400 and code_of(raw), (status, raw[:200]))

document = json.loads(send('GET', '/openapi/v1.json')[1])
schemas = document['components']['schemas']


def properties(schema):
    if '$ref' in schema:
        schema = schemas[schema['$ref'].rsplit('/', 1)[1]]
    found = dict(schema.get('properties', {}))
    for part in schema.get('allOf', []):
        found.update(properties(part))
    return list(found)


def bodies(names):
    yield from (b'{', b'', b'null', b'[]', b'"x"', b'5', b'[' * 100 + b']' * 100, b'\xff\xfe{}', b'{"email":[],"password":{}}')
    for wrong in ([], {}, 5, True, 'x', None):
        yield json.dumps({name: wrong for name in names}).encode()
    for name in names:  # one at a time too: the first bad property must not hide a later one
        for wrong in ([], {}, [None]):
            yield json.dumps({name: wrong}).encode()


routes = sent = 0
broken = []
for path, operations in sorted(document['paths'].items()):
    for method, operation in operations.items():
        if method not in ('post', 'put', 'patch', 'delete') or 'requestBody' not in operation:
            continue
        routes += 1
        url = path
        for part in [p[1:p.index('}')] for p in path.split('/') if p.startswith('{')]:
            url = url.replace('{' + part + '}', '1')
        content = operation['requestBody'].get('content', {})
        schema = (content.get('application/json') or next(iter(content.values()), {})).get('schema', {})
        for raw in bodies(properties(schema)):
            for role, token in tokens.items():
                headers = dict(JSON_TYPE, **({'Authorization': 'Bearer ' + token} if token else {}))
                status, answer, _ = send(method.upper(), url, raw, headers)
                sent += 1
                # A refusal must say why in a body the screen can read; a route that signs out or accepts an optional field may answer 2xx.
                if status >= 500 or (status >= 400 and not code_of(answer)):
                    broken.append((method.upper(), url, role, status, raw[:80], answer[:120]))
check(f'NEW-99b: {sent} malformed requests to {routes} routes: no 5xx, and every refusal has a code', routes > 30 and not broken, (len(broken), broken[:5]))

# ---- (c) an origin nobody configured gets no permission to read the answer
for origin in ('http://localhost:3000', 'https://evil.example'):
    _, _, headers = send('GET', '/api/v1/categories', headers={'Origin': origin})
    check(f'NEW-99c: no Access-Control-Allow-Origin for {origin}', headers.get('Access-Control-Allow-Origin') is None, dict(headers))

print(f'\n{n - len(fails)}/{n} passed')
if fails:
    print('FAILED:', *fails, sep='\n  ')
    sys.exit(1)
