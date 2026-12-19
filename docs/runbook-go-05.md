# GO-05 runbook: HTTPS, security headers, SPF/DKIM/DMARC, rate limits (SEC-06)

Do this on **staging first**, then on production. It needs a real domain, so it cannot be done from the repository. The scripts below do the checking; the external scans are the proof GO-05 asks for.
Order of the earlier set-up (DNS, certificates, sender): `docs/domain-dns-tls-mail.md` (DEP-11).

## 1. HTTPS and DNS
`node scripts/domain-check.mjs --domain <domain> --dkim-selector <selector> --expect-ip <server ip>` must end with `0 failure(s)`. WARNs (DMARC still `none`, HSTS ramp) are advice.
External: run **SSL Labs** (ssllabs.com/ssltest) on the domain. Target: grade A or better, certificate valid, no http-only page.

## 2. Security headers
`node scripts/go05-check.mjs headers --url https://<domain>` must end with `0 failure(s)`. Fix WARNs you can: a Report-Only CSP must become enforcing once the reports are clean (leave `CSP_REPORT_ONLY` empty), and HSTS must be on (ramp in the DEP-11 document).
External: scan the domain with **securityheaders.com** and **Mozilla Observatory**. Target: grade A or better. Save a screenshot or the report link in the TODO row.

## 3. Mail: SPF, DKIM, DMARC
1. On the site, use "Quên mật khẩu" for a mailbox you own at Gmail or Outlook (the staging sender must be the dedicated one on your own domain, NEW-07).
2. Open the message **in the inbox**, then "Show original" (Gmail) or "View message source" (Outlook), and save it as `reset-mail.eml`.
3. `node scripts/go05-check.mjs mail --file reset-mail.eml --from-domain <domain>` must end with `0 failure(s)`: spf, dkim and dmarc all `pass`, DKIM signed by your own domain.
External: send a message from the site to the address **mail-tester.com** shows, and keep the score page (target 9/10 or better). Then move DMARC from `p=none` to `quarantine` and later `reject` as the DEP-11 document says, checking the reports first.

## 4. Rate limits
Staging only (it locks the probing address out of sign-in for about a minute):
`node scripts/go05-check.mjs ratelimit --url https://<staging domain> --limit <RateLimiting__AuthPermitsPerMinute>` must pass: the 429 comes at about the configured request and not never.
Also check the other buckets once by hand with curl in a loop (contact form: `RateLimiting__ContactPermitsPerHour`, ratings, registration, password-reset). If the proxy limit of DEP-18 is stricter than the API's, a 429 earlier than configured is expected (the check says so as a WARN).
Behind the proxy, confirm each visitor is counted separately, not as the proxy's address: from two different networks, one must not be limited by the other's probing (`ForwardedHeaders__*` settings).

## Done when
Every step above passed on the production domain with the production sender, and the report links or screenshots are noted in TODO.md. Then move GO-05 to COMPLETE.md.
