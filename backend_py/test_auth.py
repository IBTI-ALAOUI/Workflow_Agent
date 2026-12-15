"""Test complet du flux login -> workflows"""
import urllib.request
import json

BASE = "http://localhost:8000/api/v1"

# Login
data = json.dumps({"email": "i.alaoui5775@uca.ac.ma", "password": "flowforge2026"}).encode()
req = urllib.request.Request(
    BASE + "/auth/login",
    data=data,
    headers={"Content-Type": "application/json"},
    method="POST"
)
try:
    with urllib.request.urlopen(req) as r:
        body = json.loads(r.read())
        token = body.get("token", "")
        print("LOGIN OK")
        print("Token:", token[:60], "...")
except urllib.error.HTTPError as e:
    print("LOGIN FAILED:", e.code, e.read())
    exit(1)

# Test workflows
for route in ["/workflows", "/workflows/"]:
    req2 = urllib.request.Request(
        BASE + route,
        headers={"Authorization": "Bearer " + token}
    )
    try:
        with urllib.request.urlopen(req2) as r2:
            print(route, "->", r2.status, "OK")
    except urllib.error.HTTPError as e:
        print(route, "-> ERROR", e.code, e.read()[:200])
