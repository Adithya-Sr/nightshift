# Bugs in pull request #5: Add order summary to the orders page

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/5
- **Author:** Adithya-Sr
- **Branches:** `order-summary` into `main`
- **State:** open
- **Commit checked:** `e7ed483f7008abc9112466ed0cade59c653a1276`
- **Report written:** 2026-12-21T10:42:16.400Z

> **This report is incomplete.** SonarQube Cloud: hasn't analysed this pull request yet.

## What the pull request does

Adds a `GET /orders/summary` endpoint that returns a customer's order count, total spent and total saved. The orders page now shows these figures under its heading.

## Summary

3 problems found: bug 3.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | MAJOR | Order summary returns a 500 for customers with no countable orders | `backend/src/services/summary.ts:15` | Tirion |
| 2 | Bug | MAJOR | Orders declined by the restaurant are counted as spent and saved | `backend/src/services/summary.ts:12` | Tirion |
| 3 | Bug | MINOR | Summary goes stale while the order list below it keeps refreshing | `frontend/src/app/orders/page.tsx:12` | Tirion |

## Details

### 1. Order summary returns a 500 for customers with no countable orders

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/summary.ts:15`
- **Found by:** Tirion
- **Finding:** `code-bug-cba0c75c1a57`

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

`totalSpent` is calculated with `counted.map((order) => order.total).reduce((sum, total) => sum + total)`, which has no initial value. In JavaScript, calling `reduce` on an empty array without an initial value throws `TypeError: Reduce of empty array with no initial value`.

`counted` is empty when the customer has no orders, or when every order was filtered out as cancelled. The next line, `totalSaved`, passes `0` as the initial value and so handles this case correctly.

Nothing catches the error in the service or the route, so the shared error handler turns it into a 500 `INTERNAL` response.

#### When it happens

A newly registered customer opens the orders page before ordering anything, or a customer whose only order was cancelled opens it. The page requests `GET /orders/summary`, the `reduce` call throws, and the API answers with a 500 instead of `{ orders: 0, totalSpent: 0, totalSaved: 0 }`.

#### Why it matters

Every new customer, and every customer with only cancelled orders, gets a server error on each visit to the orders page. The page ignores the summary request's error, so the summary line is simply missing with no explanation. The rest of the page still works.

#### How to fix it

Pass an initial value of `0`:

```ts
totalSpent: counted.reduce((sum, order) => sum + order.total, 0),
```

### 2. Orders declined by the restaurant are counted as spent and saved

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/services/summary.ts:12`
- **Found by:** Tirion
- **Finding:** `code-bug-d7efa796e52d`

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

The filter that drops orders that never went ahead checks the same status twice:

```ts
order.status !== 'cancelled' && order.status !== 'cancelled'
```

An order can end without going ahead in two ways: `cancelled` (by the customer) and `rejected` (declined by the restaurant). The second check was evidently meant to be `'rejected'`. As written, rejected orders pass the filter and are included in all three figures. This contradicts the function's own comment, "Orders that never went ahead are left out", and the owner statistics query, which excludes both statuses from revenue.

#### When it happens

A customer places a ₹500 order with a ₹100 discount and the restaurant declines it, setting its status to `rejected`. The orders page shows the order as "Declined by restaurant", but the summary still reads "1 order, ₹500 spent, ₹100 saved".

#### Why it matters

Any customer who has had an order declined sees an inflated order count, total spent and total saved. It looks as though they were charged for an order that was never fulfilled.

#### How to fix it

Check for `rejected` in the second condition:

```ts
const counted = rows.filter((order) => order.status !== 'cancelled' && order.status !== 'rejected');
```

### 3. Summary goes stale while the order list below it keeps refreshing

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MINOR
- **Where:** `frontend/src/app/orders/page.tsx:12`
- **Found by:** Tirion
- **Finding:** `code-bug-c9185351e94b`

```tsx
      9 | 
     10 | export default function OrdersPage() {
     11 |   const { data, error, reload } = useApi<{ items: Order[] }>('/orders', (current) => current.items.some((order) => !isFinished(order)));
>    12 |   const summary = useApi<{ summary: OrderSummary }>('/orders/summary').data?.summary;
     13 | 
     14 |   return (
     15 |     <>
```

#### What's wrong

The order list is loaded with `useApi('/orders', pollWhile)`, which refreshes every 4 seconds while any order is unfinished. The summary is loaded with `useApi('/orders/summary')` and no `pollWhile` function, so it is fetched once when the page opens and never again.

The summary depends on order status, because orders that did not go ahead are meant to be left out. When a status change arrives through the list's polling, the totals above it are not updated.

This is separate from the wrong status filter in `summary.ts`. Once that filter is fixed, the page will still show the old totals until it is reloaded.

#### When it happens

A customer has the orders page open with one order in the `placed` state, then cancels that order in another tab. Within about 4 seconds the list shows it as "Cancelled", but the summary still includes its count, amount and discount. The same happens when a restaurant declines the order, once the backend filter excludes rejected orders.

#### Why it matters

Customers watching an active order can see totals that contradict the list directly below them. The figures correct themselves when the page is reopened or reloaded, and no stored data is affected.

#### How to fix it

Refetch the summary whenever the polled list changes. Keep the `reload` function returned by the summary's `useApi` call and run it when the order statuses change:

```tsx
const { data: summaryData, reload: reloadSummary } = useApi<{ summary: OrderSummary }>('/orders/summary');
const summary = summaryData?.summary;
const statuses = data?.items.map((order) => `${order.id}:${order.status}`).join();

useEffect(() => {
  if (statuses !== undefined) void reloadSummary();
}, [statuses, reloadSummary]);
```

Alternatively, return the summary in the `/orders` response so both always update together.

## What was checked

- **SonarQube Cloud:** hasn't analysed this pull request yet.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.
