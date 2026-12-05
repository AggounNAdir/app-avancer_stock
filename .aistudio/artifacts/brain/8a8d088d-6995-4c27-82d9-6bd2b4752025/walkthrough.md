# Security Summary

**Reviewed Files**: 14  
**Issues Resolved**: 6

### Issues Resolved

| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Read-Only Write Guards | `src/server/routes/bureauApi.ts` | 69–78, 150, 430, 540, 579, 608, 675, 730, 1369, 1496, 1718 | Several mutating bureau endpoints (products, special pricing, suppliers, purchase orders, invoices, payments) lacked `forbidReadOnly`, allowing a `lecture_seule` user to create or modify data. | High | Fixed | Added a router-level write-guard middleware for `lecture_seule` on all mutating `/api/bureau/*` routes (except the read-only query `POST /analyse-produits`) plus explicit `forbidReadOnly` checks on each route. |
| Vulnerable Spreadsheet Dependency | `src/components/ImportProduitsModal.tsx`, `package.json` | 1–3, 129–308 | Product Excel/CSV import relied on `xlsx@0.18.5`, which carried high-severity Prototype Pollution and Denial-of-Service risks when parsing user-uploaded files. | High | Fixed | Removed `xlsx`, replaced `.xlsx` reading/writing with `read-excel-file/browser` and `write-excel-file/browser`, added a bounded iterative CSV parser, safe prototype-free row objects (`Object.create(null)`), 10 Mo file size limit, and 5,000-row cap on client and server. |
| Browser Storage of Auth Tokens | `src/App.tsx` | 87–203 | Bureau and Client Portal bearer tokens were persisted in `localStorage`, exposing active session tokens to any script running in the page origin. | Medium | Fixed | Switched session token storage strictly to React in-memory state (`useState`), removed `localStorage` session persistence, and purged any legacy stored session keys on load and logout. |
| Missing Server-Side Token Revocation on Logout | `src/server/security.ts`, `src/server/routes/portalApi.ts` | 67–106, 278–297 | Signing out only cleared client state; an intercepted JWT remained accepted by the backend until its 60-minute expiration. | Medium | Fixed | Added unique `jti` claims, an in-memory revoked-token registry checked during `decodeAccessToken` / `decodeAdminToken` / `decodeVendeurToken`, and a `POST /api/portal/auth/logout` endpoint called automatically on sign-out. |
| Weak Client & Reset Password Minimums | `src/server/routes/bureauApi.ts`, `src/server/routes/bureauExtrasApi.ts` | 641–647, 714–721, 2000, 3624–3629 | Client portal accounts could be created or updated with arbitrarily short passwords, and admin password resets accepted 6-character passwords without forcing a password change on next login. | Medium | Fixed | Enforced a minimum of 8 characters for client portal passwords and user creation/reset, and flagged reset accounts with `doit_changer_mdp = 1` so users must set a 12-character password on next sign-in. |
| Proxy IP & HTTP Header Hardening | `server.ts`, `src/server/routes/bureauExtrasApi.ts` | 23–34, 3457, 3470 | Express did not trust `X-Forwarded-For` behind reverse proxies (weakening per-IP login rate limiting) and lacked standard MIME-sniffing / referrer headers. | Low | Fixed | Enabled `trust proxy` (`1`), disabled `X-Powered-By`, and added `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` headers without breaking iframe preview. |

### Safeguards Verified

| Area | File | How It's Protected |
|---|---|---|
| Password Hashing & Timing Protection | `src/server/security.ts` | Passwords are hashed with `bcryptjs` (cost 10), and unknown accounts still run a dummy `bcrypt.compareSync` check to prevent user enumeration timing leaks. |
| Forced Default Password Rotation | `src/server/routes/portalApi.ts` | Seed accounts start with `doit_changer_mdp = 1` and require changing to a 12+ character password different from the old one and username before accessing `/api/bureau/*`. |
| Login Brute-Force Rate Limiting | `src/server/security.ts`, `src/server/routes/portalApi.ts` | Enforces 8 failures per account+IP and 30 failures per IP within 15 minutes (`HTTP 429`) and logs failed admin attempts to `journal_audit`. |
| Parameterized PostgreSQL Queries | `src/server/db/postgres.ts` | All SQL operations use bound parameters (`$1`, `$2`, ...), preventing SQL injection. |
| Backup Path Confinement | `src/server/routes/bureauExtrasApi.ts` | Backup filenames are validated with a strict regex and verified with `path.resolve` + `path.sep` boundary checks before filesystem read/write/delete. |
| Automated Security Regression Suite | `src/server/security.test.ts` | Verifies `lecture_seule` write blocking across mutating routes, server-side logout token revocation, and password length enforcement (`npm test`: 46/46 passing). |

## PoC Verification

### 1. Read-Only Account Attempting Product Creation / Modification

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Write Authorization |
| Impact | High |
| Affected File | `src/server/routes/bureauApi.ts:69-78` |
| Test Scenario | `POST /api/bureau/produits` with valid Bearer token for a `lecture_seule` user and payload `{"designation": "Produit interdit"}` |

#### How It Was Fixed
Added both a router-level write-guard middleware right after `requireAdminUser` and explicit `forbidReadOnly(req, res)` checks inside all mutating handlers in `bureauApi.ts`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `bureauRouter` and passes `requireAdminUser` (`portalApi.ts:113`) | `req.adminUser` populated with `role: 'lecture_seule'` |
| 2 | Reaches global write-guard middleware at `bureauApi.ts:69` (`POST` and path !== `/analyse-produits`) | Calls `forbidReadOnly(req, res)` (`bureauApi.ts:60`) |
| 3 | Middleware sends `403 {"detail": "Action non autorisée en lecture seule."}` and returns early | **Handled Safely** (verified in `security.test.ts`) |

---

### 2. Reuse of Logged-Out Session JWT

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Token Revocation on Logout |
| Impact | Medium |
| Affected File | `src/server/security.ts:67-106`, `src/server/routes/portalApi.ts:278-297` |
| Test Scenario | Call `POST /api/portal/auth/logout` with an active admin JWT, then replay `GET /api/bureau/me` with the same JWT |

#### How It Was Fixed
Added a SHA-256 token digest blacklist (`revokedTokens`) checked inside `decodeAdminToken` / `decodeAccessToken` / `decodeVendeurToken`, cleared automatically after token expiry, and hooked into `POST /api/portal/auth/logout` and `handleLogout` in `src/App.tsx`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/portal/auth/logout` extracts Bearer token (`portalApi.ts:279`) and calls `revoquerToken(token)` (`security.ts:81`) | Token digest stored with its `exp` timestamp; `DECONNEXION` written to audit log |
| 2 | Subsequent `GET /api/bureau/me` enters `requireAdminUser` -> `chargerAdmin` -> `decodeAdminToken(token)` | `estTokenRevoque(token)` (`security.ts:96`) returns `true`; `decodeAdminToken` returns `null` |
| 3 | `chargerAdmin` (`portalApi.ts:85`) rejects request with `HTTP 401` | **Handled Safely** (verified in `security.test.ts`) |

---

### 3. Malicious / Prototype-Polluting Headers in Uploaded Excel/CSV File

#### Summary
| Field | Value |
|---|---|
| Issue Type | Vulnerable Spreadsheet Parser & Prototype Key Injection |
| Impact | High |
| Affected File | `src/components/ImportProduitsModal.tsx:129-143`, `262-310` |
| Test Scenario | Uploading a crafted `.xlsx` / `.csv` containing a column header named `__proto__` or `constructor`, or uploading a >10 Mo / >5000-row spreadsheet |

#### How It Was Fixed
Removed `xlsx@0.18.5`, parsed `.xlsx` with `read-excel-file/browser` and `.csv` with an iterative parser, enforced 10 Mo and 5,000-row caps, built row maps with `Object.create(null)`, and used `Object.prototype.hasOwnProperty.call(HEADER_ALIASES, norm)` before mapping columns.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `handleFileChange` checks `file.size <= 10 Mo` and rejects binary `.xls` (`ImportProduitsModal.tsx:262-272`) | Oversized or legacy binary files stopped before parsing |
| 2 | `readSheet` / `parseCsvText` yields matrix rows sliced to `MAX_IMPORT_ROWS` (`5000`); row objects created with `Object.create(null)` (`line 294`) | Prototype chain absent on row objects |
| 3 | `mapRawRow` checks `Object.prototype.hasOwnProperty.call(HEADER_ALIASES, norm)` (`line 132`) | `__proto__` / `constructor` headers ignored; **Handled Safely** |
