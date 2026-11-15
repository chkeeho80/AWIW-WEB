# Downloads the model files the lip-sync runtime needs, from their original publishers. Run with the runtime's Python
# from the LatentSync source folder; HF_HOME and TORCH_HOME point into runtimes/lipsync.
import os, sys
from huggingface_hub import hf_hub_download, snapshot_download
for name in ('whisper/tiny.pt', 'latentsync_unet.pt'):
    print('model', name, flush=True); hf_hub_download('ByteDance/LatentSync-1.6', name, local_dir='checkpoints')
print('model vae', flush=True); snapshot_download('stabilityai/sd-vae-ft-mse', allow_patterns=['config.json', 'diffusion_pytorch_model.safetensors'])
print('model faces', flush=True)
from insightface.app import FaceAnalysis
FaceAnalysis(allowed_modules=['detection', 'landmark_2d_106'], root='checkpoints/auxiliary', providers=['CPUExecutionProvider'])
print('model vocals', flush=True)
from demucs.pretrained import get_model
get_model('htdemucs_ft')
import torch
print('READY', torch.__version__, torch.cuda.is_available(), flush=True)
