"""Uniform: jacket, trousers, shirt and collars, cut from the body surface and draped."""
import itertools

import numpy as np
from base import (
    INDEX,
    SIDES,
    cut,
    drape,
    edges_of,
    laplace,
    normals,
    smooth01,
    subdivide,
    tight,
    unit,
)
from scipy.spatial import cKDTree

HEM, ANKLE, WAIST = 0.6, -7.3, 1.9


def along(x, line):
    """Nearest place on a bent line: (length from its start 0 … 1, index of the piece, foot of the perpendicular)."""
    seg = np.linalg.norm(np.diff(line, axis=0), axis=1)
    start = np.r_[0, np.cumsum(seg)]
    best, t, foot, which = np.full(len(x), 1e9), np.zeros(len(x)), np.zeros_like(x), np.zeros(len(x), int)
    for k, (a, b) in enumerate(itertools.pairwise(line)):
        lo, hi = -9.0 if k == 0 else 0.0, 9.0 if k == len(seg) - 1 else 1.0
        q = np.clip((x - a) @ (b - a) / seg[k] ** 2, lo, hi)
        p = a + q[:, None] * (b - a)
        d = np.linalg.norm(x - p, axis=1)
        m = d < best
        best[m], t[m], foot[m], which[m] = d[m], start[k] + q[m] * seg[k], p[m], k
    return t / start[-1], which, foot


def around(x, foot, line, which, ahead):
    """Angle around the line, 0.5 = the direction 'ahead', growing towards the wearer's left / the back."""
    axis = unit(np.diff(line, axis=0))[which]
    a = unit(ahead - (axis @ ahead)[:, None] * axis)
    b, d = np.cross(axis, a), x - foot
    return np.arctan2((d * b).sum(1), (d * a).sum(1)) / (2 * np.pi) + 0.5


def rims(f):
    """Ordered boundary loops."""
    e, c = edges_of(f)
    nb = {}
    for a, b in e[c == 1]:
        nb.setdefault(a, []).append(b)
        nb.setdefault(b, []).append(a)
    loops, seen = [], set()
    for s in nb:
        if s in seen:
            continue
        loop, prev = [s], None
        while True:
            seen.add(loop[-1])
            step = [q for q in nb[loop[-1]] if q != prev and q not in seen]
            if not step:
                break
            prev = loop[-1]
            loop.append(step[0])
        loops.append(np.array(loop))
    return loops


def neck_plane(j, front, back, x):
    """> 0 above the neckline: low in front, high behind."""
    n = j[INDEX["neck"]]
    a, b = np.array([0, n[1] + front, n[2] + 1.05]), np.array([0, n[1] + back, n[2] - 0.75])
    d = b - a
    return (x[:, 1] - a[1]) - (x[:, 2] - a[2]) * d[1] / d[2]


def boots(body, faces, ankle, count=5000):
    """Surface of the shoes the page puts on (shoe and SIZE in src/people.ts, same numbers): the trousers fall on them."""
    size, ground = 0.43, body.x[np.unique(faces)][:, 1].min()
    smin = lambda a, b, k: np.minimum(a, b) - np.square(np.maximum(k - np.abs(a - b), 0) / k) * k * 0.25

    def ell(p, c, r):
        a = np.linalg.norm((p - c) / r, axis=1)
        return a * (a - 1) / np.maximum(np.linalg.norm((p - c) / np.square(r), axis=1), 1e-9)

    def shoe(p):
        shaft = np.linalg.norm(p - np.c_[np.zeros(len(p)), p[:, 1].clip(0.3, 0.6), -0.04 - (p[:, 1].clip(0.3, 0.6) - 0.3) / 15], axis=1) - 0.2
        upper = smin(ell(p, np.array([0, 0.17, 0.42]), np.array([0.25, 0.24, 0.4])), ell(p, np.array([0, 0.24, -0.02]), np.array([0.22, 0.32, 0.32])), 0.22)
        return smin(upper, shaft, 0.12)

    slope = lambda p: np.stack([(shoe(p + d) - shoe(p - d)) / 2e-3 for d in np.eye(3) * 1e-3], 1)
    p = np.random.default_rng(3).uniform([-0.4, 0.05, -0.45], [0.4, 0.85, 0.95], (count, 3))
    for _ in range(12):
        n = slope(p)
        p -= n * (shoe(p) / np.maximum((n**2).sum(1), 1e-6))[:, None]
    p, n = p[p[:, 1] > 0.04], unit(slope(p[p[:, 1] > 0.04]))
    at, way = [], []
    for q in (1, -1):
        c, s = np.cos(0.2 * q), np.sin(0.2 * q)
        turn = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        at.append(p @ turn.T / size + [q * abs(ankle[0]), ground - 0.22, ankle[2] - 0.2])
        way.append(n @ turn.T)
    return np.concatenate(at), np.concatenate(way), ground


def dress(body, faces, look, ankle):
    x, w, j = body.x, body.w, body.joints
    n = normals(x, faces)
    used = np.unique(faces)
    # cloth spans over the chest and the shoulder blades instead of following every muscle
    calm = laplace(x[used], tight(x, faces)[1], 25, 0.5)
    calm += normals(calm, tight(x, faces)[1]) * 0.03
    solid, solid_n = x[used], n[used]
    trunk = (np.abs(solid[:, 0]) < 1.75) & (solid[:, 1] > 0.4) & (solid[:, 1] < 5.6)
    solid = np.where(trunk[:, None], calm, solid)
    solid_n = np.where(trunk[:, None], normals(calm, tight(x, faces)[1]), solid_n)

    def straight(p):
        """A work jacket hangs straight from the chest: nothing of the waist shows."""
        a, b, zc = np.interp(p[:, 1], [0.4, 2.2, 4.4, 5.4], [1.66, 1.70, 1.80, 1.5]), np.interp(p[:, 1], [0.4, 2.2, 3.9, 5.4], [1.20, 1.24, 1.32, 0.9]), 0.10
        r = (np.abs(p[:, 0] / a) ** 2.4 + np.abs((p[:, 2] - zc) / b) ** 2.4) ** (1 / 2.4)
        k = np.where(np.abs(p[:, 0]) < 1.85, (1 / np.maximum(r, 0.3)).clip(0.78), 1)
        k = 1 + (k - 1) * smooth01(5.5, 4.6, p[:, 1])
        return np.c_[p[:, 0] * k, p[:, 1], (p[:, 2] - zc) * k + zc]

    form = np.where(trunk[:, None], straight(solid), solid)
    arm = {s: np.array([j[INDEX[b + s]] for b in ("up", "fore", "hand")]) for s in SIDES}
    at = lambda *names: sum(w[:, INDEX[b]] for b in names)
    legs = np.zeros(len(x), bool)
    legs[used] = (x[used, 1] < WAIST + 0.05) & (x[used, 1] > ANKLE - 0.1) & (at("hips", "spine")[used] > 0.5)

    # trousers
    def ends(p, rim):
        low = rim & (p[:, 1] < -5)
        p[low, 1] = ANKLE
        p[rim & ~low, 1] = WAIST
        return p

    def loose(p):
        return 0.12 + 0.16 * smooth01(0.6, -1.5, p[:, 1]) + 0.10 * smooth01(-3.2, -6.5, p[:, 1])

    iu, tf, tx, _ = cut(body, faces, legs, ends, 10, loose)
    tx, tf, (tw,) = subdivide(tx, tf, [w[iu]])
    top = tx[:, 1] > WAIST - 0.12

    def stretch(mid, way):
        up = np.abs(way[:, 1])
        return 1 + up * (0.045 + 0.06 * np.exp(-(((mid[:, 1] + 3.1) / 1.0) ** 2)) + 0.02 * smooth01(-5.2, -7, mid[:, 1])) + (1 - up) * 0.03

    cloth = tx.copy()  # the pattern belongs to the cloth, not to the folds
    boot, boot_n, ground = boots(body, faces, ankle)
    bare = solid[:, 1] > ground + 1.6
    tx = drape(tx, tf, stretch, np.concatenate([solid[bare], boot + boot_n * 0.03]), np.concatenate([solid_n[bare], boot_n]), np.flatnonzero(top), seed=look["seed"])
    # small knots where the cloth folded into itself at the ankle
    calm_t = laplace(tx, tf, 14, 0.5)
    tx += (calm_t - tx) * smooth01(-5.0, -6.0, tx[:, 1])[:, None]

    # jacket: body, shoulders and sleeves in one piece
    t = {s: along(x, arm[s])[0] for s in SIDES}
    keep = np.zeros(len(x), bool)
    keep[used] = True
    keep &= (x[:, 1] > HEM - 0.12) & (at("head") < 0.5) & (neck_plane(j, -0.42, 0.42, x) < 0)
    for s in SIDES:
        keep &= ~((at("hand" + s, "twist" + s) > 0.3) & (t[s] > 0.985))
        keep &= at(*[b for b in INDEX if b.startswith("f") and b[1].isdigit() and b.endswith(s)]) < 0.05
    keep &= ~((at("hips") > 0.99) & (x[:, 1] < HEM - 0.1))

    def ends_j(p, rim):
        low = rim & (p[:, 1] < HEM + 0.4) & (np.abs(p[:, 0]) < 2.0) & (p[:, 2] < 1.6)
        p[low, 1] = HEM
        return p

    sleeve_t = lambda p: np.max([np.where(p[:, 0] * q > 1.5, along(p, arm[s])[0], 0) for s, q in SIDES.items()], axis=0)

    def loose_j(p):
        k = sleeve_t(p)
        sleeve = 0.17 - 0.05 * smooth01(0.55, 1.0, k)
        return np.where(k > 0.12, sleeve, 0.17 + 0.05 * smooth01(4.5, 1.5, p[:, 1]))

    iu, jf, jx, _ = cut(body, faces, keep, ends_j, 14, loose_j)
    jx, jf, (jw,) = subdivide(jx, jf, [w[iu]])
    trunk_j = (np.abs(jx[:, 0]) < 1.95) & (sleeve_t(jx) < 0.12)
    jx = np.where(trunk_j[:, None], straight(jx), jx)
    loops = sorted(rims(jf), key=lambda q: -jx[q, 1].mean())
    neck = loops[0]

    def stretch_j(mid, way):
        k, up = sleeve_t(mid), np.abs(way[:, 1])
        out = 1 + up * 0.06 + (1 - up) * 0.02
        for s, q in SIDES.items():
            m = (mid[:, 0] * q > 1.5) & (k > 0.1)
            _, which, _ = along(mid[m], arm[s])
            axis = np.abs((unit(np.diff(arm[s], axis=0))[which] * way[m]).sum(1))
            tm = k[m]
            out[m] = 1 + axis * (0.09 + 0.10 * np.exp(-(((tm - 0.52) / 0.14) ** 2)) + 0.07 * smooth01(0.75, 1, tm)) - (1 - axis) * 0.12 * smooth01(0.93, 0.99, tm)
        return out

    tn = normals(tx, tf)
    cuffs = np.concatenate([q for q in loops[1:] if jx[q, 1].mean() > HEM + 0.6 or np.abs(jx[q, 0]).mean() > 2.2])
    jx = drape(jx, jf, stretch_j, np.r_[form, tx], np.r_[solid_n, tn], np.r_[neck, cuffs], seed=look["seed"] + 1, bend=0.10)
    jx = laplace(jx, jf, 1, 0.35)
    # the body mesh is dense in rings on the chest, which would show as small folds
    flat = smooth01(0.75, 0.45, np.hypot(np.abs(jx[:, 0]) - 0.95, jx[:, 1] - 3.75)) * smooth01(0.2, 0.6, jx[:, 2])
    jx = jx + (laplace(jx, jf, 60, 0.5) - jx) * flat[:, None]

    # shirt under it, only its upper part is ever seen
    keep = np.zeros(len(x), bool)
    keep[used] = True
    keep &= (x[:, 1] > 5.45) & (np.abs(x[:, 0]) < 1.2) & (neck_plane(j, -0.22, 0.50, x) < 0) & (at("upL", "upR") < 0.3)
    iu, sf, sx, _ = cut(body, faces, keep, lambda p, rim: p, 4, lambda p: np.full(len(p), 0.035))
    sx, sf, (sw,) = subdivide(sx, sf, [w[iu]])
    # top button open: the front falls into a V
    a = np.arctan2(sx[:, 0], sx[:, 2] - j[INDEX["neck"]][2] - 0.05)
    sx[:, 1] -= 0.30 * np.exp(-((a / 0.30) ** 2)) * smooth01(-0.45, 0, neck_plane(j, -0.22, 0.50, sx))
    near = cKDTree(x[used]).query(sx)[1]
    sx += n[used][near] * (0.035 - ((sx - x[used][near]) * n[used][near]).sum(1))[:, None]

    out = {
        "jacket": (jx, jf, jw), "trousers": (tx, tf, tw), "shirt": (sx, sf, sw),
    }
    out["collar"] = collar(jx[neck], jw[neck], j, gap=0.46, rows=[(-0.02, 0.03), (0.16, 0.07), (0.33, 0.10), (0.48, 0.14), (0.55, 0.17)], thick=0.05, dip=0.30)
    loop = min(rims(sf), key=lambda q: -sx[q, 1].mean())
    out["shirtcollar"] = collar(sx[loop], sw[loop], j, gap=0.34, rows=[(-0.03, 0.0), (0.12, 0.0), (0.25, 0.0), (0.285, 0.014), (0.25, 0.03), (0.12, 0.036), (0.02, 0.04)], thick=0.02, dip=0.1, point=0.12)
    return out, arm, cloth


def collar(ring, weights, j, gap, rows, thick, dip, point=0.0, count=72):
    """Stands on a neckline and is open in front. rows = (height, distance outwards); dip lowers the front, point lengthens the tips."""
    c = j[INDEX["neck"]] + np.array([0, 0, 0.05])
    a = np.arctan2(ring[:, 0], ring[:, 2] - c[2])
    o = np.argsort(a)
    a, ring, weights = a[o], ring[o], weights[o]
    want = np.linspace(gap, 2 * np.pi - gap, count)
    w = np.where(want > np.pi, want - 2 * np.pi, want)
    per = lambda v: np.interp(w, np.r_[a - 2 * np.pi, a, a + 2 * np.pi], np.r_[v, v, v])
    base = np.stack([per(ring[:, k]) for k in range(3)], 1)
    ker = np.hanning(13)
    ker /= ker.sum()
    pad = np.pad(base, ((6, 6), (0, 0)), "reflect", reflect_type="odd")
    base = np.stack([np.convolve(pad[:, k], ker, "valid") for k in range(3)], 1)
    bw = np.stack([per(weights[:, k]) for k in range(weights.shape[1])], 1)
    out = unit((base - c) * [1, 0, 1])
    front = np.exp(-(((np.abs(w)) / 0.75) ** 2))[:, None]
    outer, inner = [], []
    for i, (h, d) in enumerate(rows):
        k = i / (len(rows) - 1)
        up = h * (1 - dip * front) - point * front * k**3
        lean = d + (0.16 * front * k if point == 0 else 0.05 * front * k)
        p = base + np.array([0, 1, 0]) * up + out * lean
        outer.append(p)
        inner.append(p - out * thick if point == 0 else p + np.array([0, -1, 0]) * thick * (1 if 2 <= i <= 3 else 0) - out * thick * (1 if i < 3 else 0.9 if i > 3 else 0))
    if point:  # folded linen: one sheet is enough
        sheets = outer
    else:
        sheets = [*outer, (outer[-1] + inner[-1]) / 2 + np.array([0, 0.03, 0]), *inner[::-1]]
    x = np.concatenate(sheets)
    f = [[r * count + i, r * count + i + 1, (r + 1) * count + i + 1, (r + 1) * count + i] for r in range(len(sheets) - 1) for i in range(count - 1)]
    return x, np.array(f), np.tile(bw, (len(sheets), 1))
