"""BUG-37: every kind of error reply says what happened in Vietnamese, including the ones the framework produces."""
import json, os, re, sys, urllib.error, urllib.request

B = os.environ['BASE'] + '/api/v1'
VIETNAMESE = re.compile('[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]', re.I)
JSON = {'Content-Type': 'application/json'}
passed, failed = 0, []


def check(label, want, path, method='GET', data=None, headers=None):
    global passed
    request = urllib.request.Request(B + path, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read()
    try:
        problem = json.loads(raw)
        # A person reads `detail`, or `title` when there is no detail.
        message, code = problem.get('detail') or problem.get('title') or '', problem.get('code')
    except (ValueError, AttributeError):
        message, code = '', None
    ok = status == want and bool(code) and bool(VIETNAMESE.search(message))
    if ok:
        passed += 1
        print('ok  ', label)
    else:
        failed.append(label)
        print('FAIL', label, status, code, raw[:200])


check('no token', 401, '/me')
check('a bad token', 401, '/me', headers={'Authorization': 'Bearer x'})
check('an unknown route', 404, '/nope')
check('an id that is not a number', 404, '/jobs/abc')
check('a job that does not exist', 404, '/jobs/999999')
check('a wrong method', 405, '/jobs', 'DELETE')
check('a wrong media type', 415, '/contact', 'POST', b'x', {'Content-Type': 'text/plain'})
check('broken JSON', 400, '/contact', 'POST', b'{', JSON)
check('a value of the wrong type', 400, '/contact', 'POST', b'{"name":5}', JSON)
check('an empty body', 400, '/contact', 'POST', b'', JSON)
check('a query value of the wrong type', 400, '/jobs?page=abc')
check('a wrong password', 401, '/auth/login', 'POST', b'{"email":"a@b.vn","password":"x"}', JSON)
for _ in range(3):
    try:
        urllib.request.urlopen(urllib.request.Request(B + '/auth/login', data=b'{"email":"a@b.vn","password":"x"}', headers=JSON), timeout=30)
    except urllib.error.HTTPError:
        pass
check('too many requests', 429, '/auth/login', 'POST', b'{"email":"a@b.vn","password":"x"}', JSON)

print(f'\n{passed} passed, {len(failed)} failed (error language)')
sys.exit(1 if failed else 0)
