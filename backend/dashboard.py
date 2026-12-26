"""Local MET418 dashboard. The Phase 5 app handles read-only spatial requests."""
import secrets, time, logging, threading
from pathlib import Path
from decimal import Decimal, InvalidOperation
from datetime import date
from flask import send_from_directory, request, session, abort
from sqlalchemy import create_engine, text
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.exceptions import HTTPException
from app import app, rows, geojson, url
from create_admin import users

WEB = Path(__file__).resolve().parents[1] / "frontend"
app.config.update(SECRET_KEY=secrets.token_hex(32), SESSION_COOKIE_HTTPONLY=True,
                  SESSION_COOKIE_SAMESITE="Strict", SESSION_COOKIE_NAME="atlas_session",
                  MAX_CONTENT_LENGTH=8192, TRUSTED_HOSTS=["localhost","127.0.0.1"])
# This engine is used only for the constrained update below.
writer = create_engine(url,pool_pre_ping=True,connect_args={"connect_timeout":5,
                       "options":"-c statement_timeout=5000"})
sessions, failures = {}, []
lock = threading.Lock()
dummy = generate_password_hash(secrets.token_urlsafe(20))
logging.basicConfig(level=logging.INFO)

@app.get('/dashboard/')
def dashboard():
    return send_from_directory(WEB, 'index.html')

@app.get('/dashboard/<path:asset>')
def assets(asset):
    return send_from_directory(WEB,asset)

@app.after_request
def headers(response):
    if request.path.startswith('/api/'):
        response.headers['Cache-Control']='no-store'
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['X-Frame-Options']='DENY'
    response.headers['Referrer-Policy']='strict-origin-when-cross-origin'
    response.headers['Content-Security-Policy']=("default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.opentopomap.org https://server.arcgisonline.com; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'")
    return response

@app.errorhandler(HTTPException)
def error(exc):
    return {"error":exc.description},exc.code

@app.get('/api/observations')
def observations():
    return geojson(rows("""
      SELECT n.observation_id,s.site_id,s.location_name,s.area_type,n.data_type,
        n.observation_date::text AS observation_date, n.observation_time::text AS observation_time,
        n.time_period,n.noise_db::float AS noise_db, ST_AsGeoJSON(s.geom) AS shape
      FROM public.sampling_sites s JOIN public.noise_observations n USING(site_id)
      WHERE n.observation_date=DATE '2026-12-18' AND n.data_type='synthetic'
      ORDER BY s.site_id,n.observation_time
    """), simulated=True)

# Fixed SQL for each layer. All geometry is WGS84 for Leaflet.
layers = {
    "hospitals": "SELECT hospital_id AS id,hospital_name AS name,ST_AsGeoJSON(geom) AS shape FROM public.hospitals",
    "education": "SELECT education_id AS id,institution_name AS name,institution_type AS kind,ST_AsGeoJSON(geom) AS shape FROM public.education",
    "roads": """SELECT road_id AS id,road_name AS name,road_type AS kind,
          ST_AsGeoJSON(geom) AS shape FROM public.roads WHERE road_type IN ('primary','trunk','secondary')""",
    "landuse": """SELECT landuse_id AS id,landuse_name AS name,landuse_type AS kind,
          ST_AsGeoJSON(geom) AS shape FROM public.landuse"""
}
@app.get('/api/layers/<layer>')
def layer_data(layer):
    if layer not in layers: abort(404)
    return geojson(rows(layers[layer]))

# Same-origin JSON mutations only. Sessions expire after 30 minutes and on restart.
def editor_session():
    entry=sessions.get(session.get('key'))
    if not entry or entry[1]<time.time() or users().get(entry[0])!=entry[2]:
        abort(401,"Sign in again.")
    return entry

@app.before_request
def guard():
    if request.path.startswith('/api/admin/') and request.method!='OPTIONS':
        if request.method in ('GET','HEAD'):
            editor_session()
            return
        if request.headers.get('Origin') != request.host_url.rstrip('/') or not request.is_json:
            abort(403,"Use the local dashboard to submit changes.")
        if not isinstance(request.json,dict): abort(400,"Expected JSON.")
        if request.path!='/api/admin/login':
            entry=editor_session()
            if not secrets.compare_digest(entry[3],request.headers.get('X-CSRF-Token','')):
                abort(403,"Refresh and sign in again.")

@app.post('/api/admin/login')
def login():
    name=str(request.json.get('username','')).strip().lower()
    password=str(request.json.get('password',''))
    now=time.time()
    with lock:
        failures[:]=[t for t in failures if now-t<60]
        if len(failures)>=5: abort(429,"Please wait one minute before trying again.")
        failures.append(now)
        digest=users().get(name)
        if len(password)>128 or not check_password_hash(digest or dummy,password) or not digest:
            abort(401,"Invalid credentials or no editor configured.")
        failures.pop()
        sessions.pop(session.get('key'),None)
        for k in list(sessions):
            if sessions[k][1]<now: sessions.pop(k,None)
        session.clear()
        session['key']=secrets.token_hex(32)
        csrf=secrets.token_hex(32)
        sessions[session['key']]=(name,now+1800,digest,csrf)
    return {"username":name,"csrf":csrf}

@app.post('/api/admin/logout')
def logout():
    sessions.pop(session.get('key'),None)
    session.clear()
    return {"ok":True}

@app.patch('/api/admin/observations/<int:oid>')
def update(oid):
    try:
        new=Decimal(str(request.json['value']))
        old=Decimal(str(request.json['previous']))
        if not (old.is_finite() and new.is_finite() and 0<=new<=150 and 0<=old<=150
                and new.as_tuple().exponent>=-1 and old.as_tuple().exponent>=-1):
            raise ValueError
    except (InvalidOperation,KeyError,ValueError):
        abort(400,"Use 0 to 150 dB with at most one decimal place.")
    name=sessions[session['key']][0]
    with writer.begin() as db:
        changed=db.execute(text("""
          UPDATE public.noise_observations SET noise_db=:new
          WHERE observation_id=:oid AND noise_db=:old AND data_type='synthetic'
          AND observation_date=DATE '2026-12-18' RETURNING observation_id
        """),dict(new=new,old=old,oid=oid)).first()
        if not changed: abort(409,"Record changed or unavailable. Refresh the dataset before editing.")
    app.logger.info("Editor %s updated observation %s from %s to %s",name,oid,old,new)
    return {"ok":True,"observation_id":oid,"noise_db":float(new)}

# Additional dates are available to editors. The public analysis stays on the study day.
BASE = date(2026,12,18)
SLOTS = dict(morning='08:00', afternoon='14:00', evening='18:00', night='23:00')
READ = """
 SELECT n.observation_id, n.site_id, s.location_name, n.noise_db::float AS noise_db,
        n.observation_date::text AS day, n.time_period, n.observation_time::text AS clock,
        n.xmin::text AS revision
 FROM public.noise_observations n JOIN public.sampling_sites s USING (site_id)
 WHERE n.data_type='synthetic'
"""

@app.get('/api/admin/observations')
def list_records():
    return {'records':rows(READ+" ORDER BY n.observation_date DESC, s.location_name, n.observation_time")}

@app.get('/api/admin/observations/<int:oid>')
def one_record(oid):
    found=rows(READ+' AND n.observation_id=:oid',oid=oid)
    if not found: abort(404,'Observation not found.')
    return found[0]

def validate_record():
    data=request.json
    try:
        day=date.fromisoformat(data['day'])
        site=data['site_id']
        slot=data['time_period']
        value=Decimal(str(data['noise_db']))
        if type(site) is not int or not 0<site<=2147483647 or slot not in SLOTS:
            raise ValueError
        if not value.is_finite() or not 0<=value<=150 or value.as_tuple().exponent < -1:
            raise ValueError
    except (InvalidOperation,TypeError,ValueError,KeyError):
        abort(400,'Check the site, date and period. Enter 0–150 dB with at most one decimal place.')
    return dict(day=day,site=site,slot=slot,clock=SLOTS[slot],value=value)

@app.post('/api/admin/observations')
@app.put('/api/admin/observations/<int:oid>')
@app.delete('/api/admin/observations/<int:oid>')
def manage_record(oid=None):
    editor=editor_session()[0]
    method=request.method
    fields={} if method=='DELETE' else validate_record()
    with writer.begin() as db:
        # Serialize writes from this editor without changing the original eight-table schema.
        db.execute(text('SELECT pg_advisory_xact_lock(418,18)'))
        if oid is not None:
            original=db.execute(text("""SELECT observation_date,site_id,time_period,xmin::text AS revision
                FROM public.noise_observations WHERE observation_id=:id AND data_type='synthetic'
                FOR UPDATE"""),dict(id=oid)).mappings().first()
            if not original: abort(404,'Observation no longer available.')
            if request.json.get('revision')!=original['revision']:
                abort(409,'A newer version exists. Reload the records.')
            if original['observation_date']==BASE:
                if method=='DELETE': abort(403,'The 18 Dec study records are protected from deletion.')
                if (fields['day'],fields['site'],fields['slot'])!=(BASE,original['site_id'],original['time_period']):
                    abort(403,'Only the dB value of an original study record can change.')
            elif method=='PUT' and fields['day']==BASE:
                abort(403,'Choose a date outside the study day.')
        elif fields['day']==BASE:
            abort(409,'The study day is already populated. Choose a different date.')
        if method=='DELETE':
            db.execute(text('DELETE FROM public.noise_observations WHERE observation_id=:id'),dict(id=oid))
        else:
            if not db.scalar(text('SELECT 1 FROM public.sampling_sites WHERE site_id=:site'),fields):
                abort(400,'Choose an existing site.')
            if db.scalar(text("""SELECT 1 FROM public.noise_observations
                WHERE site_id=:site AND observation_date=:day AND time_period=:slot
                AND observation_id<>:skip"""),dict(fields,skip=oid or -1)):
                abort(409,'That site already has a reading for this date and period.')
            if method=='POST':
                oid=db.scalar(text('SELECT COALESCE(MAX(observation_id),0)+1 FROM public.noise_observations'))
                db.execute(text("""INSERT INTO public.noise_observations
                    (observation_id,site_id,data_type,noise_db,observation_date,observation_time,time_period)
                    VALUES (:id,:site,'synthetic',:value,:day,CAST(:clock AS time),:slot)"""),dict(fields,id=oid))
            else:
                db.execute(text("""UPDATE public.noise_observations SET site_id=:site,noise_db=:value,
                    observation_date=:day, observation_time=CAST(:clock AS time),time_period=:slot
                    WHERE observation_id=:id"""),dict(fields,id=oid))
    app.logger.info("Editor %s %s observation %s",editor,method,oid)
    return {'ok':True,'observation_id':oid},201 if method=='POST' else 200

if __name__=='__main__':
    print("Open http://127.0.0.1:5000/dashboard/")
    app.run(host='127.0.0.1',port=5000,debug=False)
