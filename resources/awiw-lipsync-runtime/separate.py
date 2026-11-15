# The voice of a song without the band (Demucs htdemucs_ft), written as a WAV. Reads and writes with soundfile: the
# torchaudio of the borrowed ComfyUI torch no longer reads or writes files by itself.
import sys
import numpy as np, soundfile as sf, torch
from demucs.pretrained import get_model
from demucs.apply import apply_model

source, target = sys.argv[1], sys.argv[2]
model = get_model('htdemucs_ft'); model.eval()
audio, rate = sf.read(source, dtype='float32', always_2d=True)
if rate != model.samplerate: raise SystemExit(f'Give the song at {model.samplerate} Hz (it is {rate} Hz).')
wav = torch.from_numpy(np.ascontiguousarray(audio.T))
if wav.shape[0] == 1: wav = wav.repeat(2, 1)
wav = wav[:2]
ref = wav.mean(0); mean, std = ref.mean(), ref.std() + 1e-8
device = 'cuda' if torch.cuda.is_available() else 'cpu'
with torch.no_grad():
    stems = apply_model(model, ((wav - mean) / std)[None], device=device, shifts=1, split=True, overlap=0.25, progress=False)[0]
voice = stems[model.sources.index('vocals')] * std + mean
sf.write(target, voice.T.cpu().numpy(), model.samplerate)
print('vocals', target, flush=True)
