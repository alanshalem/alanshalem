---
name: security-audit
description: "The security audit for this repo: run the SafeVibe 62-item vulnerability checklist over the code and configuration, verify the extra minimums (auth cookies, CSP/HSTS headers, webhook signatures, magic-byte uploads, internal-route protection, OWASP ASVS level 1, secret rotation), and confirm the repo's own gates (gitleaks, pnpm audit, vulnerable NuGet packages, Trivy, hardened containers). Use when reviewing code or configuration for security, adding an endpoint, upload, auth flow, dependency or infra change, or before a release."
---

# Security audit

## The audit

Run the **SafeVibe** checklist (a 62-item list of the high-risk vulnerabilities of AI-generated applications) over the
code and configuration, then the extra minimums below, then the repo's own automated gates. Classify every finding as
**Confirmed**, **Likely** or **Not Applicable**; assume no framework, auth provider or infrastructure that is not
shown; cite line numbers.

The 62 items, grouped to work through quickly (each with a rule: classification + exploit path if Confirmed/Likely):

- **Rate limiting and abuse:** missing API rate limiting (1), unrestricted bot registration (2), AI-automated CAPTCHA
  bypass (54).
- **Secrets and keys:** exposed API keys in repos (3), privileged secrets in frontend bundles (4), leaked secrets in
  git history (17), missing secrets rotation (49), weak JWT secret constants (53), weak randomness in security
  contexts (62).
- **Dependencies and supply chain:** outdated dependencies (5), missing dependency lockfiles (26), AI dependency
  hallucination (33), dependency confusion (56), insecure IaC (32).
- **Credentials and auth:** hardcoded default credentials (6), missing MFA (24), plaintext password storage (29),
  unverified JWT signatures (48), timing-based information disclosure (50), JWT algorithm confusion (51), unicode case
  mapping collisions (52), client-side cryptographic signing (20), homebrewed cryptography (21).
- **Authorization and object access:** missing RLS (7), insecure RPC parameter exposure (30), missing route-level
  authorization (42), unprotected attribute injection (45), BOLA/IDOR (46), middleware security bypass (59), type
  juggling (57).
- **Input and injection:** client-side input validation only (12), unsanitized DOM injection/XSS (22), path traversal
  (25), SSRF (37), unsanitized LLM integration/prompt injection (38), prototype pollution (39), NoSQL injection (58),
  insecure object deserialization (18), dynamic code execution/eval (55).
- **Sessions, cookies and CORS:** insecure session storage (13), wildcard CORS (14), missing CSRF protection (16).
- **Errors and logs:** verbose error information leakage (9), sensitive data exposure in logs (23).
- **Network and TLS:** public `.git` directory exposure (10), missing HTTP security headers (35), unencrypted traffic
  (40), open redirect (61).
- **Files and uploads:** unrestricted file uploads (15), insecure temporary file creation (60), public cloud storage
  buckets (43), unencrypted sensitive data at rest (44).
- **Runtime and infra:** debug mode in production (11), overprivileged container execution (27), missing CSP (28),
  fragile networking/DoS (19), unbounded payload processing (31), memory safety violations (36), AI-induced race
  conditions (41), publicly exposed database port (47), shared environment infrastructure (8).

Fix immediately anything confirmed: exposed secrets, CORS, HTTP headers, injections, container permissions, Swagger
exposure in production, and input validation.

## The extra minimums (beyond the SafeVibe list)

- **Auth:** `__Host-` cookies with `Secure`/`HttpOnly`/`SameSite`; login rate limit; session invalidation (epoch);
  CSRF on cookie forms (`X-Requested-With` or a token).
- **Headers:** CSP without `unsafe-inline` where possible, HSTS with preload, `frame-ancestors 'none'`,
  `Referrer-Policy`.
- **Webhooks:** verified signature (Mercado Pago), idempotency, and never rely on the webhook alone (Ting: Mercado
  Pago sent no webhook; the app polls the subscription state on open and every 10 minutes).
- **Uploads:** magic-byte validation, size limits, EXIF metadata removed, never serve uploaded HTML.
- **Internal routes** (`/api/internal`): blocked at the proxy and protected by a token.
- **OWASP ASVS level 1** as the minimum reference, plus a light DAST (ZAP baseline) against staging.
- **Secrets:** documented rotation; Dokploy and GitHub keys with least privilege; no orphan secrets (`gh secret list`).

## The audit log and the public beacon

- Every admin mutation and login is a line of `audit_log`, in the same transaction as the change, with sensitive keys and
  texts masked and the client IP from the trusted proxies; a coverage test walks the route table. Never log request bodies.
- `POST /api/reads` is public: rate limited per IPv4 address or IPv6 /64, body capped at 1 KB, an `Origin` header that is not the site's refused, believes only `Sec-Fetch-Site: same-origin`, honours Do Not Track and
  Global Privacy Control, answers 204 to everything, stores a number per post and day and nothing about the reader.

## What this repo already implements

`docs/README.md` "Security (what is implemented)" is the source of truth. In short: `__Host-admin` session cookie with
epoch invalidation, PBKDF2-SHA256 password hashes, `X-Requested-With` CSRF, per-IP login rate limit on the real IP,
magic-byte upload validation with SVG rasterized (never stored/served), no raw HTML in Markdown, Temml `trust: false`,
`/api/internal` Bearer + blocked by Caddy, containers with `no-new-privileges`/dropped capabilities/read-only
filesystems/non-root users/pinned digests, and a failed build never touching the published site.

## The automated gates

Run these before calling the audit done (CI runs them too; `pnpm ci:local` reproduces the jobs):

```bash
pnpm ci:local                 # node, dotnet, infra and security, in order
pnpm audit --prod --audit-level high
# gitleaks over the full history (fails if it scanned no commit) — part of pnpm ci:local security
# dotnet list package --vulnerable --include-transitive — part of pnpm ci:local security
```

CI additionally builds the three production images and scans them with Trivy (CRITICAL/HIGH with a published fix
fails). Every action is pinned by SHA, every image by digest, and checkouts drop the token
(`infra/test/workflow-security.test.ts`). Never read, print or commit a secret: `.env`, `infra/.env.example` values,
user-secrets, tokens, or real password hashes.

## Checklist

- [ ] The SafeVibe 62 items were classified (Confirmed / Likely / Not Applicable) with line numbers.
- [ ] Confirmed findings fixed; the extra minimums (auth, headers, webhooks, uploads, internal routes, ASVS) checked.
- [ ] `pnpm ci:local` green; `pnpm audit` and the vulnerable-package scan clean; gitleaks scanned the history.
- [ ] No secret was read, printed or committed; any exposed secret was rotated, not just deleted.
- [ ] A new endpoint, upload, auth flow or dependency change came with its own security consideration and test.

## Anti-patterns seen here

- Deleting a committed secret from the tree and calling it done (it stays in git history: rotate it, then scrub).
- Returning raw exceptions to the client (logs get the stack trace, the client gets a generic message).
- Wildcard CORS or `dangerouslySetInnerHTML` with unsanitized input instead of the renderer's escaped output.
- Trusting the webhook alone when the provider can silently not send it (Mercado Pago on Ting).
