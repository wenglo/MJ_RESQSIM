"""Base mesh, skeleton, cloth and file format of the figures; see build.py."""
import json
import struct
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree

SIDES = {"L": 1, "R": -1}


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def smooth01(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ───────────── base mesh, morphs, skeleton ─────────────
class Human:
    def __init__(self, data: Path):
        self.data, verts, self.groups, name = data, [], {}, None
        for line in (data / "3dobjs/base.obj").open():
            if line.startswith("v "):
                verts.append([float(x) for x in line.split()[1:4]])
            elif line.startswith("g "):
                name = line.split()[1]
            elif line.startswith("f "):
                self.groups.setdefault(name, []).append([int(p.split("/")[0]) - 1 for p in line.split()[1:]])
        self.base = np.array(verts)
        self.rig = json.loads((data / "rigs/default.mhskel").read_text("utf-8"))
        self.weights = json.loads((data / "rigs/default_weights.mhw").read_text("utf-8"))["weights"]

    def target(self, name):
        rows = [x.split() for x in (self.data / f"targets/{name}.target").read_text("utf-8").splitlines() if x.strip() and x[0] != "#"]
        return np.array([int(r[0]) for r in rows], int), np.array([[float(q) for q in r[1:4]] for r in rows]).reshape(-1, 3)

    def morph(self, x, name, w):
        i, d = self.target(name)
        np.add.at(x, i, d * w)

    def shaped(self, morphs, width=()):
        x = self.base.copy()
        self.morph(x, "macrodetails/caucasian-male-young", 1)
        for name, w in morphs.items():
            for side in ("l", "r") if "{}" in name else ("",):
                pair = name.replace("{}", side).split("|")
                if w < 0 and len(pair) == 1:
                    continue
                self.morph(x, pair[0] if w > 0 else pair[1], abs(w))
        if len(width):  # sides of the head by height, where the morphs do not reach the photo
            y, k = np.array(width).T
            up = x[:, 1] > 6.7
            for name in ("helper-upper-teeth", "helper-lower-teeth", "helper-tongue"):
                up[np.unique(self.groups[name])] = False
            x[up, 0] *= 1 + np.interp(x[up, 1], y, k) * smooth01(0.3, 0.62, np.abs(x[up, 0]))
        return x


FINGERS = [f"f{i}{k}" for i in range(1, 6) for k in range(1, 4)]
BONES = [("hips", None), ("spine", "hips"), ("chest", "spine"), ("neck", "chest"), ("head", "neck")]
for s in "LR":
    BONES += [("clav" + s, "chest"), ("up" + s, "clav" + s), ("fore" + s, "up" + s), ("twist" + s, "fore" + s), ("hand" + s, "twist" + s)]
    BONES += [(f + s, ("hand" if f[2] == "1" else f"f{f[1]}{int(f[2]) - 1}") + s) for f in FINGERS]
INDEX = {b: i for i, (b, _) in enumerate(BONES)}
HEADS = {"hips": "spine05", "spine": "spine04", "chest": "spine02", "neck": "neck01", "head": "head", "clav": "clavicle", "up": "upperarm01", "fore": "lowerarm01", "twist": "lowerarm02", "hand": "wrist"}


def bone_of(mh):
    """Which of the few bones here a bone of the full rig belongs to."""
    n, side = (mh[:-2], mh[-1]) if mh[-2:] in (".L", ".R") else (mh, "")
    if n.startswith("finger"):
        return f"f{n[6]}{n[8]}{side}"
    for start, to in (("clavicle", "clav"), ("shoulder", "clav"), ("upperarm", "up"), ("lowerarm01", "fore"), ("lowerarm02", "twist"), ("wrist", "hand"), ("metacarpal", "hand")):
        if n.startswith(start):
            return to + side
    if n in ("spine01", "spine02", "breast"):
        return "chest"
    if n in ("spine03", "spine04"):
        return "spine"
    if n.startswith("neck"):
        return "neck"
    if n in ("root", "pelvis", "spine05") or n.startswith(("upperleg", "lowerleg", "foot", "toe")):
        return "hips"
    return "head"


def arc(a, b):
    """Rotation matrix that turns a into b by the shortest way."""
    a, b = unit(a), unit(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


#: length of each finger, thumb first; the base mesh has a long palm and a little finger that is far too short
LONG = [1.0, 1.05, 1.0, 1.03, 1.17]
PALM, SLIM = 0.87, [1.02, 0.97, 0.93]


def hands(x, j, w):
    """Hands with the proportions of a grown man, with knuckles and hollows between them. Also returns a flat map of each hand
    for its picture: per vertex (along, across) of the hand and of the thumb, which lies turned; the joints on that map."""
    x, j, maps = x.copy(), j.copy(), {}
    for s in "LR":
        b = lambda n: INDEX[n + s]
        old = j.copy()
        shape = {b("hand"): (unit(old[b("f31")] - old[b("hand")]), PALM, 1.0)}
        for i in range(1, 6):
            for k in range(1, 4):
                d = unit(old[b(f"f{i}{min(k + 1, 3)}")] - old[b(f"f{i}{min(k, 2)}")])
                shape[b(f"f{i}{k}")] = (d, LONG[i - 1], SLIM[k - 1])
        grow = lambda i, v: shape[i][2] * v + (shape[i][1] - shape[i][2]) * (v @ shape[i][0])[..., None] * shape[i][0]
        for i in shape:
            if i != b("hand"):
                p = INDEX[BONES[i][1]]
                j[i] = j[p] + grow(p, old[i] - old[p])
        rest = 1 - w[:, list(shape)].sum(1)
        y = x * rest[:, None]
        for i in shape:
            y += w[:, i, None] * (j[i] + grow(i, x - old[i]))
        m = rest < 0.999
        x[m] = y[m]
        # the way out of the back of a finger: against its bend
        back = lambda i: -unit(unit(j[b(f"f{i}3")] - j[b(f"f{i}2")]) - unit(j[b(f"f{i}2")] - j[b(f"f{i}1")]))
        wrist, along = j[b("hand")], unit(j[b("f31")] - j[b("hand")])
        out = np.cross(along, j[b("f21")] - j[b("f51")])
        out = unit(out * np.sign(out @ (back(2) + back(3) + back(4))))
        across = unit(j[b("f21")] - j[b("f51")] - ((j[b("f21")] - j[b("f51")]) @ along) * along)
        flat = lambda p: np.stack([(p - wrist) @ along, (p - wrist) @ across], -1)
        base, tip = j[b("f11")], j[b("f13")]
        t_along = unit(tip - j[b("f12")])
        t_out = back(1) - (back(1) @ t_along) * t_along
        t_out = unit(t_out)
        t_across = np.cross(t_out, t_along)
        thumb = lambda p: np.stack([(p - base) @ t_along, (p - base) @ t_across], -1)
        maps[s] = {"flat": flat(x), "thumb": thumb(x), "out": out, "t_out": t_out, "own": w[:, list(shape)].sum(1), "of_thumb": w[:, [b("f12"), b("f13")]].sum(1)}
        ends = []
        for i in range(1, 6):
            to = thumb if i == 1 else flat
            last = w[:, b(f"f{i}3")] > 0.9
            d = unit(j[b(f"f{i}3")] - j[b(f"f{i}2")])
            far = j[b(f"f{i}3")] + d * ((x[last] - j[b(f"f{i}3")]) @ d).max()
            ends.append([to(p).round(4).tolist() for p in (*(j[b(f"f{i}{k}")] for k in (1, 2, 3)), far)])
        maps[s]["joints"] = ends
        # knuckles, hollows between them
        f, away = flat(x), np.zeros(len(x))
        knuckle = np.array([flat(j[b(f"f{i}1")]) for i in (2, 3, 4, 5)])
        near = lambda c, ra, rb: np.exp(-(((f[:, 0] - c[0]) / ra) ** 2) - ((f[:, 1] - c[1]) / rb) ** 2)
        for c in knuckle:
            away += 0.034 * near(c, 0.10, 0.085)
        for c in (knuckle[1:] + knuckle[:-1]) / 2:
            away -= 0.024 * near(c - [0.12, 0], 0.22, 0.05)
        for i in range(2, 6):
            away += 0.012 * near(flat(j[b(f"f{i}2")]), 0.05, 0.08) - 0.008 * near((flat(j[b(f"f{i}1")]) + flat(j[b(f"f{i}2")])) / 2, 0.07, 0.08)
        height = (x - wrist) @ out
        x += ((height > np.interp(f[:, 0], [0, 1, 2], [0.0, 0.0, -0.05])) & (maps[s]["own"] > 0.5))[:, None] * (away * maps[s]["own"])[:, None] * out
    return x, j, maps


class Body:
    """One person: vertices in the standing pose, bone weights, joints."""

    def __init__(self, human, morphs, width=()):
        x = human.shaped(morphs, width)
        n = len(x)
        self.w = np.zeros((n, len(BONES)))
        for mh, rows in human.weights.items():
            b = INDEX[bone_of(mh)]
            for i, q in rows:
                self.w[int(i), b] += q
        # helpers (eyes, teeth, tongue, joints) belong to the head unless they say otherwise
        self.w[self.w.sum(1) == 0, INDEX["head"]] = 1
        self.w /= self.w.sum(1, keepdims=True)
        rig = human.rig
        # the model stands with its feet apart: bring the legs under the hips
        for side, q in SIDES.items():
            leg = np.zeros(n)
            for mh, rows in human.weights.items():
                if mh.endswith("." + side) and mh.startswith(("upperleg", "lowerleg", "foot", "toe")):
                    for i, v in rows:
                        leg[int(i)] += v
            hip = x[rig["joints"][f"upperleg01.{side}____head"]].mean(0)
            a = q * -0.062
            m = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
            x += np.clip(leg, 0, 1)[:, None] * ((x - hip) @ m.T + hip - x)
        at = lambda mh: x[rig["joints"][f"{mh}____head"]].mean(0)
        j = np.zeros((len(BONES), 3))
        for b, i in INDEX.items():
            side = b[-1] if b[-1] in "LR" and b not in HEADS else ""
            stem = b[:-1] if side else b
            mh = f"finger{stem[1]}-{stem[2]}" if stem[0] == "f" and stem[1].isdigit() else HEADS[stem]
            j[i] = at(mh + (f".{side}" if side else ""))
        x, j, self.palms = hands(x, j, self.w)
        # arms hang down with bent elbows: the middle of all gestures
        turn = [np.eye(3)] * len(BONES)
        for s, q in SIDES.items():
            up, fore = j[INDEX["fore" + s]] - j[INDEX["up" + s]], j[INDEX["hand" + s]] - j[INDEX["fore" + s]]
            a, b = arc(up, np.array([q * 0.36, -0.93, -0.02])), arc(fore, np.array([q * 0.2, -0.72, 0.66]))
            for name, i in INDEX.items():
                if name.endswith(s) and name not in ("clav" + s,) and name not in HEADS:
                    turn[i] = a if name.startswith("up") else b
        posed = j.copy()
        for i, (_, parent) in enumerate(BONES):
            if parent:
                p = INDEX[parent]
                posed[i] = posed[p] + turn[p] @ (j[i] - j[p])
        self.joints = posed
        out = np.zeros_like(x)
        for i in range(len(BONES)):
            m = self.w[:, i] > 0
            out[m] += self.w[m, i, None] * ((x[m] - j[i]) @ turn[i].T + posed[i])
        self.turn, self.rest, self.x = turn, x, out


def tight(x, faces):
    """Keeps only the used vertices: (old indices, faces with new indices)."""
    used = np.unique(faces)
    to = np.full(len(x), -1)
    to[used] = np.arange(len(used))
    return used, to[faces]


def normals(x, f):
    n = np.zeros_like(x)
    c = np.cross(x[f[:, 2]] - x[f[:, 0]], x[f[:, 3]] - x[f[:, 1]])
    for k in range(4):
        np.add.at(n, f[:, k], c)
    return unit(n)


def edges_of(f):
    e = np.sort(np.concatenate([f[:, [k, (k + 1) % 4]] for k in range(4)]), axis=1)
    return np.unique(e, axis=0, return_counts=True)


def subdivide(x, f, extra=()):
    """One step of Catmull-Clark; extra = other vertex values that go along linearly."""
    n, m = len(x), len(f)
    e = np.sort(np.concatenate([f[:, [k, (k + 1) % 4]] for k in range(4)]), axis=1)
    ue, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    fp = x[f].mean(1)
    mid = x[ue].mean(1)
    fs = np.zeros((len(ue), 3))
    np.add.at(fs, inv, np.tile(fp, (4, 1)))
    rim = cnt == 1
    ep = np.where(rim[:, None], mid, (mid * 2 + fs) / 4)
    val = np.bincount(ue.ravel(), minlength=n)
    q, r = np.zeros((n, 3)), np.zeros((n, 3))
    np.add.at(q, f.ravel(), np.repeat(fp, 4, axis=0))
    fc = np.bincount(f.ravel(), minlength=n)
    for k in range(2):
        np.add.at(r, ue[:, k], mid)
    v = np.maximum(val, 1)[:, None]
    vp = (q / np.maximum(fc, 1)[:, None] + 2 * r / v + (v - 3) * x) / v
    edge = np.zeros((n, 3))
    for k in range(2):
        np.add.at(edge, ue[rim][:, k], mid[rim])
    on = np.zeros(n, bool)
    on[ue[rim].ravel()] = True
    vp[on] = (edge[on] / 2 + x[on]) / 2
    ei = inv.reshape(4, m).T + n + m
    ci = np.arange(m) + n
    faces = np.concatenate([np.stack([f[:, k], ei[:, k], ci, ei[:, (k + 3) % 4]], 1) for k in range(4)])
    lin = [np.concatenate([a, a[f].mean(1), a[ue].mean(1)]) for a in extra]
    return np.concatenate([vp, fp, ep]), faces, lin


def laplace(x, f, times, amount=0.5, fixed=None):
    e = edges_of(f)[0]
    n = len(x)
    a = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr()
    d = np.asarray(a.sum(1)).ravel()[:, None]
    x = x.copy()
    for _ in range(times):
        y = x + amount * (a @ x / d - x)
        if fixed is not None:
            y[fixed] = x[fixed]
        x = y
    return x


# ───────────── cloth ─────────────
def drape(x, f, stretch, solid, solid_n, pinned, steps=160, gap=0.045, gravity=0.0005, bend=0.07, seed=1):
    """Lets a garment fall over a body. stretch(edge middles, edge directions) = rest length / present length."""
    rng = np.random.default_rng(seed)
    e = edges_of(f)[0]
    diag = np.concatenate([f[:, [0, 2]], f[:, [1, 3]]])
    # bending: the two far vertices of neighbouring faces, straight across an edge
    n = len(x)
    a = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr()
    far = []
    for i in range(n):
        nb = a.indices[a.indptr[i]:a.indptr[i + 1]]
        if len(nb) == 4:
            d = unit(x[nb] - x[i])
            c = d @ d.T
            j = int(np.argmin(c[0]))
            rest = [k for k in range(1, 4) if k != j]
            far += [(nb[0], nb[j]), (nb[rest[0]], nb[rest[1]])]
    far = np.array(far)
    links = np.concatenate([e, diag, far])
    length = np.linalg.norm(x[links[:, 0]] - x[links[:, 1]], axis=1)
    mid, way = x[links].mean(1), unit(x[links[:, 0]] - x[links[:, 1]])
    length = length * stretch(mid, way)
    stiff = np.r_[np.full(len(e), 1.0), np.full(len(diag), 0.45), np.full(len(far), bend)]
    count = np.bincount(links.ravel(), weights=np.repeat(stiff, 2), minlength=n)[:, None]
    move = np.ones(n)
    move[pinned] = 0
    x = x + rng.normal(0, 0.012, x.shape) * move[:, None]
    v, tree = np.zeros_like(x), cKDTree(solid)
    near = None
    i0, i1 = links[:, 0], links[:, 1]
    k = np.arange(len(links))
    inc = coo_matrix((np.r_[np.ones(len(k)), -np.ones(len(k))], (np.r_[i0, i1], np.r_[k, k])), shape=(n, len(k))).tocsr()
    for s in range(steps):
        p = x + v * 0.965
        p[:, 1] -= gravity * move
        for _ in range(18):
            d = p[i0] - p[i1]
            l = np.linalg.norm(d, axis=1)
            c = (stiff * 0.5 * (length - l) / np.maximum(l, 1e-9))[:, None] * d
            p += 1.55 * (inc @ c) / count * move[:, None]
        if s % 4 == 0 or s == steps - 1:
            near = tree.query(p, k=3)[1]
        for k in range(3):  # stays outside of the nearest pieces of the surface
            q = near[:, k]
            deep = gap - ((p - solid[q]) * solid_n[q]).sum(1)
            hit = (deep > 0) & (np.linalg.norm(p - solid[q], axis=1) < 0.7)
            p[hit] += solid_n[q][hit] * deep[hit, None] * move[hit, None]
        v = np.clip(p - x, -0.05, 0.05)
        x = p
    return x


def cut(body, f, keep, ends, relax=8, off=None):
    """A garment as a piece of the body surface: faces whose vertices are all kept; ends(x) straightens the rims."""
    g = f[keep[f].all(1)]
    used, g = tight(body.x, g)
    x = laplace(body.x[used], g, relax)
    rim = np.zeros(len(used), bool)
    e, c = edges_of(g)
    rim[e[c == 1].ravel()] = True
    x = ends(x, rim)
    # even rims
    re = e[c == 1]
    for _ in range(12):
        s, k = np.zeros_like(x), np.zeros(len(x))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(s, re[:, a], x[re[:, b]])
            np.add.at(k, re[:, a], 1)
        x[rim] = 0.5 * x[rim] + 0.5 * s[rim] / k[rim, None]
    x = laplace(x, g, 3, fixed=rim)
    return used, g, x + normals(x, g) * (off(x) if callable(off) else off)[:, None] if off is not None else x, rim


# ───────────── file ─────────────
class Pack:
    """JSON head + binary arrays, 4 byte aligned."""

    def __init__(self):
        self.head, self.data = {}, b""

    def put(self, name, a, dtype, scale=None):
        a = np.asarray(a)
        if scale:
            a = np.round(a / scale)
            limit = np.iinfo(dtype)
            assert a.min() >= limit.min and a.max() <= limit.max, (name, a.min(), a.max())
        b = a.astype(dtype).tobytes()
        self.head[name] = {"at": len(self.data), "n": int(a.size), "t": np.dtype(dtype).name, **({"s": scale} if scale else {})}
        self.data += b + b"\0" * (-len(b) % 4)

    def write(self, path, **meta):
        h = json.dumps({**meta, "arrays": self.head}, separators=(",", ":")).encode()
        h += b" " * (-(len(h) + 4) % 4)
        path.write_bytes(struct.pack("<I", len(h)) + h + self.data)
        return path.stat().st_size


def top4(w):
    i = np.argsort(-w, axis=1)[:, :4]
    q = np.take_along_axis(w, i, 1)
    q = np.round(q / q.sum(1, keepdims=True) * 255)
    q[:, 0] += 255 - q.sum(1)
    return i, q


def put_mesh(p, name, x, f, w=None):
    p.put(f"{name}.pos", x, np.int16, 0.0005)
    p.put(f"{name}.quads", f, np.uint16)
    if w is not None:
        i, q = top4(w)
        p.put(f"{name}.bone", i, np.uint8)
        p.put(f"{name}.weight", q, np.uint8)
