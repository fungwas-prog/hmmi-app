"""
The voice-over for a how-to video: speaks each line of a narration file (the Planner's by default) with
Kokoro (an open, offline speech model; Apache 2.0) and writes one wav per line plus durations.json.

  python -m venv venv && venv/bin/pip install kokoro-onnx soundfile
  # model files: kokoro-v1.0.onnx and voices-v1.0.bin from
  #   https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
  venv/bin/python scripts/narrate.py <model dir> <out dir> [voice=bf_emma] [speed=0.95] [lines=planner-video-narration.json]
"""
import json, os, sys
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

model, out = sys.argv[1], sys.argv[2]
voice = sys.argv[3] if len(sys.argv) > 3 else 'bf_emma'
speed = float(sys.argv[4]) if len(sys.argv) > 4 else 0.95
name = sys.argv[5] if len(sys.argv) > 5 else 'planner-video-narration.json'
lines = json.load(open(os.path.join(os.path.dirname(__file__), name)))
k = Kokoro(os.path.join(model, 'kokoro-v1.0.onnx'), os.path.join(model, 'voices-v1.0.bin'))
os.makedirs(out, exist_ok=True)
durations = {}
for key, (_caption, speech) in lines.items():
    samples, sr = k.create(speech, voice=voice, speed=speed, lang='en-gb')
    samples = np.concatenate([samples, np.zeros(int(sr * 0.2), dtype=samples.dtype)])
    sf.write(os.path.join(out, f'{key}.wav'), samples, sr)
    durations[key] = round(len(samples) / sr, 3)
json.dump(durations, open(os.path.join(out, 'durations.json'), 'w'), indent=1)
print(durations)
