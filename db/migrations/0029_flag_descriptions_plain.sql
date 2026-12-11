-- The super admin's configuration shows these descriptions, and they carried planning-document
-- codes ("(D-23)"). The seed is fixed too, but it never changes rows that exist. Data only; a
-- description that was reworded since is left alone.
UPDATE feature_flags f
   SET description = v.plain
  FROM (VALUES
    ('superadmin_second_step',
     'Super admins must pass a TOTP second step (D-23)',
     'Super admins must pass a TOTP second step'),
    ('skipa_home',
     'Skipa home: stores, support and profile outside a store (D-12)',
     'Skipa home: stores, support and profile outside a store'),
    ('first_time_tours',
     'First-time tours on shopper, dashboard and exit (SH-31, SD-21, EX-12)',
     'First-time tours on shopper, dashboard and exit')
  ) AS v(key, coded, plain)
 WHERE f.key = v.key AND f.description = v.coded;
