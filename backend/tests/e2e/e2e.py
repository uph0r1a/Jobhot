"""End-to-end checks against the in-memory harness (backend/tests/run-e2e.sh): the real HTTP layer and Application services,
fake repositories. Covers routing, authorisation, validation, status codes and the password-reset flow.
It does NOT cover the EF repositories or the SQL patches (they need MariaDB)."""
import datetime
import json, os, sys, time, urllib.error, urllib.request

B = os.environ.get('BASE', 'http://127.0.0.1:5099')
fails = []
n = 0


seen = []  # API-07: every answer, compared with the OpenAPI document at the end


def call(method, path, body=None, token=None):
    headers = {'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})}
    req = urllib.request.Request(B + path, method=method, data=(json.dumps(body).encode() if body is not None else None), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            raw, code = r.read(), r.status
    except urllib.error.HTTPError as e:
        raw, code = e.read(), e.code
    try:
        parsed = json.loads(raw) if raw else None
    except Exception:
        parsed = raw
    seen.append((method, path.split('?')[0], code, parsed))
    return code, parsed


def multipart(method, path, fields=None, files=None, token=None, extra=None, raw=None):
    """multipart/form-data: fields {name: text}, files {name: (file name, bytes)}. `raw` replaces the encoded body (to send a broken one)."""
    boundary = 'jobhot-e2e-boundary'
    out = b''
    for k, v in (fields or {}).items():
        out += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    for k, (file_name, content) in (files or {}).items():
        out += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{file_name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + content + b'\r\n'
    out += f'--{boundary}--\r\n'.encode()
    headers = {'Content-Type': f'multipart/form-data; boundary={boundary}', **({'Authorization': 'Bearer ' + token} if token else {}), **(extra or {})}
    req = urllib.request.Request(B + path, method=method, data=out if raw is None else raw, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body, code = r.read(), r.status
    except urllib.error.HTTPError as e:
        body, code = e.read(), e.code
    except (urllib.error.URLError, ConnectionError) as e:  # the server may close while an oversized body is still being sent
        body, code = str(e).encode(), 0
    try:
        parsed = json.loads(body) if body else None
    except Exception:
        parsed = body
    seen.append((method, path.split('?')[0], code, parsed))
    return code, parsed


def check(name, cond, info=''):
    global n
    n += 1
    if not cond:
        fails.append(f'{name} {info}')
        print('FAIL', name, info)
    else:
        print('ok  ', name)


def code_of(b):
    return b.get('code') if isinstance(b, dict) else None


def login(email, pw):
    c, b = call('POST', '/api/v1/auth/login', {'email': email, 'password': pw})
    return b['accessToken'] if c == 200 else None


admin = login('admin@jobhot.test', 'Admin#12345')
emp = login('emp@jobhot.test', 'Employer#123')
seeker = login('seeker@jobhot.test', 'Seeker#12345')
check('logins', admin and emp and seeker, (admin, emp, seeker))

# ---- FEAT-03: status history, unread marker, withdraw
emp3, seek3 = emp, seeker
mine = lambda: call('GET', '/api/v1/me/applications', token=seek3)[1]['items'][0]
call('PATCH', '/api/v1/employer/applications/1', {'status': 'reviewing'}, emp3)
row = mine()
check('FEAT-03: a status change is in the history and unread', row['status'] == 'reviewing' and [h['status'] for h in row['history']] == ['reviewing'] and row['unread'], row)
check('FEAT-03: seen clears the marker', call('POST', '/api/v1/me/applications/seen', {'ids': [1]}, seek3)[0] == 204 and not mine()['unread'])
check('FEAT-03: an employer cannot withdraw', call('DELETE', '/api/v1/me/applications/1', token=emp3)[0] == 403)
check("FEAT-03: somebody else's application is 404", call('DELETE', '/api/v1/me/applications/999', token=seek3)[0] == 404)
call('PATCH', '/api/v1/employer/applications/1', {'status': 'rejected'}, emp3)
decided = call('DELETE', '/api/v1/me/applications/1', token=seek3)
check('FEAT-03: a decided application cannot be withdrawn', decided[0] == 409 and decided[1]['code'] == 'application.decided', decided)
call('PATCH', '/api/v1/employer/applications/1', {'status': 'interview'}, emp3)
check('FEAT-03: withdraw, twice', [call('DELETE', '/api/v1/me/applications/1', token=seek3)[0] for _ in range(2)] == [204, 204] and mine()['status'] == 'withdrawn')
after = call('PATCH', '/api/v1/employer/applications/1', {'status': 'hired'}, emp3)
check('FEAT-03: a withdrawn application stays withdrawn', after[0] == 409 and after[1]['code'] == 'application.withdrawn' and mine()['status'] == 'withdrawn', after)


# FEAT-16: status changes and approvals reach the right person
NOTES = '/api/v1/me/notifications'
check('FEAT-16: a guest has no notifications', call('GET', NOTES)[0] == 401)
status_notes = lambda: [x for x in call('GET', NOTES, token=seek3)[1]['items'] if x['kind'] == 'application.status']
check('FEAT-16: status changes reach the applicant', [x['refId'] for x in status_notes()][:1] == [1], status_notes())
call('POST', '/api/v1/me/applications/seen', {'ids': [1]}, seek3)
check('FEAT-16: seeing the applications reads those notices', all(x['read'] for x in status_notes()), status_notes())
root = login('admin@jobhot.test', 'Admin#12345')
call('PATCH', '/api/v1/admin/jobs/1', {'status': 'pending'}, root)
c, _ = call('POST', '/api/v1/admin/jobs/1/approve', token=root)
c2, b = call('GET', NOTES, token=emp3)
top = b['items'][0] if c2 == 200 and b['items'] else {}
check('FEAT-16: an approval reaches the employer', c == 204 and top.get('kind') == 'job.approved' and top.get('refId') == 1, (c, c2, b))

# ---- API-07: call the routes no later check reads, while the seed is untouched, so the comparison at the end covers their bodies
for path in ('/stats', '/jobs/1'):
    call('GET', '/api/v1' + path)
for path in ('/company', '/summary', '/jobs', '/jobs/1', '/jobs/1/applications', '/applications', '/applications/1/cv'):
    call('GET', '/api/v1/employer' + path, token=emp)
call('PUT', '/api/v1/employer/company', {'company': 'Công ty Thử nghiệm'}, emp)
new_job = {'title': 'Kỹ sư kiểm thử', 'description': 'Mô tả công việc', 'requirements': 'Yêu cầu', 'location': 'Hà Nội', 'workType': 'Full-time', 'level': 'Junior', 'deadline': '2099-01-01', 'quantity': 1}
c, b = call('POST', '/api/v1/employer/jobs', new_job, emp)
if c == 201:
    call('PUT', f"/api/v1/employer/jobs/{b['id']}", new_job, emp)
for path in ('/me/applications', '/me/saved-jobs', '/me/jobs/1/state'):
    call('GET', '/api/v1' + path, token=seeker)
call('GET', '/api/v1/me/saved-jobs', token=seeker)

# NEW-52: reject with a reason, resubmit, and reopen as its own action
jid = 1  # the harness's first posting, put back into the queue for this walk-through
check('NEW-52: a posting to moderate exists', call('PATCH', f'/api/v1/admin/jobs/{jid}', {'status': 'pending'}, admin)[0] == 204)
check('NEW-52: a rejection needs a reason', call('POST', f'/api/v1/admin/jobs/{jid}/reject', {'reason': ' '}, admin)[0] == 400)
check('NEW-52: a pending posting is rejected', call('POST', f'/api/v1/admin/jobs/{jid}/reject', {'reason': 'Thiếu mức lương'}, admin)[0] == 204)
c, b = call('GET', f'/api/v1/employer/jobs/{jid}', token=emp)
check('NEW-52: the employer sees the state', c == 200 and b['status'] == 'rejected', (c, b))
c, b = call('GET', '/api/v1/admin/jobs?status=rejected', token=admin)
check('NEW-52: the reason is kept with the posting', c == 200 and [j['rejectReason'] for j in b['items'] if j['id'] == jid] == ['Thiếu mức lương'], (c, b))
check('NEW-52: a rejected posting cannot be approved', call('POST', f'/api/v1/admin/jobs/{jid}/approve', token=admin)[0] == 409)
check('NEW-52: nor rejected twice', call('POST', f'/api/v1/admin/jobs/{jid}/reject', {'reason': 'x'}, admin)[0] == 409)
check('NEW-52: reopening a rejected posting queues it again', call('POST', f'/api/v1/admin/jobs/{jid}/reopen', token=admin)[0] == 204)
check('NEW-52: a pending posting cannot be reopened', call('POST', f'/api/v1/admin/jobs/{jid}/reopen', token=admin)[0] == 409)
check('NEW-52: reject needs an admin', call('POST', f'/api/v1/admin/jobs/{jid}/reject', {'reason': 'x'}, emp)[0] == 403)
check('NEW-52: the posting is approved again', call('POST', f'/api/v1/admin/jobs/{jid}/approve', token=admin)[0] == 204)

# FEAT-06: sessions, password, export, deletion on a throw-away account
call('POST', '/api/v1/auth/register', {'fullName': 'Tài khoản thử', 'email': 'acct@example.com', 'password': 'Password-123', 'role': 'user', 'acceptTerms': True})  # pragma: allowlist secret
def sign_in(pw):
    status, body = call('POST', '/api/v1/auth/login', {'email': 'acct@example.com', 'password': pw})
    return (body or {}).get('accessToken') if status == 200 else None
one, two = sign_in('Password-123'), sign_in('Password-123')
c, b = call('GET', '/api/v1/me/account/sessions', token=one)
check('FEAT-06: both sessions are listed, one as current', c == 200 and len(b) == 2 and sum(x['current'] for x in b) == 1, (c, b))
call('POST', '/api/v1/auth/logout', token=two)
check('FEAT-06: a signed-out token stops working', call('GET', '/api/v1/me', token=two)[0] == 401)
c, b = call('PUT', '/api/v1/me/account/password', {'currentPassword': 'wrong', 'newPassword': 'Password-456'}, one)
check('FEAT-06: a wrong current password is refused', c == 400, (c, b))
c, b = call('PUT', '/api/v1/me/account/password', {'currentPassword': 'Password-123', 'newPassword': 'Password-456'}, one)
check('FEAT-06: the password changes and a new token comes back', c == 200 and b.get('accessToken'), (c, b))
check('FEAT-06: the old token is over', call('GET', '/api/v1/me', token=one)[0] == 401)
fresh = b.get('accessToken')
check('FEAT-06: the data export answers', call('GET', '/api/v1/me/account/export', token=fresh)[0] == 200)
check('FEAT-06: an e-mail change asks for the password', call('POST', '/api/v1/me/account/email', {'email': 'acct2@example.com', 'password': 'nope'}, fresh)[0] == 400)  # pragma: allowlist secret
check('FEAT-06: a code is sent for a new address', call('POST', '/api/v1/me/account/email', {'email': 'acct2@example.com', 'password': 'Password-456'}, fresh)[0] == 204)  # pragma: allowlist secret
check('FEAT-06: a wrong code changes nothing', call('POST', '/api/v1/me/account/email/confirm', {'code': 'abcdef'}, fresh)[0] == 400)
check('FEAT-06: deleting needs the password', call('POST', '/api/v1/me/account/delete', {'password': 'nope'}, fresh)[0] == 400)  # pragma: allowlist secret
check('FEAT-06: the account is deleted', call('POST', '/api/v1/me/account/delete', {'password': 'Password-456'}, fresh)[0] == 204)  # pragma: allowlist secret
check('FEAT-06: and cannot sign in again', sign_in('Password-456') is None)
call('GET', '/api/v1/messages', token=seeker)
call('GET', '/api/v1/messages/1', token=seeker)
call('GET', '/api/v1/billing', token=emp)


# ---- GET /me/recommended-jobs (BUG-14): seekers only, never a job already applied to, bad input is a 400 not a 500
REC = '/api/v1/me/recommended-jobs'
seeker2 = login('seeker2@jobhot.test', 'Seeker#12345')
c, _ = call('GET', REC)
check('recommended: anonymous is 401', c == 401, c)
c, _ = call('GET', REC, token=emp)
check('recommended: employer is 403', c == 403, c)
c, _ = call('GET', REC, token=admin)
check('recommended: admin is 403', c == 403, c)
c, b = call('GET', REC, token=seeker)
check('recommended: the only active job was applied to, so the list is empty', c == 200 and b == [], (c, b))
c, b = call('GET', REC, token=seeker2)
check('recommended: a seeker who applied to nothing sees the active job (not the pending or closed ones)', c == 200 and [j['id'] for j in b] == [1], (c, b))
c, b = call('GET', REC + '?limit=0', token=seeker2)
check('recommended: limit 0 is clamped to 1, not an error', c == 200 and len(b) == 1, (c, b))
# ---- NEW-09: seeker2 is seeded with a legacy-format hash; logging in rewrites it. The rewrite must not end the session or break the next login.
c, b = call('GET', REC, token=seeker2)
check('hash upgrade: the token from the login that upgraded the hash still works', c == 200, c)
c, b = call('POST', '/api/v1/auth/login', {'email': 'seeker2@jobhot.test', 'password': 'Seeker#12345'})
check('hash upgrade: logging in again with the same password still works', c == 200, (c, b))
c, b = call('GET', REC + '?limit=abc', token=seeker2)
check('recommended: a non-numeric limit is 400', c == 400, (c, b))

# ---- authorisation on every admin route
ADMIN_ROUTES = [('GET', '/stats'), ('GET', '/users'), ('GET', '/jobs'), ('GET', '/categories'), ('GET', '/messages'), ('GET', '/ratings'), ('GET', '/ratings/summary'), ('GET', '/audit-log'),
                ('POST', '/jobs/2/approve'), ('DELETE', '/users/3'), ('PATCH', '/users/3'), ('DELETE', '/jobs/2'), ('POST', '/categories'), ('PUT', '/categories/1'), ('DELETE', '/categories/1')]
for m, p in ADMIN_ROUTES:
    body = {} if m in ('PATCH', 'POST', 'PUT') else None
    c, _ = call(m, '/api/v1/admin' + p, body)
    check(f'anon 401 {m} {p}', c == 401, c)
    c, _ = call(m, '/api/v1/admin' + p, body, token=seeker if m != 'GET' else emp)
    check(f'non-admin 403 {m} {p}', c == 403, c)

# ---- billing (FEAT-20), provider not configured
c, b = call('GET', '/api/v1/billing/featured')
check('billing: the featured list is public', c == 200 and b == [], (c, b))
for m, p in [('GET', '/api/v1/billing'), ('POST', '/api/v1/billing/purchase'), ('POST', '/api/v1/billing/feature')]:
    body = {'plan': 'Pro', 'months': 1, 'job': 1} if m == 'POST' else None
    c, _ = call(m, p, body)
    check(f'billing: anonymous 401 {m} {p}', c == 401, c)
    c, _ = call(m, p, body, token=seeker)
    check(f'billing: seeker 403 {m} {p}', c == 403, c)
c, b = call('POST', '/api/v1/billing/purchase', {'plan': 'Pro', 'months': 1}, emp)
check('billing: nothing can be bought without a provider', c == 409 and code_of(b) == 'billing.not_configured', (c, b))
c, b = call('POST', '/api/v1/billing/webhook', {'type': 'checkout.session.completed'})
check('billing: an unsigned webhook is refused', c == 400 and code_of(b) == 'billing.bad_signature', (c, b))

# ---- stats
c, s = call('GET', '/api/v1/admin/stats', token=admin)
check('stats', c == 200 and (s['totalJobs'], s['activeJobs'], s['pendingJobs'], s['totalUsers'], s['totalEmployers'], s['totalSeekers'], s['totalCategories'], s['totalApplications']) == (3, 1, 1, 3, 1, 2, 3, 1), s)
check('stats categoryStats ordered', s['categoryStats'][0]['name'] == 'Công nghệ thông tin' and s['categoryStats'][0]['jobCount'] == 2, s['categoryStats'])

# ---- users: server-side paging + filters
c, u = call('GET', '/api/v1/admin/users', token=admin)
check('users paged envelope, no admins', c == 200 and u['total'] == 3 and u['page'] == 1 and len(u['items']) == 3 and all(x['role'] != 'admin' for x in u['items']), u)
c, u = call('GET', '/api/v1/admin/users?pageSize=2&page=2', token=admin)
check('users page 2 of size 2', c == 200 and u['total'] == 3 and len(u['items']) == 1 and u['pageSize'] == 2, u)
c, u = call('GET', '/api/v1/admin/users?role=employer', token=admin)
check('users role filter', c == 200 and u['total'] == 1 and u['items'][0]['role'] == 'employer', u)
c, u = call('GET', '/api/v1/admin/users?search=' + urllib.request.quote('ứng viên hai'), token=admin)
check('users search (Vietnamese, case-insensitive)', c == 200 and u['total'] == 1 and u['items'][0]['id'] == 4, u)
c, b = call('GET', '/api/v1/admin/users?role=admin', token=admin)
check('users role=admin filter never lists administrators', c == 200 and all(x['role'] != 'admin' for x in b['items']), (c, b))

# UI-13: sorting and analytics
c, b = call('GET', '/api/v1/admin/jobs?sort=title', token=admin)
titles = [x['title'] for x in b['items']]
check('admin jobs sort=title', c == 200 and titles == sorted(titles), (c, titles))
for path in ('jobs?sort=salary', 'users?sort=-password'):
    c, b = call('GET', '/api/v1/admin/' + path, token=admin)
    check('unknown sort refused: ' + path, c == 400 and code_of(b) == 'admin.invalid_sort', (c, b))
c, b = call('GET', '/api/v1/admin/analytics', token=admin)
check('analytics gives six months', c == 200 and len(b['months']) == 6, (c, b))
c, b = call('GET', '/api/v1/admin/analytics')
check('analytics needs a token', c == 401, (c, b))
for path, key in (('categories?sort=name', 'name'), ('messages?sort=email', 'email'), ('ratings?sort=rating', 'rating'), ('audit-log?sort=action', 'action')):
    c, b = call('GET', '/api/v1/admin/' + path, token=admin)
    got = [x[key] for x in b.get('items', [])]
    check('admin sort ' + path, c == 200 and got == sorted(got), (c, got))
    c, b = call('GET', '/api/v1/admin/' + path.split('?')[0] + '?sort=ip', token=admin)
    check('unknown sort refused: ' + path, c == 400 and code_of(b) == 'admin.invalid_sort', (c, b))
for path in ('categories', 'audit-log'):
    c, b = call('GET', '/api/v1/admin/%s?search=zzz-khong-co' % path, token=admin)
    check('admin search with no match: ' + path, c == 200 and b['total'] == 0, (c, b))

# NEW-148 / NEW-185: company directory and following
c, b = call('GET', '/api/v1/companies')
check('directory lists companies by id', c == 200 and b['total'] >= 1 and all(x['openJobs'] > 0 and x['id'] for x in b['items']), (c, b))
cid = b['items'][0]['id']
c, b = call('GET', '/api/v1/companies/%d' % cid)
check('company page', c == 200 and b['id'] == cid and 'followers' not in b, (c, b))
c, b = call('GET', '/api/v1/companies/%d/jobs' % cid)
check('company jobs are its open ones', c == 200 and b['total'] >= 1, (c, b))
c, b = call('GET', '/api/v1/companies/999999')
check('unknown company 404', c == 404, (c, b))
c, _ = call('PUT', '/api/v1/me/followed-companies/%d' % cid)
check('following needs a token', c == 401, c)
c, _ = call('PUT', '/api/v1/me/followed-companies/%d' % cid, token=emp)
check('an employer cannot follow', c == 403, c)
_, signed = call('POST', '/api/v1/auth/login', {'email': 'seeker2@jobhot.test', 'password': 'Seeker#12345'})
tok = signed.get('accessToken') or signed.get('token')
c, b = call('PUT', '/api/v1/me/followed-companies/999999', token=tok)
check('cannot follow an unknown company', c == 404, (c, b))
for attempt in (1, 2):
    c, b = call('PUT', '/api/v1/me/followed-companies/%d' % cid, token=tok)
    check('follow %d' % attempt, c == 204, (c, b))
c, b = call('GET', '/api/v1/me/followed-companies', token=tok)
check('followed list holds it once', c == 200 and [x['id'] for x in b] == [cid], (c, b))
c, b = call('GET', '/api/v1/me/followed-companies/jobs', token=tok)
check('updates are the followed companies\' open jobs', c == 200 and b['total'] >= 1, (c, b))
c, _ = call('DELETE', '/api/v1/me/followed-companies/%d' % cid, token=tok)
c2, b = call('GET', '/api/v1/me/followed-companies', token=tok)
check('unfollow', c == 204 and b == [], (c, b))

# ---- user writes
c, _ = call('PATCH', '/api/v1/admin/users/4', {'status': 'suspended'}, admin)
check('suspend user', c == 204, c)
c, b = call('POST', '/api/v1/auth/login', {'email': 'seeker2@jobhot.test', 'password': 'Seeker#12345'})
check('suspended cannot log in', c in (401, 403), (c, b))
c, _ = call('PATCH', '/api/v1/admin/users/4', {'status': 'active'}, admin)
check('reactivate', c == 204, c)
c, b = call('PATCH', '/api/v1/admin/users/1', {'status': 'suspended'}, admin)
check('cannot touch admin (403)', c == 403, (c, b))
# NEW-126: only an administrator verifies, and a no-op is never reported as success
verify = {'verified': True, 'company': 'ACME'}
check('NEW-126: an employer cannot verify itself', call('PUT', '/api/v1/admin/users/2/verification', verify, emp)[0] == 403)
check('NEW-126: a renamed company is not verified', call('PUT', '/api/v1/admin/users/2/verification', {**verify, 'company': 'Khác'}, admin)[0] == 409)
check('NEW-126: an administrator verifies', call('PUT', '/api/v1/admin/users/2/verification', verify, admin)[0] == 204)
check('NEW-126: the second time changes nothing', call('PUT', '/api/v1/admin/users/2/verification', verify, admin)[0] == 409)
c, b = call('GET', '/api/v1/employer/company', token=emp)
check('NEW-126: the employer sees the badge', c == 200 and b['verified'] is True, (c, b))
check('NEW-126: a seeker account is not an employer', call('PUT', '/api/v1/admin/users/3/verification', verify, admin)[0] == 404)
c, b = call('PUT', '/api/v1/employer/company', {'company': 'ACME', 'taxCode': '123'}, emp)
check('NEW-126: a malformed tax code is refused', c == 400 and code_of(b) == 'company.invalid_tax_code', (c, b))
# FEAT-27: an out-of-date version changes nothing
c, b = call('PATCH', '/api/v1/admin/jobs/1', {'title': 'Khác', 'version': 'out-of-date'}, admin)
check('FEAT-27: a stale edit is refused', c == 409 and code_of(b) == 'admin.stale', (c, b))

# FEAT-09: the logo routes (the upload itself is covered against the real stack in the integration tests)
check('FEAT-09: a seeker cannot remove a company logo', call('DELETE', '/api/v1/employer/company/logo', token=seeker)[0] == 403)
check('FEAT-09: an employer removes the logo', call('DELETE', '/api/v1/employer/company/logo', token=emp)[0] == 204)
check('FEAT-09: an unknown logo key is not found', call('GET', '/api/v1/logos/' + '0' * 32)[0] == 404)
# FEAT-02: the new applicant routes are employer-only and validate what they take
check('FEAT-02: a seeker cannot bulk change', call('POST', '/api/v1/employer/applications/status', {'ids': [1], 'status': 'rejected'}, seeker)[0] == 403)
c, b = call('POST', '/api/v1/employer/applications/status', {'ids': [], 'status': 'rejected'}, emp)
check('FEAT-02: an empty selection is refused', c == 400 and code_of(b) == 'application.invalid_selection', (c, b))
check('FEAT-02: a note on an unknown application is not found', call('PUT', '/api/v1/employer/applications/999999/note', {'note': 'x'}, emp)[0] == 404)
c, b = call('POST', '/api/v1/employer/applications/1/email', {'subject': '', 'message': 'x'}, emp)
check('FEAT-02: a message needs a subject', c == 400 and code_of(b) == 'application.invalid_message', (c, b))
# FEAT-24: the language of a person's mails
check('FEAT-24: a signed-in person stores a language', call('PUT', '/api/v1/me/account/language', {'language': 'en'}, seeker)[0] == 204)
c, b = call('PUT', '/api/v1/me/account/language', {'language': 'fr'}, seeker)
check('FEAT-24: only vi and en', c == 400 and code_of(b) == 'account.invalid_language', (c, b))
check('FEAT-24: a guest cannot', call('PUT', '/api/v1/me/account/language', {'language': 'en'})[0] == 401)
c, b = call('PATCH', '/api/v1/admin/users/999', {'status': 'active'}, admin)
check('missing user 404', c == 404, (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {'role': 'admin'}, admin)
check('cannot promote to admin', c == 403 and code_of(b) == 'admin.role_not_assignable', (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {'status': 'banana'}, admin)
check('invalid status 400', c == 400, (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {'email': 'emp@jobhot.test'}, admin)
check('duplicate email 409', c == 409, (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {'email': 'not-an-email'}, admin)
check('bad email 400', c == 400, (c, b))
# NEW-114b: the limit is 254 characters, the width of the column (patch 011).
def long_email(n):
    return 'a' * 64 + '@' + '.'.join(['b' * 60, 'c' * 60, 'd' * (n - 64 - 1 - 61 - 61 - 5)]) + '.test'
c, b = call('POST', '/api/v1/auth/password-reset', {'email': long_email(254)})
check('254-character email accepted', len(long_email(254)) == 254 and c == 202, (c, b))
c, b = call('POST', '/api/v1/auth/password-reset', {'email': long_email(255)})
check('255-character email refused with 400', c == 400 and code_of(b) == 'auth.invalid_email', (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {}, admin)
check('empty patch 400', c == 400, (c, b))
c, b = call('PATCH', '/api/v1/admin/users/3', {'fullName': '  Ứng Viên Mới '}, admin)
c2, u = call('GET', '/api/v1/admin/users', token=admin)
check('rename + trim', c == 204 and any(x['fullName'] == 'Ứng Viên Mới' for x in u['items']), (c, [x['fullName'] for x in u['items']]))

# ---- jobs / approve
c, j = call('GET', '/api/v1/admin/jobs', token=admin)
check('admin jobs list (paged, with application counts)', c == 200 and j['total'] == 3 and j['items'][0]['id'] == 3 and next(x for x in j['items'] if x['id'] == 1)['applicationCount'] == 1, j)
c, j = call('GET', '/api/v1/admin/jobs?status=pending', token=admin)
check('jobs status filter', c == 200 and j['total'] == 1 and j['items'][0]['id'] == 2, j)
c, j = call('GET', '/api/v1/admin/jobs?search=marketing', token=admin)
check('jobs search', c == 200 and j['total'] == 1 and j['items'][0]['id'] == 3, j)


def public_ids():
    _, pub = call('GET', '/api/v1/jobs')
    return [x['id'] for x in (pub['items'] if isinstance(pub, dict) else pub)]


check('pending job not public', 2 not in public_ids())
c, _ = call('POST', '/api/v1/admin/jobs/2/approve', token=admin)
check('approve 204', c == 204, c)
check('approved job now public', 2 in public_ids())
c, b = call('POST', '/api/v1/admin/jobs/2/approve', token=admin)
check('approving an active job is 409 (no silent no-op)', c == 409 and code_of(b) == 'job.already_active', (c, b))
c, b = call('POST', '/api/v1/admin/jobs/999/approve', token=admin)
check('approve missing 404', c == 404, (c, b))
c, b = call('POST', '/api/v1/admin/jobs/999999/approve', token=admin)
check('approve unknown id is 404', c == 404, (c, b))
c, _ = call('PATCH', '/api/v1/admin/jobs/3', {'status': 'closed', 'salary': ''}, admin)
check('close + clear salary', c == 204, c)
c, b = call('PATCH', '/api/v1/admin/jobs/3', {'status': 'weird'}, admin)
check('job invalid status 400', c == 400, (c, b))
c, b = call('PATCH', '/api/v1/admin/jobs/3', {'title': '  '}, admin)
check('job empty title 400', c == 400, (c, b))
c, b = call('PATCH', '/api/v1/admin/jobs/3', {'title': 'Marketing Lead', 'status': 'active'}, admin)
check('update job', c == 204, (c, b))
c, b = call('PATCH', '/api/v1/admin/jobs/999', {'title': 'x'}, admin)
check('update missing job 404', c == 404, (c, b))
c, b = call('DELETE', '/api/v1/admin/jobs/3', token=admin)
check('delete job', c == 204, (c, b))
c, b = call('DELETE', '/api/v1/admin/jobs/3', token=admin)
check('delete again 404', c == 404, (c, b))
c, _ = call('DELETE', '/api/v1/admin/jobs/2', token=admin)
check('REST delete job', c == 204, c)

# ---- categories
c, b = call('POST', '/api/v1/admin/categories', {'name': 'Nhân sự', 'icon': 'users'}, admin)
check('add category 201', c == 201 and b['id'] > 0, (c, b))
cid = b['id']
c, b = call('POST', '/api/v1/admin/categories', {'name': 'nhân sự'}, admin)
check('duplicate (case-insensitive) 409', c == 409, (c, b))
c, b = call('POST', '/api/v1/admin/categories', {'name': '  '}, admin)
check('empty name 400', c == 400, (c, b))
c, b = call('POST', '/api/v1/admin/categories', {'name': 'Y tế', 'icon': 'x' * 33}, admin)
check('icon > 32 chars 400', c == 400, (c, b))
c, b = call('POST', '/api/v1/admin/categories', {'name': 'Y tế', 'icon': 'rocket'}, admin)
check('unknown icon key 400 category.icon_unknown', c == 400 and b.get('code') == 'category.icon_unknown', (c, b))
c, b = call('POST', '/api/v1/admin/categories', {'name': 'Y tế', 'icon': '🚀'}, admin)
check('an emoji outside the old list 400', c == 400, (c, b))
c, b = call('POST', '/api/v1/admin/categories', {'name': 'Y tế'}, admin)
c2, page_body = call('GET', '/api/v1/admin/categories', token=admin)
cats = page_body['items']
check('default icon', c == 201 and any(x['name'] == 'Y tế' and x['icon'] == 'folder' for x in cats), cats)
check('categories carry job counts', next(x for x in cats if x['id'] == 1)['jobCount'] == 1, cats)
c, b = call('PUT', f'/api/v1/admin/categories/{cid}', {'name': 'Nhân sự & Tuyển dụng', 'icon': 'briefcase'}, admin)
check('update category', c == 204, (c, b))
c, b = call('PUT', f'/api/v1/admin/categories/{cid}', {'name': 'Nhân sự & Tuyển dụng', 'icon': '👥'}, admin)
c2, page_body = call('GET', '/api/v1/admin/categories', token=admin)
cats = page_body['items']
check('an old emoji is stored as its key (UI-04)', c == 204 and any(x['id'] == cid and x['icon'] == 'users' for x in cats), (c, cats))
# API-01: both category lists are paged ({items, page, pageSize, total}); the size is capped; a page past the end is empty.
c, p1 = call('GET', '/api/v1/admin/categories?page=1&pageSize=2', token=admin)
check('admin categories: paged shape', c == 200 and set(p1) == {'items', 'page', 'pageSize', 'total'} and p1['page'] == 1 and p1['pageSize'] == 2 and len(p1['items']) == 2 and p1['total'] >= 3, (c, p1))
c, p2 = call('GET', '/api/v1/admin/categories?page=2&pageSize=2', token=admin)
check('admin categories: page 2 continues after page 1', c == 200 and p2['items'] and p2['items'][0]['id'] > p1['items'][-1]['id'] and p2['total'] == p1['total'], (c, p2))
c, far = call('GET', '/api/v1/admin/categories?page=999&pageSize=2', token=admin)
check('admin categories: a page past the end is empty with the same total', c == 200 and far['items'] == [] and far['total'] == p1['total'], (c, far))
c, big = call('GET', '/api/v1/admin/categories?pageSize=100000', token=admin)
check('admin categories: pageSize is capped at 100', c == 200 and big['pageSize'] == 100, (c, big))
c, bad = call('GET', '/api/v1/admin/categories?page=-5&pageSize=0', token=admin)
check('admin categories: a bad page or size is clamped, not an error', c == 200 and bad['page'] == 1 and bad['pageSize'] == 1, (c, bad))
c, pub = call('GET', '/api/v1/categories?page=1&pageSize=2')
check('public categories: paged shape, sorted by name', c == 200 and set(pub) == {'items', 'page', 'pageSize', 'total'} and len(pub['items']) == 2 and [x['name'] for x in pub['items']] == sorted(x['name'] for x in pub['items']), (c, pub))
c, pubd = call('GET', '/api/v1/categories')
check('public categories: the default page holds every category (50)', c == 200 and pubd['pageSize'] == 50 and len(pubd['items']) == pubd['total'], (c, pubd))
c, pubf = call('GET', '/api/v1/categories?page=999')
check('public categories: a page past the end is empty', c == 200 and pubf['items'] == [] and pubf['total'] == pubd['total'], (c, pubf))
c, b = call('PUT', f'/api/v1/admin/categories/{cid}', {'name': 'Marketing'}, admin)
check('rename to taken 409', c == 409, (c, b))
c, b = call('PUT', '/api/v1/admin/categories/999', {'name': 'Zzz'}, admin)
check('update missing 404', c == 404, (c, b))
c, b = call('DELETE', '/api/v1/admin/categories/1', token=admin)
check('NEW-21: a category with postings is not deleted without a replacement', c == 409 and b.get('code') == 'category.in_use', (c, b))
c, b = call('DELETE', '/api/v1/admin/categories/1?replacementId=1', token=admin)
check('NEW-21: a category cannot replace itself', c == 400 and b.get('code') == 'category.replacement_invalid', (c, b))
c, b = call('DELETE', '/api/v1/admin/categories/1?replacementId=999', token=admin)
check('NEW-21: an unknown replacement is refused', c == 400 and b.get('code') == 'category.replacement_not_found', (c, b))
c, b = call('DELETE', f'/api/v1/admin/categories/1?replacementId={cid}', token=admin)
check('delete category', c == 204, (c, b))
c, b = call('DELETE', '/api/v1/admin/categories/1', token=admin)
check('delete category twice 404', c == 404, (c, b))
c, j = call('GET', '/api/v1/admin/jobs', token=admin)
check('NEW-21: its postings moved to the replacement', [x['categoryName'] for x in j['items'] if x['id'] == 1] == ['Nhân sự & Tuyển dụng'], j)

# ---- inbox + audit trail
c, _ = call('POST', '/api/v1/contact', {'name': 'Khách', 'email': 'guest@x.test', 'message': 'Xin chào, cần hỗ trợ'})
check('contact form accepted', c == 202, c)
c, _ = call('POST', '/api/v1/ratings', {'rating': 4, 'comment': 'Tốt'})
check('rating accepted', c == 201, c)
c, m = call('GET', '/api/v1/admin/messages', token=admin)
check('admin sees the message, no IP leaked', c == 200 and m['total'] == 1 and m['items'][0]['email'] == 'guest@x.test' and 'ip' not in json.dumps(m).lower(), m)
c, m = call('GET', '/api/v1/admin/messages?search=zzz-nothing', token=admin)
check('message search miss', c == 200 and m['total'] == 0, m)
# NEW-179: contact message triage
M = '/api/v1/admin/messages'
c, m = call('GET', M, token=admin)
row = m['items'][0]
mid = row['id']
check('a new message is unhandled', row['status'] == 'unhandled' and row['resolvedAt'] is None, row)
for label, who, want in (('guest', None, 401), ('seeker', seeker, 403), ('employer', emp, 403)):
    c, _ = call('PUT', f'{M}/{mid}/status', {'status': 'resolved'}, token=who)
    check(f'{label} cannot triage a message', c == want, c)
c, b = call('PUT', f'{M}/{mid}/status', {'status': 'done'}, token=admin)
check('unknown status refused', c == 400 and code_of(b) == 'message.invalid_status', (c, b))
c, b = call('GET', M + '?status=done', token=admin)
check('unknown status filter refused', c == 400 and code_of(b) == 'message.invalid_status', (c, b))
c, b = call('PUT', f'{M}/999999/status', {'status': 'resolved'}, token=admin)
check('unknown message 404', c == 404 and code_of(b) == 'message.not_found', (c, b))
c, _ = call('PUT', f'{M}/{mid}/status', {'status': 'in_progress'}, token=admin)
c2, b = call('GET', M + '?status=in_progress', token=admin)
check('in progress, found by the filter, no resolution time', c == 204 and b['total'] == 1 and b['items'][0]['resolvedAt'] is None, (c, b))
c, b = call('GET', M + '?status=unhandled', token=admin)
check('and gone from unhandled', b['total'] == 0, b)
c, _ = call('PUT', f'{M}/{mid}/status', {'status': 'resolved'}, token=admin)
c2, b = call('GET', M + '?status=resolved', token=admin)
stamp = b['items'][0]['resolvedAt']
check('resolving records when', c == 204 and stamp, (c, b))
time.sleep(1.1)
c, _ = call('PUT', f'{M}/{mid}/status', {'status': 'resolved'}, token=admin)
c2, b = call('GET', M, token=admin)
check('resolving again keeps the first time', c == 204 and b['items'][0]['resolvedAt'] == stamp, (stamp, b))
c, _ = call('PUT', f'{M}/{mid}/status', {'status': 'unhandled'}, token=admin)
c2, b = call('GET', M, token=admin)
check('reopening clears the time', b['items'][0]['status'] == 'unhandled' and b['items'][0]['resolvedAt'] is None, b)
c, a = call('GET', '/api/v1/admin/audit-log?action=message.status&pageSize=100', token=admin)
check('each real change is audited once', c == 200 and [x['details'] for x in reversed(a['items'])] == ['unhandled → in_progress', 'in_progress → resolved', 'resolved → unhandled'], a)
dumped = json.dumps(a, ensure_ascii=False)
check('the audit log holds no message content or sender', all(secret not in dumped for secret in ('guest@x.test', 'Khách', 'cần hỗ trợ')) and all(x['targetId'] == mid for x in a['items']), a)
c, r = call('GET', '/api/v1/admin/ratings/summary', token=admin)
check('rating summary', c == 200 and r['count'] == 1 and r['average'] == 4 and r['distribution'] == [0, 0, 0, 1, 0], r)
c, r = call('GET', '/api/v1/admin/ratings?rating=5', token=admin)
check('ratings star filter', c == 200 and r['total'] == 0, r)
c, a = call('GET', '/api/v1/admin/audit-log?pageSize=100', token=admin)
actions = [x['action'] for x in a['items']] if c == 200 else []
check('audit trail records the writes above, newest first', c == 200 and a['total'] >= 8 and a['items'][0]['id'] > a['items'][-1]['id'] and all(x['adminEmail'] == 'admin@jobhot.test' for x in a['items']), (c, actions))
check('audit trail names the target even for deleted rows', any(x['targetType'] == 'job' and x['targetLabel'] and 'Marketing' in x['targetLabel'] for x in a['items']), a['items'][:3])
n_before = a['total']
call('PATCH', '/api/v1/admin/users/999', {'status': 'active'}, admin)
call('POST', '/api/v1/admin/jobs/999/approve', token=admin)
c, a = call('GET', '/api/v1/admin/audit-log', token=admin)
check('failed writes are not audited', a['total'] == n_before, (n_before, a['total']))
c, b = call('GET', '/api/v1/admin/audit-log?pageSize=1000', token=admin)
check('page size is clamped, not an error', c == 200 and b['pageSize'] <= 100, b)

# ---- delete user (employer): closes their jobs
c, b = call('DELETE', '/api/v1/admin/users/1', token=admin)
check('cannot delete admin 403', c == 403, (c, b))
c, b = call('DELETE', '/api/v1/admin/users/2', token=admin)
check('delete employer', c == 204, (c, b))
c, j = call('GET', '/api/v1/admin/jobs', token=admin)
check('employer jobs closed', all(x['status'] == 'closed' for x in j['items']), j)
c, b = call('DELETE', '/api/v1/admin/users/2', token=admin)
check('delete user twice 404', c == 404, (c, b))
c, _ = call('GET', '/api/v1/admin/stats', token=emp)
check('deleted employer token is dead', c in (401, 403), c)

# ---- password reset (REST)
RESET = '/api/v1/auth/password-reset'
c, _ = call('POST', RESET, {'email': 'nope@nowhere.test'})
check('unknown email still 202 (no enumeration)', c == 202, c)
c, b = call('POST', RESET, {'email': 'bad'})
check('bad email 400', c == 400, (c, b))
c, _ = call('POST', RESET, {'email': 'seeker@jobhot.test'})
check('forgot 202', c == 202, c)
c, _ = call('POST', RESET, {'email': 'seeker@jobhot.test'})
check('cool-down: second request still 202', c == 202, c)


def sent():
    return call('GET', '/__test/codes')[1]


def age(sec):
    call('GET', f'/__test/age?seconds={sec}')


def last_code(email):
    return [x for x in sent() if x['to'] == email][-1]['code']


code = last_code('seeker@jobhot.test')
check('exactly one mail despite two requests (cool-down)', len([x for x in sent() if x['to'] == 'seeker@jobhot.test']) == 1, sent())
check('unknown email: no mail sent', not [x for x in sent() if x['to'] == 'nope@nowhere.test'])
rec = [o for o in call('GET', '/__test/resets')[1] if o['email'] == 'seeker@jobhot.test'][-1]
check('code stored hashed, not in clear', rec['otpHash'] != code and len(rec['otpHash']) == 64, rec)

old_token = login('seeker@jobhot.test', 'Seeker#12345')
c, _ = call('GET', '/api/v1/me', token=old_token)
check('session works before the reset', c == 200, c)

wrong = '000000' if code != '000000' else '111111'
c, b = call('POST', RESET + '/verify', {'email': 'seeker@jobhot.test', 'otp': wrong})
check('wrong code 400', c == 400 and code_of(b) == 'auth.otp_invalid', (c, b))
c, b = call('POST', RESET + '/verify', {'email': 'nope@nowhere.test', 'otp': '123456'})
check('unknown email: same 400 as a wrong code', c == 400 and code_of(b) == 'auth.otp_invalid', (c, b))
c, b = call('POST', RESET + '/verify', {'email': 'seeker@jobhot.test', 'otp': code})
check('right code -> token', c == 200 and len(b['verificationToken']) > 20, (c, b))
proof = b['verificationToken']
rec = [o for o in call('GET', '/__test/resets')[1] if o['email'] == 'seeker@jobhot.test'][-1]
check('token stored hashed too', rec['resetTokenHash'] and rec['resetTokenHash'] != proof, rec)
c, b = call('POST', RESET + '/verify', {'email': 'seeker@jobhot.test', 'otp': code})
check('code is single-use', c == 400, (c, b))

CONFIRM = RESET + '/confirm'
NEW = 'NewPassw0rd!'
c, b = call('POST', CONFIRM, {'email': 'seeker@jobhot.test', 'password': 'short', 'verificationToken': proof})
check('weak password 400', c == 400, (c, b))
c, b = call('POST', CONFIRM, {'email': 'seeker@jobhot.test', 'password': NEW, 'verificationToken': proof + 'x'})
check('forged token 401', c == 401, (c, b))
c, b = call('POST', CONFIRM, {'email': 'emp2@x.test', 'password': NEW, 'verificationToken': proof})
check('token bound to another email: 401', c == 401, (c, b))
c, b = call('POST', CONFIRM, {'email': 'seeker@jobhot.test', 'password': NEW})
check('missing token 400', c == 400, (c, b))
time.sleep(1.2)  # the token's issue time has whole-second precision (SEC-16)
c, b = call('POST', CONFIRM, {'email': 'seeker@jobhot.test', 'password': NEW, 'verificationToken': proof})
check('reset 204', c == 204, (c, b))
c, b = call('POST', CONFIRM, {'email': 'seeker@jobhot.test', 'password': 'AnotherPass1!', 'verificationToken': proof})
check('reset token is single-use', c == 401, (c, b))
c, b = call('POST', '/api/v1/auth/login', {'email': 'seeker@jobhot.test', 'password': NEW})
check('login with new password', c == 200, (c, b))
fresh = b['accessToken']
c, b = call('POST', '/api/v1/auth/login', {'email': 'seeker@jobhot.test', 'password': 'Seeker#12345'})
check('old password rejected', c in (400, 401), (c, b))
c, b = call('GET', '/api/v1/me', token=old_token)
check('SEC-16: session issued before the reset is revoked', c == 401 and code_of(b) == 'auth.session_revoked', (c, b))
check('SEC-16: ...but a session issued after it works', call('GET', '/api/v1/me', token=fresh)[0] == 200)

# brute force: 5 wrong guesses burn the code
age(60)
call('POST', RESET, {'email': 'seeker2@jobhot.test'})
code2 = last_code('seeker2@jobhot.test')
wrong = '000000' if code2 != '000000' else '111111'
for _ in range(5):
    call('POST', RESET + '/verify', {'email': 'seeker2@jobhot.test', 'otp': wrong})
c, b = call('POST', RESET + '/verify', {'email': 'seeker2@jobhot.test', 'otp': code2})
check('code burned after 5 wrong guesses', c == 400, (c, b))

# expiry
age(60)
call('POST', RESET, {'email': 'seeker2@jobhot.test'})
code3 = last_code('seeker2@jobhot.test')
age(301)
c, b = call('POST', RESET + '/verify', {'email': 'seeker2@jobhot.test', 'otp': code3})
check('expired code rejected', c == 400, (c, b))

# per-account hourly cap (5 per hour) on top of the cool-down
before = len([x for x in sent() if x['to'] == 'seeker2@jobhot.test'])
for _ in range(8):
    age(50)
    call('POST', RESET, {'email': 'seeker2@jobhot.test'})
after = len([x for x in sent() if x['to'] == 'seeker2@jobhot.test'])
check('hourly cap stops mail flooding', 0 < after - before < 8, (before, after))

# ---- MIG-03 part 2: avatars and CVs are files, not base64 in rows
import base64, re
PNG = bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082')
PDF = b'%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'


def raw_get(path):
    try:
        with urllib.request.urlopen(urllib.request.Request(B + path), timeout=10) as r:
            return r.status, r.read(), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(), dict(e.headers)


REGISTER = '/api/v1/auth/register'
person = {'fullName': 'Avatar Một', 'email': 'avatar1@jobhot.test', 'password': 'Avatar#12345', 'role': 'user', 'acceptTerms': 'true'}  # pragma: allowlist secret (made-up password for the in-memory harness)
c, b = multipart('POST', REGISTER, person, {'avatar': ('me.png', PNG)})
check('register with a PNG avatar', c in (200, 201), (c, b))
c, b = call('POST', '/api/v1/auth/login', {'email': 'avatar1@jobhot.test', 'password': 'Avatar#12345'})
avatar_url = b['user'].get('avatar') if c == 200 else None
check('login returns the avatar as a URL, not a data URL', bool(avatar_url) and re.fullmatch(r'/api/v1/avatars/[0-9a-f]{32}', avatar_url) is not None, avatar_url)
c, body, hdr = raw_get(avatar_url or '/api/v1/avatars/none')
check('the avatar URL serves the exact bytes', c == 200 and body == PNG, (c, len(body)))
check('...typed from the bytes, not from the client', hdr.get('Content-Type') == 'image/png', hdr.get('Content-Type'))
check('...cacheable for a year and never sniffed', 'immutable' in hdr.get('Cache-Control', '') and hdr.get('X-Content-Type-Options') == 'nosniff', hdr)

for n, (name, content) in enumerate((('HTML posing as a PNG', b'<script>alert(1)</script>'), ('an SVG', b'<svg onload=alert(1)/>'), ('an empty file', b''))):
    email = 'avatar-bad%d@jobhot.test' % n
    c, b = multipart('POST', REGISTER, {**person, 'fullName': 'Avatar Hai', 'email': email}, {'avatar': ('me.png', content)})
    c2, b2 = call('POST', '/api/v1/auth/login', {'email': email, 'password': 'Avatar#12345'})
    check(f'avatar rejected quietly: {name}', c in (200, 201) and c2 == 200 and not b2['user'].get('avatar'), (c, c2, b2))

for bad in ('z' * 32, 'A' * 32, '0' * 31, '0' * 32, '..%2f..%2fetc%2fpasswd'):
    c, _, _ = raw_get('/api/v1/avatars/' + bad)
    check(f'avatar key {bad[:12]!r} is a 404', c == 404, c)

PROFILE = '/api/v1/me/profile'
seeker = login('seeker@jobhot.test', 'Seeker#12345') or login('seeker@jobhot.test', NEW)  # the shared token was revoked by the password-reset checks above
CV = '/api/v1/me/cv'
c, b = multipart('PUT', CV, files={'file': ('Nguyễn Văn A - CV.pdf', PDF)}, token=seeker)
check('PUT /me/cv with a PDF (multipart)', c == 200 and b.get('cvName') == 'Nguyễn Văn A - CV.pdf', (c, b))
c, b = call('GET', PROFILE, None, seeker)
check('the profile never carries CV bytes', c == 200 and b.get('cvName') == 'Nguyễn Văn A - CV.pdf' and 'cv' not in b, (c, b))
c, b = call('PUT', PROFILE, {'fullName': 'Ứng Viên', 'cv': 'data:application/pdf;base64,JVBERi0=', 'cvName': 'sneaked.pdf'}, seeker)
check('base64 in the profile JSON is ignored: the stored CV stays', c == 200 and b.get('cvName') == 'Nguyễn Văn A - CV.pdf', (c, b))
for name, content in (('a PNG named .pdf', PNG), ('text named .pdf', b'just text'), ('a zip that is not a DOCX', b'PK\x03\x04' + b'x' * 50), ('an executable', b'MZ' + b'\x00' * 60), ('an empty file', b'')):
    c, b = multipart('PUT', CV, files={'file': ('x.pdf', content)}, token=seeker)
    check(f'CV rejected: {name}', c == 400 and code_of(b) == 'profile.cv_invalid', (c, b))
c, b = multipart('PUT', CV, files={'file': ('a' * 300, PDF)}, token=seeker)
check('CV file name over 255 characters is rejected', c == 400 and code_of(b) == 'profile.cv_name_too_long', (c, b))
c, b = multipart('PUT', CV, files={'file': ('big.pdf', PDF + b'x' * (5 * 1024 * 1024))}, token=seeker)
check('a CV just over 5 MB is a clear 400', c == 400 and code_of(b) == 'profile.cv_too_large', (c, b))
c, b = multipart('PUT', CV, files={'file': ('max.pdf', PDF + b'x' * (5 * 1024 * 1024 - len(PDF)))}, token=seeker)
check('a CV of exactly 5 MB is accepted', c == 200 and b.get('cvName') == 'max.pdf', (c, code_of(b)))
c, b = multipart('PUT', CV, files={'file': ('huge.pdf', PDF + b'x' * (7 * 1024 * 1024))}, token=seeker)
check('a body over the CV request limit is refused (413, or the connection closed)', c in (413, 0) and (c == 0 or code_of(b) == 'payload_too_large'), (c, code_of(b)))
c, b = multipart('PUT', CV, fields={'note': 'no file'}, token=seeker)
check('no file part: 400 upload.file_required', c == 400 and code_of(b) == 'upload.file_required', (c, b))
c, b = multipart('PUT', CV, raw=b'--jobhot-e2e-boundary\r\nContent-Disposition: form-data; name="file"; filename="x.pdf"\r\n\r\n%PDF-', token=seeker)
check('a truncated multipart body is a 400, not a 500', c == 400, (c, b))
c, b = call('PUT', CV, {'file': 'data:application/pdf;base64,JVBERi0='}, seeker)
check('JSON sent to the CV route is refused', c in (400, 415), (c, b))
c, b = multipart('PUT', CV, files={'file': ('x.pdf', PDF)})
check('uploading needs a sign-in', c == 401, (c, b))
def bodiless(method, path, token=None):
    """No body and no Content-Type, as the integration endpoint matrix sends it."""
    req = urllib.request.Request(B + path, method=method, headers={'Authorization': 'Bearer ' + token} if token else {})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


c, raw = bodiless('PUT', CV)
check('a bodiless upload is still 401 first, not a binding error', c == 401, (c, raw))
c, raw = bodiless('PUT', CV, seeker)
check('a bodiless upload from a seeker says the file is missing', c == 400 and b'upload.file_required' in raw, (c, raw))
# the admin checks above deleted the seeded employer, so sign up another one
boss = {'fullName': 'Nhà Tuyển Dụng Hai', 'email': 'boss2@jobhot.test', 'password': 'Employer#12345', 'role': 'employer', 'company': 'ACME 2', 'acceptTerms': 'true'}  # pragma: allowlist secret (made-up password for the in-memory harness)
c, b = call('POST', REGISTER, {'fullName': 'Không Tên', 'email': 'noco@jobhot.test', 'password': 'Employer#12345', 'role': 'employer', 'acceptTerms': True})  # pragma: allowlist secret
check('NEW-53: an employer without a company name is refused', c == 400 and code_of(b) == 'auth.company_required', (c, b))
c, b = multipart('POST', REGISTER, boss)
emp = login(boss['email'], boss['password'])
check('a second employer signs up with multipart and no file', c in (200, 201) and bool(emp), (c, b))
c, b = multipart('PUT', CV, files={'file': ('x.pdf', PDF)}, token=emp)
check('an employer cannot upload a CV', c == 403, (c, b))
c, b = multipart('PUT', CV, files={'file': ('x.pdf', PDF)}, extra={'Cookie': 'jobhot_session=' + seeker})
check('a cookie upload without X-JobHot-Client is refused (CSRF)', c == 403 and code_of(b) == 'csrf_required', (c, b))
c, b = multipart('PUT', '/api/v1/me/avatar', files={'file': ('x.png', PNG)}, token=emp)
check('PUT /me/avatar works for an employer and returns the URL', c == 200 and str(b.get('avatar', '')).startswith('/api/v1/avatars/'), (c, b))
status, served, _ = raw_get(b['avatar'] if c == 200 else '/api/v1/avatars/none')
check('the new avatar is served byte for byte', status == 200 and served == PNG, status)
c, b = multipart('PUT', '/api/v1/me/avatar', files={'file': ('x.svg', b'<svg onload=alert(1)/>')}, token=emp)
check('PUT /me/avatar says why a bad picture is refused', c == 400 and code_of(b) == 'profile.avatar_invalid', (c, b))
c, b = multipart('PUT', '/api/v1/me/avatar', files={'file': ('x.png', PNG + b'x' * (2 * 1024 * 1024))}, token=emp)
check('an avatar over 2 MB is a clear 400', c == 400 and code_of(b) == 'profile.avatar_invalid', (c, b))


# ---- CORS for a split-origin deployment (VER-02): the SPA on https://app.jobhot.test calls this API on another origin.
# run-e2e.sh starts the harness with Cors__AllowedOrigins__0=https://app.jobhot.test.
SPA_ORIGIN = 'https://app.jobhot.test'


def cors(method, path, origin, extra=None):
    req = urllib.request.Request(B + path, method=method, headers={'Origin': origin, **(extra or {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.headers


c, h = cors('OPTIONS', '/api/v1/categories', SPA_ORIGIN, {'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type'})
allowed = (h.get('Access-Control-Allow-Headers') or '').lower()
check('CORS preflight from the SPA origin succeeds', c in (200, 204) and h.get('Access-Control-Allow-Origin') == SPA_ORIGIN, (c, dict(h)))
check('CORS preflight allows Authorization + Content-Type', 'authorization' in allowed and 'content-type' in allowed, allowed)
check('CORS preflight is cacheable', (h.get('Access-Control-Max-Age') or '').isdigit() and int(h['Access-Control-Max-Age']) >= 600, h.get('Access-Control-Max-Age'))
c, h = cors('GET', '/api/v1/categories', SPA_ORIGIN)
exposed = (h.get('Access-Control-Expose-Headers') or '').lower()
check('CORS exposes Content-Disposition (CV download file name) and Retry-After to the SPA', c == 200 and 'content-disposition' in exposed and 'retry-after' in exposed, (c, exposed))
c, h = cors('GET', '/api/v1/categories', 'https://evil.test')
check('CORS: an origin that is not configured gets no CORS headers', h.get('Access-Control-Allow-Origin') is None, dict(h))

# ---- Unlisted-origin gate (NEW-136): a browser page on a site that is not listed must not be able to make the API ACT, only (not) read.
def post_from(method, path, origin):
    req = urllib.request.Request(B + path, method=method, data=b'{}', headers={'Origin': origin, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


c, raw = post_from('POST', '/api/v1/auth/login', 'https://evil.test')
check('Origin gate: POST from an unlisted origin is refused (403 forbidden_origin)', c == 403 and b'forbidden_origin' in raw, (c, raw))
c, raw = post_from('PATCH', '/api/v1/me', 'https://evil.test')
check('Origin gate: PATCH from an unlisted origin is refused before authentication', c == 403, (c, raw))
c, raw = post_from('DELETE', '/api/v1/me', 'https://evil.test')
check('Origin gate: DELETE from an unlisted origin is refused', c == 403, (c, raw))
c, raw = post_from('POST', '/api/v1/auth/login', 'null')
check('Origin gate: the "null" origin of a sandboxed page is refused', c == 403, (c, raw))
c, raw = post_from('POST', '/api/v1/auth/login', 'https://app.jobhot.test, https://evil.test')
check('Origin gate: a repeated / comma-joined Origin header is refused', c == 403, (c, raw))
c, raw = post_from('POST', '/api/v1/auth/login', SPA_ORIGIN)
check('Origin gate: POST from the listed SPA origin reaches the endpoint (any answer but 403)', c != 403, (c, raw))
c, raw = post_from('POST', '/api/v1/auth/login', SPA_ORIGIN.upper().replace('HTTPS', 'https'))
check('Origin gate: the listed origin is matched case-insensitively', c != 403, (c, raw))
c, raw = post_from('POST', '/api/v1/auth/login', B)
check('Origin gate: POST from the API\'s own origin is allowed (same-origin deployments)', c != 403, (c, raw))
c, _ = call('POST', '/api/v1/auth/login', {})
check('Origin gate: a request with no Origin header (curl, server to server) is not affected', c != 403, c)
c, h = cors('GET', '/api/v1/categories', 'https://evil.test')
check('Origin gate: a GET from an unlisted origin still runs (CORS only withholds the answer from the page)', c == 200 and h.get('Access-Control-Allow-Origin') is None, (c, dict(h)))
c, h = cors('OPTIONS', '/api/v1/categories', 'https://evil.test', {'Access-Control-Request-Method': 'POST'})
check('Origin gate: a preflight from an unlisted origin gets no allow headers', h.get('Access-Control-Allow-Origin') is None and h.get('Access-Control-Allow-Methods') is None, (c, dict(h)))
c, h = cors('OPTIONS', '/api/v1/categories', SPA_ORIGIN, {'Access-Control-Request-Method': 'POST'})
check('CORS: credentials are not enabled unless configured', h.get('Access-Control-Allow-Credentials') is None, dict(h))

# FEAT-15: saved searches and e-mail alerts
S = '/api/v1/me/saved-searches'
# fresh sessions: the checks above revoke and replace the shared ones
seeker = login('seeker@jobhot.test', 'Seeker#12345') or login('seeker@jobhot.test', NEW)
seeker2 = login('seeker2@jobhot.test', 'Seeker#12345')
c, b = call('GET', S); check('saved searches need a session -> 401', c == 401, (c, b))
c, b = call('GET', S, token=emp); check('saved searches are for job seekers -> 403', c == 403, (c, b))
c, b = call('POST', S, {'label': '', 'query': 'level=Junior'}, token=seeker); check('a search needs a name -> 400', c == 400, (c, b))
c, b = call('POST', S, {'label': 'Junior', 'query': 'level%5B%5D=Junior', 'alerts': True}, token=seeker); check('save with alerts -> 200', c == 200 and b['alerts'] is True, (c, b))
sid = b['id']
c, b = call('POST', S, {'label': 'again', 'query': 'level%5B%5D=Junior'}, token=seeker); check('the same query is one row', c == 200 and b['id'] == sid and b['alerts'] is True, (c, b))
c, b = call('POST', '/__test/job-alerts'); check('what already matched is not news', c == 200 and b == [], (c, b))
call('POST', '/__test/job?title=Alert%20Junior&level=Junior'); call('POST', '/__test/job?title=Alert%20Senior&level=Senior')
c, mails = call('POST', '/__test/job-alerts')
check('one mail, with the new matching job only', len(mails) == 1 and mails[0]['to'] == 'seeker@jobhot.test' and mails[0]['sections'][0]['jobs'] == ['Alert Junior'], mails)
c, b = call('POST', '/__test/job-alerts'); check('a job is mailed once', b == [], b)
link = dict(p.split('=', 1) for p in mails[0]['sections'][0]['unsubscribePath'].split('?', 1)[1].split('&'))
import urllib.parse as _u
c, b = call('POST', '/api/v1/alerts/unsubscribe', {'id': sid, 'token': 'forged'}); check('a forged unsubscribe link -> 400', c == 400, (c, b))
c, b = call('POST', '/api/v1/alerts/unsubscribe', {'id': sid, 'token': _u.unquote(link['t'])}); check('the link from the mail works without a session -> 204', c == 204, (c, b))
c, b = call('GET', S, token=seeker); check('alerts are off after unsubscribing', c == 200 and [r['alerts'] for r in b] == [False], (c, b))
call('POST', '/__test/job?title=Later%20Junior&level=Junior')
c, b = call('POST', '/__test/job-alerts'); check('no mail after unsubscribing', b == [], b)
c, b = call('PUT', f'{S}/{sid}/alerts', {'alerts': True}, token=seeker2); check("another account's search -> 404", c == 404, (c, b))
call('DELETE', f'{S}/{sid}', token=seeker2)
c, b = call('GET', S, token=seeker); check("another account cannot delete it", len(b) == 1, b)
c, b = call('PUT', f'{S}/{sid}/alerts', {'alerts': True}, token=seeker); check('alerts back on -> 200', c == 200 and b['alerts'] is True, (c, b))
for i in range(9):
    call('POST', S, {'label': f'k{i}', 'query': f'keyword=k{i}'}, token=seeker)
c, b = call('POST', S, {'label': 'eleven', 'query': 'keyword=eleven'}, token=seeker); check('the eleventh search -> 409', c == 409, (c, b))
c, b = call('DELETE', f'{S}/{sid}', token=seeker); check('delete -> 204', c == 204, (c, b))

# NEW-75: the alert keeps to the page's salary band (the nine searches above have no alerts, so room is made first)
for row in call('GET', S, token=seeker)[1]:
    call('DELETE', f"{S}/{row['id']}", token=seeker)
c, b = call('POST', S, {'label': 'band', 'query': 'salary=20-30&posted=1', 'alerts': True}, token=seeker); check('a salary search is saved with alerts', c == 200 and b['alerts'] is True, (c, b))
for title, pay in (('Pay low', 10_000_000), ('Pay fits', 25_000_000), ('Pay none', None)):
    call('POST', f"/__test/job?title={title.replace(' ', '%20')}&level=Junior" + (f'&salary={pay}' if pay else ''))
c, mails = call('POST', '/__test/job-alerts')
check('only the job inside the salary band is mailed', len(mails) == 1 and mails[0]['sections'][0]['jobs'] == ['Pay fits'], mails)

# ---- API-07: the document matches what the API really answered above (statuses and body shapes)
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'docs', 'api', 'v1.openapi.json'), encoding='utf-8') as f:
    spec = json.load(f)


def mismatch(value, schema, at='body'):
    if '$ref' in schema:
        return mismatch(value, spec['components']['schemas'][schema['$ref'].rsplit('/', 1)[1]], at)
    if value is None:
        return None if schema.get('nullable') or not schema else f'{at} is null'
    if 'allOf' in schema:
        return mismatch(value, schema['allOf'][0], at)
    kind = schema.get('type')
    if kind is None or schema.get('format') == 'binary':
        return None
    wanted = {'object': dict, 'array': list, 'string': str, 'boolean': bool, 'integer': int, 'number': (int, float)}[kind]
    if not isinstance(value, wanted) or (kind in ('integer', 'number') and isinstance(value, bool)):
        return f'{at} is not {kind}'
    if kind == 'array':
        return next((m for i, v in enumerate(value) if (m := mismatch(v, schema['items'], f'{at}[{i}]'))), None)
    if kind == 'object' and 'properties' in schema:
        missing = set(schema.get('required', [])) - set(value)
        extra = set(value) - set(schema['properties'])
        if missing or extra:
            return f'{at} missing {sorted(missing)} extra {sorted(extra)}'
        return next((m for k, v in value.items() if (m := mismatch(v, schema['properties'][k], f'{at}.{k}'))), None)
    return None


def operation(method, path):
    parts = path.rstrip('/').split('/')
    found = []
    for template, item in spec['paths'].items():
        t = template.rstrip('/').split('/')
        if method.lower() in item and len(t) == len(parts) and all(a == b or a.startswith('{') for a, b in zip(t, parts)):
            found.append((sum(a.startswith('{') for a in t), template, item[method.lower()]))
    return min(found)[1:] if found else None


problems, proven, with_body = set(), set(), set()
for template, item in spec['paths'].items():
    for method, o in item.items():
        if any(c.startswith('2') and r.get('content') for c, r in o['responses'].items()):
            with_body.add(f'{method.upper()} {template}')
for method, path, status, body in seen:
    op = operation(method, path)
    if not op:
        continue
    name, response = f'{method} {op[0]}', op[1]['responses'].get(str(status))
    if response is None:
        if 200 <= status < 300 or status in (400, 403, 404, 409):
            problems.add(f'{name} answered {status}, which is not declared')
        continue
    content = response.get('content')
    if 200 <= status < 300:
        if not content:
            if body is not None:
                problems.add(f'{name} {status} sent a body but declares none')
            continue
        proven.add(name)
        wrong = mismatch(body, next(iter(content.values()))['schema'])
        if wrong:
            problems.add(f'{name} {status}: {wrong}')
check('API-07: every answer above matches the OpenAPI document', not problems, '\n  '.join([''] + sorted(problems)))
print(f'     response bodies compared for {len(proven)} of {len(with_body)} operations that declare one; not exercised: {sorted(with_body - proven)}')

# FEAT-08: where the work is done
c, b = call('GET', '/api/v1/jobs')
check('public jobs carry workMode', c == 200 and len(b['items']) > 0 and all('workMode' in x for x in b['items']), (c, b))
job = {'title': 'T', 'description': 'D', 'location': 'Hà Nội', 'workType': 'Full-time', 'level': 'Senior', 'deadline': '2030-01-01', 'workMode': 'moon'}
c, b = call('POST', '/api/v1/employer/jobs', job, token=emp)
check('unknown workMode refused', c == 400 and code_of(b) == 'job.invalid_work_mode', (c, b))

# FEAT-22: nothing is public until an administrator publishes it
for stars, text in ((5, 'Tìm được việc trong một tuần'), (2, 'Chưa tốt')):
    call('POST', '/api/v1/ratings', {'rating': stars, 'comment': text})
c, b = call('GET', '/api/v1/ratings/featured')
check('no testimonial before publishing', c == 200 and b == [], (c, b))
c, b = call('GET', '/api/v1/admin/ratings', token=admin)
ids = {x['rating']: x['id'] for x in b['items']}
c, b = call('PUT', '/api/v1/admin/ratings/%d/publication' % ids[5], {'published': True}, token=admin)
check('publish a five-star comment', c == 204, (c, b))
c, b = call('PUT', '/api/v1/admin/ratings/%d/publication' % ids[2], {'published': True}, token=admin)
check('a two-star comment cannot be published', c == 400 and code_of(b) == 'rating.not_publishable', (c, b))
c, b = call('PUT', '/api/v1/admin/ratings/999999/publication', {'published': True}, token=admin)
check('unknown rating 404', c == 404, (c, b))
c, b = call('PUT', '/api/v1/admin/ratings/%d/publication' % ids[5], {'published': True})
check('publishing needs a token', c == 401, (c, b))
c, b = call('GET', '/api/v1/ratings/featured')
check('the published testimonial is public, without an address', c == 200 and [x['rating'] for x in b] == [5] and set(b[0]) == {'id', 'rating', 'comment', 'createdAt'}, (c, b))
call('PUT', '/api/v1/admin/ratings/%d/publication' % ids[5], {'published': False}, token=admin)
c, b = call('GET', '/api/v1/ratings/featured')
check('unpublishing removes it', b == [], (c, b))

# NEW-173: a copy is submitted as an ordinary new posting, so it cannot go in without a closing date of its own
c, b = call('POST', '/api/v1/employer/jobs', {**new_job, 'deadline': None}, emp)
check('a posting without a new deadline is refused', c == 400, (c, b))

# FEAT-16: last, because signing up changes the user counts the sections above assert
call('POST', '/api/v1/auth/register', {'fullName': 'Người Mới', 'email': 'bell@jobhot.test', 'password': 'Bell#123456', 'role': 'user', 'acceptTerms': True})  # pragma: allowlist secret
bell = login('bell@jobhot.test', 'Bell#123456')
c, b = call('GET', NOTES, token=bell)
check('FEAT-16: signing up leaves a welcome', c == 200 and [x['kind'] for x in b['items']] == ['welcome'] and b['unread'] == 1, (c, b))
other = login('seeker2@jobhot.test', 'Seeker#12345')
call('POST', NOTES + '/read', {'ids': [b['items'][0]['id']]}, other)
check('FEAT-16: nobody can mark another person\'s row', call('GET', NOTES, token=bell)[1]['unread'] == 1)
c, b = call('GET', NOTES + '?pageSize=1', token=other)
check('FEAT-16: a person sees only their own', c == 200 and b['total'] == 0 and b['pageSize'] == 1, (c, b))
c, _ = call('POST', NOTES + '/read', {}, bell)
check('FEAT-16: mark everything read', c == 204 and call('GET', NOTES, token=bell)[1]['unread'] == 0, c)

# ---- SEC-20: an account with no stored consent ----
call('POST', '/api/v1/auth/register', {'fullName': 'Người Cũ', 'email': 'old@jobhot.test', 'password': 'Old#1234567', 'role': 'user', 'acceptTerms': True})  # pragma: allowlist secret
call('POST', '/__test/forget-consent?email=old@jobhot.test')
old = login('old@jobhot.test', 'Old#1234567')  # pragma: allowlist secret
c, b = call('GET', '/api/v1/me/consent', token=old)
check('an account without proof is asked', c == 200 and b['required'] is True and b['version'], (c, b))
c, b = call('PUT', '/api/v1/me/profile', {'fullName': 'An'}, token=old)
check('... and cannot add personal data before answering', c == 403 and b['code'] == 'legal.consent_required', (c, b))
c, _ = call('PUT', '/api/v1/me/open-to-work', {'open': True}, token=old)
check('... nor be listed for employers', c == 403, c)
c, _ = call('PUT', '/api/v1/me/open-to-work', {'open': False}, token=old)
check('... but can always opt out', c == 204, c)
c, _ = call('GET', '/api/v1/me/account/export', token=old)
check('... and can still download their data', c == 200, c)
c, b = call('POST', '/api/v1/me/consent', {'version': '2000-01-01'}, token=old)
check('agreeing to another version is refused', c == 409, (c, b))
version = call('GET', '/api/v1/me/consent', token=old)[1]['version']
c, _ = call('POST', '/api/v1/me/consent', {'version': version}, token=old)
check('agreeing lifts the block', c == 204 and call('GET', '/api/v1/me/consent', token=old)[1]['required'] is False and call('PUT', '/api/v1/me/open-to-work', {'open': True}, token=old)[0] == 204, c)
call('PUT', '/api/v1/me/open-to-work', {'open': False}, token=old)
# BUG-12 and BUG-22
c, b = call('GET', '/api/v1/lookups/job-options')
check('BUG-12: the job options are served', c == 200 and 'Thực tập' in b['workTypes'], (c, b))
keeper = login('seeker2@jobhot.test', 'Seeker#12345')
c, b = call('PUT', '/api/v1/me/profile', {'fullName': 'Seeker Two', 'email': 'moved@jobhot.test'}, keeper)
check('BUG-22: the profile form cannot change the e-mail', c == 409 and b['code'] == 'profile.email_needs_confirmation' and login('seeker2@jobhot.test', 'Seeker#12345') is not None, (c, b))

# ---- NEW-31: whoever applied is told when the posting closes, and keeps the application (last: it closes and deletes postings)
call('POST', '/api/v1/auth/register', {'fullName': 'Người Chờ', 'email': 'waiting@jobhot.test', 'password': 'Wait#123456', 'role': 'user', 'acceptTerms': True})  # pragma: allowlist secret
waiting = login('waiting@jobhot.test', 'Wait#123456')  # pragma: allowlist secret
waiting_id = next(u['id'] for u in call('GET', '/api/v1/admin/users?search=waiting%40jobhot.test', token=admin)[1]['items'])
told = lambda: [(x['subject'], x['refId']) for x in call('GET', NOTES, token=waiting)[1]['items'] if x['kind'] == 'job.closed']


def applied(title, owner=2):
    _, job_id = call('POST', f'/__test/job?title={title}&level=Junior&employerId={owner}')
    _, application_id = call('POST', f'/__test/applicant?jobId={job_id}&userId={waiting_id}')
    return job_id, application_id


closed_job, closed_app = applied('ToClose')
check('NEW-31: nothing is said while the posting is open', told() == [], told())
c, _ = call('PATCH', f'/api/v1/admin/jobs/{closed_job}', {'status': 'closed'}, admin)
check('NEW-31: closing tells the applicant', c == 204 and told() == [('ToClose', closed_app)], (c, told()))
c, _ = call('DELETE', f'/api/v1/admin/jobs/{closed_job}', token=admin)
check('NEW-31: deleting it afterwards does not tell them twice', c == 204 and told() == [('ToClose', closed_app)], (c, told()))
gone_job, gone_app = applied('ToDelete')
c, _ = call('DELETE', f'/api/v1/admin/jobs/{gone_job}', token=admin)
check('NEW-31: deleting tells the applicant', c == 204 and ('ToDelete', gone_app) in told(), (c, told()))
c, _ = call('GET', f'/api/v1/jobs/{gone_job}')
check('NEW-31: the deleted posting is gone for the public', c == 404, c)
rejected_job, rejected_app = applied('ToReject')
call('PATCH', f'/api/v1/admin/jobs/{rejected_job}', {'status': 'pending'}, admin)
c, _ = call('POST', f'/api/v1/admin/jobs/{rejected_job}/reject', {'reason': 'x'}, admin)
check('NEW-31: rejecting a posting with applicants tells them', c == 204 and ('ToReject', rejected_app) in told(), (c, told()))
call('POST', '/api/v1/auth/register', {'fullName': 'Chủ Tin', 'email': 'owner31@jobhot.test', 'password': 'Own#1234567', 'role': 'employer', 'company': 'Owner Co', 'acceptTerms': True})  # pragma: allowlist secret
owner_id = call('GET', '/api/v1/admin/users?search=owner31%40jobhot.test', token=admin)[1]['items'][0]['id']
orphan_job, orphan_app = applied('ToOrphan', owner_id)
c, _ = call('DELETE', f'/api/v1/admin/users/{owner_id}', token=admin)
check('NEW-31: removing the employer tells the applicants of their open postings', c == 204 and ('ToOrphan', orphan_app) in told(), (c, told()))

# ---- NEW-236: a deleted posting keeps its history readable; a deadline closure is announced
thread = f'/api/v1/messages/{gone_app}'
c, b = call('GET', thread, token=waiting)
check('NEW-236: the thread of a deleted posting is still readable', c == 200 and len(b) > 0, (c, b))
c, b = call('POST', thread, {'body': 'Còn tuyển không ạ?'}, waiting)
check('NEW-236: and takes no new message', c == 409 and b['code'] == 'message.posting_removed', (c, b))
expired_job, expired_app = applied('ToExpire&deadline=2020-01-01')
check('NEW-236: nothing is said before the maintenance run', ('ToExpire', expired_app) not in told(), told())
c, b = call('POST', '/__test/cli', ['maintenance', 'run'])
check('NEW-236: the maintenance run closes it and tells the applicant', b['code'] == 0 and ('ToExpire', expired_app) in told(), (b, told()))
call('POST', '/__test/cli', ['maintenance', 'run'])
check('NEW-236: a second run does not tell them twice', told().count(('ToExpire', expired_app)) == 1, told())

# ---- NEW-107: the server says whether a posting is open, and open counts leave out the ones past their deadline
def overview():
    stats = call('GET', '/api/v1/admin/stats', token=admin)[1]
    return stats['openJobs'], stats['activeJobs']


before = overview()
open_id = call('POST', '/__test/job?title=Open107&level=Junior&deadline=2099-01-01')[1]
open_now = overview()
check('NEW-107: an open posting counts', tuple(x - y for x, y in zip(open_now, before)) == (1, 1), (before, open_now))
late_id = call('POST', '/__test/job?title=Late107&level=Junior&deadline=2020-01-01')[1]
after = overview()
check('NEW-107: a posting past its deadline is active but not open', tuple(x - y for x, y in zip(after, open_now)) == (0, 1), (open_now, after))
c, b = call('GET', f'/api/v1/jobs/{open_id}')
check('NEW-107: isOpen is true before the deadline', c == 200 and b['job']['isOpen'] is True, (c, b))
late = next(j for j in call('GET', '/api/v1/admin/jobs?search=Late107', token=admin)[1]['items'] if j['id'] == late_id)
check('NEW-107: the admin list still shows the late posting as active', late['status'] == 'active', late)

# ---- NEW-108: the public list is capped, carries no long text and can be walked by cursor
for k in range(60):
    call('POST', f'/__test/job?title=Scale{k}&level=Junior&deadline=2099-01-01')
c, first = call('GET', '/api/v1/jobs?pageSize=100000')
check('NEW-108: one request never returns more than 50 rows', c == 200 and len(first['items']) == 50 and first['pageSize'] == 50 and first['total'] > 50, (c, first.get('pageSize'), len(first.get('items', []))))
long_text = {'description', 'requirements', 'benefits', 'responsibilities', 'companyInfo'}
check('NEW-108: list rows carry no long text', not (long_text & set(first['items'][0])), sorted(first['items'][0]))
walked = [j['id'] for j in first['items']]
cursor = first['nextCursor']
while cursor:
    page = call('GET', f'/api/v1/jobs?pageSize=50&cursor={cursor}')[1]
    walked += [j['id'] for j in page['items']]
    cursor = page['nextCursor']
check('NEW-108: walking the cursor reads every job once', len(walked) == len(set(walked)) == first['total'], (len(walked), len(set(walked)), first['total']))
for bad in ('abc', '1_2_3', '_0'):
    c, b = call('GET', f'/api/v1/jobs?cursor={bad}')
    check(f'NEW-108: a malformed cursor ({bad}) is a 400', c == 400 and b['code'] == 'job.invalid_cursor', (c, b))

# ---- BUG-16: the server counts the days, from the Vietnamese calendar
today = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=7)).date()
for offset, expected in ((0, 1), (2, 3)):
    last = (today + datetime.timedelta(days=offset)).isoformat()
    jid = call('POST', f'/__test/job?title=Days{offset}&level=Junior&deadline={last}')[1]
    c, b = call('GET', f'/api/v1/jobs/{jid}')
    check(f'BUG-16: a deadline {offset} days ahead leaves {expected}', c == 200 and b['job']['daysLeft'] == expected and b['job']['deadline'] == last, (c, b))

# ---- BUG-36: one submission id is one vote; the address plays no part
def votes():
    return call('GET', '/api/v1/admin/ratings/summary', token=admin)[1]['count']


key = '11111111-1111-4111-8111-111111111111'
start = votes()
c, _ = call('POST', '/api/v1/ratings', {'rating': 5, 'comment': 'BUG36 đầu', 'submissionId': key})
check('BUG-36: the first send is a new vote (201)', c == 201 and votes() == start + 1, (c, votes() - start))
c, _ = call('POST', '/api/v1/ratings', {'rating': 5, 'comment': 'BUG36 đầu', 'submissionId': key})
check('BUG-36: the same send again adds nothing (204)', c == 204 and votes() == start + 1, (c, votes() - start))
row = next(r for r in call('GET', '/api/v1/admin/ratings?pageSize=100', token=admin)[1]['items'] if r['comment'] == 'BUG36 đầu')
call('PUT', '/api/v1/admin/ratings/%d/publication' % row['id'], {'published': True}, token=admin)
c, _ = call('POST', '/api/v1/ratings', {'rating': 4, 'comment': 'BUG36 sau', 'submissionId': key.upper()})
after = next(r for r in call('GET', '/api/v1/admin/ratings?pageSize=100', token=admin)[1]['items'] if r['id'] == row['id'])
check('BUG-36: a changed send replaces the vote and takes it off the public page', c == 204 and votes() == start + 1 and after['rating'] == 4 and after['comment'] == 'BUG36 sau' and after['published'] is False, (c, after))
c, _ = call('POST', '/api/v1/ratings', {'rating': 4, 'comment': 'BUG36 sau', 'submissionId': '22222222-2222-4222-8222-222222222222'})
check('BUG-36: another browser on the same address is another vote', c == 201 and votes() == start + 2, (c, votes() - start))
c, b = call('POST', '/api/v1/ratings', {'rating': 4, 'submissionId': 'not-an-id'})
check('BUG-36: a malformed id is a 400', c == 400 and b['code'] == 'rating.invalid_submission', (c, b))

print(f'\n{n - len(fails)}/{n} passed')
if fails:
    print('FAILED:', *fails, sep='\n  ')
    sys.exit(1)
