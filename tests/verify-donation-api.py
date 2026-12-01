import importlib.util
import json
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("verify_donation", Path(__file__).resolve().parents[1] / "api" / "verify-donation.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
calls = []
def fetch(token, submission_id, kind):
    calls.append((token, submission_id, kind))
    return b"image"
module.fetch_private_image = fetch
module.analyze = lambda a, b: {"face_similarity": 0.5, "anti_spoof_score": 0.2, "id_text": []}
server = HTTPServer(("127.0.0.1", 0), module.handler)
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
def request(body, token=None):
    headers = {"Content-Type": "application/json"}
    if token: headers["Authorization"] = token
    req = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/", data=json.dumps(body).encode(), headers=headers)
    try:
        with urllib.request.urlopen(req) as response: return response.status, json.load(response)
    except urllib.error.HTTPError as error: return error.code, json.load(error)
try:
    assert request({"id": "bad"})[0] == 401
    assert not calls
    assert request({"id": "bad"}, "Bearer example")[0] == 400
    assert not calls
    code, result = request({"id": "00000000-0000-4000-8000-000000000000"}, "Bearer example")
    assert code == 200 and result["manual_review_required"] is True
    assert [item[2] for item in calls] == ["id", "selfie"]
    print("Verification request validation and review-only response passed.")
finally:
    server.shutdown()
