"""Generate the German voice-over for src/script.json, check it against the text and write the word timings.

    python make-voice.py <piper-voice.onnx> [part ...]

Needs: pip install piper-tts faster-whisper; ffmpeg on the PATH. Runs locally, no text leaves the computer.
Writes voice/<id>.mp3 and voice/<id>.json ({hash, duration, loud, sentences: [{start, end, words: [[text, start, end], ...]}]}).
"loud" is the loudness as one digit per 40 ms: the mouth of the figure who speaks follows it.

Other voices: put <id>.mp3 or <id>.wav recorded elsewhere (e.g. ElevenLabs) into a folder and pass --align <folder>
instead of a Piper voice; then only the check, the timings and the mastered MP3 are made.
"""
import hashlib
import itertools
import json
import re
import subprocess
import sys
import wave
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np

APP = Path(__file__).resolve().parent.parent
RATE = 22050
GAP, LEAD, TAIL = 0.42, 0.25, 0.5  # seconds of silence between sentences, before and after


def norm(word: str) -> str:
    return re.sub(r"[^a-zäöüß0-9]", "", word.lower())


def synthesize(voice, sentences):
    """One take per sentence, so that sentence borders are exact."""
    from piper import SynthesisConfig
    cfg = SynthesisConfig(length_scale=1.07, noise_scale=0.6, noise_w_scale=0.75)
    out, spans, t = [np.zeros(int(LEAD * RATE), np.float32)], [], LEAD
    for s in sentences:
        a = np.concatenate([c.audio_float_array for c in voice.synthesize(s, cfg)])
        loud = np.flatnonzero(np.abs(a) > 0.01)
        a = a[max(0, loud[0] - 600):loud[-1] + 1800]
        spans.append((t, t + len(a) / RATE))
        out += [a, np.zeros(int(GAP * RATE), np.float32)]
        t += len(a) / RATE + int(GAP * RATE) / RATE
    out.append(np.zeros(int(TAIL * RATE), np.float32))
    return np.concatenate(out), spans


def align(model, audio16k, sentences):
    """Word times from the recogniser, mapped to the script; returns (words, similarity, heard text)."""
    segs, _ = model.transcribe(audio16k, language="de", word_timestamps=True, beam_size=5, condition_on_previous_text=False)
    heard = [(norm(w.word), w.start, w.end) for s in segs for w in s.words if norm(w.word)]
    script = [w for s in sentences for w in s.split()]
    # align by characters: the recogniser may split or join compounds
    a, b = "".join(norm(w) for w in script), "".join(h[0] for h in heard)
    tb = [h[1] + (h[2] - h[1]) * i / len(h[0]) for h in heard for i in range(len(h[0]))] + [heard[-1][2]]
    m = SequenceMatcher(None, a, b, autojunk=False)
    xs, ys = [], []
    for i, j, n in m.get_matching_blocks():
        for k in range(n):
            xs.append(i + k)
            ys.append(tb[j + k])
    xs.append(len(a))
    ys.append(tb[-1])
    words, pos = [], 0
    for w in script:
        n = len(norm(w))
        words.append([w, float(np.interp(pos, xs, ys)), float(np.interp(pos + n, xs, ys))])
        pos += n
    return words, m.ratio(), " ".join(h[0] for h in heard)


def borders(audio, sentences):
    """Exact start and end of each sentence: the longest quiet stretch between two sentences divides them."""
    hop = 160
    level = np.array([np.sqrt(np.mean(audio[i:i + hop] ** 2)) for i in range(0, len(audio) - hop, hop)])
    quiet = level < 0.012
    at = lambda t: int(t * 16000 / hop)
    first = np.flatnonzero(~quiet)
    spans, start = [], first[0] * hop / 16000
    for ws, following in itertools.pairwise(sentences):
        lo, hi = at((ws[-1][1] + ws[-1][2]) / 2), at((following[0][1] + following[0][2]) / 2)
        best, run = (0, 0), None
        for i in range(lo, hi + 1):
            if i < hi and quiet[i]:
                run = i if run is None else run
            elif run is not None:
                best, run = max(best, (i - run, run)), None
        if not best[0]:
            raise SystemExit(f"no pause after: {ws[-1][0]}")
        spans.append((start, best[1] * hop / 16000))
        start = (best[1] + best[0]) * hop / 16000
    return [*spans, (start, (first[-1] + 1) * hop / 16000)]


def loudness(audio, hop=640):
    """One digit (0 … 9) per 40 ms, 9 = the loudest twentieth of the recording."""
    level = np.sqrt([np.mean(audio[i:i + hop] ** 2) for i in range(0, len(audio), hop)])
    return "".join(str(int(v)) for v in np.clip(level / np.percentile(level, 95) * 9, 0, 9))


def main():
    args = sys.argv[1:]
    voice = folder = None
    if "--align" in args:
        folder = Path(args.pop(args.index("--align") + 1))
        args.remove("--align")
    else:
        from piper import PiperVoice
        voice = PiperVoice.load(args.pop(0))
    from faster_whisper import WhisperModel
    model = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", cpu_threads=4)
    bad = 0
    for part in json.loads((APP / "src/script.json").read_text("utf-8")):
        if args and part["id"] not in args:
            continue
        wav, mp3 = APP / f"voice/{part['id']}.wav", APP / f"voice/{part['id']}.mp3"
        source = wav if voice else next(f for f in (folder / f"{part['id']}.wav", folder / f"{part['id']}.mp3") if f.exists())
        spans = None
        if voice:
            pcm, spans = synthesize(voice, part["text"])
            with wave.open(str(wav), "wb") as f:
                f.setparams((1, 2, RATE, 0, "NONE", ""))
                f.writeframes((np.clip(pcm, -1, 1) * 32767).astype("<i2").tobytes())
        # gentle mastering: rumble out, a little warmth, even loudness
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(source), "-af",
                        ("" if voice else "adelay=150:all=1,apad=pad_dur=0.45,") + "highpass=f=70,equalizer=f=180:t=q:w=1:g=1.5,acompressor=threshold=-20dB:ratio=2.2:attack=12:release=160,"
                        "loudnorm=I=-17:TP=-1.5:LRA=8", "-ar", "44100", "-ac", "1", "-b:a", "80k", str(mp3)], check=True)
        # check the file that is delivered, not the raw take
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp3), "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
                             check=True, capture_output=True).stdout
        audio = np.frombuffer(raw, np.float32)
        words, ratio, heard = align(model, audio, part["text"])
        sentences, i = [], 0
        if spans is None:
            grouped, k = [], 0
            for s in part["text"]:
                grouped.append(words[k:k + len(s.split())])
                k += len(s.split())
            spans = borders(audio, grouped)
        for n, s in enumerate(part["text"]):
            ws = words[i:i + len(s.split())]
            i += len(ws)
            lo, hi = spans[n]
            t = lo
            for w in ws:  # keep inside the exact sentence borders, always moving forward
                w[1] = round(min(max(w[1], t), hi), 3)
                w[2] = round(min(max(w[2], w[1]), hi), 3)
                t = w[2]
            ws[0][1], ws[-1][2] = round(lo, 3), round(hi, 3)
            sentences.append({"start": round(lo, 3), "end": round(hi, 3), "words": ws})
        digest = hashlib.sha256("\n".join(part["text"]).encode()).hexdigest()
        (APP / f"voice/{part['id']}.json").write_text(
            json.dumps({"hash": digest, "match": round(ratio, 4), "duration": round(len(audio) / 16000, 3), "loud": loudness(audio), "sentences": sentences},
                       ensure_ascii=False) + "\n", "utf-8")
        ok = ratio > 0.97
        bad += not ok
        print(f"{'ok  ' if ok else 'BAD '} {part['id']:11} {len(audio) / 16000:5.1f}s match {ratio:.3f}{'' if ratio == 1 else ' | ' + heard}", flush=True)
        if voice:
            wav.unlink()
    sys.exit(bad > 0)


if __name__ == "__main__":
    main()
