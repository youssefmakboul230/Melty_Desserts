# Milestone 10: production readiness (8 December 2026)

**Status: not launched.** Launch needs the owner's actions below and final approval.

## Done and checked
| Task | Result |
|---|---|
| Cloudflare deployment | Live on `workers.dev`, deploys from `main` |
| HTTPS and security headers | HTTP redirects; HSTS, CSP, frame, type and referrer headers present |
| Supabase settings | Public sign-up off; advisors show only intentional notices (permission-checked functions, three server-only tables) and leaked-password protection (paid plan) |
| Database migrations | Live schema matches the files: 53 tables with grants, 96 policies, 50 functions (`compute_quote` differs only by missing code comments, see Milestone 9) |
| Storage permissions, payment workflows | Covered in [Milestone 9](MILESTONE-9.md) |
| Monitoring and errors | `/api/health` also checks the database (503 when degraded); server errors are logged with a reference code; error pages for shop, admin and root |
| Smoke test | `npm run smoke` |
| Backup | `npm run backup`; first backup taken by the owner (53 tables, 11 files, no problems). Restoring has not been rehearsed |
| Scheduled job | `CRON_SECRET` set; a run observed succeeding. All automatic retention rules are off |
| Documentation | [Technical](ARCHITECTURE.md) · [Deployment](DEPLOYMENT.md) · [Admin guide](ADMIN-GUIDE.md) · [Maintenance](MAINTENANCE.md) |

## Not done
| Item | Waiting for |
|---|---|
| WhatsApp production integration and real notifications | Meta account is locked |
| Own domain | Owner (optional; steps in the deployment guide) |
| Removal of test orders, screenshots, test accounts and demo products | Owner's approval |
| **Manual order entry by staff** (specification section 7). The database accepts it; there is no admin screen | To be built |

## Acceptance criteria (specification section 23)
| Area | State |
|---|---|
| Customer website | Verified in Milestone 9 |
| Cash on delivery | Verified, except the customer actually receiving the WhatsApp confirmation |
| InstaPay | Verified for website proofs; proof by WhatsApp and notifications covered by automated tests only |
| Order management | Status, cancellation and history verified; **manual entry missing**; notifications not verified live |
| ERP | Verified |
| WhatsApp | Signature, duplicates and media covered by automated tests; **not verified with Meta** |
| Customer analytics | Verified on test data |
| Storage and database | Verified; automatic retention rules are off until the owner enables them |
| Security | No unresolved Critical or High findings; no third-party penetration test |
| Deployment | Verified |

A page-by-page review of the whole project against the specification follows this milestone.
