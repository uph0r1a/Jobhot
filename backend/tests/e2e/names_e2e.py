"""NEW-111: oversized or hostile input to sign-up (and every other place a name is saved) is refused with the JSON error envelope, never a 500."""
import json, os, sys, urllib.error, urllib.request

B = os.environ['BASE'] + '/api/v1'
passed, failed, count = 0, [], 0


def call(path, body, token=None, method='POST'):
    headers = {'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})}
    data = body if isinstance(body, bytes) else json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(B + path, data, headers, method=method), timeout=30) as response:
            return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            return error.code, json.loads(raw)
        except ValueError:
            return error.code, {'raw': raw[:100]}


def register(**fields):
    global count
    count += 1
    return call('/auth/register', {'fullName': 'An', 'email': f'name{count}@rules.test', 'password': 'Sign-up#12345', 'role': 'user', 'acceptTerms': True, **fields})  # pragma: allowlist secret


def refused(label, answer, code=None):
    global passed
    status, body = answer
    ok = status == 400 and bool(body.get('code')) and bool(body.get('detail') or body.get('title')) and (code is None or body['code'] == code)
    if ok:
        passed += 1
        print('ok  ', label)
    else:
        failed.append(label)
        print('FAIL', label, status, str(body)[:200])


def accepted(label, answer, want=201):
    global passed
    if answer[0] == want:
        passed += 1
        print('ok  ', label)
    else:
        failed.append(label)
        print('FAIL', label, answer[0], str(answer[1])[:200])


BAD = [('a script tag', '<script>alert(1)</script>'), ('control characters', 'An\x00\x07'), ('a line break', 'An\nBình'), ('a right-to-left override', 'An\u202eexe'),
       ('only invisible characters', '\u200b\u200b'), ('only punctuation', '!!!')]

refused('a name of 300 emoji -> 400, not 500', register(fullName='😀' * 300), 'auth.name_too_long')
refused('a name of one million letters', register(fullName='a' * 1_000_000), 'auth.name_too_long')
for label, name in BAD:
    refused(f'sign-up name with {label}', register(fullName=name), 'input.invalid_name')
refused('sign-up company with markup', register(role='employer', company='<img src=x onerror=1>'), 'input.invalid_name')
refused('a company name of 100 000 letters', register(role='employer', company='x' * 100_000), 'auth.field_too_long')
refused('half of a surrogate pair in the name', call('/auth/register', b'{"fullName":"\\ud800","email":"s@rules.test","password":"Sign-up#12345","role":"user","acceptTerms":true}'))
refused('a list where the name should be', register(fullName=['a']))
for name in ["Nguyễn Văn An-Bình Jr.", "O'Brien & Sons (VN), Ltd.", 'An 👨‍👩‍👧', '李雷']:
    accepted(f'an ordinary name is kept: {name}', register(fullName=name))

for label, name in [BAD[0], BAD[3]]:
    refused(f'contact form name with {label}', call('/contact', {'name': name, 'email': 'a@b.vn', 'message': 'Xin chào'}), 'input.invalid_name')


def login(email, password):
    return call('/auth/login', {'email': email, 'password': password})[1]['accessToken']


seeker = login('seeker@jobhot.test', 'Seeker#12345')  # pragma: allowlist secret
refused('profile name with markup', call('/me/profile', {'fullName': '<b>x</b>'}, seeker, 'PUT'), 'input.invalid_name')
employer = login('emp@jobhot.test', 'Employer#123')  # pragma: allowlist secret
refused('company profile name with markup', call('/employer/company', {'company': '<b>ACME</b>', 'address': '1 Lê Lợi', 'bio': 'x'}, employer, 'PUT'), 'input.invalid_name')
admin = login('admin@jobhot.test', 'Admin#12345')  # pragma: allowlist secret
refused('admin renaming a user with markup', call('/admin/users/1', {'fullName': '<b>x</b>'}, admin, 'PATCH'), 'input.invalid_name')

print(f'\n{passed} passed, {len(failed)} failed (names)')
sys.exit(1 if failed else 0)
