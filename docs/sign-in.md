# Google sign-in and two-step sign-in (FEAT-18)

## Google

1. In Google Cloud, create an OAuth client of type **Web application**. Authorised redirect address: `https://<domain>/api/v1/auth/external/google/callback`.
2. Set `Auth__External__Google__ClientId` and `Auth__External__Google__ClientSecret` for the API, and `Email__Smtp__SiteUrl` to the same domain.
3. Build the web app with `VITE_SOCIAL_PROVIDERS=google` (CD: repository variable of the same name). The button is hidden without it.

How an account is chosen: a Google identity used before goes to its account. Otherwise the e-mail Google has verified decides.

- No account: a **job-seeker** account is created.
- An existing password account: it is linked, and **its old password and sessions stop working**. Sign-up does not prove who owns an address, so someone else may have set that password. "Quên mật khẩu" sets a new one.
- Administrators, and accounts with two-step sign-in that are not linked yet: refused, sign in with the password.

## Facebook and Zalo (NEW-231)

Neither can link by verified e-mail, so a person links them on `/settings` while signed in; after that the button on `/login` works. Only the provider's user id is stored. A new person is asked for an e-mail; the account is created when the mailed link is opened in the same browser. An address that already has an account must sign in and link instead. Set `Auth__External__Facebook__ClientId` / `ClientSecret` (or `...__Zalo__...`), register `https://<domain>/api/v1/auth/external/<facebook|zalo>/callback` with the provider, and add the name to `VITE_SOCIAL_PROVIDERS`. Changing or resetting a password does not remove a link.

## Two-step sign-in

Authenticator-app codes (TOTP), set up on `/settings`. Optional for job seekers and employers; **required for administrators**, who are sent to `/settings` until it is on. Ten one-time recovery codes are shown once. Five wrong codes lock the step for 15 minutes.

The secrets are encrypted with the API's data-protection keys (`DataProtection__KeysPath`). **Back the key directory up**: without it nobody can pass the second step. An administrator who has lost the phone and the codes is handled with `admin reset-password` (`docs/first-admin.md`).
