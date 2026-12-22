# Summary of night-20261222T075202Z

- **Status:** Finished
- **Started:** 2026-12-22T07:52:02.377Z
- **Ended:** 2026-12-22T13:12:37.483Z
- **Agents:** scanner succeeded → fixer succeeded → gatekeeper succeeded

## Result

| This night | Problems |
|---|---|
| Newly found | 38 |
| Fixed and merged | 16 |
| Fix failed | 12 |
| Sent to you | 10 |
| Waiting for your approval now | 0 |
| **Open now, from all nights** | **22** |

## Pull requests

| Checked | Made by | Problems | Fix PR | Fix status |
|---|---|---|---|---|
| PR [#3](https://github.com/Adithya-Sr/restaurant-demo/pull/3): Simplify owner settings fallbacks and review paging | Adithya-Sr | 2 | [#32](https://github.com/Adithya-Sr/restaurant-demo/pull/32) | needs you |
| PR [#4](https://github.com/Adithya-Sr/restaurant-demo/pull/4): Accept phone numbers with a 91 prefix | Adithya-Sr | 2 | [#31](https://github.com/Adithya-Sr/restaurant-demo/pull/31) | needs you |
| PR [#5](https://github.com/Adithya-Sr/restaurant-demo/pull/5): Add order summary to the orders page | Adithya-Sr | 3 | [#30](https://github.com/Adithya-Sr/restaurant-demo/pull/30) | needs you |
| Bugs already in `main` | - | 16 | [#29](https://github.com/Adithya-Sr/restaurant-demo/pull/29) | merged |

## What to do

### 1. Look at 12 failed fixes

- [ ] SQL injection through the `city` query parameter on GET /api/addresses, `backend/src/routes/customer.ts:35` (`code-bug-b1630b803f35`): check failed: npx tsc --noEmit
- [ ] Use full commit SHA hash for this dependency, `.github/workflows/sonar.yml:40` (`cve-980548188e73`): network denied: git ls-remote --tags https://github.com/SonarSource/sonarqube-scan-action "v9*"
- [ ] Make sure this weak hash algorithm is not used in a sensitive context here, `backend/src/auth.ts:47` (`cve-4dd133562c55`): timed out after 30 min
- [ ] Reflected XSS in the /api/restaurants/snippet HTML response, `backend/src/routes/restaurants.ts:86` (`code-bug-666190788ffd`): check failed: npx tsc --noEmit
- [ ] Review this potentially hard-coded password, `backend/src/seed/seed.ts:7` (`cve-9675f4807e9e`): check failed: node node_modules/typescript/bin/tsc --noEmit -p .
- [ ] Redis is published on every host interface with no password, `docker-compose.yml:5` (`code-bug-d8e971fea1be`): timed out after 30 min
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/checkout/page.tsx:214` (`cve-ce07bc451e89`): check failed: npx tsc --noEmit
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/orders/[id]/page.tsx:186` (`cve-5b5d8080b67e`): timed out after 30 min
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/owner/page.tsx:121` (`cve-b373c96e56d4`): network denied: npm ci --no-audit --no-fund --ignore-scripts
- [ ] Percentage coupons are rounded to a whole rupee instead of taking the exact share, `backend/src/services/pricing.ts:28` (`code-bug-7accf516a902`): check failed: npx tsc --noEmit
- [ ] A page number past the last page shows "No restaurants match" and a broken pager, `frontend/src/components/ui.tsx:174` (`code-bug-cc1549cf7aeb`): check failed: node node_modules/typescript/bin/tsc --noEmit
- [ ] "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others, `backend/test/pricing.test.ts` (`flaky-test-278e7f442e4e`): timed out after 30 min

Fix them yourself, or retry after removing the cause:

```powershell
npm run requeue -- code-bug-b1630b803f35 cve-980548188e73 cve-4dd133562c55 code-bug-666190788ffd cve-9675f4807e9e code-bug-d8e971fea1be cve-ce07bc451e89 cve-5b5d8080b67e cve-b373c96e56d4 code-bug-7accf516a902 code-bug-cc1549cf7aeb flaky-test-278e7f442e4e
npm run night
```

### 2. Review 3 pull requests with fixes

- [ ] PR #31, 2 fixes for PR #4 by Adithya-Sr: SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- [ ] PR #30, 3 fixes for PR #5 by Adithya-Sr: SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- [ ] PR #32, 2 fixes for PR #3 by Adithya-Sr: SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself

### 3. Check 3 findings that no test could reproduce

Tirion couldn't write a test that fails before its fix, so the crew pushed nothing. The finding may be wrong. If it's real, fix it yourself or send it back:

```powershell
npm run requeue -- cve-1f3c7d928fc5 cve-eb927efc68ca code-bug-b32e5781250c
npm run night
```

- [ ] Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator, `backend/src/routes/restaurants.ts:42` (`cve-1f3c7d928fc5`): Tirion couldn't write a test that fails before the fix
- [ ] Remove this conditional structure or edit its code blocks so that they're not all the same, `backend/src/services/orders.ts:185` (`cve-eb927efc68ca`): Tirion couldn't write a test that fails before the fix
- [ ] Delivery test asserts timing within 5 ms while polling every 5 ms, so it fails randomly (unconfirmed), `backend/test/delivery.test.ts:23` (`code-bug-b32e5781250c`): Tirion couldn't write a test that fails before the fix

## What happened

| Finding | Problem | Where | What happened | Last note |
|---|---|---|---|---|
| `cve-44024396f8d9` | Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation. | `.github/workflows/sonar.yml:25` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-980548188e73` | Use full commit SHA hash for this dependency. | `.github/workflows/sonar.yml:40` | new → in_progress → failed | network denied: git ls-remote --tags https://github.com/SonarSource/sonarqube-scan-action "v9*" |
| `cve-9b56b9a72dde` | Make sure that enabling CORS is safe here. | `backend/src/app.ts:21` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-4dd133562c55` | Make sure this weak hash algorithm is not used in a sensitive context here. | `backend/src/auth.ts:47` | new → in_progress → failed | timed out after 30 min |
| `cve-2e38d9fc6a25` | Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage. | `backend/src/routes/restaurants.ts:41` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-1f3c7d928fc5` | Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator. | `backend/src/routes/restaurants.ts:42` | new → in_progress → needs_human | couldn't reproduce: the finding may be wrong |
| `cve-eb927efc68ca` | Remove this conditional structure or edit its code blocks so that they're not all the same. | `backend/src/services/orders.ts:185` | new → in_progress → needs_human | couldn't reproduce: the finding may be wrong |
| `cve-bace4e752fe4` | Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service. | `backend/src/validation.ts:34` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-92525e7d02bf` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `backend/src/routes/restaurants.ts:38` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-9675f4807e9e` | Review this potentially hard-coded password. | `backend/src/seed/seed.ts:7` | new → in_progress → failed | check failed: node node_modules/typescript/bin/tsc --noEmit -p . |
| `cve-99a54ca7e124` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:170` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-9ebb289ada55` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:197` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-ce07bc451e89` | Add an explicit "type" attribute to this button. | `frontend/src/app/checkout/page.tsx:214` | new → in_progress → failed | check failed: npx tsc --noEmit |
| `cve-5b5d8080b67e` | Add an explicit "type" attribute to this button. | `frontend/src/app/orders/[id]/page.tsx:186` | new → in_progress → failed | timed out after 30 min |
| `cve-8203a9236cdd` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/menu/page.tsx:176` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-b373c96e56d4` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/page.tsx:121` | new → in_progress → failed | network denied: npm ci --no-audit --no-fund --ignore-scripts |
| `cve-d8f0c1223f9f` | Add an explicit "type" attribute to this button. | `frontend/src/components/address-form.tsx:50` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-ac580cb6df95` | Add an explicit "type" attribute to this button. | `frontend/src/components/auth-form.tsx:56` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `cve-495b28825322` | Add an explicit "type" attribute to this button. | `frontend/src/components/discover.tsx:69` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `flaky-test-f4ac46483aa1` | "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others | `backend/test/delivery.test.ts` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `flaky-test-278e7f442e4e` | "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others | `backend/test/pricing.test.ts` | new → in_progress → failed | timed out after 30 min |
| `code-bug-b1630b803f35` | SQL injection through the `city` query parameter on GET /api/addresses | `backend/src/routes/customer.ts:35` | new → in_progress → failed | check failed: npx tsc --noEmit |
| `code-bug-0553a738b2c6` | SQL injection through the `sort` parameter on GET /api/restaurants | `backend/src/routes/restaurants.ts:70` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `code-bug-666190788ffd` | Reflected XSS in the /api/restaurants/snippet HTML response | `backend/src/routes/restaurants.ts:86` | new → in_progress → failed | check failed: npx tsc --noEmit |
| `code-bug-568025efad2a` | Open redirect in /api/restaurants/:id/share via the `next` parameter | `backend/src/routes/restaurants.ts:96` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `code-bug-7accf516a902` | Percentage coupons are rounded to a whole rupee instead of taking the exact share | `backend/src/services/pricing.ts:28` | new → in_progress → failed | check failed: npx tsc --noEmit |
| `code-bug-b32e5781250c` | Delivery test asserts timing within 5 ms while polling every 5 ms, so it fails randomly (unconfirmed) | `backend/test/delivery.test.ts:23` | new → in_progress → needs_human | couldn't reproduce: the finding may be wrong |
| `code-bug-a6687bb65b85` | Stored XSS: review comments are rendered as raw HTML on the restaurant page | `frontend/src/app/restaurants/[id]/page.tsx:214` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `code-bug-d8e971fea1be` | Redis is published on every host interface with no password | `docker-compose.yml:5` | new → in_progress → failed | timed out after 30 min |
| `code-bug-3006269b3a7b` | Open redirect after sign-in: `destination()` can return a protocol-relative path like `//evil.com` | `frontend/src/lib/session.tsx:42` | new → in_progress → pending_gate → done | gate passed, PR #29 merged |
| `code-bug-cc1549cf7aeb` | A page number past the last page shows "No restaurants match" and a broken pager | `frontend/src/components/ui.tsx:174` | new → in_progress → failed | check failed: node node_modules/typescript/bin/tsc --noEmit |
| `cve-a2caa9c40431` | Correct one of the identical sub-expressions on both sides of operator "&&" | `backend/src/services/summary.ts:12` in PR #5 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `cve-98799b643532` | Add an initial value to this "reduce()" call. | `backend/src/services/summary.ts:15` in PR #5 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-52745269f484` | Order summary is fetched once and goes stale while the orders list keeps refreshing | `frontend/src/app/orders/page.tsx:96` in PR #5 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-f4a80ae8390b` | `return` instead of `continue` stops delivery processing for every order after the first in-transit one | `backend/src/services/orders.ts:73` in PR #4 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-f71bff3653fc` | Valid 10-digit mobile numbers that start with 91 are mangled and rejected | `backend/src/validation.ts:22` in PR #4 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-fb679e2f2179` | An owner can no longer set the delivery fee or minimum order to 0 | `backend/src/routes/owner.ts:43` in PR #3 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |
| `code-bug-711a2588b4ab` | Review paging skips a page: page 2 onward starts one page too far | `backend/src/routes/restaurants.ts:110` in PR #3 by Adithya-Sr | new → in_progress → pending_gate → needs_human | SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself |

## What was checked

- **SonarQube Cloud issues:** 19 open, of the types VULNERABILITY,BUG,CODE_SMELL. Line numbers are from Sonar's latest analysis.
- **SonarQube Cloud security hotspots:** 0 waiting for a review.
- **Tirion's review of the code:** has reviewed 60 of 60 source files. Its findings come from an AI, so confirm them before acting.
- **Flaky tests:** ran the tests 5 times and saw 2 with mixed results. One that rarely fails can be missed.
- **Port scan:** skipped, because SCAN_TARGET_HOST isn't set.

## Logs

- [night.log](night.log): one line per event, with a heartbeat every 10 minutes
- [run.log](run.log): everything the crew printed
- [findings](findings): the changes to each finding this night
