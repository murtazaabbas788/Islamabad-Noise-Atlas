"""MET418 | Group 18. Read-only API for the existing public tables."""
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, request, abort, jsonify
from geoalchemy2 import Geometry
from sqlalchemy import Column, Integer, MetaData, Table, Text, URL, create_engine, select, text
from sqlalchemy.exc import SQLAlchemyError
from werkzeug.exceptions import BadRequest

load_dotenv(Path(__file__).with_name(".env"))
if not os.getenv("DB_NAME"):
    raise SystemExit("Copy .env.example to .env and enter the PostgreSQL connection details.")
app = Flask(__name__)
url = URL.create("postgresql+psycopg", username=os.getenv("DB_USER", "postgres"),
                 password=os.getenv("DB_PASSWORD"), host=os.getenv("DB_HOST", "localhost"),
                 port=int(os.getenv("DB_PORT", "5432")), database=os.environ["DB_NAME"])
engine = create_engine(url, pool_pre_ping=True, connect_args={
    "connect_timeout": 5, "options": "-c default_transaction_read_only=on -c statement_timeout=30000"
})

# Map the existing table. No create_all or schema changes.
sites = Table("sampling_sites", MetaData(),
    Column("site_id", Integer, primary_key=True), Column("location_name", Text),
    Column("area_type", Text), Column("geom", Geometry("POINT", srid=4326)),
    schema="public")

def rows(statement, **params):
    if isinstance(statement, str):
        statement = text(statement)
    with engine.connect() as connection:
        return [dict(r) for r in connection.execute(statement, params).mappings()]

def geojson(records, **metadata):
    features = []
    for row in records:
        geometry = json.loads(row.pop("shape"))
        features.append(dict(type="Feature", geometry=geometry, properties=row))
    return jsonify(type="FeatureCollection", count=len(features), features=features, **metadata)

def period():
    value = request.args.get("period", "evening").lower()
    if value not in ("morning", "afternoon", "evening", "night"):
        abort(400, "Choose morning, afternoon, evening or night.")
    return value

def radius():
    try:
        value = int(request.args.get("radius", "100"))
    except ValueError:
        value = 0
    if not 1 <= value <= 5000:
        abort(400, "Radius must be an integer from 1 to 5000 metres.")
    return value

@app.errorhandler(BadRequest)
def invalid(error):
    return jsonify(error=error.description), 400

@app.errorhandler(SQLAlchemyError)
def database_error(error):
    print("Database error:", type(error).__name__, getattr(getattr(error,"orig",None), "sqlstate", None), flush=True)
    return jsonify(error="Check .env, PostgreSQL service, PostGIS and the eight public tables."), 503

@app.get("/")
def home():
    return jsonify(project="Islamabad Noise GIS", data="Simulated observations, 2026-12-18",
                   endpoints=sorted(r.rule for r in app.url_map.iter_rules() if r.rule.startswith("/api/")))

@app.get("/api/health")
def health():
    return rows("""SELECT current_database() AS database_name, PostGIS_Lib_Version() AS postgis,
                 (SELECT count(*) FROM public.sampling_sites) AS sites,
                 (SELECT count(*) FROM public.noise_observations) AS observations""")[0]

@app.get("/api/sites")
def locations():
    # GeoAlchemy2 builds the PostGIS ST_AsGeoJSON expression for this geometry column.
    s = sites.c
    query = select(s.site_id, s.location_name, s.area_type, s.geom.ST_AsGeoJSON().label("shape"))
    term = request.args.get("q", "").strip()
    if term:
        query = query.where(s.location_name.icontains(term, autoescape=True))
    return geojson(rows(query.order_by(s.site_id)))

# Common query used by three map routes. Bind all user values separately.
NOISE = """
SELECT s.site_id,s.location_name,s.area_type,n.time_period,n.data_type,
       n.noise_db::float AS noise_db,ST_AsGeoJSON(s.geom) AS shape
FROM public.sampling_sites s JOIN public.noise_observations n USING(site_id)
WHERE n.observation_date=DATE '2026-12-18' AND n.time_period=:period
"""
ORDER = " ORDER BY n.noise_db DESC,s.site_id"

@app.get("/api/noise")
def noise():
    return geojson(rows(NOISE + ORDER, period=period()), simulated=True)

@app.get("/api/nearby")
def nearby():
    metres = radius()
    condition = """
    AND EXISTS (SELECT 1 FROM (
        SELECT geom FROM public.hospitals UNION ALL SELECT geom FROM public.education
    ) f WHERE ST_DWithin(s.geom::geography,f.geom::geography,:radius))
    """
    return geojson(rows(NOISE + condition + ORDER, period=period(), radius=metres),
                   simulated=True, radius_m=metres)

@app.get("/api/facility-areas")
def screening_areas():
    return geojson(rows("""
      WITH facilities AS (
        SELECT hospital_name AS name,'hospital' AS kind,geom FROM public.hospitals
        UNION ALL SELECT institution_name,'education',geom FROM public.education
      )
      SELECT name,kind,ST_X(geom) AS lon,ST_Y(geom) AS lat,
        ST_AsGeoJSON(ST_Buffer(geom::geography,:radius)::geometry) AS shape
      FROM facilities f WHERE EXISTS (
        SELECT 1 FROM public.sampling_sites s
        WHERE ST_DWithin(s.geom::geography,f.geom::geography,:radius)
      )
    """,radius=radius()))

@app.get("/api/top-sites")
def top_sites():
    condition = """ AND EXISTS (SELECT 1 FROM public.islamabad_boundary b
                    WHERE b.boundary_id=55 AND ST_Within(s.geom,b.geom))"""
    return geojson(rows(NOISE + condition + ORDER + " LIMIT 5", period=period()), simulated=True)

@app.get("/api/landuse-stats")
def landuse_stats():
    data = rows("""
    WITH matches AS (
      SELECT DISTINCT s.site_id,l.landuse_type,n.noise_db
      FROM public.sampling_sites s JOIN public.noise_observations n USING(site_id)
      LEFT JOIN public.landuse l ON ST_Intersects(s.geom,l.geom)
      WHERE n.observation_date=DATE '2026-12-18' AND n.time_period=:period
    )
    SELECT coalesce(landuse_type,'No polygon match') AS land_use,count(*) AS sites,
           round(avg(noise_db),2)::float AS mean_db,max(noise_db)::float AS max_db
    FROM matches GROUP BY landuse_type ORDER BY mean_db DESC
    """, period=period())
    return jsonify(simulated=True, categories=data, note="Sites may intersect several classes.")

@app.get("/api/nearest-roads")
def nearest_roads():
    return geojson(rows("""
    WITH nearest AS (
        SELECT DISTINCT ON (s.site_id) s.site_id,s.location_name,s.geom,
            n.noise_db::float AS noise_db,r.road_name,r.road_type,r.road_id,r.geom AS road_geom,
            ST_Distance(s.geom::geography,r.geom::geography) AS metres
        FROM public.sampling_sites s JOIN public.noise_observations n USING(site_id)
        CROSS JOIN public.roads r
        WHERE r.road_type IN ('trunk','primary','secondary')
          AND n.observation_date=DATE '2026-12-18' AND n.time_period=:period
        ORDER BY s.site_id,metres,r.road_id
    )
    SELECT site_id,location_name,noise_db,road_name,road_type,road_id,
           round(metres::numeric,2)::float AS distance_m,
           ST_AsGeoJSON(ST_Transform(ST_ClosestPoint(ST_Transform(road_geom,32643),
                 ST_Transform(geom,32643)),4326)) AS road_endpoint,
           ST_AsGeoJSON(geom) AS shape
    FROM nearest ORDER BY noise_db DESC,site_id
    """, period=period()), simulated=True)

@app.get("/api/hospital-buffers")
def buffers():
    metres = radius()
    return geojson(rows("""
      SELECT hospital_id,hospital_name,
             ST_AsGeoJSON(ST_Buffer(geom::geography,:radius)::geometry) AS shape
      FROM public.hospitals ORDER BY hospital_name,hospital_id
    """, radius=metres), radius_m=metres, note="Illustrative screening buffers only.")

@app.get("/api/standards")
def standards():
    return jsonify(rows("SELECT zone_type,day_limit,night_limit FROM public.noise_standards ORDER BY zone_type"))

@app.get("/api/boundary")
def boundary():
    return geojson(rows("SELECT boundary_id,boundary_name,ST_AsGeoJSON(geom) AS shape FROM public.islamabad_boundary"))

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
