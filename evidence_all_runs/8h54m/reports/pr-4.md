# Bugs in pull request #4: Accept phone numbers with a 91 prefix

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/4
- **Author:** Adithya-Sr
- **Branches:** `phone-format-and-delivery-updates` into `main`
- **State:** open
- **Commit checked:** `f801b29330c08215bcc825bda51bfe7e352b12f1`
- **Report written:** 2026-12-21T10:42:16.400Z

> **This report is incomplete.** SonarQube Cloud: hasn't analysed this pull request yet.

## What the pull request does

The pull request lets registration accept Indian mobile numbers entered with a bare `91` prefix as well as `+91`. It also adds an early exit to the simulated courier loop (`advanceDeliveries`), meant to skip orders that are still in transit.

## Summary

2 problems found: bug 2.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | CRITICAL | One in-transit order stops delivery updates for every order after it | `backend/src/services/orders.ts:73` | Tirion |
| 2 | Bug | MAJOR | Valid 10-digit mobile numbers starting with 91 are rejected at registration | `backend/src/validation.ts:22` | Tirion |

## Details

### 1. One in-transit order stops delivery updates for every order after it

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** CRITICAL
- **Where:** `backend/src/services/orders.ts:73`
- **Found by:** Tirion
- **Finding:** `code-bug-fded59d97491`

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

`advanceDeliveries` loads all orders, across all restaurants, that are `ready` or `out_for_delivery` and past their pickup time. It then updates them one by one in a `for` loop inside a `db.tx(() => { ... })` callback.

The new line is meant to skip an order that is still on its way:

```ts
if (order.status === 'out_for_delivery' && deliveredAt > now) return;
```

Inside the callback, `return` does not move on to the next order. It ends the whole callback, and the transaction commits with only the orders handled so far. Every later order in the list is left untouched, even if it is due for pickup or delivery. No error is raised.

#### When it happens

With the default 60-second delivery delay:

1. Order 1 was picked up 10 seconds ago, so it is `out_for_delivery` and not yet due.
2. Order 2, possibly from another restaurant, is `ready` and its pickup time has passed.
3. Anyone opens an order page, an order list or the owner stats, which calls `advanceDeliveries`.
4. If the query returns order 1 first, the function returns there. Order 2 stays `ready` instead of becoming `out_for_delivery`.

The same happens if order 2 is already `out_for_delivery` and due to be marked `delivered`.

#### Why it matters

Customers and restaurant owners across the whole app see stale order statuses whenever another order earlier in the list is in transit. With a steady flow of orders, some can stay stuck well past their due time. Customers cannot review an order that has arrived, because reviews require the `delivered` status, and the owner's delivered and in-progress counts are wrong.

#### How to fix it

Use `continue` so that only the current order is skipped:

```ts
if (order.status === 'out_for_delivery' && deliveredAt > now) continue;
```

The line can also be removed. The existing `ready` and `arrived` checks already leave an in-transit order unchanged.

### 2. Valid 10-digit mobile numbers starting with 91 are rejected at registration

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/validation.ts:22`
- **Found by:** Tirion
- **Finding:** `code-bug-926c31d8f8d0`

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

The registration schema removes the country code and then requires exactly 10 digits starting with 6 to 9. The pull request changed the prefix pattern from `/^\+91/` to `/^\+?91/`, which makes the plus sign optional.

The pattern now removes a leading `91` from any input, without checking whether it is a country code. Indian mobile numbers can themselves start with `91`. For those, the first two digits of the real number are removed, leaving 8 digits, and the length check fails.

#### When it happens

A user registers with the phone number `9123456789`, a valid 10-digit number in the format the form asks for ("10 digits"). The transform turns it into `23456789`, and registration fails with "Enter a 10-digit Indian mobile number". Before this change the number was accepted.

#### Why it matters

Anyone whose mobile number starts with `91` can no longer register by entering it normally. The error message tells them to enter what they already entered. The only workaround is to add the country code, which the form does not suggest.

#### How to fix it

Remove a bare `91` only when 10 more digits follow it:

```ts
.transform((value) => value.replace(/[\s-]/g, '').replace(/^(?:\+91|91(?=\d{10}$))/, ''))
```

This keeps `9123456789` as it is, and still reduces `919123456789` and `+919123456789` to `9123456789`.

## What was checked

- **SonarQube Cloud:** hasn't analysed this pull request yet.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.
