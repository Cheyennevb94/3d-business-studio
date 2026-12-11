#!/usr/bin/env python3
"""Publiceert firebase/firestore.rules (en storage.rules als de bucket bestaat) met de gcloud-login
van de eigenaar. Gebruik in Google Cloud Shell, vanuit een clone van deze repo:
    python3 scripts/publish-rules.py
"""
import json, subprocess, sys, urllib.request, urllib.error, os

PROJECT = os.environ.get("FIREBASE_PROJECT", "d-business-studio")
BUCKET = os.environ.get("FIREBASE_BUCKET", f"{PROJECT}.firebasestorage.app")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = subprocess.check_output(["gcloud", "auth", "print-access-token"]).decode().strip()
P = f"projects/{PROJECT}"


def call(method, path, body=None):
    req = urllib.request.Request(
        "https://firebaserules.googleapis.com/v1/" + path,
        data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json", "x-goog-user-project": PROJECT})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as e:
        return {"error": e.code, "body": e.read().decode()[:300]}


def publish(release_id, filename):
    src = open(os.path.join(ROOT, "firebase", filename)).read()
    rs = call("POST", f"{P}/rulesets", {"source": {"files": [{"name": filename, "content": src}]}})
    if "name" not in rs:
        print(release_id, "FOUT", rs); return False
    rel = {"name": f"{P}/releases/{release_id}", "rulesetName": rs["name"]}
    out = call("POST", f"{P}/releases", rel)
    if "error" in out:
        out = call("PATCH", f"{P}/releases/{release_id}", {"release": rel})
    print(release_id, "OK" if "rulesetName" in out else f"FOUT {out}")
    return "rulesetName" in out


ok = publish("cloud.firestore", "firestore.rules")
if "--storage" in sys.argv:
    ok = publish(f"firebase.storage/{BUCKET}", "storage.rules") and ok
sys.exit(0 if ok else 1)
