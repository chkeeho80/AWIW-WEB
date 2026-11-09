# Local character face comparison

This optional CPU runtime compares one visible face in an existing reference with
the character's representative image. It returns cosine similarity, not an
identity probability, and never changes approvals. The Character owner resolves
and bounds all image files. No images, face crops, or embeddings are uploaded or
saved by this worker. Back views are excluded by the owner; profile references
are labeled separately because pose can lower the score.

Preparation is explicit. The application creates a separate local Python virtual
environment under `runtimes/face-similarity/venv`, using its existing ComfyUI Python
only to create the environment. It installs the pinned packages in
`requirements.txt` from PyPI and downloads the two official OpenCV Zoo weights
listed in `models.json` into `runtimes/face-similarity/models`. Existing ComfyUI,
Voice and GPU environments are not changed. Readiness reads never download.

Model download byte counts and SHA256 checksums are required. Source commit:
`48b10fa505aeb51fbd127fc60a5c660040e823b7` of
<https://github.com/opencv/opencv_zoo>.

- YuNet 2023 March: [MIT](YUNET-LICENSE.txt).
- SFace 2021 December: [Apache-2.0](SFACE-LICENSE.txt).
- OpenCV Python and NumPy preserve their upstream installed license notices.

The detector uses a maximum 1280-pixel input side and restores landmarks to the
source dimensions before SFace alignment. Detection requires exactly one face.
Faces with a shortest bounding-box side below 48 source pixels receive a quality
warning; this is a heuristic, not an identity threshold. There is no universal
pass/fail threshold or automatic approval in this component.
