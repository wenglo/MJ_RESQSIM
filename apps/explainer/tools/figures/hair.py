"""Hair, brows, lashes and beard as single strands. Each strand knows the skin vertex it grows from, so that it moves with the face."""
import numpy as np
from base import INDEX, laplace, normals, smooth01, subdivide, tight, unit
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import cKDTree

LID = 6809  # outer corner of the left eye, start of the edge loop of the lid


class Skin:
    """The front of the head as a surface over x and y, and the whole head for collisions."""

    def __init__(self, body, faces, n):
        x = body.x
        keep = body.w[:, INDEX["head"]] + body.w[:, INDEX["neck"]] > 0.6
        f = faces[keep[faces].all(1)]
        self.used, f = tight(x, f)
        self.base = cKDTree(x[self.used])
        # the page refines the skin once: strands have to start on that surface
        self.x, self.f, _ = subdivide(x[self.used], f)
        self.n = normals(self.x, self.f)
        self.tree = cKDTree(self.x)
        front = np.flatnonzero((self.n[:, 2] > 0.10) & (self.x[:, 2] > 0.72))
        self.front = LinearNDInterpolator(self.x[front][:, :2], np.c_[self.x[front][:, 2], self.n[front]])

    def at(self, xy):
        q = self.front(xy)
        p = np.c_[xy, q[:, 0]]
        return p, unit(q[:, 1:]), self.base.query(p)[1]


def scatter(x, f, n, count, density, rng):
    """Random places on a surface, more of them where density (per vertex, 0 … 1) is high."""
    a, b, c, d = (x[f[:, k]] for k in range(4))
    area = np.linalg.norm(np.cross(c - a, d - b), axis=1) / 2 * density[f].mean(1)
    k = rng.choice(len(f), count, p=area / area.sum())
    u, v = rng.random((2, count, 1))
    w = np.stack([(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v], 1)
    q = f[k]
    return (x[q] * w).sum(1), unit((n[q] * w).sum(1)), (density[q] * w[:, :, 0]).sum(1), q[:, 0]


def hairline(p, chin, line):
    """> 0 inside the hair: height above the hairline, which is given as angle around the head -> height over the chin."""
    a = np.degrees(np.abs(np.arctan2(p[:, 0], p[:, 2] - 0.30)))
    return p[:, 1] - chin[1] - np.interp(a, *zip(*line))


def grow(who, look, human, body, faces, n, pack, slot):
    rng, h, x = np.random.default_rng(look["seed"]), look["hair"], body.x
    skin, chin = Skin(body, faces, n), x[747]
    out = {}

    def put(name, pts, root):
        out[name] = len(pts)
        pack.put(f"hair.{name}", pts, np.int16, 0.0005)
        pack.put(f"hair.{name}.root", slot[skin.used[root]], np.uint16)
        pack.head[f"hair.{name}"]["k"] = pts.shape[1]

    # scalp: how much hair at each vertex; also colours the skin under it
    edge = hairline(skin.x, chin, h["line"])
    # the ears themselves: what moves as a whole when the ears move up
    ears = np.zeros(len(x), bool)
    for s in "lr":
        i, d = human.target(f"ears/{s}-ear-trans-up")
        ears[i[d[:, 1] > 0.95 * d[:, 1].max()]] = True
    ear = ears[skin.used][skin.base.query(skin.x)[1]]
    dense = smooth01(-0.02, 0.10, edge) * ~ear
    full = np.zeros(len(x))
    full[skin.used] = dense[: len(skin.used)]
    top = lambda p: smooth01(h["top"][0], h["top"][1], p[:, 1] - chin[1] + 0.25 * np.clip(p[:, 2] - 0.3, 0, 1))
    volume = lambda p, e: (h["short"] + (h["long"] - h["short"]) * top(p)) * smooth01(-0.06, 0.16, e)

    # a cap in the colour of the hair closes the gaps between the strands
    cf = skin.f[(dense[skin.f] > 0.25).all(1)]
    cu, cf = tight(skin.x, cf)
    cx = laplace(skin.x[cu] + skin.n[cu] * (0.004 + h.get("cap", 0.34) * volume(skin.x[cu], edge[cu]) * smooth01(0.3, 1, dense[cu]) * smooth01(-0.05, 0.55, edge[cu]))[:, None], cf, 2)
    pack.put("cap.pos", cx, np.int16, 0.0005)
    pack.put("cap.quads", cf, np.uint16)

    p, m, _, root = scatter(skin.x, skin.f, skin.n, h["count"], dense, rng)
    e, t = hairline(p, chin, h["line"]), top(p)[:, None]
    k = h["points"]
    vol = volume(p, e)[:, None]
    # the way it is combed
    if h["style"] == "swept":  # from the right over to the left and back, rising from the forehead
        lean = np.c_[np.full(len(p), 0.85), np.full(len(p), 0.10), np.full(len(p), -0.75)]
        lean[:, 0] += 0.35 * np.clip(-p[:, 0], -0.2, 0.6)
        lean[:, 1] += 0.62 * np.exp(-((e / 0.30) ** 2)) * smooth01(0.3, 0.9, p[:, 2])  # up from the forehead
        side = np.c_[np.zeros(len(p)), np.full(len(p), -0.8), np.full(len(p), -0.55)]
        lean = lean * t + side * (1 - t)
        tang = unit(lean - (lean * m).sum(1)[:, None] * m)
        front = np.exp(-((e / 0.45) ** 2))[:, None] * t * smooth01(0.3, 0.9, p[:, 2])[:, None]
        long = (0.10 + 0.06 * rng.random((len(p), 1))) * (1 - t) + t * (0.62 + 0.25 * rng.random((len(p), 1)))
        clump = cKDTree(p[rng.choice(len(p), len(p) // 40)])
        c = clump.query(p)[1]
        sway = rng.normal(0, 1, (len(clump.data), 3))[c] * 0.045 + rng.normal(0, 1, p.shape) * 0.012
        pts, d = [p], unit(m * (0.10 + 0.12 * t + 0.55 * front) + tang + sway)
        q = p
        for i in range(1, k):
            s = i / (k - 1)
            q = q + d * long / (k - 1)
            _, near = skin.tree.query(q)
            nn = skin.n[near]
            high = ((q - skin.x[near]) * nn).sum(1)[:, None]
            want = vol * (0.35 + 0.65 * np.sin(np.pi * min(1, 0.25 + s * 0.75))) * (0.80 + 0.25 * rng.random((len(p), 1)))
            q = q + nn * np.clip(want - high, -0.10, 0.06)
            d = unit(d * 0.75 + (tang - (tang * nn).sum(1)[:, None] * nn) * 0.55 + sway * 0.25 - nn * 0.05)
            pts.append(q)
    else:  # tight curls
        axis = unit(m + rng.normal(0, 0.35, p.shape) + np.array([0, 0.1, 0.35]) * t)
        u = unit(np.cross(axis, rng.normal(0, 1, p.shape)))
        v = np.cross(axis, u)
        turns, wide = 0.9 + 0.8 * rng.random((len(p), 1)), (0.028 + 0.034 * rng.random((len(p), 1))) * (0.25 + 0.75 * t)
        a0, tall = rng.random((len(p), 1)) * 6.28, vol * (0.62 + 0.55 * rng.random((len(p), 1)))
        lay = unit(np.c_[rng.normal(0, 1, (len(p), 2)), np.full(len(p), 0.45)]) * t * 0.09
        pts = []
        for i in range(k):
            s = i / (k - 1)
            a = a0 + turns * 6.283 * s
            r = wide * smooth01(0, 0.35, s)
            pts.append(p + axis * tall * (s if s < 0.75 else 1.5 - s) + lay * s + (u * (np.cos(a) - np.cos(a0) * (1 - s)) + v * np.sin(a)) * r)
    pts = np.stack(pts, 1)
    put("scalp", pts, root)

    # brows: a band over each eye, inner end -> outer end
    b, all_p, all_r = look["brow"], [], []
    for q in (1, -1):
        eye = x[np.unique(human.groups[f"helper-{'l' if q > 0 else 'r'}-eye"])].mean(0)
        count = b["count"]
        s, w = rng.random(count) ** 0.92, rng.normal(0, 0.42, count).clip(-1, 1)
        cx, cy = np.interp(s, [0, 0.5, 1], [b["in"][0], b["mid"][0], b["out"][0]]), np.interp(s, [0, 0.25, 0.6, 1], [b["in"][1], (b["in"][1] + b["mid"][1]) / 2 + 0.012, b["mid"][1], b["out"][1]])
        thick = b["thick"] * np.interp(s, [0, 0.12, 0.5, 1], [0.65, 1, 0.85, 0.28])
        xy = np.c_[eye[0] + q * cx, eye[1] + cy + w * thick]
        o, nn, r = skin.at(xy)
        lie = np.c_[q * np.interp(s, [0, 0.3, 1], [0.55, 1, 1]), np.interp(s, [0, 0.25, 0.7, 1], [0.7, 0.28, -0.08, -0.35]) - w * 0.4, np.zeros(count)] + rng.normal(0, 0.09, (count, 3))
        lie = unit(lie - (lie * nn).sum(1)[:, None] * nn)
        long = (0.065 + 0.035 * rng.random(count))[:, None]
        all_p.append(np.stack([o + lie * long * s2 + nn * (0.002 + 0.010 * np.sin(np.pi * s2 * 0.8)) for s2 in np.linspace(0, 1, 4)], 1))
        all_r.append(r)
    put("brow", np.concatenate(all_p), np.concatenate(all_r))

    # lashes on the rim of the lids
    all_p, all_r = [], []
    back = {v: i for i, v in enumerate(skin.used)}
    lid = _ring(human, LID)
    mirror = cKDTree(human.base[skin.used])
    for q in (1, -1):
        ids = np.array([back[i] for i in lid]) if q > 0 else mirror.query(human.base[lid] * [-1, 1, 1])[1]
        c = skin.x[ids]
        eye = x[np.unique(human.groups[f"helper-{'l' if q > 0 else 'r'}-eye"])].mean(0)
        for s in np.linspace(0, len(ids), 420, endpoint=False):
            i, j, g = int(s), (int(s) + 1) % len(ids), s - int(s)
            o = c[i] * (1 - g) + c[j] * g
            upper = o[1] > eye[1] - 0.012
            if not upper:
                continue
            out_ = unit(np.array([(o[0] - eye[0]) * 2.2, 0.10, 0.8]))
            curl = np.array([0, 0.55, 0])
            long = 0.028 * (0.8 + 0.4 * rng.random()) * h.get("lash", 1)
            all_p.append(np.stack([o + out_ * long * t2 + curl * long * t2 * t2 for t2 in np.linspace(0, 1, 4)]))
            all_r.append(ids[i])
    put("lash", np.array(all_p), np.array(all_r))

    if "moustache" in look:
        b = look["moustache"]
        count = b["count"]
        s, w = rng.random(count) * 2 - 1, rng.random(count)
        s *= 1 - 0.10 * rng.random(count) ** 2
        a = np.abs(s)
        sub, mouth = x[5072], x[455]
        up = sub[1] - 0.012 - 0.175 * a**1.35 + rng.normal(0, 0.008, count)
        low = mouth[1] + 0.035 - 0.02 * a - 0.115 * smooth01(0.55, 1.0, a) + rng.normal(0, 0.012, count)
        xy = np.c_[s * b["half"], up + (low - up) * w]
        o, nn, r = skin.at(xy)
        lie = np.c_[np.sign(s) * np.interp(a, [0, 0.15, 1], [0.15, 0.6, 0.75]), -0.75 - 0.35 * a, np.zeros(count)] + rng.normal(0, 0.24, (count, 3))
        lie = unit(lie - (lie * nn).sum(1)[:, None] * nn)
        long = (0.085 + 0.045 * rng.random(count) - 0.025 * w)[:, None]
        lift = 0.055 * np.sin(np.pi * np.clip(w * 0.8 + 0.1, 0, 1))[:, None] * np.interp(a, [0, 0.8, 1], [1, 0.9, 0.5])[:, None] * rng.random((count, 1)) ** 0.5
        put("beard", np.stack([o + lie * long * t2 + nn * (0.004 + lift * np.sin(np.pi * min(1, 0.15 + t2 * 0.7))) for t2 in np.linspace(0, 1, 5)], 1), r)
    if "stubble" in look:
        b = look["stubble"]
        y, side = skin.x[:, 1], np.abs(skin.x[:, 0])
        d = smooth01(x[5072][1] - 0.02, x[493][1] - 0.05, y) * smooth01(chin[1] - 0.10, chin[1] + 0.10, y) * smooth01(0.3, 0.62, skin.x[:, 2])
        d = np.maximum(d, 0.75 * smooth01(0.44, 0.6, side) * smooth01(x[297][1] + 0.05, x[493][1], y) * smooth01(chin[1] - 0.3, chin[1], y) * smooth01(0.35, 0.6, skin.x[:, 2]))
        lips = np.abs(y - x[493][1]) + np.clip(side - 0.24, 0, 1) * 2 < 0.12
        d[lips | (skin.x[:, 2] < x[493][2] - 0.75)] = 0
        o, nn, _, r = scatter(skin.x, skin.f, skin.n, b["count"], d, rng)
        lie = unit(np.array([0, -0.7, 0]) + rng.normal(0, 0.35, o.shape) + nn * 0.55)
        long = (0.009 + 0.011 * rng.random(len(o)))[:, None]
        put("stubble", np.stack([o, o + lie * long], 1), r)
    return full, out


def _ring(human, start):
    """Closed edge loop through a vertex of the lid."""
    f = human.groups["body"]
    nb, fe = {}, {}
    for k, q in enumerate(f):
        for a, b in zip(q, q[1:] + q[:1]):
            nb.setdefault(a, set()).add(b)
            nb.setdefault(b, set()).add(a)
            fe.setdefault(a, set()).add(k)
    for t in nb[start]:
        p = [start, t]
        while len(p) < 40:
            a, b = p[-2:]
            r = [c for c in nb[b] if c != a and not fe[c] & fe[b] & fe[a]] if len(nb[b]) == 4 else []
            if len(r) != 1 or r[0] in p:
                break
            p.append(r[0])
        if len(p) > 20 and p[0] in nb[p[-1]]:
            return p
    raise SystemExit("no loop around the lid")
