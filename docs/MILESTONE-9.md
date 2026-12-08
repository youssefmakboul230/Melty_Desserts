# Milestone 9: QA and security assessment (7–8 December 2026)

## What kind of testing this was
| Type | Done | Notes |
|---|---|---|
| Code review | Yes | Every server action, API route, upload path, token and redirect helper |
| Automated scanning | Partly | `npm audit`, secret search over git history and built assets, Supabase security and performance advisors, TypeScript, ESLint. **OWASP ZAP and a dedicated SAST tool were not run** |
| Dynamic testing | Yes | Browser journeys on a production build against the live database; read-only probes of the deployed site |
| Penetration testing | Limited | Access-control attacks (every table, privileged function and storage bucket) ran on an **isolated copy** of the database built from the same migrations, not on the live one. No third-party penetration test has been done |

The isolated copy matches the live database: 52 tables with their grants and 96 policies are identical, and 48 of 49 functions are byte-identical. The 49th (`compute_quote`) differs only by missing code comments.

## QA results
- Unit and database tests: all passing (see `npm test`), including the new `tests/db/attack.test.ts` and `tests/db/rate-limit.test.ts`.
- Cash on delivery: confirmed at once, stock reserved, notification queued, visible in the ERP.
- InstaPay: waits for payment; a 6 MB screenshot is accepted and stored unchanged with no public address; a file over 10 MB is refused; preparation is not offered before verification; admin verification confirms and logs.
- Cancellation: record and history kept, audit entry written, stock returned.
- Concurrency: three parallel submits of one checkout make one order; of four parallel orders for the whole stock exactly one succeeds.
- 58 admin pages (29 in two languages) and 22 public pages render; no sideways scroll on a phone; no script errors; nothing blocked by the content security policy.
- Server response from the live site: about 0.2–0.35 s for home, shop and checkout (single requests from one location, not a load test).
- Storage management journeys: covered in Milestone 8.

### Not tested
- Real WhatsApp sending and receiving (the Meta account is locked; webhook signature, duplicate events and media handling are covered by automated tests only).
- Load testing, and large catalogues.

## Findings
| # | Title | Severity | Component | Status |
|---|---|---|---|---|
| 1 | Payment screenshots could not be uploaded above 1 MB, then above about 8–10 MB on the live Worker | High (availability) | proof upload | Fixed; retested on the live site (9.9 MB accepted) |
| 1b | On the deployed site browser code had no Supabase settings, so uploads from the browser failed (product photos included) | High (availability) | build configuration | Fixed with a public-only `.env.production`; retested on the live site |
| 2 | Nothing limited one sender ordering with many phone numbers | Medium | checkout, sign-in, tracking | Fixed in code; **active only after the migration is applied** |
| 3 | The site answered over plain HTTP | Medium | Worker entry | Fixed; live site now redirects (308) |
| 4 | No Content-Security-Policy | Low | headers | Fixed, retested |
| 5 | A double submit returned an error instead of the order | Low | checkout | Fixed, retested |
| 6 | Contact page scrolled sideways on phones | Low (UI) | contact page | Fixed, retested |
| 7 | Public sign-up is enabled in Supabase Auth | Low | Supabase settings | **Open: owner action** |
| 8 | Staff sign-in has no second factor | Low | authentication | Open, recommendation |
| 9 | 4 moderate advisories in `terser` | Low | build tooling only | Accepted; the offered fix breaks the adapter |
| 10 | Health endpoint reported whether the server key works | Info | `/api/health` | Fixed |
| 11 | Escaping in the home page structured data did nothing (constant data) | Info | home page | Fixed |
| 12 | Leaked-password protection is off | Info | Supabase | Accepted: needs a paid plan |
| 13 | A local OpenNext build copies `.env.local` into the server bundle | Info | build | Accepted: deploy only through Workers Builds |
| 14 | Anyone can see an order's progress by its number (no personal data) | Info | tracking | By design |

### Details of fixed and open items
1. **Upload limit.** *Reproduce:* send an InstaPay screenshot larger than 1 MB. *Impact:* most phone screenshots rejected, orders stuck unpaid. *First fix:* raise the request body limit to 11 MB. That was not enough: on the deployed Worker 8 MB succeeded but 9.8 MB never got an answer. *Final fix:* the browser now sends the screenshot straight to private storage through a one-file upload link (issued only to the holder of the order link, while the order waits for payment, at most 6 files per order); the server then reads it back, checks the real file type and size, and records it. Files that fail the check are removed. *Retest:* 9.9 MB accepted byte for byte, a disguised file refused and removed. Staff attaching a screenshot by hand still sends it through the Worker, so very large files (over about 8 MB) may fail there; WhatsApp images are far smaller.
1b. **Browser settings.** *Reproduce:* on the live admin, add a product photo. *Impact:* products could not get photos on the live site (present since the first deployment; earlier browser tests ran locally, where `.env.local` supplies the values). *Fix:* the public values are now available at build time. *Retest:* live upload of a payment screenshot and of a product photo after deploy.
2. **Rate limit.** *Reproduce:* place many cash orders with invented numbers. *Impact:* stock reserved by fake orders, messages sent to strangers. *Fix:* per-visitor limit (hashed address, expires in a day) for orders (15/hour), sign-in (20/15 min), password reset (5/hour), tracking by phone (30/10 min). If the limiter is unavailable the action is allowed. *Retest:* database tests; not yet exercised on the live site. A determined attacker with many addresses can still get through.
3. **HTTP.** *Reproduce:* request `http://…/en`, get 200. *Impact:* first visit can be read or altered on a hostile network. *Fix:* permanent redirect to HTTPS. HSTS was already sent.
4. **CSP.** *Impact:* injected markup could load foreign resources. *Fix:* allow only this site, Supabase and OpenStreetMap; no framing. Inline scripts are still allowed because Next.js needs them, so this is not a complete defence against script injection (none was found; React escapes output).
7. **Sign-up.** *Reproduce:* call the Auth sign-up endpoint with the publishable key. *Impact:* strangers can create accounts. They get no permissions and see no data (tested), but the site has no customer accounts, so there is no reason to allow it. *Fix:* Supabase → Authentication → Sign In / Providers → turn off "Allow new users to sign up". Adding staff from the admin keeps working.

## Production readiness
No unresolved Critical or High findings. Before opening to customers:
1. Apply `supabase/migrations/20261212100000_rate_limits.sql`.
2. Turn off public sign-up.
3. Remove test data and demo products, including 10 test payment screenshots (about 69 MB) left by these runs.
4. Finish WhatsApp when Meta unlocks the account.
