# Summary of night-20261220T152957Z

- **Status:** Finished
- **Started:** 2026-12-20T15:29:57.076Z
- **Ended:** 2026-12-21T00:24:22.511Z
- **Agents:** scanner succeeded → fixer succeeded → gatekeeper succeeded

## Result

| This night | Problems |
|---|---|
| Newly found | 0 |
| Fixed and merged | 0 |
| Fix failed | 16 |
| Sent to you | 0 |
| **Open now, from all nights** | **38** |

## What to do

### 1. Look at 16 failed fixes

- [ ] SQL injection through the `city` filter on GET /api/addresses, `backend/src/routes/customer.ts:35` (`code-bug-4d96ff853ec8`): Tirion exited with code 1: ring 'ms late\|pass \d\|fail \d\|ERR_MODULE' } node -e "(async()=>{const a=\[];for(let i=0;i\<20;i++){const t=performance.now();await new Promise(r=>setTimeout(r,5));a.push(Math.round(performance.now()-t))}console.log('sleep(5) actual ms:',a.join(' '))})()" Pop-Location Remove-...
- [ ] Use full commit SHA hash for this dependency, `.github/workflows/sonar.yml:40` (`cve-980548188e73`): Tirion finished without changing any files. It said: I couldn't fix this finding, because I don't have the full commit SHA for `SonarSource/sonarqube-scan-action@v9`, and I made no edits. - **Network lookup denied:** My `git ls-remote` call to github.com was refused by the permission layer. I did no...
- [ ] Stored XSS: review comments are rendered as raw HTML on the restaurant page, `frontend/src/app/restaurants/[id]/page.tsx:214` (`code-bug-a6687bb65b85`): Tirion exited with code 1: tirion: session sess_709419a50f827eb0 tool: grep, dangerouslySetInnerHTML tool: glob, frontend/**/*.test.* tool: apply_patch, frontend/src/app/restaurants/\[id]/page.tsx tool: read_slice, frontend/package.json tool: shell, npm run typecheck tool: shell, npm run typecheck, f...
- [ ] Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation, `.github/workflows/sonar.yml:25` (`cve-44024396f8d9`): Tirion exited with code 1: orm\|isToPathJS tool: grep, "node_modules/@esbuild/linux-x64" tool: shell, node --enable-source-maps --import ./backend/node_modules/tsx/dist/loader.mjs --test --experimental-test-coverage "--test-coverage-include=backend/src/**" --test-reporter=spec "backend/test/**/*.test...
- [ ] Make sure that enabling CORS is safe here, `backend/src/app.ts:21` (`cve-9b56b9a72dde`): Tirion exited with code 1: tirion: session sess_742c44653f04b2fe tool: read_slice, backend/src/app.ts tool: grep, (?i)cors\|origin\|localhost\|VITE_\|process\.env\|proxy tool: glob, backend/**/* tool: read_slice, backend/package.json tool: read_slice tool: grep, fetch\(\|API_URL\|:4000 tool: shell, Test-Pa...
- [ ] Review this potentially hard-coded password, `backend/src/seed/seed.ts:7` (`cve-9675f4807e9e`): Tirion exited with code 1: tirion: session sess_855d87924a2650f0 tool: read_slice, backend/src/seed/seed.ts tool: grep, (?i)seed\|demo1234\|password123\|process\.env\|DEMO_ tool: glob, backend/** tool: read_slice, backend/package.json tool: read_slice tool: grep, tiffin-demo\|npm (run\|start\|test\|ci)\|DB_P...
- [ ] API listens on all network interfaces by default, `backend/src/config.ts:29` (`code-bug-72bf1394378f`): Tirion exited with code 1: tirion: session sess_097fc65667cd1053 tool: read_slice, backend/src/config.ts tool: grep, \bHOST\b\|0\.0\.0\.0\|127\.0\.0\.1\|config\.host\|localhost tool: glob, backend/**/* tool: grep, .* tool: read_slice, backend/test/pricing.test.ts tool: grep, (?i)password tool: apply_pat...
- [ ] Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically, `backend/src/routes/restaurants.ts:38` (`cve-92525e7d02bf`): Tirion exited with code 1: tirion: session sess_cf556a10aad415d8 tool: read_slice, backend/src/routes/restaurants.ts tool: glob, backend/**/* tool: read_slice, backend/package.json tool: grep, restaurants/(cuisines\|meta)\|cuisines\|\.sort\(\|localeCompare tool: read_slice, backend/test/auth-and-discove...
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/orders/[id]/page.tsx:186` (`cve-5b5d8080b67e`): Tirion exited with code 1: w-network` or `\[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=\<host>`, an `allow = \["Net(\<host>)"]` rule or the shell sandbox `egress_allowed_host_patterns` setting; the permission was applied tool: shell,...
- [ ] Add an explicit "type" attribute to this button, `frontend/src/components/address-form.tsx:50` (`cve-d8f0c1223f9f`): Tirion exited with code 1: ss needs a posture stated up front — a bare `--allow-network` or `[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=<host>`, an `allow = ["Net(<host>)"]` rule or the shell sandbox `egress_allowed_host_pattern...
- [ ] Add an explicit "type" attribute to this button, `frontend/src/components/discover.tsx:69` (`cve-495b28825322`): Tirion timed out: ielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2399s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to s...
- [ ] Percentage coupons are rounded to whole rupees instead of paise, `backend/src/services/pricing.ts:29` (`code-bug-c25c6e2a52a6`): Tirion exited with code 1: tirion: session sess_a545e89d72e9c725 tool: read_slice tool: grep, percentOf\|SAVE10\|TASTY50\|/ 100\) tool: apply_patch, backend/src/services/pricing.ts tool: shell, npm test tool: shell, npm test, failed: exit 1 tool: shell, npm run typecheck tool: read_slice, backend/test/...
- [ ] Coupon test uses random quantities and fails about half the time, `backend/test/pricing.test.ts:13` (`code-bug-073c9f52381d`): Tirion timed out: tsx --test test/pricing.test.ts tool: apply_patch, backend/src/services/pricing.ts tool: shell, npm test; npm run typecheck tool: task_stop, 6 tool: task_output, 4 tool: task_stop, 4 tool: read_slice, backend/test/helpers.ts permission: shell, allowed once without asking tool: shel...
- [ ] Polling discards every response when requests take longer than 4 seconds, `frontend/src/lib/api.ts:85` (`code-bug-c2630a187858`): Tirion exited with code 1: : exit 2 permission: shell, allowed once without asking tool: shell, $d = Join-Path $env:TEMP 'apits-check'; New-Item -ItemType Directory -Force "$d/react" \| Out-Null @' declare module 'react' { export function useState\<S>(initial: S): \[S, (value: S \| ((previous: S) => S))...
- [ ] Checkout reuses one idempotency key after the cart changes, so an edited order is silently dropped, `frontend/src/app/checkout/page.tsx:71` (`code-bug-47468c46db8f`): Tirion timed out: d its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 3239s for 1 background task to report (#14 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop ...
- [ ] "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others, `backend/test/delivery.test.ts` (`flaky-test-f4ac46483aa1`): Tirion exited with code 1: ckend/package.json tool: read_slice, backend/src/services/orders.ts tool: read_slice, backend/test/orders.test.ts tool: read_slice, backend/test/helpers.ts tool: shell, Test-Path node_modules, backend/node_modules; git status --short; cd backend; node --import tsx --test t...

Fix them yourself, or retry after removing the cause:

```powershell
npm run requeue -- code-bug-4d96ff853ec8 cve-980548188e73 code-bug-a6687bb65b85 cve-44024396f8d9 cve-9b56b9a72dde cve-9675f4807e9e code-bug-72bf1394378f cve-92525e7d02bf cve-5b5d8080b67e cve-d8f0c1223f9f cve-495b28825322 code-bug-c25c6e2a52a6 code-bug-073c9f52381d code-bug-c2630a187858 code-bug-47468c46db8f flaky-test-f4ac46483aa1
npm run night
```

### 2. Check why 22 fixes got no quality gate result

The next night keeps waiting for them. If that doesn't help, check that SonarQube Cloud analyses the pull request.

- [ ] Unauthenticated SQL injection through the `sort` parameter on GET /api/restaurants, `backend/src/routes/restaurants.ts:70` (`code-bug-45606048fc87`)
- [ ] Make sure this weak hash algorithm is not used in a sensitive context here, `backend/src/auth.ts:47` (`cve-4dd133562c55`)
- [ ] Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service, `backend/src/validation.ts:34` (`cve-bace4e752fe4`)
- [ ] Reflected XSS in the restaurant search snippet, `backend/src/routes/restaurants.ts:86` (`code-bug-43dc96373372`)
- [ ] Open redirect through `next` on the restaurant share link, `backend/src/routes/restaurants.ts:97` (`code-bug-ba108508e6fd`)
- [ ] Redis is published on all network interfaces with no password, `docker-compose.yml:5` (`code-bug-b5d9d6799191`)
- [ ] Open redirect after sign-in: `destination()` can return a `//evil.com` path, `frontend/src/lib/session.tsx:42` (`code-bug-31f8c8592dd3`)
- [ ] Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage, `backend/src/routes/restaurants.ts:41` (`cve-2e38d9fc6a25`)
- [ ] Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator, `backend/src/routes/restaurants.ts:42` (`cve-1f3c7d928fc5`)
- [ ] Remove this conditional structure or edit its code blocks so that they're not all the same, `backend/src/services/orders.ts:185` (`cve-eb927efc68ca`)
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/checkout/page.tsx:214` (`cve-ce07bc451e89`)
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/owner/menu/page.tsx:176` (`cve-8203a9236cdd`)
- [ ] Add an explicit "type" attribute to this button, `frontend/src/app/owner/page.tsx:121` (`cve-b373c96e56d4`)
- [ ] Add an explicit "type" attribute to this button, `frontend/src/components/auth-form.tsx:56` (`cve-ac580cb6df95`)
- [ ] Any failure of `/auth/me` is treated as being signed out, `frontend/src/lib/session.tsx:27` (`code-bug-056a418fb311`)
- [ ] Delivery test is flaky because it allows only 5 ms of real-time delay, `backend/test/delivery.test.ts:23` (`code-bug-8ae3e1b5bf12`)
- [ ] Delete dialog shows the error from a previous, different address, `frontend/src/app/account/page.tsx:64` (`code-bug-847f58683e0b`)
- [ ] A slow "Order again" can overwrite a newer cart without asking, `frontend/src/components/reorder-button.tsx:29` (`code-bug-8844b1244961`)
- [ ] Search, filters and paging do nothing in browsers without `URLSearchParams.size`, `frontend/src/components/discover.tsx:35` (`code-bug-eb4d7e77cb45`)
- [ ] "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others, `backend/test/pricing.test.ts` (`flaky-test-278e7f442e4e`)
- [ ] A form label must have accessible text, `frontend/src/app/checkout/page.tsx:170` (`cve-99a54ca7e124`)
- [ ] A form label must have accessible text, `frontend/src/app/checkout/page.tsx:197` (`cve-9ebb289ada55`)

## What happened

| Finding | Problem | Where | What happened | Last note |
|---|---|---|---|---|
| `cve-44024396f8d9` | Omitting "--ignore-scripts" allows lifecycle scripts to run during package installation. | `.github/workflows/sonar.yml:25` | needs_human → retry → in_progress → failed | Tirion exited with code 1: orm\|isToPathJS tool: grep, "node_modules/@esbuild/linux-x64" tool: shell, node --enable-source-maps --import ./backend/node_modules/tsx/dist/loader.mjs --test --experimental-test-coverage "--test-coverage-include=backend/src/**" --test-reporter=spec "backend/test/**/*.test... |
| `cve-980548188e73` | Use full commit SHA hash for this dependency. | `.github/workflows/sonar.yml:40` | needs_human → retry → in_progress → failed | Tirion finished without changing any files. It said: I couldn't fix this finding, because I don't have the full commit SHA for `SonarSource/sonarqube-scan-action@v9`, and I made no edits. - **Network lookup denied:** My `git ls-remote` call to github.com was refused by the permission layer. I did no... |
| `cve-9b56b9a72dde` | Make sure that enabling CORS is safe here. | `backend/src/app.ts:21` | failed → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_742c44653f04b2fe tool: read_slice, backend/src/app.ts tool: grep, (?i)cors\|origin\|localhost\|VITE_\|process\.env\|proxy tool: glob, backend/**/* tool: read_slice, backend/package.json tool: read_slice tool: grep, fetch\(\|API_URL\|:4000 tool: shell, Test-Pa... |
| `cve-4dd133562c55` | Make sure this weak hash algorithm is not used in a sensitive context here. | `backend/src/auth.ts:47` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (02c020084c47) |
| `cve-2e38d9fc6a25` | Consider using 'await' for the promise inside this 'try' or replace it with 'Promise.prototype.catch(...)' usage. | `backend/src/routes/restaurants.ts:41` | failed → retry → in_progress → pending_gate | fix committed and pushed (4c777a3ff677) |
| `cve-1f3c7d928fc5` | Promises must be awaited, end with a call to .catch, end with a call to .then with a rejection handler or be explicitly marked as ignored with the `void` operator. | `backend/src/routes/restaurants.ts:42` | failed → retry → in_progress → pending_gate | fix committed and pushed (519eb1251ed0) |
| `cve-eb927efc68ca` | Remove this conditional structure or edit its code blocks so that they're not all the same. | `backend/src/services/orders.ts:185` | failed → retry → in_progress → pending_gate | fix committed and pushed (951ceb5007a3) |
| `cve-bace4e752fe4` | Fix this regular expression that is vulnerable to exponential backtracking, as it can lead to denial of service. | `backend/src/validation.ts:34` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (bbdc33ca59b8) |
| `cve-92525e7d02bf` | Provide a compare function that depends on "String.localeCompare", to reliably sort elements alphabetically. | `backend/src/routes/restaurants.ts:38` | needs_human → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_cf556a10aad415d8 tool: read_slice, backend/src/routes/restaurants.ts tool: glob, backend/**/* tool: read_slice, backend/package.json tool: grep, restaurants/(cuisines\|meta)\|cuisines\|\.sort\(\|localeCompare tool: read_slice, backend/test/auth-and-discove... |
| `cve-9675f4807e9e` | Review this potentially hard-coded password. | `backend/src/seed/seed.ts:7` | failed → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_855d87924a2650f0 tool: read_slice, backend/src/seed/seed.ts tool: grep, (?i)seed\|demo1234\|password123\|process\.env\|DEMO_ tool: glob, backend/** tool: read_slice, backend/package.json tool: read_slice tool: grep, tiffin-demo\|npm (run\|start\|test\|ci)\|DB_P... |
| `cve-ce07bc451e89` | Add an explicit "type" attribute to this button. | `frontend/src/app/checkout/page.tsx:214` | failed → retry → in_progress → pending_gate | fix committed and pushed (7ac328cb2a46) |
| `cve-5b5d8080b67e` | Add an explicit "type" attribute to this button. | `frontend/src/app/orders/[id]/page.tsx:186` | failed → retry → in_progress → failed | Tirion exited with code 1: w-network` or `\[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=\<host>`, an `allow = \["Net(\<host>)"]` rule or the shell sandbox `egress_allowed_host_patterns` setting; the permission was applied tool: shell,... |
| `cve-8203a9236cdd` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/menu/page.tsx:176` | failed → retry → in_progress → pending_gate | fix committed and pushed (2465818517e5) |
| `cve-b373c96e56d4` | Add an explicit "type" attribute to this button. | `frontend/src/app/owner/page.tsx:121` | failed → retry → in_progress → pending_gate | fix committed and pushed (874ace36c094) |
| `cve-d8f0c1223f9f` | Add an explicit "type" attribute to this button. | `frontend/src/components/address-form.tsx:50` | failed → retry → in_progress → failed | Tirion exited with code 1: ss needs a posture stated up front — a bare `--allow-network` or `[permissions] unattended_network_consent` for any command, or, for a command that names its host, `--allow-network=<host>`, an `allow = ["Net(<host>)"]` rule or the shell sandbox `egress_allowed_host_pattern... |
| `cve-ac580cb6df95` | Add an explicit "type" attribute to this button. | `frontend/src/components/auth-form.tsx:56` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (35c81543bb22) |
| `cve-495b28825322` | Add an explicit "type" attribute to this button. | `frontend/src/components/discover.tsx:69` | failed → retry → in_progress → failed | Tirion timed out: ielded its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 2399s for 1 background task to report (#5 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to s... |
| `cve-99a54ca7e124` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:170` | failed → retry → in_progress → pending_gate | fix committed and pushed (d52b13e0c0d1) |
| `cve-9ebb289ada55` | A form label must have accessible text. | `frontend/src/app/checkout/page.tsx:197` | failed → retry → in_progress → pending_gate | fix committed and pushed (44b02f5a4f2b) |
| `flaky-test-f4ac46483aa1` | "an order leaves for delivery as soon as pickup is due" passes on some runs and fails on others | `backend/test/delivery.test.ts` | failed → retry → in_progress → failed | Tirion exited with code 1: ckend/package.json tool: read_slice, backend/src/services/orders.ts tool: read_slice, backend/test/orders.test.ts tool: read_slice, backend/test/helpers.ts tool: shell, Test-Path node_modules, backend/node_modules; git status --short; cd backend; node --import tsx --test t... |
| `flaky-test-278e7f442e4e` | "a percentage coupon takes the exact share off any cart" passes on some runs and fails on others | `backend/test/pricing.test.ts` | failed → retry → in_progress → pending_gate | fix committed and pushed (cf9f081de867) |
| `code-bug-43dc96373372` | Reflected XSS in the restaurant search snippet | `backend/src/routes/restaurants.ts:86` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (1d1c863bf97c) |
| `code-bug-45606048fc87` | Unauthenticated SQL injection through the `sort` parameter on GET /api/restaurants | `backend/src/routes/restaurants.ts:70` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (caa25b30d0d0) |
| `code-bug-4d96ff853ec8` | SQL injection through the `city` filter on GET /api/addresses | `backend/src/routes/customer.ts:35` | needs_human → retry → in_progress → failed | Tirion exited with code 1: ring 'ms late\|pass \d\|fail \d\|ERR_MODULE' } node -e "(async()=>{const a=\[];for(let i=0;i\<20;i++){const t=performance.now();await new Promise(r=>setTimeout(r,5));a.push(Math.round(performance.now()-t))}console.log('sleep(5) actual ms:',a.join(' '))})()" Pop-Location Remove-... |
| `code-bug-72bf1394378f` | API listens on all network interfaces by default | `backend/src/config.ts:29` | needs_human → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_097fc65667cd1053 tool: read_slice, backend/src/config.ts tool: grep, \bHOST\b\|0\.0\.0\.0\|127\.0\.0\.1\|config\.host\|localhost tool: glob, backend/**/* tool: grep, .* tool: read_slice, backend/test/pricing.test.ts tool: grep, (?i)password tool: apply_pat... |
| `code-bug-8ae3e1b5bf12` | Delivery test is flaky because it allows only 5 ms of real-time delay | `backend/test/delivery.test.ts:23` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (c0cab97d16a4) |
| `code-bug-ba108508e6fd` | Open redirect through `next` on the restaurant share link | `backend/src/routes/restaurants.ts:97` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (3e72e3a64271) |
| `code-bug-c25c6e2a52a6` | Percentage coupons are rounded to whole rupees instead of paise | `backend/src/services/pricing.ts:29` | needs_human → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_a545e89d72e9c725 tool: read_slice tool: grep, percentOf\|SAVE10\|TASTY50\|/ 100\) tool: apply_patch, backend/src/services/pricing.ts tool: shell, npm test tool: shell, npm test, failed: exit 1 tool: shell, npm run typecheck tool: read_slice, backend/test/... |
| `code-bug-073c9f52381d` | Coupon test uses random quantities and fails about half the time | `backend/test/pricing.test.ts:13` | needs_human → retry → in_progress → failed | Tirion timed out: tsx --test test/pricing.test.ts tool: apply_patch, backend/src/services/pricing.ts tool: shell, npm test; npm run typecheck tool: task_stop, 6 tool: task_output, 4 tool: task_stop, 4 tool: read_slice, backend/test/helpers.ts permission: shell, allowed once without asking tool: shel... |
| `code-bug-47468c46db8f` | Checkout reuses one idempotency key after the cart changes, so an edited order is silently dropped | `frontend/src/app/checkout/page.tsx:71` | needs_human → retry → in_progress → failed | Tirion timed out: d its task handle after 120000 ms and is still running); press ctrl+c to stop waiting and finalize the session tirion: waiting up to 3239s for 1 background task to report (#14 shell running — shell yielded its task handle after 120000 ms and is still running); press ctrl+c to stop ... |
| `code-bug-847f58683e0b` | Delete dialog shows the error from a previous, different address | `frontend/src/app/account/page.tsx:64` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (f0b395740e35) |
| `code-bug-a6687bb65b85` | Stored XSS: review comments are rendered as raw HTML on the restaurant page | `frontend/src/app/restaurants/[id]/page.tsx:214` | needs_human → retry → in_progress → failed | Tirion exited with code 1: tirion: session sess_709419a50f827eb0 tool: grep, dangerouslySetInnerHTML tool: glob, frontend/**/*.test.* tool: apply_patch, frontend/src/app/restaurants/\[id]/page.tsx tool: read_slice, frontend/package.json tool: shell, npm run typecheck tool: shell, npm run typecheck, f... |
| `code-bug-b5d9d6799191` | Redis is published on all network interfaces with no password | `docker-compose.yml:5` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (fb0620cf3d80) |
| `code-bug-056a418fb311` | Any failure of `/auth/me` is treated as being signed out | `frontend/src/lib/session.tsx:27` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (d350b2690851) |
| `code-bug-31f8c8592dd3` | Open redirect after sign-in: `destination()` can return a `//evil.com` path | `frontend/src/lib/session.tsx:42` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (e4846bd206ac) |
| `code-bug-8844b1244961` | A slow "Order again" can overwrite a newer cart without asking | `frontend/src/components/reorder-button.tsx:29` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (81553984360b) |
| `code-bug-c2630a187858` | Polling discards every response when requests take longer than 4 seconds | `frontend/src/lib/api.ts:85` | needs_human → retry → in_progress → failed | Tirion exited with code 1: : exit 2 permission: shell, allowed once without asking tool: shell, $d = Join-Path $env:TEMP 'apits-check'; New-Item -ItemType Directory -Force "$d/react" \| Out-Null @' declare module 'react' { export function useState\<S>(initial: S): \[S, (value: S \| ((previous: S) => S))... |
| `code-bug-eb4d7e77cb45` | Search, filters and paging do nothing in browsers without `URLSearchParams.size` | `frontend/src/components/discover.tsx:35` | needs_human → retry → in_progress → pending_gate | fix committed and pushed (c346fb064250) |

## What was checked

- **SonarQube Cloud issues:** 19 open, of the types VULNERABILITY,BUG,CODE_SMELL. Line numbers are from Sonar's latest analysis.
- **SonarQube Cloud security hotspots:** 0 waiting for a review.
- **Tirion's review of the code:** has reviewed 60 of 60 source files. Its findings come from an AI, so confirm them before acting.
- **Flaky tests:** ran the tests 5 times and saw 2 with mixed results. One that rarely fails can be missed.
- **Port scan:** skipped, because SCAN_TARGET_HOST isn't set.

## Logs

- [run.log](run.log): everything the crew printed
- [findings](findings): the changes to each finding this night
