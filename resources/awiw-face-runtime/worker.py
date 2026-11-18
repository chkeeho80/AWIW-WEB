"""Read-only, CPU-only face comparison. No downloads, crops, or embeddings saved."""
from __future__ import annotations

import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys

os.environ["CUDA_VISIBLE_DEVICES"] = ""
os.environ["OPENCV_LOG_LEVEL"] = "ERROR"
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
os.environ["OPENCV_IO_MAX_IMAGE_PIXELS"] = "50000000"

MODEL_VERSION = "yunet-2023mar+sface-2021dec-opencv4.14-v1"
MAX_IMAGE_BYTES = 32 * 1024 * 1024


def load_request():
    raw = sys.stdin.buffer.read(65537)
    if len(raw) > 65536:
        raise ValueError("Bounded request required")
    value = json.loads(raw.decode("utf-8"))
    if not isinstance(value, dict) or not isinstance(value.get("images"), list) or not 1 <= len(value["images"]) <= 64:
        raise ValueError("Use 1-64 existing images")
    ids = [row.get("id") for row in value["images"]]
    if len(set(ids)) != len(ids) or any(not isinstance(item, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", item) for item in ids):
        raise ValueError("Unique safe image IDs required")
    for filename in [value.get("anchorPath"), *[row.get("path") for row in value["images"]]]:
        if not isinstance(filename, str) or len(filename) > 4096 or not Path(filename).is_absolute():
            raise ValueError("Owner-resolved local file paths required")
    return value


def main():
    import cv2
    import numpy as np

    if cv2.__version__ != "4.14.0" or np.__version__ != "2.5.2":
        raise ValueError("Prepare the pinned face comparison runtime")
    if sys.argv[1:] == ["--probe"]:
        print(json.dumps({"ready": True, "opencv": cv2.__version__, "numpy": np.__version__, "modelVersion": MODEL_VERSION}))
        return
    if len(sys.argv) != 2:
        raise ValueError("Use the managed model directory")
    model_dir = Path(sys.argv[1])
    if not model_dir.is_absolute():
        raise ValueError("Managed model path required")
    request = load_request()
    cv2.setNumThreads(4)
    detector = cv2.FaceDetectorYN.create(str(model_dir / "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.8, 0.3, 5000, cv2.dnn.DNN_BACKEND_OPENCV, cv2.dnn.DNN_TARGET_CPU)
    recognizer = cv2.FaceRecognizerSF.create(str(model_dir / "face_recognition_sface_2021dec.onnx"), "", cv2.dnn.DNN_BACKEND_OPENCV, cv2.dnn.DNN_TARGET_CPU)

    def analyze(filename):
        row = {"status": "source-unavailable", "faceCount": 0, "warnings": []}
        try:
            source = Path(filename)
            if not source.is_file() or source.is_symlink() or not 1 <= source.stat().st_size <= MAX_IMAGE_BYTES:
                return row, None
            raw = source.read_bytes()
            if len(raw) > MAX_IMAGE_BYTES:
                return row, None
        except OSError:
            return row, None
        row["sha256"] = hashlib.sha256(raw).hexdigest()
        row["status"] = "invalid-image"
        try:
            image = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is None or image.ndim != 3:
                return row, None
            height, width = image.shape[:2]
            if height * width > 50000000 or min(height, width) < 16:
                return row, None
            ratio = min(1.0, 1280 / max(width, height))
            dw, dh = max(1, round(width * ratio)), max(1, round(height * ratio))
            prepared = image if (dw, dh) == (width, height) else cv2.resize(image, (dw, dh), interpolation=cv2.INTER_AREA)
            detector.setInputSize((dw, dh))
            _, found = detector.detect(prepared)
            faces = np.empty((0, 15), dtype=np.float32) if found is None else found.copy()
            row["faceCount"] = int(len(faces))
            row["status"] = "face-not-detected" if len(faces) == 0 else "multiple-faces"
            faces[:, [0, 2, 4, 6, 8, 10, 12]] *= width / dw
            faces[:, [1, 3, 5, 7, 9, 11, 13]] *= height / dh
            # Where every face is (box, then eyes, nose and the two mouth corners), largest first, for measuring a picture or a
            # frame of several people: whose mouth moves at a line, how clean each face's skin is. Positions only; nothing kept.
            row["size"] = [int(width), int(height)]
            row["faces"] = [[round(float(value), 1) for value in face[:14]] for face in sorted(faces[:8], key=lambda f: -float(f[2] * f[3])) if np.isfinite(face[:14]).all()]
            if len(faces) != 1:
                return row, None
            face = faces[0].astype(np.float32)
            fw, fh = [float(number) for number in face[2:4]]
            points = face[4:14].reshape(5, 2)
            row["status"] = "invalid-face"
            if not np.isfinite(face).all() or min(fw, fh) <= 0 or not ((points[:, 0] >= -1).all() and (points[:, 0] <= width + 1).all() and (points[:, 1] >= -1).all() and (points[:, 1] <= height + 1).all()):
                return row, None
            row["faceSize"] = [fw, fh]
            # Which way and how far the head is turned: where the nose tip sits between the eyes, against the face width
            # (0 facing the camera; negative toward the left of the picture, positive toward the right).
            eyes_mid = float(points[0, 0] + points[1, 0]) / 2
            row["turn"] = round(float(points[2, 0] - eyes_mid) / fw, 4)
            # How open the eyes are, as the contrast in a small square at each eye against the contrast of the face: an open
            # eye (white, iris, lid line) is far more varied than a closed lid. Only for comparing frames of one person, so a
            # frame caught mid-blink can be passed over.
            try:
                gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
                side = max(4, int(round(fw * 0.09)))
                def spread(cx, cy):
                    x0, y0 = int(round(cx)) - side, int(round(cy)) - side
                    patch = gray[max(0, y0):max(0, y0) + 2 * side, max(0, x0):max(0, x0) + 2 * side]
                    return float(patch.std()) if patch.size >= 16 else None
                fx, fy = int(round(face[0])), int(round(face[1]))
                whole = gray[max(0, fy):max(0, fy) + int(fh), max(0, fx):max(0, fx) + int(fw)]
                eyes = [value for value in (spread(points[0, 0], points[0, 1]), spread(points[1, 0], points[1, 1])) if value is not None]
                if eyes and whole.size >= 16 and float(whole.std()) > 0:
                    row["eyes"] = round(max(eyes) / float(whole.std()), 4)
            except Exception:
                pass
            row["detectionScore"] = float(face[14])
            if min(fw, fh) < 48:
                row["warnings"].append("small-face")
            vector = recognizer.feature(recognizer.alignCrop(image, face)).astype(np.float32).reshape(-1)
            length = float(np.linalg.norm(vector))
            if not math.isfinite(length) or length <= 0 or not np.isfinite(vector).all():
                return row, None
            row["status"] = "ready"
            return row, (vector / length).astype(np.float32)
        except cv2.error:
            return row, None

    anchor, anchor_vector = analyze(request["anchorPath"])
    items = []
    for source in request["images"]:
        row, vector = analyze(source["path"])
        row.update({"id": source["id"], "cosine": None})
        if row["status"] == "ready" and anchor_vector is not None:
            row["cosine"] = max(-1.0, min(1.0, float(np.dot(anchor_vector, vector))))
        items.append(row)
    print(json.dumps({"modelVersion": MODEL_VERSION, "anchor": anchor, "items": items}, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Keep arbitrary local path contents and library stderr out of API errors.
        print(json.dumps({"error": "Face comparison could not complete. Prepare or retry the local runtime."}), file=sys.stderr)
        raise SystemExit(1)
