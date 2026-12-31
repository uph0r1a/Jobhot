"""FEAT-20 over HTTP, on a harness started with Billing__WebhookSecret (a fake Stripe): the webhook's signature is checked over the raw request body,
a replay is answered like the first delivery, and only an employer can buy. Pay-once, expiry and ownership: BillingRepositoryTests (real database)."""
import hashlib, hmac, json, os, sys, time, urllib.error, urllib.request

BASE = os.environ['BASE']
SECRET = os.environ['WEBHOOK_SECRET']
failed = passed = 0


def call(method, path, raw=None, headers=None):
    req = urllib.request.Request(BASE + '/api/v1' + path, method=method, data=raw, headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            status, text = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read()
    return status, json.loads(text) if text else None


def check(name, ok, info=''):
    global failed, passed
    passed, failed = passed + bool(ok), failed + (not ok)
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)


def signed(raw, at=None, secret=SECRET):
    t = int(time.time() if at is None else at)
    return {'Stripe-Signature': f't={t},v1={hmac.new(secret.encode(), str(t).encode() + b"." + raw, hashlib.sha256).hexdigest()}'}


def bearer(email, password):
    status, body = call('POST', '/auth/login', json.dumps({'email': email, 'password': password}).encode())
    assert status == 200, (email, status, body)
    return {'Authorization': 'Bearer ' + body['accessToken']}


employer = bearer('emp@jobhot.test', 'Employer#123')
seeker = bearer('seeker@jobhot.test', 'Seeker#12345')
buy = json.dumps({'plan': 'Pro', 'months': 1}).encode()

c, b = call('POST', '/billing/purchase', buy, seeker)
check('a job seeker cannot buy', c == 403, (c, b))
c, b = call('POST', '/billing/purchase', buy, employer)
check('an employer gets a checkout address', c == 200 and b['url'].startswith('https://checkout.example/'), (c, b))
order = b['url'].rsplit('/', 1)[-1]

# Odd spacing and non-ASCII text: verifying anything but the bytes received would fail.
event = ('{ "type" : "checkout.session.completed",  "note": "Thanh toán", "data": {"object": {"id": "cs_%s", "payment_status": "paid", "mode": "payment",'
         ' "amount_total": 499000, "currency": "vnd", "metadata": {"order": "%s"}}}}' % (order, order)).encode()

for label, headers in [('no signature', {}), ('another secret', signed(event, secret='whsec_other')), ('an old timestamp', signed(event, at=time.time() - 3600))]:
    c, b = call('POST', '/billing/webhook', event, headers)
    check(f'webhook refused: {label}', c == 400 and b.get('code') == 'billing.bad_signature', (c, b))
c, b = call('POST', '/billing/webhook', event.replace(b'499000', b'1'), signed(event))
check('webhook refused: body changed after signing', c == 400 and b.get('code') == 'billing.bad_signature', (c, b))

first = call('POST', '/billing/webhook', event, signed(event))
check('a signed paid event is accepted', first[0] == 204, first)
check('the same event delivered again is answered the same', call('POST', '/billing/webhook', event, signed(event)) == first)
wrong = event.replace(('cs_' + order).encode(), b'cs_unknown')
c, b = call('POST', '/billing/webhook', wrong, signed(wrong))
check('a signed payment that matches no order is an error, so Stripe retries', c >= 400, (c, b))
c, b = call('POST', '/billing/webhook', b'[1]', signed(b'[1]'))
check('a signed body that is not an event is 400', c == 400, (c, b))

print(f'\n{passed} passed, {failed} failed (billing)')
sys.exit(1 if failed else 0)
