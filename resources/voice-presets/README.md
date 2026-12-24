# Bundled reference voices

These four short recordings let canvas voice cards speak without requiring the user to
prepare a reference. They are reference recordings, not new model weights.
They work offline and the exact reference words are included in `manifest.json`.
Users can still replace them with their own recording.

## Source and attribution

Google FLEURS, Conneau et al. (2022) / Google.
Dataset: <https://huggingface.co/datasets/google/fleurs>
Paper: <https://arxiv.org/abs/2205.12446>
License: Creative Commons Attribution 4.0 International (CC BY 4.0),
<https://creativecommons.org/licenses/by/4.0/>.

The corpus contains native-speaker recordings. The source metadata identifies
the selected recordings as male or female. No endorsement by the source
speakers, Google, or the dataset authors is implied. Generated speech is
synthetic and is not an original recording of the speaker saying the new text.

| Product voice | Corpus split | Sample ID | Original file |
| --- | --- | --- | --- |
| Korean male | ko_kr / test | 2000 | 10107840715193359973.wav |
| Korean female | ko_kr / test | 1801 | 10111865575098096607.wav |
| English male | en_us / dev | 1510 | 1009709090964908274.wav |
| English female | en_us / dev | 1595 | 10290896634244679159.wav |

Each entry in `manifest.json` records its original filename and SHA256, packaged
SHA256, exact transcript, gender/language metadata, and source metadata URL.

## Modifications

Recordings were converted to mono 16 kHz PCM16 WAV and adjusted to -18 LUFS with
a -1 dBTP ceiling using FFmpeg's two-pass EBU loudness normalization. No words,
timing, voice, or background were edited; no denoising was applied. The original
corpus files are not modified. Packaged references total about 1.3 MiB.

New Voice outputs receive the app's common loudness adjustment separately.
Existing saved recordings and user references are not changed by that process.
