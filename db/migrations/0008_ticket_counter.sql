-- Support ticket numbers (T-LK-00231, AD §7.3) are gap-free per branch like orders and receipts, so
-- branch_counters gains a 'ticket' counter. Additive only.
ALTER TABLE branch_counters DROP CONSTRAINT branch_counters_counter_check;
ALTER TABLE branch_counters ADD CONSTRAINT branch_counters_counter_check
  CHECK (counter IN ('order', 'receipt', 'ticket'));
