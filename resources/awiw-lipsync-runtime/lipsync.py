# AWIW wrapper around LatentSync inference (run from the LatentSync source folder): same model and settings, plus a
# steadier face alignment and a mouth-only paste-back.
# The stock pipeline aligns each frame on its own landmarks, so detector noise makes the pasted-back
# lower face (jaw line) jump for a frame and come back. Here the landmarks of all frames are found
# first and smoothed over time before the faces are cut out and put back.
import os, sys
sys.path.insert(0, os.getcwd())  # run from the LatentSync source folder
import numpy as np, torch, cv2
from einops import rearrange
from latentsync.pipelines.lipsync_pipeline import LipsyncPipeline

SMOOTH = int(__import__('os').environ.get('AWIW_LIPSYNC_SMOOTH', '7'))  # frames in the smoothing window (odd); 1 = off

def _points(ip, frame, keep):
    bbox, lm = ip.face_detector(frame)
    if bbox is None: raise RuntimeError('Face not detected')
    keep.append(np.asarray(lm, dtype=np.float32))
    return np.array([np.mean(lm[[43, 48, 49, 51, 50]], axis=0), np.mean(lm[101:106], axis=0), np.mean(lm[[74, 77, 83, 86]], axis=0)], dtype=np.float64)

def _smooth(pts, size):
    if size <= 1 or len(pts) < 3: return pts
    r = size // 2; k = np.exp(-0.5 * (np.arange(-r, r + 1) / max(r / 2, 1)) ** 2); k /= k.sum()
    padded = np.concatenate([pts[:1].repeat(r, 0), pts, pts[-1:].repeat(r, 0)])
    out = np.empty_like(pts)
    for i in range(len(pts)): out[i] = np.tensordot(k, padded[i:i + size], axes=1)
    return out

def affine_transform_video(self, video_frames):
    ip = self.image_processor
    print(f'Affine transforming {len(video_frames)} faces (smoothed over {SMOOTH} frames)...')
    self._awiw_landmarks = []
    pts = _smooth(np.stack([_points(ip, f, self._awiw_landmarks) for f in video_frames]), SMOOTH)
    faces, boxes, mats = [], [], []
    for frame, p in zip(video_frames, pts):
        face, m = ip.restorer.align_warp_face(frame.copy(), landmarks3=p, smooth=False)
        boxes.append([0, 0, face.shape[1], face.shape[0]])
        face = cv2.resize(face, (ip.resolution, ip.resolution), interpolation=cv2.INTER_LANCZOS4)
        faces.append(rearrange(torch.from_numpy(face), 'h w c -> c h w')); mats.append(m)
    return torch.stack(faces), boxes, mats

LipsyncPipeline.affine_transform_video = affine_transform_video

# The new lower face is painted inside a square around the face and pasted back whole. Where the chin it draws
# sits a little off the person's real jaw, the jaw line shows twice for a frame - a "double chin" that pops out and
# back. So by default only the mouth and the skin right around it are pasted back (an oval around the lips, kept
# well above the jaw line and feathered); the real jaw line, chin edge and neck of the frame stay as they were.
# AWIW_LIPSYNC_PASTE=face pastes the whole face back as LatentSync does by itself.
PASTE = os.environ.get('AWIW_LIPSYNC_PASTE', 'mouth')
# The redrawn mouth comes back softer than the frame around it (a 512 px face, through the VAE): next to a sharp face
# that reads as a smeared mouth, most of all in motion. So it is sharpened (unsharp mask, 1.5: about the frame's own
# detail, measured on a rap cut: source 180, as made 100, at 1.5 193) before it is pasted.
SHARPEN = float(os.environ.get('AWIW_LIPSYNC_SHARPEN', '1.5'))
_restore = LipsyncPipeline.restore_video

def _mouth_mask(shape, lm):
    lips = lm[52:72]; c = lips.mean(0); width = float(lips[:, 0].max() - lips[:, 0].min())
    contour = lm[0:33]; chin_y = float(contour[:, 1].max()); nose_y = float(lm[[74, 77, 83, 86], 1].mean())
    top = nose_y + (c[1] - nose_y) * 0.35                                  # up toward the nose
    bottom = min(c[1] + (chin_y - c[1]) * 0.62, chin_y - width * 0.12)    # stops short of the chin edge
    cy = (top + bottom) / 2; ry = max(4.0, (bottom - top) / 2); rx = width * 0.95
    m = np.zeros(shape, np.float32); cv2.ellipse(m, (int(c[0]), int(cy)), (int(rx), int(ry)), 0, 0, 360, 1.0, -1)
    k = max(5, int(width * 0.35) | 1); return cv2.GaussianBlur(m, (k, k), 0)

def restore_video(self, faces, video_frames, boxes, affine_matrices):
    out = _restore(self, faces, video_frames, boxes, affine_matrices)
    marks = getattr(self, '_awiw_landmarks', None)
    if PASTE == 'face' or not marks: return out
    frames = video_frames[: len(out)]
    # (When the voice is longer than the video, the pipeline plays the video on and back again: so are its landmarks.)
    n = len(marks); order = [(i % n) if (i // n) % 2 == 0 else n - 1 - (i % n) for i in range(len(out))]
    for i in range(len(out)):
        m = _mouth_mask(out[i].shape[:2], marks[order[i]])[..., None]
        made = out[i].astype(np.float32)
        if SHARPEN > 0: made = np.clip(made + SHARPEN * (made - cv2.GaussianBlur(made, (0, 0), 1.4)), 0, 255)
        out[i] = (made * m + np.asarray(frames[i], dtype=np.float32) * (1 - m)).round().clip(0, 255).astype(out.dtype)
    print(f'Pasted back only the mouth area on {len(out)} frames.')
    return out

LipsyncPipeline.restore_video = restore_video

if __name__ == '__main__':
    import runpy
    sys.argv[0] = 'scripts/inference.py'
    runpy.run_module('scripts.inference', run_name='__main__')
