"""Local known-lyrics alignment, without a new speech transcript."""

from pathlib import Path
import unicodedata

from contract import ALIGNER_ID, WHISPER_ID, alignment_duration, alignment_request, alignment_words, model_complete, whisper_alignment_words


def normalized_lyrics(value):
    return "".join(char for char in unicodedata.normalize("NFC", value) if unicodedata.category(char)[0] in ("L", "N"))


def line_groups(lines, words):
    """Map acoustic tokens in order; never divide a window by text length."""
    groups, index = [], 0
    for line in lines:
        target, combined, own = normalized_lyrics(line), "", []
        while len(combined) < len(target):
            if index >= len(words):
                raise ValueError("Lyric alignment does not cover every original line.")
            word = words[index]
            index += 1
            token = normalized_lyrics(word["text"])
            if not token:
                raise ValueError("Lyric alignment returned a token without lyric characters.")
            combined += token
            if not target.startswith(combined):
                raise ValueError("Aligned tokens do not match the original lyric order.")
            own.append(word)
        if not target or combined != target:
            raise ValueError("Aligned tokens do not match the original lyric line.")
        groups.append(own)
    if index != len(words):
        raise ValueError("Lyric alignment returned extra words outside the original lyrics.")
    return groups


def collapsed_line(words):
    return words[-1]["end"] - words[0]["start"] <= .16 or sum(word["end"] <= word["start"] for word in words) / len(words) > .7


def uncertain_edge(line, words):
    positive = [index for index, word in enumerate(words) if word["end"] > word["start"]]
    if not positive:
        return True
    first, last = positive[0], positive[-1]
    if first and words[first]["start"] - words[0]["start"] > 2:
        return True
    if last < len(words) - 1 and words[-1]["end"] - words[last]["end"] > 2:
        return True
    # A pause between actual words may be musical phrasing. A large gap
    # inside one written word is an alignment anomaly, not a reason to revise
    # every already plausible line in the song.
    boundaries, cursor = set(), 0
    for unit in line.split():
        cursor += len(normalized_lyrics(unit))
        boundaries.add(cursor)
    trailing_zeros = 0
    for word in reversed(words):
        if word["end"] > word["start"]:
            break
        trailing_zeros += 1
    cursor = 0
    for previous, current in zip(words, words[1:]):
        cursor += len(normalized_lyrics(previous["text"]))
        if current["start"] - previous["end"] > 2:
            if cursor not in boundaries or previous["end"] <= previous["start"] or current["end"] <= current["start"] or trailing_zeros >= 2:
                return True
    return False


def boundary_regression(groups, index):
    return index > 0 and (groups[index][0]["start"] < groups[index - 1][-1]["start"] or groups[index][0]["end"] < groups[index - 1][-1]["end"])


def terminal_coda_variant(original, recognized):
    if original == recognized:
        return True
    if len(original) < 2 or len(original) != len(recognized) or original[:-1] != recognized[:-1]:
        return False
    first, second = ord(original[-1]) - 0xAC00, ord(recognized[-1]) - 0xAC00
    return 0 <= first < 11172 and 0 <= second < 11172 and first // 28 == second // 28 and first % 28 != second % 28


def match_measured_repair(lines, index, words, start, end):
    original_units = lines[index].split()
    original = [normalized_lyrics(unit) for unit in original_units]
    if not 2 <= len(original) <= 32 or sum(map(len, original)) < 6 or any(not unit for unit in original):
        raise ValueError("This lyric line is too short for a reliable word-timestamp repair.")
    recognized = [normalized_lyrics(word["text"]) for word in words]
    candidates = []
    count = len(original)
    for offset in range(len(recognized) - count + 1):
        selected = recognized[offset:offset + count]
        if selected[:-1] == original[:-1] and terminal_coda_variant(original[-1], selected[-1]):
            candidates.append(offset)
    if len(candidates) != 1:
        raise ValueError("Whisper did not uniquely match the original lyric words.")
    offset = candidates[0]
    expected_before = normalized_lyrics(lines[index - 1]) if index else ""
    expected_after = normalized_lyrics(lines[index + 1]) if index + 1 < len(lines) else ""
    if "".join(recognized[:offset]) != expected_before or "".join(recognized[offset + count:]) != expected_after:
        raise ValueError("Whisper's neighboring lyrics differ from the original context.")
    selected = words[offset:offset + count]
    if selected[0]["start"] <= start + .08 or selected[-1]["end"] >= end - .08:
        raise ValueError("Whisper stretched the target lyric to a crop boundary.")
    # Keep the original displayed words. These spans come directly from the
    # recognizer's measured words; no character-time division or interpolation.
    return [{"text": unit, "start": word["start"], "end": word["end"]} for unit, word in zip(original_units, selected)]


def align_known_lyrics(model, waveform, rate, text, language, emit, repair=None):
    lines = [line for line in text.splitlines() if normalized_lyrics(line)]
    if not lines or len(lines) > 3000:
        raise ValueError("Provide a bounded set of original lyric lines.")
    duration = len(waveform) / rate

    def infer(selected_lines, start=0.0, end=None):
        end = duration if end is None else end
        begin_sample, end_sample = round(start * rate), round(end * rate)
        if begin_sample < 0 or end_sample <= begin_sample or end_sample > len(waveform):
            raise ValueError("Automatic lyric alignment could not derive a valid acoustic crop.")
        actual_start = begin_sample / rate
        result = model.align(audio=(waveform[begin_sample:end_sample], rate), text="\n".join(selected_lines), language=language)
        if not isinstance(result, list) or len(result) != 1:
            raise ValueError("The lyric aligner did not return one result for the recording.")
        local = alignment_words(result[0], (end_sample - begin_sample) / rate)
        if any(current["start"] < previous["start"] or current["end"] < previous["end"] for previous, current in zip(local, local[1:])):
            raise ValueError("The lyric alignment is not chronologically ordered; existing timings were preserved.")
        shifted = [{**word, "start": round(actual_start + word["start"], 3), "end": round(actual_start + word["end"], 3)} for word in local]
        line_groups(selected_lines, shifted)
        return shifted

    words, suffix_retries, edge_refinements = infer(lines), 0, 0
    groups = line_groups(lines, words)
    for _ in range(2):
        bad = next((index for index, own in enumerate(groups) if collapsed_line(own)), None)
        if bad is None:
            break
        context = max(0, bad - 2)
        start = max(0.0, groups[context][0]["start"] - 2.0)
        emit({"phase": "aligning", "message": "Recovering a collapsed lyric region from acoustic context", "progress": .5 + suffix_retries * .1})
        recovered = infer(lines[context:], start)
        words = [word for own in groups[:context] for word in own] + recovered
        groups = line_groups(lines, words)
        suffix_retries += 1
    if repair is None and any(collapsed_line(own) for own in groups):
        raise ValueError("Some lyric lines remain acoustically unresolved; existing timings were preserved.")
    # Refine only a suspicious edge, with a bounded number of model calls.
    # Crop bounds come solely from adjacent automatic acoustic alignments.
    for index, line in enumerate(lines):
        if not collapsed_line(groups[index]) and not uncertain_edge(line, groups[index]) and not boundary_regression(groups, index):
            continue
        if edge_refinements >= 8:
            continue
        start = max(0.0, (groups[index - 1][-1]["end"] if index else 0.0) - .4)
        end = min(duration, (groups[index + 1][0]["start"] if index + 1 < len(groups) else duration) + .4)
        emit({"phase": "aligning", "message": "Refining a suspicious lyric edge against neighboring audio", "progress": .75 + edge_refinements * .02})
        groups[index] = line_groups([line], infer([line], start, end))[0]
        edge_refinements += 1
        if boundary_regression(groups, index):
            # Cropped alignments have their own 80ms grids. If contextual
            # overlap still reverses the token order, re-align this one line
            # in the non-overlapping acoustic interval. Never clamp or invent
            # timestamps to make a bad result appear chronological.
            if edge_refinements >= 8:
                continue
            start = groups[index - 1][-1]["end"]
            end = min(duration, groups[index + 1][0]["start"] if index + 1 < len(groups) else duration)
            groups[index] = line_groups([line], infer([line], start, end))[0]
            edge_refinements += 1
    asr_repairs = 0
    for index, line in enumerate(lines):
        if not collapsed_line(groups[index]) and not uncertain_edge(line, groups[index]) and not boundary_regression(groups, index):
            continue
        if repair is None or asr_repairs >= 8:
            raise ValueError("Some lyric lines remain acoustically unresolved; existing timings were preserved.")
        start = max(0.0, groups[index - 1][0]["start"] - .4) if index else 0.0
        end = min(duration, groups[index + 1][-1]["end"] + .4) if index + 1 < len(groups) else duration
        if end <= start or end - start > 30:
            raise ValueError("The uncertain lyric has no bounded neighboring acoustic context.")
        emit({"phase": "aligning", "message": "Checking an unresolved lyric against local measured word timestamps", "progress": .92})
        measured = repair(waveform[round(start * rate):round(end * rate)], rate, language)
        measured = [{**word, "start": round(round(start * rate) / rate + word["start"], 3), "end": round(round(start * rate) / rate + word["end"], 3)} for word in measured]
        groups[index] = match_measured_repair(lines, index, measured, start, end)
        asr_repairs += 1
    words = [word for own in groups for word in own]
    previous_start, previous_end = -1.0, -1.0
    for word in words:
        if word["start"] < previous_start or word["end"] < previous_end:
            raise ValueError("The lyric alignment is not chronologically ordered; existing timings were preserved.")
        previous_start, previous_end = word["start"], word["end"]
    if any(collapsed_line(own) or uncertain_edge(line, own) for line, own in zip(lines, groups)):
        raise ValueError("Some lyric edges remain acoustically unresolved; existing timings were preserved.")
    quality = {"method": "known-lyrics-forced-alignment", "wordCount": len(words), "lineCount": len(lines), "zeroDurationWords": sum(word["end"] <= word["start"] for word in words), "suffixRetryCount": suffix_retries, "edgeRefinementCount": edge_refinements, "automatic": True, "asrRepairCount": asr_repairs}
    if asr_repairs:
        quality.update(repairModelId=WHISPER_ID, repairMethod="asr-word-timestamps")
    return words, quality


def align_lyrics(payload, emit, device_for, hardware_for, loaded):
    settings = alignment_request(payload)
    if not model_complete(payload["model_path"], "aligner"):
        raise ValueError("A complete local Qwen3-ForcedAligner 0.6B model is required.")
    source = Path(payload["input_path"])
    if not source.is_absolute() or source.is_symlink() or not source.is_file():
        raise ValueError("Choose a regular local audio file for lyric alignment.")
    import soundfile as sf
    # The parent decodes only 180.1s. Check the header before loading arrays or
    # importing the model so an overlong input cannot silently become a clip.
    info = sf.info(str(source))
    duration = alignment_duration(info.frames, info.samplerate, info.channels)
    import numpy as np
    waveform, rate = sf.read(str(source), dtype="float32", always_2d=False)
    if waveform.ndim != 1 or not waveform.size or not np.isfinite(waveform).all():
        raise ValueError("The input audio is empty or invalid.")
    import torch
    from qwen_asr import Qwen3ForcedAligner
    device, dtype = device_for(torch, payload.get("device", "auto"))
    if device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats(device)

    def load():
        emit({"phase": "loading", "message": "Loading the local lyric alignment model", "progress": .1})
        return Qwen3ForcedAligner.from_pretrained(payload["model_path"], local_files_only=True, device_map=device, dtype=dtype, attn_implementation="sdpa")

    model = loaded("aligner", load)

    def repair(cropped, sample_rate, language):
        if language != "Korean":
            raise ValueError("This conservative local word-timestamp repair supports Korean lyrics only.")

        def recognize():
            directory = payload.get("repair_model_path")
            if not directory or not model_complete(directory, "whisper"):
                raise ValueError("Some lyric lines need the installed local Whisper large-v3-turbo model for measured word-timestamp verification. Existing timings were preserved; no model was downloaded.")
            from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
            repair_dtype = torch.float16 if device.startswith("cuda") else torch.float32
            whisper = AutoModelForSpeechSeq2Seq.from_pretrained(directory, local_files_only=True, torch_dtype=repair_dtype, low_cpu_mem_usage=True, attn_implementation="eager").to(device)
            processor = AutoProcessor.from_pretrained(directory, local_files_only=True)
            return pipeline("automatic-speech-recognition", model=whisper, tokenizer=processor.tokenizer, feature_extractor=processor.feature_extractor, torch_dtype=repair_dtype, device=device, batch_size=1)
        # No known lyrics or expected times enter recognition. Original text
        # is used only afterward for a strict, unique measured-word match.
        recognized = loaded("repair", recognize)({"array": cropped.copy(), "sampling_rate": sample_rate}, generate_kwargs={"language": "korean", "task": "transcribe", "condition_on_prev_tokens": False}, return_timestamps="word")
        return whisper_alignment_words(recognized.get("chunks"), len(cropped) / sample_rate)
    emit({"phase": "aligning", "message": "Aligning the recorded lyrics to the original audio", "progress": .3})
    with torch.inference_mode():
        words, quality = align_known_lyrics(model, waveform, rate, settings["text"], settings["language"], emit, repair=repair)
    return {"modelId": ALIGNER_ID, "duration": duration, "words": words, "timingBasis": "forced-alignment", "alignmentVersion": "qwen3-forced-aligner-v1", "quality": quality, "device": device, "hardware": hardware_for(torch, device)}
