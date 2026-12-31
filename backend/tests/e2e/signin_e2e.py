"""FEAT-18 (Google sign-in, two-step sign-in), FEAT-13 (maintenance) and NEW-128 (break-glass commands) over HTTP against the harness.

BASE: Auth__RequireAdminTwoFactor=true and Google configured against the stand-in token endpoint this script serves on GOOGLE_PORT.
The stand-in checks the client secret and the PKCE verifier, and the authenticator codes are computed here (RFC 6238), independently of the C#.
BASE_OFF: an instance without Google.
"""
import base64, hashlib, hmac, json, os, struct, sys, threading, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

B, OFF, GOOGLE_PORT = os.environ['BASE'], os.environ['BASE_OFF'], int(os.environ['GOOGLE_PORT'])
SITE, CLIENT, SECRET = 'https://jobhot.test', 'client-123.apps.example', 'google-test-secret'  # pragma: allowlist secret
passed, failed = 0, []


def check(name, ok, detail=''):
    global passed
    if ok:
        passed += 1
        print('ok  ', name)
    else:
        failed.append(name)
        print('FAIL', name, str(detail)[:300])


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


opener = urllib.request.build_opener(NoRedirect)


def call(path, method='GET', body=None, token=None, cookies=None, base=None, web=False):
    headers = {'Content-Type': 'application/json'} if body is not None else {}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if web or cookies is not None:
        headers['X-JobHot-Client'] = 'web'
    if cookies:
        headers['Cookie'] = '; '.join(f'{k}={v}' for k, v in cookies.items())
    req = urllib.request.Request((base or B) + path, data=None if body is None else json.dumps(body).encode(), method=method, headers=headers)
    try:
        response = opener.open(req, timeout=30)
    except urllib.error.HTTPError as e:
        response = e
    with response:
        raw, head = response.read(), response.headers
        if cookies is not None:
            for line in head.get_all('Set-Cookie') or []:
                name, _, value = line.split(';')[0].partition('=')
                cookies.pop(name, None) if not value else cookies.__setitem__(name, value)
        try:
            data = json.loads(raw) if raw else None
        except ValueError:
            data = raw
        return response.status, data, head


def code_of(body):
    return body.get('code') if isinstance(body, dict) else body


def totp(secret, shift=0):
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    mac = hmac.new(key, struct.pack('>Q', int(time.time()) // 30 + shift), hashlib.sha1).digest()
    offset = mac[-1] & 15
    return '%06d' % ((struct.unpack('>I', mac[offset:offset + 4])[0] & 0x7fffffff) % 1_000_000)


def login(email, password, code=None, base=None):
    status, body, _ = call('/api/v1/auth/login', 'POST', {'email': email, 'password': password, **({'code': code} if code else {})}, base=base)
    return status, (body.get('accessToken') if status == 200 else code_of(body))


def cli(*args):
    return call('/__test/cli', 'POST', list(args))[1]


# ---- the stand-in for Google's token endpoint ----
grants = {}


class Google(BaseHTTPRequestHandler):
    def reply(self, value):
        data = json.dumps(value).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(data))); self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # NEW-231: the profile call of Facebook and Zalo
        self.reply({'id': self.path.split('/')[1] + '-1', 'name': 'Stand In'})

    def do_POST(self):
        form = dict(urllib.parse.parse_qsl(self.rfile.read(int(self.headers['Content-Length'])).decode()))
        if self.path in ('/facebook/token', '/zalo/token'):
            return self.reply({'access_token': 'stand-in'})
        grant = grants.pop(form.get('code'), None)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(form.get('code_verifier', '').encode()).digest()).rstrip(b'=').decode()
        ok = grant and form.get('client_secret') == SECRET and form.get('client_id') == CLIENT and challenge == grant['challenge'] \
            and form.get('redirect_uri') == SITE + '/api/v1/auth/external/google/callback' and form.get('grant_type') == 'authorization_code'
        if not ok:
            self.send_response(400); self.end_headers(); return
        part = lambda v: base64.urlsafe_b64encode(json.dumps(v).encode()).rstrip(b'=').decode()
        data = json.dumps({'id_token': f"{part({'alg': 'RS256'})}.{part(grant['claims'])}.sig"}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(data))); self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', GOOGLE_PORT), Google)
threading.Thread(target=server.serve_forever, daemon=True).start()


def google(sub, email, cookies=None, verified=True, state=None, **claim_overrides):
    """A whole browser round trip. Returns (location after the callback, cookie jar)."""
    cookies = {} if cookies is None else cookies
    status, _, head = call('/api/v1/auth/external/google', cookies=cookies)
    assert status == 302, status
    query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(head['Location']).query))
    google.last = query
    code = f'code-{sub}-{len(grants)}-{time.time()}'
    grants[code] = {'challenge': query['code_challenge'], 'claims': {'iss': 'https://accounts.google.com', 'aud': CLIENT, 'sub': sub, 'email': email,
                    'email_verified': verified, 'name': 'Người Dùng Google', 'nonce': query['nonce'], 'exp': int(time.time()) + 600, **claim_overrides}}
    status, _, head = call('/api/v1/auth/external/google/callback?' + urllib.parse.urlencode({'code': code, 'state': state or query['state']}), cookies=cookies)
    return head['Location'], cookies


def me(cookies):
    status, body, _ = call('/api/v1/me', cookies=cookies)
    return body if status == 200 else None


# ---- Google sign-in ----
status, _, head = call('/api/v1/auth/external/google', cookies={})
query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(head['Location']).query))
check('start redirects to Google with the code flow', status == 302 and query['response_type'] == 'code' and query['client_id'] == CLIENT and query['scope'] == 'openid email profile', head['Location'])
check('start carries state, nonce and an S256 challenge', len(query['state']) >= 32 and len(query['nonce']) >= 32 and query['code_challenge_method'] == 'S256')
check('the redirect address is on the public site', query['redirect_uri'] == SITE + '/api/v1/auth/external/google/callback', query['redirect_uri'])
check('the attempt cookie is HttpOnly and Lax', all(p in head['Set-Cookie'].lower() for p in ('httponly', 'samesite=lax')), head['Set-Cookie'])

where, jar = google('g-new', 'fresh@gmail.test')
new = me(jar)
check('a new person gets a job-seeker account and a session cookie', where == SITE + '/login?external=ok' and new and new['role'] == 'user' and new['email'] == 'fresh@gmail.test', (where, new))
where, jar2 = google('g-new', 'changed-address@gmail.test')
check('the same Google identity comes back to the same account', me(jar2)['id'] == new['id'], me(jar2))

where, jar = google('g-x', 'fresh2@gmail.test', state='x' * 43)
check('a forged state is refused', where.endswith('external_error=expired') and me(jar) is None, where)
_, _, head = call('/api/v1/auth/external/google/callback?code=abc&state=abc')
check('a callback without the cookie is refused (login CSRF)', head['Location'].endswith('external_error=expired'), head['Location'])
for label, kwargs in [('wrong audience', {'aud': 'someone-else'}), ('wrong issuer', {'iss': 'https://evil.test'}), ('wrong nonce', {'nonce': 'nope'}), ('expired token', {'exp': 100})]:
    where, jar = google('g-bad', 'bad@gmail.test', **kwargs)
    check(f'{label} -> failed, no session', where.endswith('external_error=failed') and me(jar) is None, where)
where, jar = google('g-unverified', 'seeker@jobhot.test', verified=False)
check('an unverified e-mail never links', where.endswith('external_error=external.email_unverified') and me(jar) is None, where)

old = login('seeker2@jobhot.test', 'Seeker#12345')[1]
time.sleep(1.1)
where, jar = google('g-seeker2', 'seeker2@jobhot.test')
check('a verified e-mail links the existing account', where.endswith('external=linked') and me(jar)['email'] == 'seeker2@jobhot.test', where)
check('... its old password stops working (nobody proved they owned it)', login('seeker2@jobhot.test', 'Seeker#12345')[0] == 401)
check('... and its old sessions end', call('/api/v1/me', token=old)[0] == 401)
where, jar = google('g-seeker2', 'seeker2@jobhot.test')
check('the next Google sign-in is an ordinary one', where.endswith('external=ok'), where)

where, jar = google('g-admin', 'admin@jobhot.test')
check('an administrator is never signed in by Google', where.endswith('external_error=external.use_password') and me(jar) is None, where)
check('... and the admin password still works', login('admin@jobhot.test', 'Admin#12345')[0] == 200)
# NEW-231: Facebook and Zalo against the same stand-in server
for name in ('facebook', 'zalo'):
    jar = {}
    _, _, head = call(f'/api/v1/auth/external/{name}', cookies=jar)
    state = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(head['Location']).query))['state']
    _, _, head = call(f'/api/v1/auth/external/{name}/callback?' + urllib.parse.urlencode({'code': name, 'state': state}), cookies=jar)
    check(f'{name}: a new person is asked for an e-mail and has no session', head['Location'].endswith('external=email') and me(jar) is None, head['Location'])
    address = f'new-{name}@mail.test'
    status = call('/api/v1/auth/external-signup', 'POST', {'email': address}, cookies=jar, web=True)[0]
    link = [c['code'] for c in call('/__test/codes')[1] if c['to'] == address][-1]
    token = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(link).query))['token']
    check(f'{name}: the link alone, in another browser, does nothing', status == 204 and call('/api/v1/auth/external-signup/confirm', 'POST', {'token': token}, cookies={}, web=True)[0] == 401)
    status = call('/api/v1/auth/external-signup/confirm', 'POST', {'token': token}, cookies=jar, web=True)[0]
    check(f'{name}: opened in the same browser it creates the account', status == 204 and me(jar)['email'] == address, status)

check('an unknown provider -> 404', call('/api/v1/auth/external/github')[0] == 404)
check('without Google settings -> 404', call('/api/v1/auth/external/google', base=OFF)[0] == 404)

# ---- two-step sign-in ----
SEC = '/api/v1/me/account/2fa'
admin = login('admin@jobhot.test', 'Admin#12345')[1]
admin_other = login('admin@jobhot.test', 'Admin#12345')[1]
status, body, _ = call('/api/v1/admin/stats', token=admin)
check('an admin without two-step sign-in cannot administer', status == 403 and code_of(body) == 'auth.two_factor_setup_required', (status, body))
check('the status says it is required', call(SEC, token=admin)[1] == {'enabled': False, 'required': True, 'recoveryCodesLeft': 0}, call(SEC, token=admin)[1])
check('setup needs the password', call(SEC + '/setup', 'POST', {'password': 'wrong'}, admin)[0] == 400)  # pragma: allowlist secret
status, setup, _ = call(SEC + '/setup', 'POST', {'password': 'Admin#12345'}, admin)
secret = setup['secret']
check('setup returns a secret and an otpauth address', status == 200 and len(secret) == 32 and setup['uri'].startswith('otpauth://totp/JobHot:admin%40jobhot.test?secret=' + secret), setup)
check('not on before a code proves it', login('admin@jobhot.test', 'Admin#12345')[0] == 200)
good = {totp(secret, d) for d in (-1, 0, 1)}
wrong = next(c for c in ('000000', '111111', '222222', '333333') if c not in good)
check('a wrong code does not enable it', call(SEC + '/enable', 'POST', {'code': wrong}, admin)[0] == 400)
status, enabled, _ = call(SEC + '/enable', 'POST', {'code': totp(secret)}, admin)
codes = enabled['recoveryCodes']
check('enabling gives ten recovery codes', status == 200 and len(set(codes)) == 10, enabled)
check('the admin page now works', call('/api/v1/admin/stats', token=admin)[0] == 200)
check('sessions opened without a second step end', call('/api/v1/me', token=admin_other)[0] == 401)
check('a new secret cannot replace an enabled one', call(SEC + '/setup', 'POST', {'password': 'Admin#12345'}, admin)[0] == 409)  # pragma: allowlist secret
check('password alone -> code required', login('admin@jobhot.test', 'Admin#12345') == (401, 'auth.two_factor_required'))
check('a wrong password says nothing about two-step sign-in', login('admin@jobhot.test', 'nope', totp(secret, 1)) == (401, 'auth.invalid_credentials'))
next_code = totp(secret, 1)
check('password and code -> signed in', login('admin@jobhot.test', 'Admin#12345', next_code)[0] == 200)
check('the same code cannot be used twice', login('admin@jobhot.test', 'Admin#12345', next_code) == (401, 'auth.two_factor_invalid'))
check('a recovery code works', login('admin@jobhot.test', 'Admin#12345', codes[0])[0] == 200)
check('... once', login('admin@jobhot.test', 'Admin#12345', codes[0]) == (401, 'auth.two_factor_invalid'))
check('an administrator cannot turn it off', call(SEC + '/disable', 'POST', {'password': 'Admin#12345', 'code': codes[1]}, admin)[0] == 403)
for _ in range(5):
    login('admin@jobhot.test', 'Admin#12345', 'zzzzz-zzzzz')
check('five wrong codes lock the second step, right codes included', login('admin@jobhot.test', 'Admin#12345', codes[2]) == (403, 'auth.two_factor_locked'), login('admin@jobhot.test', 'Admin#12345', codes[2]))

seeker = login('seeker@jobhot.test', 'Seeker#12345')[1]
status, s_setup, _ = call(SEC + '/setup', 'POST', {'password': 'Seeker#12345'}, seeker)
s_codes = call(SEC + '/enable', 'POST', {'code': totp(s_setup['secret'])}, seeker)[1]['recoveryCodes']
where, jar = google('g-seeker', 'seeker@jobhot.test')
check('an account with two-step sign-in is not linked by e-mail alone', where.endswith('external_error=external.use_password') and me(jar) is None, where)
check('a job seeker may turn it off', call(SEC + '/disable', 'POST', {'password': 'Seeker#12345', 'code': s_codes[0]}, seeker)[0] == 204)
check('... and then signs in with the password alone', login('seeker@jobhot.test', 'Seeker#12345')[0] == 200)

# a linked account that turns it on afterwards is asked for the code after Google too
where, jar = google('g-new', 'fresh@gmail.test')
call('/api/v1/auth/password-reset', 'POST', {'email': 'fresh@gmail.test'})
otp = call('/__test/codes')[1][-1]['code']
token = call('/api/v1/auth/password-reset/verify', 'POST', {'email': 'fresh@gmail.test', 'otp': otp})[1]
token = next(iter(token.values()))
time.sleep(1.1)
call('/api/v1/auth/password-reset/confirm', 'POST', {'email': 'fresh@gmail.test', 'password': 'Fresh#12345', 'verificationToken': token})  # pragma: allowlist secret
time.sleep(1.1)
fresh = login('fresh@gmail.test', 'Fresh#12345')[1]
f_setup = call(SEC + '/setup', 'POST', {'password': 'Fresh#12345'}, fresh)[1]
f_codes = call(SEC + '/enable', 'POST', {'code': totp(f_setup['secret'])}, fresh)[1]['recoveryCodes']
where, jar = google('g-new', 'fresh@gmail.test')
check('Google then asks for the second step, with no session yet', where.endswith('external=2fa') and me(jar) is None, where)
status, body, _ = call('/api/v1/auth/external-2fa', 'POST', {'code': 'zzzzz-zzzzz'}, cookies=jar)
check('a wrong second step stays out', status == 401 and me(jar) is None, body)
status, body, _ = call('/api/v1/auth/external-2fa', 'POST', {'code': f_codes[0]}, cookies=jar)
check('the right code finishes the sign-in', status == 200 and me(jar)['email'] == 'fresh@gmail.test', body)
check('the second step alone is nothing', call('/api/v1/auth/external-2fa', 'POST', {'code': f_codes[1]}, cookies={})[0] == 401)

# ---- break-glass commands (NEW-128) ----
check('usage error -> exit 2', cli('admin', 'destroy', 'admin@jobhot.test')['code'] == 2 and cli('admin', 'suspend')['code'] == 2)
check('unknown address -> exit 1', cli('admin', 'reset-password', 'nobody@jobhot.test')['code'] == 1)
check('only administrators -> exit 1', cli('admin', 'suspend', 'seeker@jobhot.test')['code'] == 1 and login('seeker@jobhot.test', 'Seeker#12345')[0] == 200)
time.sleep(1.1)
result = cli('admin', 'suspend', 'admin@jobhot.test')
check('the only active administrator cannot be suspended', result['code'] == 1 and login('admin@jobhot.test', 'Admin#12345')[0] != 403, result)
created = cli('admin', 'create', '--email', 'second@jobhot.test', '--name', 'Second')
check('create -> exit 0', created['code'] == 0, created)
result = cli('admin', 'suspend', 'admin@jobhot.test')
check('suspend -> exit 0 once another administrator exists', result['code'] == 0, result)
check('... the session is dead and sign-in is refused', call('/api/v1/admin/stats', token=admin)[0] in (401, 403) and login('admin@jobhot.test', 'Admin#12345')[0] == 403)
result = cli('admin', 'reset-password', '--email', 'admin@jobhot.test')
password = result['output'].split('stored nowhere else): ')[-1].split()[0]
check('reset-password -> a generated password', result['code'] == 0 and len(password) == 24, result)
check('... the old one fails', login('admin@jobhot.test', 'Admin#12345')[0] == 401)
time.sleep(1.1)
status, fresh_admin = login('admin@jobhot.test', password)
check('... the new one works: active again, no second step', status == 200, fresh_admin)
actions = [(a['action'], a['targetLabel']) for a in call('/__test/audit')[1]]
for action, label in [('admin.suspend', 'admin@jobhot.test'), ('admin.reset_password', 'admin@jobhot.test'), ('admin.create', 'second@jobhot.test')]:
    check(f'audit log has {action}', (action, label) in actions, actions)
check('no password reaches the audit log', password not in json.dumps(call('/__test/audit')[1]))

# ---- maintenance (FEAT-13) ----
today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
past = call(f'/__test/job?title=Expired&level=Junior&deadline={today - timedelta(days=1)}', 'POST')[1]
last_day = call(f'/__test/job?title=LastDay&level=Junior&deadline={today}', 'POST')[1]
result = cli('maintenance', 'run')
check('maintenance run -> exit 0, one posting closed', result['code'] == 0 and '1 expired posting(s) closed' in result['output'], result)
check('the expired posting is no longer public', call(f'/api/v1/jobs/{past}')[0] == 404)
check('a posting on its deadline day stays open', call(f'/api/v1/jobs/{last_day}')[0] == 200)
check('running again closes nothing', '0 expired posting(s) closed' in cli('maintenance', 'run')['output'])
check('wrong usage -> exit 2', cli('maintenance')['code'] == 2)

server.shutdown()
print(f'\n{passed} passed, {len(failed)} failed (sign-in, maintenance, break-glass)')
sys.exit(1 if failed else 0)
