-- MET418 | Group 18 | Phase 4 Part 5 | Read-only checks for the eight public tables
-- Select one numbered statement through its semicolon, then press F5.
-- Expected values refer to the original single-day CSV import.

-- 1. Confirm the connection and PostGIS version.
SELECT current_database() AS database_name, current_user AS login_name,
       PostGIS_Lib_Version() AS postgis_version;

-- 2. Check every column for NULL or blank text and count repeated primary IDs.
-- Each missing count is a number of rows. osm_id is optional in the schema.
WITH entries AS (
 SELECT 'sampling_sites' AS dataset,site_id::text AS id,to_jsonb(t)-'geom' AS fields FROM public.sampling_sites t
 UNION ALL SELECT 'noise_observations',observation_id::text,to_jsonb(t) FROM public.noise_observations t
 UNION ALL SELECT 'hospitals',hospital_id,to_jsonb(t)-'geom' FROM public.hospitals t
 UNION ALL SELECT 'education',education_id,to_jsonb(t)-'geom' FROM public.education t
 UNION ALL SELECT 'roads',road_id,to_jsonb(t)-'geom' FROM public.roads t
 UNION ALL SELECT 'landuse',landuse_id,to_jsonb(t)-'geom' FROM public.landuse t
 UNION ALL SELECT 'islamabad_boundary',boundary_id::text,to_jsonb(t)-'geom' FROM public.islamabad_boundary t
 UNION ALL SELECT 'noise_standards',zone_type,to_jsonb(t) FROM public.noise_standards t
), expected(dataset,n) AS (VALUES
 ('sampling_sites',50),('noise_observations',200),('hospitals',72),('education',406),
 ('roads',22087),('landuse',1195),('islamabad_boundary',1),('noise_standards',4))
SELECT dataset,n AS expected,count(fields) AS actual,
 count(id)-count(DISTINCT id) AS repeated_ids,
 count(fields) FILTER (WHERE EXISTS
   (SELECT 1 FROM jsonb_each_text(fields) AS f WHERE f.value IS NULL OR btrim(f.value)='')) AS missing_rows
FROM expected LEFT JOIN entries USING(dataset) GROUP BY dataset,n ORDER BY dataset;

-- 3. Inspect the eight primary keys and one foreign key. All should be validated.
SELECT conrelid::regclass AS table_name, pg_get_constraintdef(oid) AS key_definition,
       convalidated AS validated
FROM pg_constraint
WHERE contype IN ('p','f') AND conrelid IN
 ('public.sampling_sites'::regclass,'public.noise_observations'::regclass,
 'public.hospitals'::regclass,'public.education'::regclass,'public.roads'::regclass,
 'public.landuse'::regclass,'public.islamabad_boundary'::regclass,'public.noise_standards'::regclass)
ORDER BY 1,2;

-- 4. Check actual stored geometry on every feature. Expect six rows and zero issues.
WITH layers AS (
 SELECT 'sampling_sites' AS layer,'POINT' AS wanted,geom FROM public.sampling_sites
 UNION ALL SELECT 'hospitals','POINT',geom FROM public.hospitals
 UNION ALL SELECT 'education','POINT',geom FROM public.education
 UNION ALL SELECT 'roads','MULTILINESTRING',geom FROM public.roads
 UNION ALL SELECT 'landuse','MULTIPOLYGON',geom FROM public.landuse
 UNION ALL SELECT 'islamabad_boundary','MULTIPOLYGON',geom FROM public.islamabad_boundary)
SELECT layer,GeometryType(geom) AS actual_type,ST_SRID(geom) AS srid,
 count(*) AS features,
 count(*) FILTER (WHERE geom IS NULL OR ST_IsEmpty(geom) OR NOT ST_IsValid(geom)
 OR ST_SRID(geom)<>4326 OR GeometryType(geom)<>wanted) AS issues
FROM layers GROUP BY layer,GeometryType(geom),ST_SRID(geom) ORDER BY layer;

-- 5. Check the six GiST geometry indexes and observation site_id index.
WITH required(tbl,col,method) AS (VALUES
 ('sampling_sites','geom','gist'),('education','geom','gist'),('hospitals','geom','gist'),
 ('roads','geom','gist'),('landuse','geom','gist'),('islamabad_boundary','geom','gist'),
 ('noise_observations','site_id','btree'))
SELECT tbl,col,method,EXISTS (
 SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
 JOIN pg_am a ON a.oid=c.relam
 JOIN pg_attribute f ON f.attrelid=i.indrelid AND f.attnum=i.indkey[0]
 WHERE i.indrelid=to_regclass('public.'||tbl) AND f.attname=col AND a.amname=method
 AND i.indisvalid AND i.indisready AND i.indpred IS NULL) AS index_ok
FROM required ORDER BY tbl;

-- 6. Check site links, repeated site/time records, source label and date.
SELECT count(*) AS observations, count(DISTINCT n.site_id) AS sites,
 count(*) FILTER (WHERE s.site_id IS NULL) AS orphan_rows,
 count(*)-count(DISTINCT (n.site_id,n.observation_date,n.observation_time)) AS repeated_times,
 count(*) FILTER (WHERE n.data_type='synthetic') AS synthetic_rows,
 count(*) FILTER (WHERE n.observation_date IS DISTINCT FROM DATE '2026-12-18') AS other_dates
FROM public.noise_observations n LEFT JOIN public.sampling_sites s ON n.site_id=s.site_id;

-- 7. Verify each site has exactly one observation at every expected time.
-- Starting from sampling_sites includes sites with zero observations.
WITH per_site AS (
 SELECT s.site_id, count(n.observation_id)=4
 AND count(*) FILTER (WHERE time_period='morning' AND observation_time=TIME '08:00')=1
 AND count(*) FILTER (WHERE time_period='afternoon' AND observation_time=TIME '14:00')=1
 AND count(*) FILTER (WHERE time_period='evening' AND observation_time=TIME '18:00')=1
 AND count(*) FILTER (WHERE time_period='night' AND observation_time=TIME '23:00')=1 AS complete
 FROM public.sampling_sites s LEFT JOIN public.noise_observations n USING(site_id)
 GROUP BY s.site_id)
SELECT count(*) AS total_sites, count(*) FILTER (WHERE complete) AS complete_sites,
 count(*) FILTER (WHERE NOT complete) AS sites_to_review,
 array_agg(site_id ORDER BY site_id) FILTER (WHERE NOT complete) AS review_ids
FROM per_site;

-- 8. Spatial check using the group's boundary. Expect 50 inside, 0 on edge, 0 outside.
SELECT b.boundary_name,count(*) AS sites,
 count(*) FILTER (WHERE ST_Within(s.geom,b.geom)) AS inside,
 count(*) FILTER (WHERE ST_Touches(s.geom,b.geom)) AS on_edge,
 count(*) FILTER (WHERE ST_Disjoint(s.geom,b.geom)) AS outside,
 count(*)-count(DISTINCT ST_AsEWKB(s.geom)) AS repeated_locations
FROM public.sampling_sites s CROSS JOIN public.islamabad_boundary b
GROUP BY b.boundary_id,b.boundary_name;

-- 9. Compare stored values against the four NEQS reference rows.
WITH expected(zone_type,d,n) AS (VALUES
 ('residential',55,45),('commercial',65,55),('industrial',75,65),('silence',50,45))
SELECT zone_type,day_limit,night_limit,
 CASE WHEN day_limit=d AND night_limit=n THEN 'OK' ELSE 'REVIEW' END AS result
FROM expected FULL JOIN public.noise_standards USING(zone_type) ORDER BY zone_type;

-- 10. Descriptive statistics of simulated values. Arithmetic mean is not acoustic Leq.
SELECT time_period, count(*) AS observations, min(noise_db) AS min_db,
 round(avg(noise_db),2) AS mean_db, max(noise_db) AS max_db
FROM public.noise_observations WHERE data_type='synthetic'
GROUP BY time_period ORDER BY min(observation_time);
