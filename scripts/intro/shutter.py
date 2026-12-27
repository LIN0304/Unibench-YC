"""Makes one picture of several moments, as an open shutter does.

    python shutter.py <folder with 00012.0.jpg, 00012.1.jpg …>

Light adds up before the eye bends it, so the mean is taken of light.
"""
import glob, os, sys
from collections import defaultdict
from multiprocessing import Pool
import numpy as np
from PIL import Image

LIGHT = (np.arange(256) / 255) ** 2.2
EYE = np.round(255 * np.linspace(0, 1, 4097) ** (1 / 2.2)).astype(np.uint8)


def blend(job):
    name, looks = job
    total = sum(LIGHT[np.asarray(Image.open(f).convert("RGB"))].astype(np.float32) for f in looks)
    Image.fromarray(EYE[np.rint(total / len(looks) * 4096).astype(np.int32)]).save(f"{name}.jpg", quality=96, subsampling=0)
    for f in looks:
        os.remove(f)


if __name__ == "__main__":
    looks = defaultdict(list)
    for file in sorted(glob.glob(f"{sys.argv[1]}/*.*.jpg")):
        looks[file.rsplit(".", 2)[0]].append(file)
    with Pool() as pool:
        pool.map(blend, looks.items(), chunksize=4)
