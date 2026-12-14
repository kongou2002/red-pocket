#!/usr/bin/env python3
"""changes.py file.mp4 [t0 t1 [thr]]: print times where the picture changes (mean abs diff of 10 fps 40x90 gray frames)."""
import subprocess, sys
import numpy as np
f = sys.argv[1]; t0 = float(sys.argv[2]) if len(sys.argv) > 2 else 0; t1 = float(sys.argv[3]) if len(sys.argv) > 3 else 1e9
thr = float(sys.argv[4]) if len(sys.argv) > 4 else 3
raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t0), '-t', str(min(t1 - t0, 99999)), '-i', f, '-vf', 'fps=10,scale=40:90,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
a = np.frombuffer(raw, np.uint8).reshape(-1, 90, 40).astype(float)
d = np.abs(np.diff(a, axis=0)).mean(axis=(1, 2))
for i, v in enumerate(d):
    if v > thr:
        print(f'{t0 + (i + 1) / 10:.1f} {v:.1f}')
