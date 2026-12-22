# Bugs in pull request #5: Add order summary to the orders page

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/5
- **Author:** Adithya-Sr
- **Branches:** `order-summary` into `main`
- **State:** open
- **Commit checked:** `e7ed483f7008abc9112466ed0cade59c653a1276`
- **Report written:** 2026-12-22T07:57:33.006Z

## Pull request with the fixes

- PR #30, https://github.com/Adithya-Sr/restaurant-demo/pull/30: 3 fixes, merging into `order-summary`. Status: needs you.

## What the pull request does

Adds a `GET /orders/summary` customer endpoint, backed by a new `orderSummary` service. It returns the customer's order count, total spent and total saved, skipping orders that never went ahead. The orders page shows this as a line under the heading.

## Summary

3 problems found: bug 3.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | MAJOR | Correct one of the identical sub-expressions on both sides of operator "&&" | `backend/src/services/summary.ts:12` | SonarQube Cloud |
| 2 | Bug | MAJOR | Add an initial value to this "reduce()" call. | `backend/src/services/summary.ts:15` | SonarQube Cloud |
| 3 | Bug | MINOR | Order summary is fetched once and goes stale while the orders list keeps refreshing | `frontend/src/app/orders/page.tsx:96` | Tirion |

## Details

### 1. Correct one of the identical sub-expressions on both sides of operator "&&"

- **Status:** Needs you in PR #30: SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/summary.ts:12`
- **Found by:** SonarQube Cloud, rule [`typescript:S1764`](#rule-typescripts1764), Identical expressions should not be used on both sides of a binary operator
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `cve-a2caa9c40431`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&pullRequest=5&issues=AaKYflGnKyDthQO1QeGj

```ts
      9 | /** Lifetime totals for one customer. Orders that never went ahead are left out. */
     10 | export function orderSummary(db: Db, userId: number) {
     11 |   const rows = db.all<SummaryRow>('SELECT status, total, discount FROM orders WHERE user_id = ?', userId);
>    12 |   const counted = rows.filter((order) => order.status !== 'cancelled' && order.status !== 'cancelled');
     13 |   return {
     14 |     orders: counted.length,
     15 |     totalSpent: counted.map((order) => order.total).reduce((sum, total) => sum + total),
```

#### What's wrong

Correct one of the identical sub-expressions on both sides of operator "&&"

### 2. Add an initial value to this "reduce()" call.

- **Status:** Needs you in PR #30: SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/summary.ts:15`
- **Found by:** SonarQube Cloud, rule [`typescript:S6959`](#rule-typescripts6959), "Array.reduce()" calls should include an initial value
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `cve-98799b643532`
- **Link:** https://sonarcloud.io/project/issues?id=Adithya-Sr_restaurant-demo&pullRequest=5&issues=AaKYflGnKyDthQO1QeGk

```ts
     12 |   const counted = rows.filter((order) => order.status !== 'cancelled' && order.status !== 'cancelled');
     13 |   return {
     14 |     orders: counted.length,
>    15 |     totalSpent: counted.map((order) => order.total).reduce((sum, total) => sum + total),
     16 |     totalSaved: counted.reduce((sum, order) => sum + order.discount, 0),
     17 |   };
     18 | }
```

#### What's wrong

Add an initial value to this "reduce()" call.

### 3. Order summary is fetched once and goes stale while the orders list keeps refreshing

- **Status:** Needs you in PR #30: SonarQube Cloud didn't analyse PR #30. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/app/orders/page.tsx:96`
- **Found by:** Tirion
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `code-bug-52745269f484`

#### What's wrong

1. The orders list is loaded with `useApi('/orders', pollWhile)`. While any order is still in progress, it reloads every few seconds, so status changes show up live.
2. The new summary is loaded with `useApi('/orders/summary')` with no `pollWhile` argument. In `useApi` (`frontend/src/lib/api.ts`), that means it is fetched once when the page mounts and never again.
3. The summary's numbers depend on order status: orders that never went ahead are supposed to be left out. When an order's status changes, the list on the same page updates but the summary line does not. The page then shows two figures that disagree.

#### When it happens

A customer opens the orders page while an order is still `placed`. The restaurant then rejects it, or the order is cancelled. A poll updates the list to show 'Rejected' or 'Cancelled'. The line above it still reads, for example, '3 orders, ₹900 spent' and still counts that order, until the customer reloads the page.

#### Why it matters

Customers on the orders page see an order count and spend that contradict the list right below them. This is display-only; no data is lost.

#### How to fix it

Refresh the summary whenever the list refreshes. For example, take `reload` from the summary's `useApi` and call it when the orders data changes:
```tsx
const summaryApi = useApi<{ summary: OrderSummary }>('/orders/summary');
useEffect(() => { if (data) summaryApi.reload(); }, [data]);
```
Alternatively, work out the summary on the client from `data.items`, or return it as part of the `/orders` response.

## What was checked

- **SonarQube Cloud:** analysed this commit.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.

## Rules

What SonarQube Cloud says about each rule that is broken above.

### Rule typescript:S1764

**Identical expressions should not be used on both sides of a binary operator**

#### Why it matters

Using the same value on both sides of a binary operator is a code defect. In the case of logical operators, it is either a copy/paste error and,
therefore, a bug, or it is simply duplicated code and should be simplified. In the case of bitwise operators and most binary mathematical operators,
having the same value on both sides of an operator yields predictable results and should be simplified as well.

**Noncompliant code example**

```
if (a == b && a == b) { // if the first one is true, the second one is too
  doX();
}
if (a > a) { // always false
  doW();
}

var j = 5 / 5; //always 1
var k = 5 - 5; //always 0
```

**Exceptions**

The specific case of testing one variable against itself is a valid test for `NaN` and is therefore ignored.

Similarly, left-shifting 1 onto 1 is common in the construction of bit masks, and is ignored.

Moreover comma operator `,` and `instanceof` operator are ignored as there are use-cases when there usage is valid.

```
if (f !== f) { // test for NaN value
  console.log("f is NaN");
}

var i = 1 << 1; // Compliant
var j = a << a; // Noncompliant
```

### Rule typescript:S6959

**"Array.reduce()" calls should include an initial value**

#### Why it matters

The `Array.prototype.reduce()` method in JavaScript is used to apply a function against an accumulator and each element in the array
(from left to right) to reduce it to a single output value. It is a convenient method that can simplify logic in your code.

However, it’s important to always provide an initial value as the second argument to `reduce()`. The initial value is used as the first
argument to the first call of the callback function. If no initial value is supplied, JavaScript will use the first element of the array as the
initial accumulator value and start iterating at the second element.

This can lead to runtime errors if the array is empty, as `reduce()` will throw a TypeError.

```
function sum(xs) {
  return xs.reduce((acc, current) => acc + current); // Noncompliant
}
console.log(sum([1, 2, 3, 4, 5])); // Prints 15
console.log(sum([])); // TypeError: Reduce of empty array with no initial value
```

To fix this, always provide an initial value as the second argument to `reduce()`.

```
function sum(xs) {
  return xs.reduce((acc, current) => acc + current, 0);
}
console.log(sum([1, 2, 3, 4, 5])); // Prints 15
console.log(sum([])); // Prints 0
```
