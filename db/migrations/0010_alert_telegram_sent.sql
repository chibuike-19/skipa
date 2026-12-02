-- Telegram fan-out for platform alerts (AD-05, AD §6.9): when an alert was last sent, so critical
-- alerts are sent again every 30 minutes while open. Additive only.
ALTER TABLE alerts ADD COLUMN telegram_sent_at timestamptz;
