# Bugs in pull request #3: Simplify owner settings fallbacks and review paging

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/3
- **Author:** Adithya-Sr
- **Branches:** `owner-settings-and-review-paging` into `main`
- **State:** open
- **Commit checked:** `40eff6510d4d1ee1a32ed550555586c68ed75e83`
- **Report written:** 2026-12-21T10:42:16.400Z

> **This report is incomplete.** SonarQube Cloud: hasn't analysed this pull request yet.

## What the pull request does

The pull request changes the owner settings PATCH handler to fall back to stored values with `||` instead of `??`. It also moves the review page offset into a variable with a new formula, `page * REVIEW_PAGE_SIZE` for pages after the first.

## Summary

2 problems found: bug 2.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | MAJOR | Owners can no longer set the delivery fee or minimum order to 0 | `backend/src/routes/owner.ts:43` | Tirion |
| 2 | Bug | MAJOR | Review paging skips reviews 11–20 and leaves the last page empty | `backend/src/routes/restaurants.ts:110` | Tirion |

## Details

### 1. Owners can no longer set the delivery fee or minimum order to 0

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/owner.ts:43`
- **Found by:** Tirion
- **Finding:** `code-bug-c93352969266`

```ts
     40 |       'UPDATE restaurants SET is_open = ?, description = ?, delivery_fee = ?, min_order = ?, delivery_minutes = ? WHERE id = ?',
     41 |       body.isOpen === undefined ? current.is_open : Number(body.isOpen),
     42 |       body.description || current.description,
>    43 |       body.deliveryFee || current.delivery_fee,
     44 |       body.minOrder || current.min_order,
     45 |       body.deliveryMinutes || current.delivery_minutes,
     46 |       current.id,
```

#### What's wrong

`PATCH /owner/restaurant` updates a restaurant's settings and keeps the stored value for any field the request leaves out. The pull request changed that fallback from `??` to `||`.

- `??` falls back only when the value is `undefined` or `null`, meaning the field was not sent.
- `||` also falls back when the value is `0`.

`0` is a valid value for two of these fields. `ownerRestaurantBody` in `backend/src/validation.ts` accepts `deliveryFee` and `minOrder` with a minimum of 0, the settings form uses `min={0}` for both, and the restaurant page shows "Free delivery" when the fee is 0.

A submitted `0` passes validation, but `body.deliveryFee || current.delivery_fee` (line 43) and `body.minOrder || current.min_order` (line 44) then replace it with the old value.

`description` and `deliveryMinutes` are not affected in practice, because validation rejects an empty description and any delivery time below 5.

#### When it happens

A restaurant has a ₹25 delivery fee (stored as 2500 paise). The owner enters `0` in **Delivery fee** and clicks **Save settings**, which sends `{"deliveryFee": 0, ...}`. The server evaluates `0 || 2500` and writes 2500 back. It responds with 200 and the page shows "Settings saved.", but the fee is still ₹25. Setting **Minimum order** to 0 fails the same way.

#### Why it matters

Owners cannot offer free delivery or remove the minimum order once either value is above zero, and the success message hides the failure. Customers keep being charged the old delivery fee, and carts below the old minimum are still refused, because `buildQuote` reads both values from the database.

#### How to fix it

Go back to `??`, so that only missing fields fall back:

```ts
body.description ?? current.description,
body.deliveryFee ?? current.delivery_fee,
body.minOrder ?? current.min_order,
body.deliveryMinutes ?? current.delivery_minutes,
```

### 2. Review paging skips reviews 11–20 and leaves the last page empty

- **Status:** New, not triaged yet
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/restaurants.ts:110`
- **Found by:** Tirion
- **Finding:** `code-bug-105d82785b82`

```ts
    107 |     const id = idParam(req, 'id', 'Restaurant');
    108 |     if (!getRestaurant(db, id)) throw notFound('Restaurant');
    109 |     const { page } = pageQuery.parse(req.query);
>   110 |     const offset = page > 1 ? page * REVIEW_PAGE_SIZE : 0;
    111 |     const total = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM reviews WHERE restaurant_id = ?', id)?.n ?? 0;
    112 |     const items = db.all(
    113 |       `SELECT id, author_name AS authorName, rating, comment, created_at AS createdAt FROM reviews
```

#### What's wrong

`GET /restaurants/:id/reviews` returns reviews 10 at a time, and `page` starts at 1. The number of rows to skip should be `(page - 1) * REVIEW_PAGE_SIZE`, which is what the code used before.

The new line is `const offset = page > 1 ? page * REVIEW_PAGE_SIZE : 0;`. Page 1 is still correct, but every later page skips 10 rows too many:

| Page | Correct offset | New offset |
|---|---|---|
| 1 | 0 | 0 |
| 2 | 10 | 20 |
| 3 | 20 | 30 |

The 11th to 20th newest reviews are therefore never returned on any page. `total` is still the full count, so the frontend `Pager` still offers the same number of pages, and the last one is always empty.

#### When it happens

A restaurant has 15 reviews. The pager offers 2 pages. Opening page 2 requests `?page=2`, the query runs with `LIMIT 10 OFFSET 20`, and no rows come back. The page shows "No written reviews yet." even though 5 more reviews exist. With 35 reviews, page 2 shows reviews 21–30, page 3 shows 31–35, and page 4 is empty.

#### Why it matters

For every restaurant with more than 10 reviews, customers cannot see the 11th to 20th newest reviews, and the last page wrongly says there are none. No stored data is lost.

#### How to fix it

Subtract 1 from the page number. No special case is needed for page 1, because validation guarantees `page >= 1`:

```ts
const offset = (page - 1) * REVIEW_PAGE_SIZE;
```

## What was checked

- **SonarQube Cloud:** hasn't analysed this pull request yet.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.
