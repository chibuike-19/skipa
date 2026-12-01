# generic_csv: product file (v1)

The file-mode POS connector (AD §6.7). A store exports its products from its POS and uploads the
file in the Store dashboard (`POST /v1/store/pos/files`), daily or whenever prices change. Final
layouts are adjusted per POS export format at onboarding; this is the default.

## Format

- UTF-8 (a byte-order mark is fine), comma-separated, one header row, up to 5 MB.
- Quote fields that contain commas, quotes or line breaks (`"Rice, long grain 5 kg"`).
- Column names are matched without regard to case or surrounding spaces, in any order. Extra columns
  are ignored.

| Column           | Required | Meaning                                                                                      |
| ---------------- | -------- | -------------------------------------------------------------------------------------------- |
| `pos_product_id` | yes      | The product's ID in the POS. Products are matched on it. At most 64 characters.              |
| `barcode`        | yes¹     | EAN-13, UPC-A (12) or EAN-8 with a valid check digit. Empty = no barcode (not sellable).     |
| `name`           | yes      | Product name, at most 200 characters.                                                        |
| `department`     | yes¹     | The POS department. New products go to the category this department is mapped to.            |
| `branch_code`    | yes      | The branch code (`LK`, `VI`, …). One row per product per branch.                             |
| `price_naira`    | yes      | Price in naira with up to 2 decimals (`1250`, `1250.50`, `"1,250.50"`). Converted to kobo.   |
| `stock_qty`      | yes¹     | Whole number, 0 or more. Empty = unknown.                                                    |
| `active`         | yes¹     | `true`/`false` (also `yes`/`no`, `1`/`0`). Empty = true. `false` = removed in the POS.       |
| `variable_price` | no       | `true` for items priced at the till (never sold through Skipa). With it, the price may be 0. |
| `sold_by_weight` | no       | `true` for items sold by weight (never sold through Skipa).                                  |

¹ The column must be present; the value may be empty.

## What happens to a file

1. On upload the file is read once: a missing column, an unknown branch code, or (for a store
   manager) a branch that is not theirs rejects the whole file with `SYS-400`. The same file
   uploaded twice is one import.
2. A background job (`pos.import_file`) applies the rows. Bad rows are skipped and reported with
   their spreadsheet line (header = line 1); good rows still apply. A file where nothing applies is
   `rejected` (`POS-004`).
3. Prices and stock update per branch; every price in the file counts as freshly synced. A changed
   price is added to the price history. Name, barcode, department, variable price and sold by weight
   come from the file; weight, extra checks, till-only and category stay as the store set them.
4. Shoppers see the change within about 30 seconds (catalogue snapshot rebuild).

## Example

```csv
pos_product_id,barcode,name,department,branch_code,price_naira,stock_qty,active
P0002-00001,6150002000011,Malt drink 33 cl,DRINKS,VI,400.00,120,true
P0002-00002,,"Rice, long grain 5 kg",GROCERY,VI,"12,500.00",14,true
P0002-00003,6150002000035,Old biscuit,SNACKS,VI,250,0,false
```

## Sales and shift-close files (v1)

Skipa generates both at 23:30 WAT, one of each per branch with activity, for the store to import
into the POS by 09:00 (PO-03, PO-06). They appear under **Files** in the Store dashboard
(`GET /v1/store/pos/files`, outbound) and download as CSV (`downloadUrl`). Same encoding as above;
lines end with CRLF; amounts are naira with two decimals and no grouping (`1250.50`); times are WAT
(`2026-12-02 10:15:00`).

### Sales/refunds file: `skipa-sales-<BRANCH>-<date>.csv`

Every sale, refund and lost chargeback waiting for the POS at that branch, one row per line. A
posting goes into exactly one file; a run that finds nothing new writes no file.

| Column             | Meaning                                                                      |
| ------------------ | ---------------------------------------------------------------------------- |
| `receipt_number`   | Skipa receipt number; refunds and chargebacks repeat the original receipt's  |
| `branch_code`      | Branch code                                                                  |
| `till_id`          | The Skipa till in the POS (set at onboarding)                                |
| `paid_at_wat`      | When it was paid (sales) or recorded (refunds, chargebacks)                  |
| `pos_product_id`   | The product's ID in the POS                                                  |
| `barcode`          | Barcode, if any                                                              |
| `quantity`         | Units                                                                        |
| `unit_price_naira` | Price per unit as charged                                                    |
| `line_total_naira` | Quantity × unit price                                                        |
| `tender_channel`   | `card`, `bank_transfer` or `ussd` for sales; how the store paid back refunds |
| `tender_reference` | Paystack reference for sales; Skipa's refund key for refunds/chargebacks     |
| `type`             | `sale`, `refund` or `chargeback`                                             |

After importing it, the store presses **Confirm** (`POST /v1/store/pos/files/{fileId}/confirm`):
its sales and refunds then count as in the POS for reconciliation.

### Shift-close file: `skipa-shift-close-<BRANCH>-<date>.csv`

What the Skipa till took that WAT day (sales by paid time, refunds by recorded time). Columns
`business_date,branch_code,till_id,line,channel,count,amount_naira`, with these rows:

| `line`       | `channel`                       | `count`                    | `amount_naira`   |
| ------------ | ------------------------------- | -------------------------- | ---------------- |
| `sales`      | empty                           | sales                      | total sold       |
| `channel`    | `card`, `bank_transfer`, `ussd` | sales paid so              | amount paid so   |
| `refunds`    | empty                           | refunds + lost chargebacks | total given back |
| `items_sold` | empty                           | units sold                 | empty            |

The same figures are on the dashboard at any time (`GET /v1/store/shift-close/{date}?branchId=`).
