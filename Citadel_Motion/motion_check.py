"""Visual timing QA for 16:9 H.264 MP4 files. Python 3.10+, numpy, ffmpeg & ffprobe.
Usage: python motion_check.py input.mp4 report.json
No interpolation: every decoded picture is sampled once, in presentation order.
"""
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import subprocess as sp
import sys

import numpy as np


VF = "scale=320:180:flags=area:out_range=full,format=gray,crop=296:114:12:27"
PIXELS = 296 * 114
LEVELS = 3
MIN_PIXELS = 9


def probe(src):
    cmd = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
           "stream=width,height,codec_name,pix_fmt,avg_frame_rate,time_base,nb_frames,duration:packet=pts",
           "-of", "json", str(src)]
    data = json.loads(sp.check_output(cmd))
    stream = data["streams"][0]
    # H.264 in MP4 stores packets in decode order, so sort by presentation timestamp.
    pts = np.asarray(sorted(int(p["pts"]) for p in data["packets"]), dtype=np.int64)
    if len(pts) < 2 or np.any(np.diff(pts) <= 0):
        raise ValueError("Expected at least two distinct frame timestamps.")
    times = (pts - pts[0]) * float(Fraction(stream["time_base"]))
    return stream, times


def changes(src):
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-threads", "4",
           "-filter_threads", "2", "-i", str(src), "-map", "0:v:0",
           "-vf", VF, "-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1"]
    counts, mads = [], []
    last = None
    with sp.Popen(cmd, stdout=sp.PIPE) as decoder:
        while buf := decoder.stdout.read(48 * PIXELS):
            arr = np.frombuffer(buf, dtype=np.uint8).reshape(-1, PIXELS)
            both = arr if last is None else np.vstack((last, arr))
            diff = np.abs(np.subtract(both[1:], both[:-1], dtype=np.int16))
            counts.append(np.count_nonzero(diff >= LEVELS, axis=1))
            mads.append(diff.mean(axis=1))
            last = arr[-1:].copy()
        if decoder.wait() != 0:
            raise RuntimeError("ffmpeg could not decode the whole file.")
    return np.concatenate(counts), np.concatenate(mads)


def longest_run(mask, times):
    edges = np.flatnonzero(np.diff(np.r_[False, mask, False]))
    intervals = [(times[b] - times[a], times[a], times[b])
                 for a, b in edges.reshape(-1, 2)]
    duration, start, end = max(intervals, key=lambda r: r[0], default=(0., 0., 0.))
    return dict(duration_s=round(float(duration), 4), start_s=round(float(start), 4),
                end_s=round(float(end), 4))


def main(src, out):
    if src.resolve() == out.resolve() or out.suffix.lower() != ".json":
        raise ValueError("Use a separate .json output path.")
    stream, times = probe(src)
    count, mad = changes(src)
    if len(mad) + 1 != len(times) or int(stream.get("nb_frames", len(times))) != len(times):
        raise ValueError("Frame/packet mismatch. Expected one packet per displayed picture.")
    digest = hashlib.sha256()
    with src.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    identical = mad == 0
    quiet = count < MIN_PIXELS
    delta = np.diff(times)
    fps = float(Fraction(stream["avg_frame_rate"]))
    summary = dict(
        file=src.name, sha256=digest.hexdigest(), size_bytes=src.stat().st_size,
        stream=stream, fps=round(fps, 6), decoded_frames=len(times),
        pts_step_ms_min_max=[round(1000 * float(x), 6) for x in (delta.min(), delta.max())],
        pts_gaps_over_1_5_frames=int(np.sum(delta > 1.5 / fps)),
        adjacent_pairs=len(mad),
        identical_roi_pairs=int(identical.sum()),
        identical_roi_pct=round(float(100 * identical.mean()), 3),
        longest_identical_roi=longest_run(identical, times),
        nearly_static_pairs=int(quiet.sum()),
        nearly_static_pct=round(float(100 * quiet.mean()), 3),
        longest_nearly_static=longest_run(quiet, times),
    )
    rows = []
    # Assign each transition to the second of its later picture, including cuts.
    bucket = np.floor(times[1:] + 1e-8).astype(int)
    for sec in range(int(bucket[-1]) + 1):
        at = bucket == sec
        rows.append([sec, int(at.sum()), int(identical[at].sum()), int((~quiet[at]).sum()),
                     round(float(mad[at].mean()), 5) if at.any() else None])
    summary["seconds_without_detected_change"] = sum(r[3] == 0 for r in rows)
    report = {
        "summary": summary,
        "method": {
            "filter": VF,
            "roi": "Each decoded frame sampled at 320x180 in grayscale, x=[12,308), y=[27,141). Excludes edges, header and bottom subtitles.",
            "identical": "All sampled grayscale pixels identical to previous frame in this region, not necessarily the full image.",
            "nearly_static": f"Fewer than {MIN_PIXELS} of {PIXELS} sampled pixels change by at least {LEVELS}/255 between adjacent frames. Includes identical pairs.",
            "duration": "Sum of presentation intervals for consecutive matching pairs; excludes final frame hold. PTS derived from sorted video packet timestamps.",
            "limits": "Rates depend on codec noise, motion speed, frame rate and ROI. Slow or small changes can count as holds. Decorative motion and cuts can count as changes. This cannot prove perceptual smoothness, native rendering rate or hardware playback performance.",
        },
        "per_second_columns": ["second", "pairs", "identical_roi_pairs", "changed_pairs",
                               "mean_absolute_gray_difference_0_to_255"],
        "per_second": rows,
    }
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
