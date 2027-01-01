"""Compare recorded frames to projected logical rectangles, without a shader interpreter."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

from instance_sampling import ALPHAS, ANGLES, FRAMES, RADII, SIZES


def weights(w, h, radius):
    # Logical pixel distances. The handles are fixed by the test fixture.
    y, x = np.mgrid[:5, :10]
    u, v = (x+.5)/10, (y+.5)/5
    t = np.minimum(1, np.hypot((u-.57)*w, (v-.45)*h)/radius)
    radial = 1 - (3*t**2 - 2*t**3)
    linear = ((u-.27)*.41*w*w - (v-.72)*.43*h*h)/((.41*w)**2+(.43*h)**2)
    t = np.clip((radial*np.clip(linear, 0, 1)-.025)/(.76-.025), 0, 1)
    return 3*t**2-2*t**3


def reference(size, d, mode, step, old=False):
    w, h = size
    width, height = math.ceil(w/d), math.ceil(h/d)
    sx, sy = (width, height) if old else (w/d, h/d)
    i = FRAMES[step]//24
    radius, angle, opacity, factor = RADII[i], ANGLES[i], ALPHAS[i], 1.46
    if mode == 'fit':
        angle, opacity, factor = 18.43495, 1., 1.75
    if mode.startswith('touch'):
        radius, angle, factor = 515, int(mode[5:]), 1.75
        opacity = 1 if angle else .5
    field = weights(w, h, radius) if mode not in ('fit', 'half') else np.ones((5, 10))
    img = np.zeros((height, width, 4))
    record = []
    x, y = np.arange(width)+.5, np.arange(height)+.5
    for idx, t in enumerate(field.flat):
        r, c = divmod(idx, 10)
        center = np.array([(c+.5)*sx/10, (r+.5)*sy/5])
        # A shared cell boundary belongs to the next cell. No integer cell-width rounding.
        left, right = np.searchsorted(x, [c*sx/10, (c+1)*sx/10])
        top, bottom = np.searchsorted(y, [r*sy/5, (r+1)*sy/5])
        # An outer texel whose centre is beyond the canvas still integrates
        # the part of the rectangle falling inside its footprint.
        if c == 9:
            right = width
        if r == 4:
            bottom = height
        xx, yy = np.meshgrid(x[left:right]-center[0], y[top:bottom]-center[1])
        theta = math.radians(angle*t)
        co, si = math.cos(theta), math.sin(theta)
        rot = np.array([[co, -si], [si, co]])
        scale = 1+t*(factor-1)
        half = np.array([sx*9/320, sy/60])*scale
        fit = 1.
        if theta:
            corners = np.array([[-1,1], [1,1], [1,-1], [-1,-1]])
            projected = np.abs((corners*half) @ rot.T).max(axis=0)
            margin = np.abs(corners @ rot.T).max(axis=0)*.5/(1 if old else d)
            fit = min(1., *(((sx/20, sy/10)-margin)/projected))
        coverage = np.clip(half[0]*fit+.5-np.abs(co*xx+si*yy), 0, 1)
        coverage *= np.clip(half[1]*fit+.5-np.abs(-si*xx+co*yy), 0, 1)
        alpha = 1-t*(1-opacity)
        rgb = np.array([.15+.85*t, .78-.65*t, .94-.52*t])
        img[top:bottom, left:right] = (coverage*alpha)[:, :, None]*np.r_[rgb, 1.]
        record.append(dict(id=idx, center=center.tolist(), weight=t, alpha=alpha, fit=fit))
    return img, record


def area(pixels, width, height):
    """Integrate piecewise-constant samples over destination pixel footprints."""
    for axis, n in [(0, height), (1, width)]:
        p = pixels.swapaxes(0, axis)
        if len(p) == n:
            continue
        cuts = np.linspace(0, len(p), n+1)
        j = np.minimum(cuts.astype(int), len(p)-1)
        sums = np.concatenate([np.zeros_like(p[:1]), np.cumsum(p, axis=0)])
        integrals = sums[j]+(cuts-j)[:, None, None]*p[j]
        pixels = (np.diff(integrals, axis=0)*(n/len(p))).swapaxes(0, axis)
    return np.floor(pixels+.5)


def solid_coverage(size, divisor):
    # The last row and column may contain only part of an opaque solid layer.
    w, h = np.array(size)/divisor
    x = np.clip(w-np.arange(math.ceil(w)), 0, 1)
    y = np.clip(h-np.arange(math.ceil(h)), 0, 1)
    return (y[:, None]*x[None, :])[:, :, None]


def centroid_delta(image, expected, size, divisor):
    # Compare the visible alpha centroids for like-for-like pixel footprints.
    # A fully transparent rectangle has no measurable centroid.
    w, h = np.array(size)/divisor
    y, x = np.mgrid[:image.shape[0], :image.shape[1]]+.5
    ids = (np.minimum(4, np.floor(y*5/h))*10+np.minimum(9, np.floor(x*10/w))).astype(int)
    def sums(v):
        return np.bincount(ids.ravel(), weights=v.ravel(), minlength=50)
    def centers(a):
        mass = sums(a)
        return mass, np.stack([sums(x*a), sums(y*a)], axis=1)/np.maximum(1, mass[:, None])
    mass, ref = centers(expected[:, :, 3])
    actual_mass, got = centers(image[:, :, 3])
    valid = (mass >= 255) & (actual_mass >= 255)
    distances = np.linalg.norm(got-ref, axis=1)
    return dict(visible=int(valid.sum()), max_px=float(distances[valid].max()))


def measure(actual, expected, size, d):
    h, w = actual.shape[:2]
    y, x = np.ogrid[:h, :w]
    sx, sy = np.array(size)/d
    sx, sy = sx*w/math.ceil(sx), sy*h/math.ceil(sy)
    outer = (x == 0) | (y == 0) | (x == w-1) | (y == h-1)
    seams = np.zeros_like(outer)
    for a, length, count in [(x, sx, 10), (y, sy, 5)]:
        for k in range(1, count):
            seams |= np.abs(a+.5-k*length/count) <= 1
    err = np.abs(actual.astype(int)-expected.astype(int))
    peak = err.max(axis=2)
    centers = peak[np.floor((np.arange(5)+.5)*sy/5).astype(int)[:, None],
                   np.floor((np.arange(10)+.5)*sx/10).astype(int)]
    return dict(max=int(peak.max()), above2=int((peak > 2).sum()), outer=int(peak[outer].max()),
                seam=int(peak[seams & ~outer].max()), center=int(centers.max()),
                alpha=int(err[:, :, 3].max()) if err.shape[-1] == 4 else None)


def audit(host, gpu, destination, strict):
    destination.mkdir(exist_ok=False, parents=True)
    report = {}
    for size in SIZES:
        w, h = size
        for d in ([1, 2, 4] if w >= 960 else [1]):
            name = f'{w}x{h}-d{d}'
            width, height = math.ceil(w/d), math.ceil(h/d)
            aw, ah = math.floor(w/d+.5), math.floor(h/d+.5)
            k = min(w//aw, h//ah)
            samples = dict(monitor={}, host={}, native=[width, height], output=[aw, ah], factor=k)
            report[name] = samples
            for mode in ['motion', 'fit', 'half']:
                for step in range(4 if mode == 'motion' else 1):
                    tag = f'{mode}-{step}'
                    path = gpu/f'{name}-{tag}.rgba'
                    image = np.fromfile(path, dtype=np.uint8).reshape(height, width, 4)
                    if step == 3:
                        assert path.read_bytes() == (gpu/f'{name}-{mode}-1.rgba').read_bytes()
                    ref, objects = reference(size, d, mode, step)
                    quantized = np.rint(255*ref)
                    result = measure(image, quantized, size, d)
                    result['centroid'] = centroid_delta(image, quantized, size, d)
                    if not strict:
                        prior, _ = reference(size, d, mode, step, old=True)
                        result['old_model'] = measure(image, np.rint(255*prior), size, d)['max']
                    samples['monitor'][tag] = result
                    if step != 3:
                        Image.fromarray(image).save(destination/f'{name}-{tag}.png')
                    if mode == 'motion':
                        samples.setdefault('cells', []).append(objects)
            variants = ['motion'] if w < 960 else ['motion', 'white', 'fit']
            if size == (960,540):
                variants += ['touch0','touch45','touch90']
            for mode in variants:
                for step in range(4 if mode in ('motion','white') else 1):
                    fname = (f'touch-{mode[5:]}-d{d}.png' if mode.startswith('touch')
                             else f'{name}-{mode}-{step}.png')
                    pic = np.asarray(Image.open(host/fname).convert('RGB'), dtype=int)
                    assert pic.shape == (ah, aw, 3)
                    expected, _ = reference(size, k, mode, step)
                    rgb = expected[:, :, :3]
                    if mode == 'white':
                        bg = solid_coverage(size, k)
                        rgb = rgb + bg*(1-expected[:, :, 3:])
                    target = area(np.rint(255*rgb), aw, ah)
                    result = measure(pic, target, size, k)
                    if mode == 'white':
                        black = np.asarray(Image.open(host/f'{name}-motion-{step}.png').convert('RGB'), dtype=int)
                        a = area(np.rint(expected[:, :, 3:]*255), aw, ah)
                        # Outside the opaque backdrop a black/white difference
                        # cannot recover alpha. Those pixels still have RGB checks.
                        opaque = area(bg*255, aw, ah)[:, :, 0] == 255
                        result['alpha'] = int(np.abs(255-pic+black-a)[opaque].max())
                        result['partial_backdrop_pixels'] = int((~opaque).sum())
                    samples['host'][f'{mode}-{step}'] = result
            for route in ['monitor', 'host']:
                rows = list(samples[route].values())
                print(name, route, {key:max(r.get(key) or 0 for r in rows)
                                     for key in ('max','outer','seam','center','alpha','old_model')},
                      sum(r['above2'] for r in rows), flush=True)
    (destination/'results.json').write_text(json.dumps(report, indent=2), 'utf8')
    if strict:
        for name, samples in report.items():
            for route in ('monitor','host'):
                for key, r in samples[route].items():
                    assert r['max'] <= (1 if route == 'monitor' else 2), (name, route, key, r)
                    assert (r['alpha'] or 0) <= (1 if route == 'monitor' else 3), (name, route, key, r)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ('host', 'gpu', 'out'):
        parser.add_argument('--'+arg, type=Path, required=True)
    parser.add_argument('--strict', action='store_true')
    args = parser.parse_args()
    audit(args.host, args.gpu, args.out, args.strict)
