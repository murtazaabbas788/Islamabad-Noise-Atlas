-- MET418 Group 18 | Run in the project database using pgAdmin Query Tool.
-- 1. Check the connection first.
SELECT current_database(), current_user, version();

-- 2. Enable and verify PostGIS.
CREATE EXTENSION IF NOT EXISTS postgis;
SELECT PostGIS_Full_Version();

-- 3. Run this entire block together. Existing tables are never replaced.
BEGIN;
CREATE TABLE public.sampling_sites (
    site_id integer PRIMARY KEY,
    location_name text NOT NULL,
    area_type text NOT NULL,
    osm_id text,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom geometry(Point,4326) GENERATED ALWAYS AS
        (ST_SetSRID(ST_MakePoint(longitude, latitude),4326)) STORED
);

CREATE TABLE public.noise_observations (
    site_id integer NOT NULL REFERENCES public.sampling_sites(site_id),
    data_type text NOT NULL,
    observation_id integer PRIMARY KEY,
    noise_db numeric NOT NULL,
    observation_date date NOT NULL,
    observation_time time NOT NULL,
    time_period text NOT NULL
);

CREATE TABLE public.hospitals (
    hospital_id text PRIMARY KEY,
    hospital_name text NOT NULL,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom geometry(Point,4326) GENERATED ALWAYS AS
        (ST_SetSRID(ST_MakePoint(longitude, latitude),4326)) STORED
);

CREATE TABLE public.education (
    education_id text PRIMARY KEY,
    institution_name text NOT NULL,
    institution_type text NOT NULL,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    geom geometry(Point,4326) GENERATED ALWAYS AS
        (ST_SetSRID(ST_MakePoint(longitude, latitude),4326)) STORED
);

CREATE TABLE public.roads (
    road_id text PRIMARY KEY,
    road_name text NOT NULL,
    road_type text NOT NULL,
    wkt_geom text NOT NULL,
    geom geometry(MultiLineString,4326) GENERATED ALWAYS AS
        (ST_GeomFromText(wkt_geom,4326)) STORED
);

CREATE TABLE public.landuse (
    landuse_id text PRIMARY KEY,
    landuse_name text NOT NULL,
    landuse_type text NOT NULL,
    wkt_geom text NOT NULL,
    geom geometry(MultiPolygon,4326) GENERATED ALWAYS AS
        (ST_GeomFromText(wkt_geom,4326)) STORED
);

CREATE TABLE public.islamabad_boundary (
    boundary_id integer PRIMARY KEY,
    boundary_name text NOT NULL,
    wkt_geom text NOT NULL,
    geom geometry(MultiPolygon,4326) GENERATED ALWAYS AS
        (ST_GeomFromText(wkt_geom,4326)) STORED
);

CREATE TABLE public.noise_standards (
    zone_type text PRIMARY KEY,
    day_limit integer NOT NULL,
    night_limit integer NOT NULL
);

CREATE INDEX ON public.sampling_sites USING gist (geom);
CREATE INDEX ON public.hospitals USING gist (geom);
CREATE INDEX ON public.education USING gist (geom);
CREATE INDEX ON public.roads USING gist (geom);
CREATE INDEX ON public.landuse USING gist (geom);
CREATE INDEX ON public.islamabad_boundary USING gist (geom);
CREATE INDEX ON public.noise_observations (site_id);
COMMIT;

-- 4. Expect eight rows. Use these ordered columns for CSV import.
SELECT table_name, string_agg(column_name, ', ' ORDER BY ordinal_position) AS csv_columns
FROM information_schema.columns
WHERE table_schema = 'public' AND is_generated = 'NEVER'
AND table_name IN ('sampling_sites','noise_observations','hospitals','education',
                   'roads','landuse','islamabad_boundary','noise_standards')
GROUP BY table_name ORDER BY table_name;

-- 5. Expect six rows with SRID 4326.
SELECT f_table_name, type, srid FROM public.geometry_columns
WHERE f_table_schema = 'public' AND f_table_name IN
('sampling_sites','hospitals','education','roads','landuse','islamabad_boundary')
ORDER BY f_table_name;
