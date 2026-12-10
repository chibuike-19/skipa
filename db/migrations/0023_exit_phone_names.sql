-- Exit phones nobody named were all called "Exit phone", so the offline email read "Exit phone is
-- offline" and the dashboard could not tell them apart. They become "Exit phone N", numbered per
-- branch in the order they were first seen (new phones get the next number in code). Data only.
UPDATE exit_devices AS d
SET label = 'Exit phone ' || n.position
FROM (
  SELECT id, row_number() OVER (PARTITION BY branch_id ORDER BY created_at, id) AS position
  FROM exit_devices
) AS n
WHERE n.id = d.id AND d.label = 'Exit phone';
