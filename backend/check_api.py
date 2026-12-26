"""Run in the same environment as app.py. No running web server needed."""
from app import app
client = app.test_client()

def get(path):
    response = client.get("/api/" + path)
    assert response.status_code == 200, (path, response.get_json())
    return response.get_json()

health = get("health")
print(health)
assert (health["sites"],health["observations"]) == (50,200)
for path, count in [
    ("sites",50), ("sites?q=Khanna",1), ("boundary",1),
    ("nearby?radius=100&period=evening",14), ("nearest-roads",50),
    ("hospital-buffers",72), ("top-sites",5)
] + [("noise?period="+p,50) for p in ("morning","afternoon","evening","night")]:
    data = get(path)
    print(path, data["count"])
    assert len(data["features"]) == count
    assert all(f["geometry"]["coordinates"] for f in data["features"])
assert get("top-sites")["features"][0]["properties"]["noise_db"] == 97
assert len(get("standards")) == 4
assert len(get("landuse-stats")["categories"]) == 5
assert client.get("/api/noise?period=wrong").status_code == 400
assert client.get("/api/nearby?radius=-1").status_code == 400
print("All API checks passed.")
