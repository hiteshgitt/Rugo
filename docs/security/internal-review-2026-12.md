# Internal security review, December 2026

An internal pass before the independent review the pilot needs. It does not replace that review.

## Fixed in this review

| #   | Finding                                                                                                                                                                                                                                   | Risk                                                                                                   | Fix                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Staff sign-in rate limits read the client IP from `X-Forwarded-For`. Behind Cloudflare a client can add its own value; the header then holds two addresses, Better Auth trusts neither, and every sign-in shares one bucket of 5 a minute | Anyone could keep staff from signing in                                                                | `CLIENT_IP_HEADER=cf-connecting-ip` on deployments behind Cloudflare. Cloudflare sets that header itself, so it cannot be faked through it |
| 2   | One signed-in customer could open as many app calls as there are lines                                                                                                                                                                    | All lines busy for everyone; free model quota used up                                                  | The voice gateway allows one call per account at a time (closes the second with code 1008; the app says so)                                |
| 3   | `APP_TEST_PHONES` (fixed-code sign-in) is set on the public demo                                                                                                                                                                          | Fine for made-up data; a real deployment with it set lets anyone who learns the code into that account | The web app logs a warning at start on any public address. Added to the go/no-go list                                                      |
| 4   | Mobile build tooling: `cross-spawn` advisory (critical, Windows batch files only, not in the shipped app)                                                                                                                                 | Low                                                                                                    | Updated to 7.1.2                                                                                                                           |

## Checked and fine

- **Every API route** goes through a wrapper: staff (session, MFA, same origin), customer link (token, same origin), app (bearer token, never a staff session), webhook (signature; the simulated ones answer 404 outside simulation). Health and Better Auth's own handler are the only exceptions.
- **Staff sign-in**: no self sign-up, 12-character passwords, MFA required for every staff API and page, disabled users cannot get a session, failed sign-ins audited without the email.
- **App sign-in**: codes kept as HMACs with a server secret, 5 tries per code, 3 codes per number per 15 minutes, session tokens kept as hashes, erased accounts never authenticate.
- **Ownership**: another customer's request, quotes or approval looks exactly like one that does not exist.
- **Shop links**: 256-bit tokens stored as hashes, revocable, 200 prices a day per link, reads rate-limited.
- **Links from web results** are only ever `https://` search-result URLs; the app opens only `https://` and `tel:` from the call page.
- **Voice gateway**: signed one-minute tickets, origin checked, 256 KB message limit, 10-minute call cap, caller details cleaned before reaching the model's instructions.
- **Headers**: nonce-based CSP, HSTS, nosniff, same-origin referrer, microphone only on the two call pages, no `X-Powered-By`.
- **Secrets**: Gemini keys sent in headers (the Live socket needs the URL; its errors do not print it); log redaction covers tokens, phones, emails, codes. Telegram errors print the HTTP status only.
- **Dependencies**: `pnpm audit --prod` clean.

## Before real customers

1. **SMS cost abuse**: sign-in codes are limited per number, not per device or IP. Once a real SMS sender is connected, add a per-IP limit (using `CLIENT_IP_HEADER`) and a daily cap on codes sent.
2. **Remove `APP_TEST_PHONES`** from any deployment real customers use.
3. **In-memory limits** (list and bill reads, list comparisons) reset when the web app restarts and are per instance. Move them to the database before running more than one instance.
4. **Call tickets** can be reused for their one minute. Low risk now that each account has one call at a time; make them single-use when moving off one server.
5. **Mobile `minimatch` advisory** (moderate, build tooling) goes away with the next Expo SDK update.
6. The independent review should cover the voice gateway and the prompt-injection surface (web search text reaches Gemini; its answers are held to a schema and prices must appear in the page text).
