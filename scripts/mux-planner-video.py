"""
Lays the voice over the Planner video: each spoken line (a wav from narrate.py) starts where
planner-video.spec.ts recorded it (cues.json); the page is cropped out of the recorder's frame
(it draws the page at its real size in the top-left corner), scaled up, and encoded small.

  python3 scripts/mux-planner-video.py <cues.json> <audio dir> <out.mp4>
"""
import json, subprocess, sys

cues_path, audio, out = sys.argv[1:4]
data = json.load(open(cues_path))
cues = data['cues']
LEAD = 0.5  # a moment of picture before the first word
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-ss', f"{data['trim'] - LEAD:.3f}", '-i', data['file']]
for c in cues:
    cmd += ['-i', f"{audio}/{c['key']}.wav"]
parts = []
for i, c in enumerate(cues, start=1):
    ms = max(0, int((c['at'] + LEAD) * 1000))
    parts.append(f"[{i}:a]aresample=48000,adelay={ms}|{ms}[a{i}]")
mix = ''.join(f'[a{i}]' for i in range(1, len(cues) + 1))
parts.append(f"{mix}amix=inputs={len(cues)}:normalize=0:dropout_transition=0,loudnorm=I=-16:TP=-2.5:LRA=9,aformat=sample_rates=44100:channel_layouts=mono[aout]")
parts.append("[0:v]crop=390:844:0:0,scale=586:1268:flags=lanczos[vout]")
cmd += ['-filter_complex', ';'.join(parts), '-map', '[vout]', '-map', '[aout]',
        '-c:v', 'libx264', '-crf', '31', '-preset', 'slow', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '72k', '-movflags', '+faststart', '-shortest', out]
subprocess.run(cmd, check=True)
print('wrote', out)
