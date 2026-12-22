# Bugs in pull request #3: Simplify owner settings fallbacks and review paging

- **Pull request:** Adithya-Sr/restaurant-demo, https://github.com/Adithya-Sr/restaurant-demo/pull/3
- **Author:** Adithya-Sr
- **Branches:** `owner-settings-and-review-paging` into `main`
- **State:** open
- **Commit checked:** `40eff6510d4d1ee1a32ed550555586c68ed75e83`
- **Report written:** 2026-12-22T07:57:33.006Z

## Pull request with the fixes

- PR #32, https://github.com/Adithya-Sr/restaurant-demo/pull/32: 2 fixes, merging into `owner-settings-and-review-paging`. Status: needs you.

## What the pull request does

The PR changes the owner restaurant PATCH so missing fields fall back to the current values with `||` instead of `??`. It also moves the review page offset into a new expression, `page > 1 ? page * REVIEW_PAGE_SIZE : 0`.

## Summary

2 problems found: bug 2.

| # | Type | Severity | Problem | Where | Found by |
|---|---|---|---|---|---|
| 1 | Bug | MAJOR | An owner can no longer set the delivery fee or minimum order to 0 | `backend/src/routes/owner.ts:43` | Tirion |
| 2 | Bug | MAJOR | Review paging skips a page: page 2 onward starts one page too far | `backend/src/routes/restaurants.ts:110` | Tirion |

## Details

### 1. An owner can no longer set the delivery fee or minimum order to 0

- **Status:** Needs you in PR #32: SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/owner.ts:43`
- **Found by:** Tirion
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `code-bug-fb679e2f2179`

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

`ownerRestaurantBody` in `backend/src/validation.ts` accepts `deliveryFee` and `minOrder` values of 0 or more (`paise(label, 0)`), so 0 is a valid choice, for example free delivery. The PATCH handler now uses `body.deliveryFee || current.delivery_fee` and `body.minOrder || current.min_order`. Because `0` is falsy, `||` throws away the 0 the owner sent and writes the old value back. The old `??` only fell back when the field was `undefined`. (`description` needs at least 1 character and `deliveryMinutes` needs at least 5, so the `||` change does not affect those two fields.)

#### When it happens

An owner whose delivery fee is 4000 paise sends `PATCH /owner/restaurant` with `{ "deliveryFee": 0 }`, or sends `{ "minOrder": 0 }` to remove the minimum order. The request returns 200, but the response and the database still show 4000 (or the old minimum).

#### Why it matters

Owners cannot offer free delivery or drop the minimum order. The update fails silently, so the API reports success while customers keep paying the old fee or meeting the old minimum.

#### How to fix it

Go back to nullish coalescing for these fields:
```ts
body.deliveryFee ?? current.delivery_fee,
body.minOrder ?? current.min_order,
```
It is simplest to use `??` for all four fields.

### 2. Review paging skips a page: page 2 onward starts one page too far

- **Status:** Needs you in PR #32: SonarQube Cloud didn't analyse PR #32. Its Free plan only covers pull requests into the main branch. Review and merge it yourself
- **Type:** Bug
- **Severity:** MAJOR
- **Where:** `backend/src/routes/restaurants.ts:110`
- **Found by:** Tirion
- **Proof:** reproduced ❌ -> fixed ✅ -> Sonar gate pending
- **Finding:** `code-bug-711a2588b4ab`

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

The offset used to be `(page - 1) * REVIEW_PAGE_SIZE`. It is now `page > 1 ? page * REVIEW_PAGE_SIZE : 0`. Page 1 still gets 0, but page 2 now gets 20 instead of 10, and page N gets N*10 instead of (N-1)*10. So reviews 11-20 never show on any page, and the last page comes back empty.

#### When it happens

A restaurant has 25 reviews. `GET /restaurants/1/reviews?page=2` returns reviews 21-25 (offset 20) instead of 11-20. `?page=3` returns nothing (offset 30), even though `total` is 25 and the page count is 3.

#### Why it matters

Every user browsing reviews past the first page sees reviews 11-20 vanish and gets an empty final page. Pagination controls built from `total` and `pageSize` no longer match the data.

#### How to fix it

```ts
const offset = (page - 1) * REVIEW_PAGE_SIZE;
```

## What was checked

- **SonarQube Cloud:** analysed this commit.
- **Tirion:** reviewed this commit. Its findings come from an AI, so confirm them before acting.
