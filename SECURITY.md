# Security Policy

## Supported versions

Security fixes are applied on the default branch (`main`). This project is primarily intended for **local, single-developer** use.

## Reporting a vulnerability

Please report security issues through [GitHub Private Vulnerability Reporting](https://github.com/poteto317/draw-my-map/security/advisories/new).

Do **not** open a public Issue for problems that could lead to credential abuse, quota theft, or remote exploitation.

## Local credentials and deployment

- Store Cloudflare credentials only in `client/.env.local`. Never commit them.
- Prefer an API token scoped to **Workers AI** only (avoid account-wide tokens).
- The illustration API (`POST /api/illustrations`) requires an allowed `Host` (localhost, 127.0.0.1, [::1], plus comma-separated hostnames in `ILLUSTRATION_ALLOWED_HOSTS`) and `application/json` (charset allowed). When present, the `Origin` host must match `Host` including the port and `Sec-Fetch-Site` must be `same-origin`. Failures return 403 `forbidden` before reading the body or calling Cloudflare. Clients can omit both browser headers. There is **no authentication or rate limiting**. Do **not** deploy publicly with credentials configured.
- The AI assist API (`/api/ai-assist/*`) also has **no authentication or rate limiting** (it only rejects requests whose `Host` is not in an allowlist — `localhost`, `127.0.0.1`, `[::1]`, plus `AI_ASSIST_ALLOWED_HOSTS` — and cross-site browser requests via `Origin`, `Sec-Fetch-Site`, and `Content-Type` checks). Do **not** deploy this app to a public URL with `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` configured. If a key may have leaked, **revoke it and create a new one** in the provider's console. See `docs/setup/ai-assist-setup.md`.
- The rate limits of the share view and comment APIs, of the server STT API (`/api/stt/*`), and of the CSP report API (`/api/csp-report`: 60 requests per minute per IP and 300 in total, counted per server process) are keyed by client IP. If `TRUSTED_IP_HEADER` is not set, no forwarding header (such as `CF-Connecting-IP` or `X-Forwarded-For`) is trusted, and all clients share a single rate-limit bucket. Before deploying to a public URL, **set `TRUSTED_IP_HEADER`**, and make sure the app can be reached only through the proxy that sets that header (no direct connections to the app). See section 7.3 of `docs/specifications/api.md` for the values for each deployment path. While it is unset, all clients share the 60-per-minute per-IP bucket of the CSP report endpoint, so reports can be dropped; check the setting on production before using reports to decide whether to enforce the policy.
- IPv6 clients share a bucket per /64. IPv4-mapped addresses share the corresponding IPv4 bucket. Each in-process limiter holds up to 10,000 active keys by default. If it remains full after expired entries are removed, requests requiring a new key receive HTTP 429 even on first use. Existing buckets retain their limits. For multiple instances, enforce aggregate limits at the proxy across all instances.
- If this repository became public, or credentials may have appeared outside git (chat, screenshots, shared machines), **rotate the Cloudflare API token** and revoke the old one.

## Dependency version policy

### next-auth (Auth.js)

`next-auth` is pinned to an exact version in `client/package.json` (no `^` or `~` range). `client/package.json` is the source of truth for the current version; this section intentionally does not repeat the version number. `@auth/core` is an exact dependency of `next-auth`, so it is pinned together with it. The dependencies of `@auth/core` itself (such as `jose`, `oauth4webapi`, and `@panva/hkdf`) use ranges and can move whenever the lockfile changes, so check them in every lockfile diff.

Why: there is no stable 5.0.0 release yet, and beta releases may include breaking changes. Authentication (Google sign-in, and identifying the owner and participants of shared and collaborative maps) must not be broken by an unreviewed update.

How updates are noticed:

- Primary: Dependabot alerts and Dependabot security update pull requests for `next-auth` and `@auth/core` (based on GitHub Security Advisories). Receive alert notifications by watching this repository on GitHub (Watch → Custom → Security alerts).
- Secondary: Dependabot version update pull requests. They may not arrive (for example, while `open-pull-requests-limit` is reached), so do not rely on them alone.
- Upstream releases: watch the releases of [nextauthjs/next-auth](https://github.com/nextauthjs/next-auth) on GitHub (Watch → Custom → Releases).

Do not add `next-auth` or `@auth/core` to `ignore` in `.github/dependabot.yml`, so that update pull requests keep signaling new versions. Do not merge a Dependabot pull request for `next-auth` as is; verify it with the steps below first. For a Dependabot pull request, run steps 1 and 3 to 6 on its branch; run step 2 only if its lockfile diff does not meet step 3. After checking out the branch, run `npm ci` before step 3.

Update steps (run commands in `client/`):

1. Read the upstream changelog (release notes) and the GitHub Security Advisories to check for breaking changes and security fixes. Run `npm audit --omit=dev` and check the findings for `next-auth`, `@auth/core`, and their dependency tree.
2. Run `npm install next-auth@<version> --save-exact`.
3. Check the lockfile changes with `git fetch origin && git diff --merge-base origin/main -- package-lock.json` (it compares the working tree with the branch point, so both uncommitted and committed changes are included):
   - Only packages in the `next-auth` dependency tree may change. To check a package, use `npm explain <package>` or look under `next-auth` in `npm ls --all` (peer dependencies shown as `deduped`, such as `next` and `react`, are not part of the tree).
   - If anything else changes, find the cause and do not include unintended updates.
   - A package removed from the lockfile cannot be checked with `npm explain` after the update, so check that it was in the `next-auth` tree before the update (for example, with `npm ls --all` on `main`).
   - For each package that moved, check its publish date with `npm view <package>@<version> time`. Do not accept a version published within the last 7 days without a reason (such as a fix for a GitHub Security Advisory); 7 days is a guideline, not a strict rule.
   - Include the dependencies of `@auth/core` (such as `jose`) in these checks.

   Then, run `rm -rf node_modules && npm ci`.
4. Run `npm run verify`.
5. Test in a real browser: run AP-01 (Google sign-in and starting a share), AP-02 (view link), AQ-01 (sign in, then post and resolve a comment), and AR-01 (collaborative editing in two browsers) in `docs/testing/browser-test-cases.md`, and also check signing out (including that the owner and participants are identified correctly). See `docs/setup/share-setup.md` for the required setup.
6. Open a pull request (if there is none yet) and write the results of steps 4 and 5 in its description. For the local verification that takes the place of CI checks, see [section 1.4 of the developer guide](docs/development/developer-guide.md#14-github-actions-とローカル検証).

When the stable 5.0.0 release is published, upgrade with the same steps and keep the exact pin.

Auth.js is now part of Better Auth. Migrating to another library (such as Better Auth) will be decided in a separate task.

## Response headers

`client/next.config.ts` adds the following headers to every response (`client/src/config/securityHeaders.ts`):

- `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'` (clickjacking protection; the app is never embedded in an iframe)
- `X-Content-Type-Options: nosniff`
- `Permissions-Policy: microphone=(self), camera=(), geolocation=()` (the microphone is used only by voice input)
- `Strict-Transport-Security: max-age=63072000` (ignored by browsers over plain HTTP, so local development is not affected)

`X-Powered-By` is disabled. Pages whose URL contains a plain token (`/collab/...`, `/share/...`) also send `Referrer-Policy: no-referrer`. A global `Referrer-Policy` is intentionally not set, because headers from `next.config.ts` take precedence over headers set by route handlers, and the share API handlers already send `no-referrer`. A full Content Security Policy (script/style restrictions) is not enforced yet. Pages (everything except `/api`, `/_next/static`, `/_next/image`, and `/favicon.ico`) also send `Content-Security-Policy-Report-Only`, which `client/src/proxy.ts` sets on each request (`client/src/config/contentSecurityPolicy.ts`). It only reports violations and blocks nothing, and it allows inline scripts (`'unsafe-inline'`), so it does not detect injected inline scripts. Reports are received by `POST /api/csp-report` (no authentication), which logs only allow-listed fields on one line, never the request body, tokens, or query strings.
