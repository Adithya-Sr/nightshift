# Bugs in pull request #4: Accept phone numbers with a 91 prefix

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/4
- **Author:** Adithya-Sr
- **Branches:** `phone-format-and-delivery-updates` into `main`
- **State:** open
- **Commit checked:** `f801b29330c08215bcc825bda51bfe7e352b12f1`
- **Report written:** 2026-12-22T07:57:33.006Z

## Pull request with the fixes

- PR #31, https://github.com/Adithya-Sr/restaurant-demo/pull/31: 2 fixes, merging into `phone-format-and-delivery-updates`. Status: needs you.

## What the pull request does

The PR changes the phone transform so that a leading `91` without a `+` is also stripped from registration phone numbers. It also adds an early-exit check in `advanceDeliveries` that is meant to skip orders that are out for delivery but not yet due to arrive.

## Summary

2 problems found: bug 2.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | CRITICAL | `return` instead of `continue` stops delivery processing for every order after the first in-transit one | `backend/src/services/orders.ts:73` | Tirion |
| 2 | Bug | MAJOR | Valid 10-digit mobile numbers that start with 91 are mangled and rejected | `backend/src/validation.ts:22` | Tirion |

## Details

### 1. `return` instead of `continue` stops delivery processing for every order after the first in-transit one

- **Status:** Needs you in PR #31: SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** CRITICAL
- **Where:** `backend/src/services/orders.ts:73`
- **Found by:** Tirion
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `code-bug-f4a80ae8390b`

```ts
     70 |     for (const order of due) {
     71 |       const pickedUpAt = order.ready_at + config.pickupDelayMs;
     72 |       const deliveredAt = pickedUpAt + config.deliveryDelayMs;
>    73 |       if (order.status === 'out_for_delivery' && deliveredAt > now) return;
     74 |       if (order.status === 'ready') {
     75 |         db.run(`UPDATE orders SET status = 'out_for_delivery' WHERE id = ?`, order.id);
     76 |         addEvent(db, order.id, 'out_for_delivery', pickedUpAt);
```

#### What's wrong

`advanceDeliveries` loops over every order that is `ready` or `out_for_delivery` and whose pickup time has passed. The new line `if (order.status === 'out_for_delivery' && deliveredAt > now) return;` is meant to skip one order. Because it sits inside the `for` loop within the `db.tx` callback, `return` leaves the whole callback instead. So the first in-transit order that has not arrived yet ends the loop, and every order after it in the result is never processed. The SELECT has no ORDER BY, so which orders get skipped depends on row order.

#### When it happens

Order A is `out_for_delivery` with its delivery time still in the future. Order B comes after A in the query result. B is either `ready` with pickup due (it should move to `out_for_delivery`) or `out_for_delivery` with its delivery time passed (it should become `delivered`). When `advanceDeliveries` runs, it reaches A and returns, so B is never updated. This keeps happening on every call for as long as A is still in transit.

#### Why it matters

Other customers' orders stop advancing. They stay `ready` or `out_for_delivery` well past their real times, and their status-change events are never recorded until the blocking order arrives. With steady traffic there is almost always one order in transit, so status updates can be delayed for everyone.

#### How to fix it

Skip only the current order: `if (order.status === 'out_for_delivery' && deliveredAt > now) continue;`

### 2. Valid 10-digit mobile numbers that start with 91 are mangled and rejected

- **Status:** Needs you in PR #31: SonarQube Cloud didn't analyse PR #31. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/validation.ts:22`
- **Found by:** Tirion
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `code-bug-f71bff3653fc`

```ts
     19 |   email: z.string({ error: 'Email is required' }).trim().toLowerCase().max(200, 'Email is too long').pipe(z.email('Enter a valid email address')),
     20 |   phone: z
     21 |     .string({ error: 'Phone is required' })
>    22 |     .transform((value) => value.replace(/[\s-]/g, '').replace(/^\+?91/, ''))
     23 |     .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number')),
     24 |   password: z.string({ error: 'Password is required' }).min(8, 'Password must be at least 8 characters').max(200, 'Password is too long'),
     25 | });
```

#### What's wrong

The transform now runs `.replace(/^\+?91/, '')`, which removes a leading `91` even when there is no `+` and the input is already a plain 10-digit number. Indian mobile numbers start with 6-9, so numbers beginning with `91` are valid. Stripping those two digits leaves 8 digits, which fail the `^[6-9]\d{9}$` check. Numbers starting with `9191` turn into a different 8-digit string that also fails.

#### When it happens

A user registers with phone `9123456789`. The transform produces `23456789`, and validation fails with 'Enter a 10-digit Indian mobile number'. The same number entered as `+919123456789` still works.

#### Why it matters

Everyone whose mobile number starts with 91 (a large share of the Indian 9x range) cannot register unless they add `+91` or `91` in front. Before this PR, the plain 10-digit number was accepted.

#### How to fix it

Strip the country code only when it comes before a full 10-digit number: `.replace(/^(?:\+?91)(?=[6-9]\d{9}$)/, '')`, or strip only when the string is 12 or more digits long.

## What was checked

- **SonarQube Cloud:** analysed this commit.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.
