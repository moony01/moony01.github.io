-- Digest every synthetic row including owner and content without exporting it.
SELECT source, count(*), encode(sha256(convert_to(string_agg(row_data, E'\n' ORDER BY row_data),'UTF8')),'hex')
FROM (
 SELECT 'kpop-legacy' AS source, to_jsonb(c)::text AS row_data FROM public.kft_comments c
 UNION ALL SELECT 'sgt-legacy',to_jsonb(c)::text FROM public.sgt_comments c
 UNION ALL SELECT 'member',to_jsonb(c)::text FROM moony84_private.comments c
 UNION ALL SELECT 'routes',to_jsonb(r)::text FROM moony84_private.routes r
) AS snapshot GROUP BY source ORDER BY source;
