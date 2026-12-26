-- MET418 Group 18 | Phase 4 Part 6 | Islamabad noise mapping
-- Read-only. In the project database highlight ONE statement through its
-- final semicolon and press F5. Use public as the default schema.
-- 18 December 2026, 18:00 local time. All noise values are simulated.
-- For another period change the time in Q1-Q4 together.

-- Q1. Which sites are within 100 m of a hospital or education point?
-- The buffer distance is for screening only. Each site appears once.
WITH facilities AS (
    SELECT geom FROM hospitals
    UNION ALL
    SELECT geom FROM education
)
SELECT s.site_id, s.location_name, n.noise_db AS simulated_db
FROM sampling_sites s
JOIN noise_observations n USING (site_id)
WHERE n.observation_date = DATE '2026-12-18'
  AND n.observation_time = TIME '18:00'
  AND EXISTS (
      SELECT 1 FROM facilities f
      WHERE ST_DWithin(s.geom::geography, f.geom::geography, 100)
  )
ORDER BY simulated_db DESC, s.site_id;

-- Q2. Compare simulated values by intersecting land use.
-- A site can belong to several classes. Count it once per class.
WITH matches AS (
    SELECT DISTINCT s.site_id, l.landuse_type, n.noise_db
    FROM sampling_sites s
    JOIN noise_observations n USING (site_id)
    LEFT JOIN landuse l ON ST_Intersects(s.geom, l.geom)
    WHERE n.observation_date = DATE '2026-12-18'
      AND n.observation_time = TIME '18:00'
)
SELECT COALESCE(landuse_type, 'No polygon match') AS land_use,
       COUNT(*) AS sites, ROUND(AVG(noise_db), 2) AS mean_db,
       MAX(noise_db) AS max_db
FROM matches
GROUP BY landuse_type
ORDER BY mean_db DESC;

-- Q3. Nearest major road segment by straight-line distance in metres.
-- Major roads in this analysis are trunk, primary and secondary.
WITH nearest AS (
    SELECT DISTINCT ON (s.site_id)
           s.site_id, s.location_name, n.noise_db AS simulated_db,
           r.road_name, r.road_type,
           ST_Distance(s.geom::geography, r.geom::geography) AS metres
    FROM sampling_sites s
    JOIN noise_observations n USING (site_id)
    CROSS JOIN roads r
    WHERE r.road_type IN ('trunk', 'primary', 'secondary')
      AND n.observation_date = DATE '2026-12-18'
      AND n.observation_time = TIME '18:00'
    ORDER BY s.site_id, metres, r.road_id
)
SELECT site_id, location_name, simulated_db, road_name, road_type,
       ROUND(metres::numeric, 2) AS distance_m
FROM nearest
ORDER BY simulated_db DESC, site_id;

-- Q4. Five highest simulated sites strictly inside the supplied boundary.
-- These are ranked sites, not statistically significant spatial clusters.
SELECT s.site_id, s.location_name, n.noise_db AS simulated_db, s.geom
FROM sampling_sites s
JOIN noise_observations n USING (site_id)
JOIN islamabad_boundary b ON ST_Within(s.geom, b.geom)
WHERE b.boundary_id = 55
  AND n.observation_date = DATE '2026-12-18'
  AND n.observation_time = TIME '18:00'
ORDER BY simulated_db DESC, s.site_id
LIMIT 5;

-- Q5. Map 100 m screening buffers around the mapped hospital points.
-- Open the Geometry Viewer for the buffer_geom column.
SELECT hospital_id, hospital_name,
       ST_Buffer(geom::geography, 100)::geometry AS buffer_geom
FROM hospitals
ORDER BY hospital_name, hospital_id;

-- Q6. Explain why Q2 counts can add up to more than 50 sites.
WITH coverage AS (
    SELECT s.site_id, COUNT(DISTINCT l.landuse_type) AS classes
    FROM sampling_sites s
    LEFT JOIN landuse l ON ST_Intersects(s.geom, l.geom)
    GROUP BY s.site_id
)
SELECT COUNT(*) AS total_sites,
       COUNT(*) FILTER (WHERE classes = 0) AS no_match,
       COUNT(*) FILTER (WHERE classes = 1) AS one_class,
       COUNT(*) FILTER (WHERE classes > 1) AS multiple_classes
FROM coverage;
