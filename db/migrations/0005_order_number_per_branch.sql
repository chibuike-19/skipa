-- Order numbers are counted per branch (SKP-LK-04815), like receipt numbers, but branch codes are
-- only unique within an organisation: two stores with a Lekki "LK" branch would both reach
-- SKP-LK-00001. Scope the uniqueness to the branch, as receipts already are. No code relied on the
-- platform-wide key and no orders exist on any server yet.
ALTER TABLE orders ADD CONSTRAINT orders_branch_order_number_key UNIQUE (branch_id, order_number);
ALTER TABLE orders DROP CONSTRAINT orders_order_number_key;
