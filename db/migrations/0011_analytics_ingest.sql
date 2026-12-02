-- Analytics ingest and forwarding (AD §9.2, AN-11). Additive only.
--
-- 1. Client retries are stored once: unique (client_event_id, occurred_at) on the partitioned
--    parent (the partition key must be part of it; a retry repeats both).
-- 2. Monthly partitions: the worker (skipa_platform, no CREATE rights) keeps three months ahead and
--    drops partitions older than 24 months through two SECURITY DEFINER functions owned by the
--    migration role (brief §7, analytics.partitions_maintain).
-- 3. The PostHog forwarder's cursor and monthly count (analytics.forward_posthog, cap AN-07).
CREATE UNIQUE INDEX events_client_event_key ON analytics.events (client_event_id, occurred_at);

CREATE OR REPLACE FUNCTION analytics.ensure_partitions(months_ahead int) RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, analytics AS $$
DECLARE
  first date := date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')::date;
  m date;
  name text;
  created int := 0;
BEGIN
  IF months_ahead < 0 OR months_ahead > 12 THEN
    RAISE EXCEPTION 'months_ahead must be 0..12';
  END IF;
  FOR i IN 0..months_ahead LOOP
    m := (first + make_interval(months => i))::date;
    name := format('events_%s', to_char(m, 'YYYY_MM'));
    IF to_regclass(format('analytics.%I', name)) IS NULL THEN
      EXECUTE format('CREATE TABLE analytics.%I PARTITION OF analytics.events FOR VALUES FROM (%L) TO (%L)',
                     name, m, (m + interval '1 month')::date);
      created := created + 1;
    END IF;
  END LOOP;
  RETURN created;
END $$;

CREATE OR REPLACE FUNCTION analytics.drop_partitions_older_than(months int) RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, analytics AS $$
DECLARE
  cutoff date := (date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') - make_interval(months => months))::date;
  part record;
  dropped int := 0;
BEGIN
  IF months < 24 THEN
    RAISE EXCEPTION 'analytics events are kept at least 24 months (AN-11)';
  END IF;
  FOR part IN
    SELECT c.relname FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_class p ON p.oid = i.inhparent
      JOIN pg_namespace n ON n.oid = p.relnamespace
     WHERE n.nspname = 'analytics' AND p.relname = 'events' AND c.relname ~ '^events_\d{4}_\d{2}$'
  LOOP
    IF to_date(substr(part.relname, 8), 'YYYY_MM') < cutoff THEN
      EXECUTE format('DROP TABLE analytics.%I', part.relname);
      dropped := dropped + 1;
    END IF;
  END LOOP;
  RETURN dropped;
END $$;

REVOKE ALL ON FUNCTION analytics.ensure_partitions(int) FROM PUBLIC;
REVOKE ALL ON FUNCTION analytics.drop_partitions_older_than(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION analytics.ensure_partitions(int) TO skipa_platform;
GRANT EXECUTE ON FUNCTION analytics.drop_partitions_older_than(int) TO skipa_platform;

SELECT analytics.ensure_partitions(3);

CREATE TABLE analytics.forward_state (
  target          text PRIMARY KEY CHECK (target IN ('posthog')),
  last_received_at timestamptz NOT NULL,
  last_id         uuid NOT NULL,
  month           date NOT NULL,
  month_count     int NOT NULL DEFAULT 0
);
GRANT SELECT, INSERT, UPDATE ON analytics.forward_state TO skipa_platform;
