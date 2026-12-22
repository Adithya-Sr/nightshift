# Night shift report

**22 December 2026, 07:52 UTC** · Finished

This night was started by hand on 22 December 2026, 07:52 UTC. It ran the Scanner, the Fixer and the Gatekeeper, with 2 hand-offs between agents, in 5 h 20 min, of which it was active for 5 h 20 min. It checked PR #3 by Adithya-Sr, PR #4 by Adithya-Sr and PR #5 by Adithya-Sr. The crew found 38 new problems, merged 16 fixes, couldn't fix 12 and sent 10 to you. The crew was interrupted 1 time, and Omega picked the work up where it stopped. 22 problems are open in total.

## At a glance

| Agent runs | Steps completed | Hand-offs | Recoveries | Automatic restarts | Found | Merged | Fix failed | Sent to you | Waiting for approval | Open now |
|---|---|---|---|---|---|---|---|---|---|---|
| 3 | 11 | 2 | 1 | 0 | 38 | 16 | 12 | 10 | 0 | 22 |

| Time | This night, in UTC |
|---|---|
| Active time of the night | 5 h 20 min |
| Time without activity | 21 s |
| Scanner, 1 run | 7 min 36 s |
| Fixer, 1 run | 4 h 40 min |
| Gatekeeper, 1 run | 32 min 16 s |
| Interruption 1 | interrupted at 09:31, Omega resumed at 09:31, 1 attempt repeated, nothing lost |

## Merged

| Finding | Problem | Where | Pull request |
|---|---|---|---|
| `cve-44024396f8d9` | Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation. | `.github/workflows/sonar.yml:25` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-9b56b9a72dde` | Make sure that enabling CORS is safe here. | `backend/src/app.ts:21` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-2e38d9fc6a25` | Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage. | `backend/src/routes/restaurants.ts:41` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-bace4e752fe4` | Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service. | `backend/src/validation.ts:34` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-92525e7d02bf` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `backend/src/routes/restaurants.ts:38` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-99a54ca7e124` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:170` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-9ebb289ada55` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:197` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-8203a9236cdd` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/menu/page.tsx:176` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-d8f0c1223f9f` | Add an explicit "type" attribute to this button. | `frontend/src/components/address-form.tsx:50` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-ac580cb6df95` | Add an explicit "type" attribute to this button. | `frontend/src/components/auth-form.tsx:56` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `cve-495b28825322` | Add an explicit "type" attribute to this button. | `frontend/src/components/discover.tsx:69` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `flaky-test-f4ac46483aa1` | "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others | `backend/test/delivery.test.ts` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `code-bug-0553a738b2c6` | SQL injection through the `sort` parameter on GET /api/restaurants | `backend/src/routes/restaurants.ts:70` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `code-bug-568025efad2a` | Open redirect in /api/restaurants/:id/share via the `next` parameter | `backend/src/routes/restaurants.ts:96` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `code-bug-a6687bb65b85` | Stored XSS: review comments are rendered as raw HTML on the restaurant page | `frontend/src/app/restaurants/[id]/page.tsx:214` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |
| `code-bug-3006269b3a7b` | Open redirect after sign-in: `destination()` can return a protocol-relative path like `//evil.com` | `frontend/src/lib/session.tsx:42` | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) |

## Waiting for your approval

None.

## Gate failed, sent back for another attempt

None.

## Needs you

| Finding | Problem | Where | Pull request | Why |
|---|---|---|---|---|
| `cve-1f3c7d928fc5` | Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator. | `backend/src/routes/restaurants.ts:42` | - | couldn't reproduce: the finding may be wrong |
| `cve-eb927efc68ca` | Remove this conditional structure or edit its code blocks so that they're not all the same. | `backend/src/services/orders.ts:185` | - | couldn't reproduce: the finding may be wrong |
| `code-bug-b32e5781250c` | Delivery test asserts timing within 5 ms while polling every 5 ms, so it fails randomly (unconfirmed) | `backend/test/delivery.test.ts:23` | - | couldn't reproduce: the finding may be wrong |
| `cve-a2caa9c40431` | Correct one of the identical sub-expressions on both sides of operator "&&" | `backend/src/services/summary.ts:12` | [#30](https://github.com/Adithya-Sr/restaurant-demo/pull/30) | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `cve-98799b643532` | Add an initial value to this "reduce()" call. | `backend/src/services/summary.ts:15` | [#30](https://github.com/Adithya-Sr/restaurant-demo/pull/30) | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-52745269f484` | Order summary is fetched once and goes stale while the orders list keeps refreshing | `frontend/src/app/orders/page.tsx:96` | [#30](https://github.com/Adithya-Sr/restaurant-demo/pull/30) | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-f4a80ae8390b` | `return` instead of `continue` stops delivery processing for every order after the first in-transit one | `backend/src/services/orders.ts:73` | [#31](https://github.com/Adithya-Sr/restaurant-demo/pull/31) | SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-f71bff3653fc` | Valid 10-digit mobile numbers that start with 91 are mangled and rejected | `backend/src/validation.ts:22` | [#31](https://github.com/Adithya-Sr/restaurant-demo/pull/31) | SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-fb679e2f2179` | An owner can no longer set the delivery fee or minimum order to 0 | `backend/src/routes/owner.ts:43` | [#32](https://github.com/Adithya-Sr/restaurant-demo/pull/32) | SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-711a2588b4ab` | Review paging skips a page: page 2 onward starts one page too far | `backend/src/routes/restaurants.ts:110` | [#32](https://github.com/Adithya-Sr/restaurant-demo/pull/32) | SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |

## Failed fixes

| Finding | Problem | Where | Why |
|---|---|---|---|
| `flaky-test-278e7f442e4e` | "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others | `backend/test/pricing.test.ts` | timed out after 30 min |
| `cve-980548188e73` | Use full commit SHA hash for this dependency. | `.github/workflows/sonar.yml:40` | network denied: git ls-remote --tags https://github.com/SonarSource/sonarqube-scan-action "v9*" |
| `cve-4dd133562c55` | Make sure this weak hash algorithm is not used in a sensitive context here. | `backend/src/auth.ts:47` | timed out after 30 min |
| `cve-9675f4807e9e` | Review this potentially hard-coded password. | `backend/src/seed/seed.ts:7` | check failed: node node_modules/typescript/bin/tsc --noEmit -p . |
| `cve-ce07bc451e89` | Add an explicit "type" attribute to this button. | `frontend/src/app/checkout/page.tsx:214` | check failed: npx tsc --noEmit |
| `cve-5b5d8080b67e` | Add an explicit "type" attribute to this button. | `frontend/src/app/orders/[id]/page.tsx:186` | timed out after 30 min |
| `cve-b373c96e56d4` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/page.tsx:121` | network denied: npm ci --no-audit --no-fund --ignore-scripts |
| `code-bug-666190788ffd` | Reflected XSS in the /api/restaurants/snippet HTML response | `backend/src/routes/restaurants.ts:86` | check failed: npx tsc --noEmit |
| `code-bug-7accf516a902` | Percentage coupons are rounded to a whole rupee instead of taking the exact share | `backend/src/services/pricing.ts:28` | check failed: npx tsc --noEmit |
| `code-bug-b1630b803f35` | SQL injection through the `city` query parameter on GET /api/addresses | `backend/src/routes/customer.ts:35` | check failed: npx tsc --noEmit |
| `code-bug-d8e971fea1be` | Redis is published on every host interface with no password | `docker-compose.yml:5` | timed out after 30 min |
| `code-bug-cc1549cf7aeb` | A page number past the last page shows "No restaurants match" and a broken pager | `frontend/src/components/ui.tsx:174` | check failed: node node_modules/typescript/bin/tsc --noEmit |

## What the crew learned

### Lessons recorded tonight

| About | Learned from | Lesson | Finding |
|---|---|---|---|
| Rule `githubactions:S7637` | fix failed | A fix of this kind failed: network denied: git ls-remote --tags https://github.com/SonarSource/sonarqube-scan-action "v9*". | `cve-980548188e73` |
| Rule `typescript:S2068` | fix failed | A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit -p .. | `cve-9675f4807e9e` |
| Rule `typescript:S3923` | fix failed | A fix of this kind failed: Tirion couldn't write a test that fails before the fix. | `cve-eb927efc68ca` |
| Rule `typescript:S4790` | fix failed | A fix of this kind failed: timed out after 30 min. | `cve-4dd133562c55` |
| Rule `typescript:S9011` | fix failed | A fix of this kind failed: check failed: npx tsc --noEmit. | `cve-ce07bc451e89` |
| Rule `typescript:S9011` | fix failed | A fix of this kind failed: timed out after 30 min. | `cve-5b5d8080b67e` |
| Rule `typescript:S9011` | fix failed | A fix of this kind failed: network denied: npm ci --no-audit --no-fund --ignore-scripts. | `cve-b373c96e56d4` |
| Rule `typescript:S9383` | fix failed | A fix of this kind failed: Tirion couldn't write a test that fails before the fix. | `cve-1f3c7d928fc5` |
| Type code_bug | fix failed | A fix of this kind failed: check failed: npx tsc --noEmit. | `code-bug-666190788ffd` |
| Type code_bug | fix failed | A fix of this kind failed: check failed: npx tsc --noEmit. | `code-bug-7accf516a902` |
| Type code_bug | fix failed | A fix of this kind failed: check failed: npx tsc --noEmit. | `code-bug-b1630b803f35` |
| Type code_bug | fix failed | A fix of this kind failed: Tirion couldn't write a test that fails before the fix. | `code-bug-b32e5781250c` |
| Type code_bug | fix failed | A fix of this kind failed: timed out after 30 min. | `code-bug-d8e971fea1be` |
| Type code_bug | fix failed | A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit. | `code-bug-cc1549cf7aeb` |
| Type flaky_test | fix failed | A fix of this kind failed: timed out after 30 min. | `flaky-test-278e7f442e4e` |

### Fixes that used an earlier lesson

| Finding | Attempt | Lessons it was given |
|---|---|---|
| `cve-5b5d8080b67e` | 1 | A fix of this kind failed: check failed: npx tsc --noEmit. |
| `cve-8203a9236cdd` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `cve-b373c96e56d4` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `cve-d8f0c1223f9f` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: network denied: npm ci --no-audit --no-fund --ignore-scripts. |
| `cve-ac580cb6df95` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: network denied: npm ci --no-audit --no-fund --ignore-scripts. |
| `cve-495b28825322` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: network denied: npm ci --no-audit --no-fund --ignore-scripts. |
| `code-bug-7accf516a902` | 1 | A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-b1630b803f35` | 1 | A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-b32e5781250c` | 1 | A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-a6687bb65b85` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-d8e971fea1be` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-3006269b3a7b` | 1 | A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-cc1549cf7aeb` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: timed out after 30 min. |
| `code-bug-52745269f484` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit. |
| `code-bug-f4a80ae8390b` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: timed out after 30 min.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit. |
| `code-bug-f71bff3653fc` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit. |
| `code-bug-fb679e2f2179` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit. |
| `code-bug-711a2588b4ab` | 1 | A fix of this kind failed: Tirion couldn't write a test that fails before the fix.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: npx tsc --noEmit.<br>A fix of this kind failed: check failed: node node_modules/typescript/bin/tsc --noEmit. |

## Cost and value

|  | Tonight | So far |
|---|---|---|
| Tirion cost | at least $11.98 | at least $11.98 |
| Tirion runs | 45, 4 without a cost line | 45, 4 without a cost line |
| Tirion time | 263 min | 263 min |
| Merged fixes | 16 | 16 |
| Cost per merged fix, with all its attempts | $0.29 | $0.29 |
| Cost of failed attempts | at least $5.29 | at least $5.29 |
| Cost of code reviews | $2.03 | $2.03 |
| Engineer hours saved (estimate) | 24.0 h | 24.0 h |
| Value of those hours (estimate) | $1440.00 | $1440.00 |
| Value to cost (estimate) | at most 120.2 to 1 | at most 120.2 to 1 |

Costs are what Tirion reported at the end of each run, in US dollars. 4 runs printed no cost, so the totals are lower than the real cost. **The value is an estimate from the settings, not a measurement:** each merged fix saves 1.5 hours of an engineer who costs $60.00 an hour (`HOURS_SAVED_PER_FIX`, `ENGINEER_HOURLY_COST`, `CURRENCY`).

## Pull requests

| Checked | Made by | Problems | Fix PR | Fix status |
|---|---|---|---|---|
| PR [#3](https://github.com/Adithya-Sr/restaurant-demo/pull/3): Simplify owner settings fallbacks and review paging | Adithya-Sr | 2 | [#32](https://github.com/Adithya-Sr/restaurant-demo/pull/32) | needs you |
| PR [#4](https://github.com/Adithya-Sr/restaurant-demo/pull/4): Accept phone numbers with a 91 prefix | Adithya-Sr | 2 | [#31](https://github.com/Adithya-Sr/restaurant-demo/pull/31) | needs you |
| PR [#5](https://github.com/Adithya-Sr/restaurant-demo/pull/5): Add order summary to the orders page | Adithya-Sr | 3 | [#30](https://github.com/Adithya-Sr/restaurant-demo/pull/30) | needs you |
| Bugs already in `main` | - | 16 | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) | merged |

## How the night unfolded

```mermaid
sequenceDiagram
  participant omega as Omega scheduler
  participant scanner as Scanner
  participant fixer as Fixer
  participant gatekeeper as Gatekeeper
  omega->>scanner: start the night
  Note over scanner: succeeded, 7 min 36 s
  scanner->>fixer: 38 findings to fix
  Note over fixer: succeeded, 4 h 40 min
  fixer->>gatekeeper: 23 findings waiting for the quality gate
  Note over gatekeeper: succeeded, 32 min 16 s
  gatekeeper-->>omega: night finished
```

- interrupted at 09:31, Omega resumed at 09:31, 1 attempt repeated, nothing lost

## What each agent did

### 1. Scanner

Store open SonarQube issues and hotspots, bugs from a code review, flaky tests and network exposure changes as findings, do the same for the bugs in each pull request and report them, then hand the findings over.

It succeeded after 7 min 36 s.

| Step | Result | Time | What it reported |
|---|---|---|---|
| Start scan | Done | 1 ms | Ready for a new scan. |
| Pull sonar issues | Done | 5 s | 19 open, of the types VULNERABILITY,BUG,CODE_SMELL. Line numbers are from Sonar's latest analysis. |
| Pull sonar hotspots | Done | 71 ms | 0 waiting for a review. |
| Detect flaky tests | Done | 58 s | Ran the tests 5 times and saw 2 with mixed results. One that rarely fails can be missed. |
| Scan ports | Skipped | 2 ms | Skipped, because SCAN_TARGET_HOST isn't set. |
| Review codebase | Done | 4 min 27 s | Has reviewed 60 of 60 source files. Its findings come from an AI, so confirm them before acting. |
| Report pull requests | Done | 2 min 5 s | Checked PR #3 by Adithya-Sr (2 problems), PR #4 by Adithya-Sr (2 problems), PR #5 by Adithya-Sr (3 problems). |
| Release held findings | Done | 4 ms | Guardrails are off. Released 0 held findings. |
| Save baseline | Done | 4 ms | 38 findings to fix |

**Handed over to the Fixer:** 38 findings to fix.

### 2. Fixer

Have Tirion fix each finding in its own commit, on one branch per checked pull request, then hand the branches over for gating.

It succeeded after 4 h 40 min. It was interrupted 1 time, and Omega resumed it from its last saved step.

| Step | Result | Time | What it reported |
|---|---|---|---|
| Fix findings | Done | 3 h 8 min | 23 findings waiting for the quality gate |

**Handed over to the Gatekeeper:** 23 findings waiting for the quality gate.

### 3. Gatekeeper

Open one pull request per branch of fixes and merge it when it passes the quality gate. Hand failed ones back to the Fixer, or leave them for a human. In a timed night, call the Scanner again when its next scan is due.

It succeeded after 32 min 16 s.

| Step | Result | Time | What it reported |
|---|---|---|---|
| Poll pending gates | Done | 32 min 15 s | Every fix it was waiting for is settled. PR #32 fixes PR #3 by Adithya-Sr: needs you. PR #31 fixes PR #4 by Adithya-Sr: needs you. PR #30 fixes PR #5 by Adithya-Sr: needs you. PR #29 fixes the base branch: merged. |

**Handed over to nobody:** there was nothing left to pass on.

## What to do

1. Look at 12 failed fixes
2. Review 3 pull requests with fixes
3. Check 3 findings that no test could reproduce

The details and the commands to run are in [the night's summary](../../runs/night-20261222T075202Z/summary.md).

## How Omega ran it

| What Omega did | This night |
|---|---|
| Schedule | Started by hand, through Omega's scheduler |
| Night | `night-20261222T075202Z` |
| Durable runs | 3, each saved after every step |
| Hand-offs | 2, each checked against the agents that may receive work |
| Crash recoveries | 1 |
| Trace | 135 events, including 13 tool calls |

| Run | Agent | Status | Omega run id |
|---|---|---|---|
| 1 | Scanner | succeeded | `durable_run_a341002b-11b3-42d8-ac24-0f308954451d` |
| 2 | Fixer | succeeded | `durable_run_4101022e-0108-4c0c-b874-3c101b24700e` |
| 3 | Gatekeeper | succeeded | `durable_run_3590cb64-817a-493a-ab4b-6b0a143324b4` |

## Omega logs

- [timeline.log](omega-logs/timeline.log): everything Omega did, one line per event
- [trace.json](omega-logs/trace.json): the same events in full
- [runs.json](omega-logs/runs.json): Omega's record of every run, step and hand-off
