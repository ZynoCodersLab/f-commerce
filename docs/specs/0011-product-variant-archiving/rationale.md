# 0011. Product variant archiving: rationale

## Context

Variants live in `product_variants` (spec 0006) and keep their identity by combination. Today a product edit that drops a combination hard deletes that row. Order lines survive because they store name, label, price, and cost snapshots (spec 0007), but their `variant_id` becomes null and the variant's SKU is freed for reuse. Spec 0007 AC-13 accepted this as a stopgap and opened scope feature 21.

Spec 0006 AC-4 makes `variants` the full cross product of `options`. So a seller cannot retire one combination (Red / XL) at all. The only lever is removing a whole option value, which deletes every combination using it, including ones already sold.

The forces: past orders should keep a live reference; a SKU must not be silently freed; the cross product rule keeps the matrix editor and the order picker simple and should survive; the PATCH variant save is already intricate (position swaps, SKU swaps, image preservation), so the change must stay testable; stock (and later inventory, feature 11) must not count a retired variant; and both owners and staff manage the catalog (spec 0009).

Workspace: the decision is repo wide (contracts, backend, frontend), so it sits in `docs/specs/` beside 0006 and 0007.

## Options considered

### Option 1: Implicit soft delete only

Keep the matrix as is, but when a PATCH drops a combination that has orders, keep the row as archived instead of deleting it. No explicit archive action.

**Pros**: smallest change; no new endpoints.
**Cons**: still no way to retire one combination under the cross product rule; retiring means restructuring options.

### Option 2: Archive state on the variant row, with set aside rows for ordered variants (chosen)

Add `archived_at` and a nullable `position`. Explicit archive and restore endpoints toggle one matrix row; archived rows stay in the matrix so the cross product holds. A PATCH that drops an ordered combination sets it aside (archived, outside the matrix); adding the combination back brings the same row back, archived.

**Pros**: retires one combination; ordered variants are never deleted; SKU and identity survive every path; the cross product rule is untouched.
**Cons**: three variant states instead of one; more branches in the PATCH save; set aside rows can be stranded by renames or new options.

### Option 3: Block removing ordered variants

Explicit archive for single rows, but a PATCH that would drop an ordered combination returns 409 `VARIANT_IN_USE`.

**Pros**: no set aside state; simple to reason about.
**Cons**: once a value has been sold it can never leave the options, so the matrix only grows; a seller who stops selling Red forever keeps a Red column of archived rows.

### Option 4: Relax the cross product rule

Let `variants` be any subset of the cross product, so retiring means omitting the row (soft deleted).

**Pros**: no archive flag in the matrix; flexible.
**Cons**: changes a shipped contract (0006 AC-4) that the form, picker, and validation rely on; a missing combination becomes ambiguous (never created, retired, or a client bug).

## Rationale

Option 2 is the only one that meets the scope "done when" (leaves the pickers, stays readable, restores with identity and SKU) while keeping the cross product contract. Option 1 can't retire a single combination, Option 3 traps sellers with options they no longer sell, and Option 4 reopens a shipped contract for a narrow gain.

The engineer chose each detail in the design conversation. The main ones:

- **Explicit per row archive** (not a toggle in the edit form), because a reversible one click action fits the detail screen. Archived rows stay editable so the seller can restock before restoring.
- **Set aside instead of delete** for ordered rows, with never ordered rows still deleted, so the table doesn't fill with rows nobody needs.
- **Returning rows stay archived** and keep their stored values on the server, so nothing old goes back on sale by surprise and a client that sends blanks can't erase a SKU.
- **Last active rule** (409 `LAST_ACTIVE_VARIANT`) points the seller to product archive, and it makes "has an active variant" equal "is variant based", which the stock SQL relies on.
- **A new 409 `VARIANT_ARCHIVED`** for orders instead of the 0007 style 400, so the screen can name the variant.
- **`FOR SHARE` locks** in order writes, so a line never lands on a variant archived or deleted a moment earlier. The cost is brief waits between an order write and an edit of the same product.

Calls made at write time (recommended, runner up in brackets):

- **Endpoints**: `POST .../variants/:variantId/archive` and `/restore`, addressed by id, mirroring product archive (spec 0006). [A PATCH with an archived flag per row: it mixes a reversible state change into the full replacement body.]
- **Version**: variant actions use and bump the product version, since variants belong to the product aggregate. [A per variant version: two concurrency tokens for one form.]
- **DTO shape**: a separate `setAsideVariants` array, so `variants` keeps meaning "the matrix" for every existing client. [One list with nullable position: every consumer would have to filter.]
- **`hasOrders`**: one batched query per response over the new partial index on `order_items(variant_id)`. [Per row EXISTS: up to 50 queries per product, 1000 per list page.]
- **SKU check**: a SKU held by a set aside row that stays set aside counts as taken inside the same product. Without this, the existing "same product may swap SKUs" exclusion would let a new row collide with the unique index.
- **Check order**: existence, product archived, variant state, version, then the last active rule, matching the 0006 order where state checks come before the version check.
- **Lock order**: product rows `FOR SHARE` in ascending id after the order row lock, so concurrent order writes can't deadlock each other.
- **Hint wording** for stranded set aside rows covers missing values, missing option names, and options added later. The set aside section is collapsed by default and hidden when empty.
- **Archived date** shown in the business timezone (spec 0008), like every other timestamp.
