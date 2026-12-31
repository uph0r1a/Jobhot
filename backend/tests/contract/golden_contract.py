"""NEW-132: the golden contract suite. The probes of SCAN_RESULT.md §3l (recorded against the PHP build) replayed on /api/v1.

  python3 golden_contract.py                 run against BASE (default: the harness on 127.0.0.1:5099)
  python3 golden_contract.py --table         rewrite docs/golden-contract.md from the cases below
  python3 golden_contract.py --check-table   fail when the committed table differs

The suite registers its own seeker and employer. It needs an administrator (GOLDEN_ADMIN_EMAIL / GOLDEN_ADMIN_PASSWORD).
GOLDEN_DB=1 also runs the cases only a real database can answer (cascades, collation). Run through scripts/golden-contract.sh.
"""
import base64, hashlib, hmac, json, os, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TABLE = ROOT / 'docs' / 'golden-contract.md'
BASE = os.environ.get('BASE', 'http://127.0.0.1:5099')
PASSWORD = 'Golden#12345'
RUN = str(int(time.time() * 1000))


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def forged(alg, key=None):
    """A token nobody issued, naming user 1 as administrator. PHP accepted any such token (SEC-01)."""
    head = b64(json.dumps({'alg': alg, 'typ': 'JWT'}).encode()) + '.' + b64(json.dumps({'sub': '1', 'id': 1, 'role': 'admin', 'exp': 4102444800}).encode())
    return head + '.' + (b64(hmac.new(key, head.encode(), hashlib.sha256).digest()) if key else '')


def register(role, email, password=PASSWORD, name='Golden Test'):
    return {'fullName': name, 'email': email, 'password': password, 'role': role, 'company': 'Golden Co' if role == 'employer' else None, 'acceptTerms': True}


NEW_JOB = {'title': 'Lập trình viên Hợp đồng ' + RUN, 'description': 'Mô tả', 'location': 'Hà Nội', 'workType': 'Full-time', 'level': 'Nhân viên', 'deadline': '2099-01-01', 'quantity': 1}


def case(id, ref, php, method, path, status, code=None, shape=None, who=None, body=None, raw=None, save=None, check=None, note='', db=False):
    """status/code/shape are what .NET must answer; `php` is what §3l recorded ('not recorded' where it has nothing)."""
    return dict(id=id, ref=ref, php=php, method=method, path=path, status=status, code=code, shape=shape, who=who, body=body, raw=raw, save=save, check=check, note=note, db=db)


PAGE = {'items': list, 'page': int, 'pageSize': int, 'total': int}
JOB = {'id': int, 'title': str, 'company': str, 'status': str}
LOGIN = {'accessToken': str, 'user': dict}

CASES = [
    # ---- forged and broken tokens: the one group that must differ from PHP
    case('AUTH-01', 'SEC-01', 'accepted', 'GET', '/admin/users', 401, who='forged-none', note='unsigned admin token'),
    case('AUTH-02', 'SEC-01', 'accepted', 'GET', '/admin/users', 401, who='forged-hs256', note='signed with a key that is not the server\'s'),
    case('AUTH-03', 'SEC-01', 'accepted', 'DELETE', '/admin/users/{seeker_id}', 401, who='forged-none', note='a destructive call with a forged token'),
    case('AUTH-04', '§3l-E', '401', 'GET', '/me', 401),
    case('AUTH-05', '§3l-E', '401', 'GET', '/me', 401, who='a.b.c'),
    case('AUTH-06', '§3l-E', '401', 'GET', '/me', 401, who='notajwt'),
    case('AUTH-07', 'SEC-01', '404 (unknown user id)', 'GET', '/me', 401, who='forged-none', note='PHP looked the id up; .NET rejects the signature first'),
    case('AUTH-08', '§3l-E', 'not recorded', 'GET', '/admin/users', 403, who='seeker'),
    # ---- the five probes of §3l-F
    case('PROBE-01', 'NEW-117', '200 "Đã xóa người dùng."', 'DELETE', '/admin/users/99999', 404, 'user.not_found', who='admin'),
    case('PROBE-02a', 'NEW-118', '200, status unchanged', 'PATCH', '/admin/users/{admin_id}', 403, who='admin', body={'status': 'suspended'}, note='the administrator account is refused, not silently skipped'),
    case('PROBE-02b', 'NEW-118', 'status unchanged', 'GET', '/admin/users?search={seeker_email}', 200, shape=PAGE, who='admin', check=lambda b, c: b['items'][0]['status'] == 'active'),
    case('PROBE-03', 'NEW-119', '409', 'POST', '/admin/categories', 400, 'category.icon_too_long', who='admin', body={'name': 'Z1-' + RUN, 'icon': '😀' * 11 * 4}),
    case('PROBE-04', 'NEW-120', '200 (account created)', 'POST', '/auth/register', 201, shape={'role': str}, body=register('user', 'spaces-' + RUN + '@golden.test', ' ' * 8), note='OPEN: eight spaces are still a valid password'),
    case('PROBE-05', 'NEW-123', '200 (job 1)', 'GET', '/jobs/1.5', 404),
    # ---- body parsing and validation (§3l-E)
    case('BODY-01', '§3l-E', '400', 'POST', '/auth/login', 400, raw=b'{bad'),
    case('BODY-02', '§3l-E', '400', 'POST', '/auth/login', 400, raw=b'"str"'),
    case('BODY-03', '§3l-E', '400', 'POST', '/auth/login', 400, raw=b'null'),
    case('BODY-04', '§3l-E', '400', 'POST', '/auth/login', 400, raw=b'[]'),
    case('VAL-01', '§3l-E', '400', 'POST', '/ratings', 400, body={'rating': 6}),
    case('VAL-02', '§3l-E', '400', 'POST', '/ratings', 400, body={'rating': 'five'}),
    case('VAL-03', '§3l-E', '400', 'POST', '/ratings', 400, body={}),
    case('VAL-04', '§3l-E', '400', 'POST', '/auth/register', 400, 'auth.missing_fields', body=register('user', 'blank-' + RUN + '@golden.test', name='   ')),
    case('VAL-05', '§3l-E', '400', 'POST', '/auth/register', 400, 'auth.invalid_email', body=register('user', 'not-an-email')),
    case('VAL-06', '§3l-E', '400', 'POST', '/auth/register', 400, 'auth.invalid_email', body=register('user', 'zero\u200bwidth-' + RUN + '@golden.test'), note='zero-width space in the address'),
    case('VAL-07', 'NEW-11', '500 for a known address, 200 for an unknown one', 'POST', '/auth/password-reset', 202, body={'email': '{seeker_email}'}, note='known address'),
    case('VAL-08', 'NEW-11', '200', 'POST', '/auth/password-reset', 202, body={'email': 'nobody-' + RUN + '@golden.test'}, note='unknown address: the same answer'),
    # ---- public reads
    case('READ-01', '§3l-E', '400', 'GET', '/jobs/abc', 404),
    case('READ-02', '§3l-E', '400', 'GET', '/jobs/0', 400, 'job.invalid_id'),
    case('READ-03', '§3l-E', '404', 'GET', '/jobs/-1', 400, 'job.invalid_id', note='.NET treats a negative id like 0: invalid, not missing'),
    case('READ-04', '§3l-E', '404', 'GET', '/jobs/99999999999999999999', 404),
    case('READ-05', '§3l-E', '200', 'GET', '/jobs', 200, shape=PAGE),
    case('READ-06', 'NEW-124', 'see §3l-A', 'GET', '/jobs?keyword={keyword_nfc}', 200, shape=PAGE, check=lambda b, c: any(j['id'] == c['job_id'] for j in b['items']), note='composed (NFC) keyword finds the job'),
    case('READ-07', 'NEW-124', 'see §3l-A', 'GET', '/jobs?keyword={keyword_nfd}', 200, shape=PAGE, check=lambda b, c: any(j['id'] == c['job_id'] for j in b['items']), note='decomposed (NFD) keyword finds the same job'),
    # ---- deletes and what they leave behind (§3l-E, NEW-16 / NEW-21): only a database can answer
    case('DEL-01', 'NEW-16', '200', 'DELETE', '/admin/users/{employer_id}', 204, who='admin', db=True),
    case('DEL-02', 'NEW-16', 'jobs stayed active with no employer', 'GET', '/jobs/{job_id}', 404, who=None, db=True, note='a deleted employer\'s job is no longer public'),
]


def request(method, path, body=None, raw=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    data = raw if raw is not None else json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + '/api/v1' + path, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            status, text = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read()
    try:
        return status, json.loads(text) if text else None
    except ValueError:
        return status, text


def must(status_wanted, *args, **kwargs):
    status, body = request(*args, **kwargs)
    if status != status_wanted:
        sys.exit(f'golden set-up failed: {args[0]} {args[1]} answered {status}, not {status_wanted}: {body}')
    return body


def set_up():
    admin = must(200, 'POST', '/auth/login', {'email': os.environ.get('GOLDEN_ADMIN_EMAIL', 'admin@jobhot.test'), 'password': os.environ.get('GOLDEN_ADMIN_PASSWORD', 'Admin#12345')})
    context = {'admin_id': admin['user']['id']}
    tokens = {'admin': admin['accessToken'], 'forged-none': forged('none'), 'forged-hs256': forged('HS256', b'not-the-server-key-not-the-server-key'), 'a.b.c': 'a.b.c', 'notajwt': 'notajwt'}
    for who, role in (('seeker', 'user'), ('employer', 'employer')):
        email = f'{who}-{RUN}@golden.test'
        must(201, 'POST', '/auth/register', register(role, email))
        session = must(200, 'POST', '/auth/login', {'email': email, 'password': PASSWORD})
        tokens[who] = session['accessToken']
        context[f'{who}_id'], context[f'{who}_email'] = session['user']['id'], email
    job = must(201, 'POST', '/employer/jobs', NEW_JOB, token=tokens['employer'])
    status, body = request('POST', f"/admin/jobs/{job['id']}/approve", token=tokens['admin'])
    if status not in (204, 409):  # 409: already active (the in-memory harness publishes at once)
        sys.exit(f'golden set-up failed: approve answered {status}: {body}')
    context['job_id'] = job['id']
    context['keyword_nfc'] = unicodedata.normalize('NFC', NEW_JOB['title'])
    context['keyword_nfd'] = unicodedata.normalize('NFD', NEW_JOB['title'])
    return tokens, context


def fill(value, context):
    if isinstance(value, str):
        for key, found in context.items():
            value = value.replace('{' + key + '}', str(found))
        return value
    return {k: fill(v, context) for k, v in value.items()} if isinstance(value, dict) else value


def problem_with(c, status, body, context):
    if status != c['status']:
        return f"status {status}, expected {c['status']}: {body}"
    if c['code'] and (not isinstance(body, dict) or body.get('code') != c['code']):
        return f"code {body.get('code') if isinstance(body, dict) else body}, expected {c['code']}"
    for key, kind in (c['shape'] or {}).items():
        if not isinstance(body, dict) or not isinstance(body.get(key), kind):
            return f'body.{key} is not {kind.__name__}: {body}'
    if c['check'] and not c['check'](body, context):
        return f'body check failed: {body}'
    return None


def run():
    with_db = os.environ.get('GOLDEN_DB') == '1'
    tokens, context = set_up()
    failed = skipped = 0
    for c in CASES:
        if c['db'] and not with_db:
            skipped += 1
            print('skip', c['id'], '(needs a real database)')
            continue
        query_safe = {k: urllib.parse.quote(str(v), safe='') for k, v in context.items()}
        status, body = request(c['method'], fill(c['path'], query_safe), fill(c['body'], context), c['raw'], tokens.get(c['who']))
        wrong = problem_with(c, status, body, context)
        failed += 1 if wrong else 0
        print(('FAIL ' if wrong else 'ok   ') + c['id'], c['method'], c['path'], wrong or '')
    print(f'\n{len(CASES) - failed - skipped} passed, {failed} failed, {skipped} skipped (golden contract)')
    return 1 if failed else 0


def table():
    def cell(text):
        return str(text).replace('|', '\\|')

    rows = []
    for c in CASES:
        expected = ' '.join(str(x) for x in (c['status'], c['code']) if x)
        if c['shape']:
            expected += ' `{' + ', '.join(c['shape']) + '}`'
        request_text = f"`{c['method']} {c['path']}`" + (f" as {c['who']}" if c['who'] else '') + (f" body `{c['raw'].decode()}`" if c['raw'] else '')
        note = c['note'] + (' (real database only)' if c['db'] else '')
        rows.append(f"| {c['id']} | {c['ref']} | {cell(request_text)} | {cell(c['php'])} | {cell(expected)} | {cell(note.strip())} |")
    return '\n'.join([
        '# Golden contract: PHP → .NET (NEW-132)', '',
        'Generated by `python3 backend/tests/contract/golden_contract.py --table`; edit the cases there, not here.', '',
        'The PHP column is what `SCAN_RESULT.md` §3l recorded when the PHP build still existed; it cannot be run again. Paths are below `/api/v1`.',
        'Error bodies are `application/problem+json` with a stable `code` (PHP answered `{success, message}`). Run it: `bash scripts/golden-contract.sh`.', '',
        'Not carried over: the login timing probe (NEW-01), which is a timing measurement rather than a status or body shape.', '',
        '| Case | Finding | Request | PHP answered | .NET must answer | Note |', '| --- | --- | --- | --- | --- | --- |', *rows, ''])


if __name__ == '__main__':
    if '--table' in sys.argv:
        TABLE.write_text(table(), encoding='utf-8', newline='\n')
    elif '--check-table' in sys.argv:
        if TABLE.read_text(encoding='utf-8').replace('\r\n', '\n') != table():
            sys.exit('docs/golden-contract.md is out of date: run golden_contract.py --table')
        print('ok   docs/golden-contract.md matches the cases')
    else:
        sys.exit(run())
