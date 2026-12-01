"""Admin-initiated biometric assistance; never makes an identity decision."""
import io
import json
import os
import uuid
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler

SUPABASE = "https://iqyfignomjnlqixrnyjb.supabase.co"
ANON_KEY = "sb_publishable_fWiMPLAKXpQS0dRgO2-gqQ_eU3yVI4g"
MODELS = Path(__file__).resolve().parent.parent / "verification_models"
MAX_IMAGE = 5 * 1024 * 1024

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

opener = build_opener(NoRedirect())

def fetch_private_image(token, submission_id, kind):
    body = json.dumps({"id": submission_id, "action": "file", "kind": kind}).encode()
    req = Request(SUPABASE + "/functions/v1/online-donation-review", data=body,
                  headers={"Authorization": token, "apikey": ANON_KEY, "Content-Type": "application/json"})
    with opener.open(req, timeout=20) as response:
        signed = json.loads(response.read(8192)).get("url", "")
    url = urlparse(signed)
    if url.scheme != "https" or url.netloc != urlparse(SUPABASE).netloc or not url.path.startswith("/storage/v1/object/sign/kbk-donor-review-private/"):
        raise ValueError("Invalid private document link")
    with opener.open(Request(signed), timeout=30) as response:
        image = response.read(MAX_IMAGE + 1)
    if not image or len(image) > MAX_IMAGE:
        raise ValueError("Document is empty or too large")
    return image

def analyze(id_bytes, selfie_bytes):
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
    import cv2
    import numpy as np
    import onnxruntime as ort
    from PIL import Image, ImageOps
    def decode(blob):
        with Image.open(io.BytesIO(blob)) as image:
            if image.format not in ("JPEG", "PNG", "WEBP") or image.width * image.height > 20000000:
                raise ValueError("Unsupported image")
            return cv2.cvtColor(np.asarray(ImageOps.exif_transpose(image).convert("RGB")), cv2.COLOR_RGB2BGR)
    identity, selfie = decode(id_bytes), decode(selfie_bytes)
    detector = cv2.FaceDetectorYN.create(str(MODELS / "yunet.onnx"), "", (320, 320), 0.7)
    def detect(image, target):
        h, w = image.shape[:2]
        scale = min(2.0, target / max(w, h))
        scaled = cv2.resize(image, None, fx=scale, fy=scale) if scale != 1 else image
        sh, sw = scaled.shape[:2]
        detector.setInputSize((sw, sh))
        _, faces = detector.detect(scaled)
        if faces is None or len(faces) != 1:
            raise ValueError("Each image must contain exactly one visible face")
        face = faces[0].copy()
        face[0:4:2] *= w / sw; face[1:4:2] *= h / sh
        face[4:14:2] *= w / sw; face[5:14:2] *= h / sh
        return face
    first, second = detect(identity, 1600), detect(selfie, 1024)
    recognizer = cv2.FaceRecognizerSF.create(str(MODELS / "sface.onnx"), "")
    score = recognizer.match(recognizer.feature(recognizer.alignCrop(identity, first)), recognizer.feature(recognizer.alignCrop(selfie, second)), cv2.FaceRecognizerSF_FR_COSINE)
    x, y, w, h = map(float, second[:4]); side = int(max(w, h) * 1.5)
    if side < 60: raise ValueError("Selfie face is too small")
    cx, cy = x + w / 2, y + h / 2
    x1, y1 = int(cx - side / 2), int(cy - side / 2)
    x2, y2 = x1 + side, y1 + side
    ih, iw = selfie.shape[:2]
    crop = selfie[max(y1,0):min(y2,ih), max(x1,0):min(x2,iw)]
    if not crop.size: raise ValueError("Selfie face is outside image")
    crop = cv2.copyMakeBorder(crop, max(0,-y1), max(0,y2-ih), max(0,-x1), max(0,x2-iw), cv2.BORDER_REFLECT_101)
    crop = cv2.cvtColor(cv2.resize(crop, (128,128)), cv2.COLOR_BGR2RGB)
    tensor = np.expand_dims(crop.transpose(2,0,1).astype(np.float32) / 255.0, 0)
    session = ort.InferenceSession(str(MODELS / "best_model_quantized.onnx"), providers=["CPUExecutionProvider"])
    logits = session.run(None, {session.get_inputs()[0].name: tensor})[0][0]
    spoof_score = float(logits[0] - logits[1])
    import easyocr
    reader = easyocr.Reader(["en"], gpu=False, model_storage_directory=str(MODELS / "ocr"), download_enabled=False, verbose=False)
    scale = min(1.0, 640 / max(identity.shape[:2]))
    image = cv2.resize(identity, None, fx=scale, fy=scale) if scale < 1 else identity
    text = reader.readtext(image, detail=0, canvas_size=640, mag_ratio=1, batch_size=1)
    return {"face_similarity": round(float(score), 3), "anti_spoof_score": round(spoof_score, 3), "id_text": text}

class handler(BaseHTTPRequestHandler):
    def respond(self, status, data):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status); self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store"); self.send_header("Content-Length", str(len(payload)))
        self.end_headers(); self.wfile.write(payload)

    def do_POST(self):
        token = self.headers.get("Authorization", "")
        if not token.startswith("Bearer ") or len(token) > 8192:
            return self.respond(401, {"error": "Administrator sign-in required."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1024: raise ValueError("Invalid request")
            data = json.loads(self.rfile.read(length))
            submission_id = str(uuid.UUID(data["id"]))
        except (ValueError, KeyError, TypeError):
            return self.respond(400, {"error": "Invalid submission."})
        try:
            # The existing review function validates the session and active admin role.
            identity = fetch_private_image(token, submission_id, "id")
            selfie = fetch_private_image(token, submission_id, "selfie")
            result = analyze(identity, selfie)
            return self.respond(200, {"result": result, "manual_review_required": True})
        except HTTPError as error:
            return self.respond(403 if error.code in (401, 403) else 503, {"error": "Documents unavailable or administrator access denied."})
        except (URLError, TimeoutError):
            return self.respond(503, {"error": "Private storage is unavailable."})
        except ValueError as error:
            return self.respond(422, {"error": str(error)})
        except Exception:
            return self.respond(503, {"error": "Verification could not be completed. Review documents manually."})
