"""Small CPU music bed mixer with the speech length as its output contract."""

import math


def mix_audio(audio, background, volume_db=-18.0, loop=True):
    import torch
    import torchaudio.functional as functional
    if isinstance(volume_db, bool) or not isinstance(volume_db, (int, float)) or not math.isfinite(volume_db) or not -60 <= volume_db <= 0 or type(loop) is not bool:
        raise ValueError("Background volume must be between -60 and 0 dB; loop must be true or false.")
    def read(value):
        if not isinstance(value, dict) or not isinstance(value.get("waveform"), torch.Tensor):
            raise ValueError("Radio mix requires AUDIO inputs.")
        wave, rate = value["waveform"], value.get("sample_rate")
        if type(rate) is not int or not 8000 <= rate <= 192000 or wave.ndim != 3 or wave.shape[0] != 1 or wave.shape[1] not in (1, 2) or not wave.shape[2]:
            raise ValueError("Radio mix supports one mono or stereo audio track at a time.")
        wave = wave.detach().to(device="cpu", dtype=torch.float32)
        if not torch.isfinite(wave).all():
            raise ValueError("Radio mix requires finite audio samples.")
        return wave, rate
    speech, rate = read(audio)
    bed, bed_rate = read(background)
    if speech.shape[-1] > rate * 600:
        raise ValueError("Radio speech exceeds 600 seconds.")
    channels, length = speech.shape[1], speech.shape[-1]
    # A long music asset only needs its opening speech-length window, plus
    # resampling filter context; do not resample the entire track into RAM.
    needed = math.ceil(length * bed_rate / rate) + 64
    if bed.shape[-1] > needed:
        bed = bed[..., :needed]
    if bed_rate != rate:
        bed = functional.resample(bed, bed_rate, rate)
    if channels == 1 and bed.shape[1] == 2:
        bed = bed.mean(dim=1, keepdim=True)
    elif channels == 2 and bed.shape[1] == 1:
        bed = bed.expand(1, 2, -1)
    if bed.shape[-1] < length:
        if loop:
            bed = bed.repeat(1, 1, math.ceil(length / bed.shape[-1]))
        else:
            bed = torch.nn.functional.pad(bed, (0, length - bed.shape[-1]))
    result = speech + bed[..., :length] * (10 ** (volume_db / 20))
    peak = result.abs().max().item()
    if peak > 1:
        result = result * (0.99 / peak)
    return {"waveform": result.clamp(-1, 1), "sample_rate": rate}


def create_mix_node(io):
    class AWIWRadioMix(io.ComfyNode):
        @classmethod
        def define_schema(cls):
            return io.Schema(node_id="AWIWRadioMix", display_name="AWIW Radio Background", category="Anythingwhatiwant/Audio/Radio", inputs=[io.Audio.Input("audio"), io.Audio.Input("background"), io.Float.Input("volume_db", default=-18.0, min=-60.0, max=0.0, step=1.0), io.Boolean.Input("loop", default=True)], outputs=[io.Audio.Output()])

        @classmethod
        def execute(cls, audio, background, volume_db, loop):
            return io.NodeOutput(mix_audio(audio, background, volume_db, loop))
    return AWIWRadioMix
