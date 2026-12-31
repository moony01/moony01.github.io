SELECT md5(string_agg(concat_ws(':',c.relname,a.attname,a.atttypid::regtype,a.attnotnull),',' ORDER BY c.relname,a.attnum)) AS columns,
 md5(pg_get_viewdef('home89.active'::regclass)) AS active,
 (SELECT md5(string_agg(proname||prosrc,',' ORDER BY proname)) FROM pg_proc
 WHERE (pronamespace='home89'::regnamespace AND proname IN ('allowed','login','save_profile','existing'))
 OR (pronamespace='public'::regnamespace AND proname IN ('moony90_home','moony95_sgt'))) AS functions
FROM pg_class c JOIN pg_attribute a ON c.oid=a.attrelid AND a.attnum>0 AND NOT a.attisdropped
WHERE c.relnamespace='home89'::regnamespace AND c.relname IN ('active','flow','account','sessions','gateway_secret','identity','profile');
