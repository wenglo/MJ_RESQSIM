"""Shape Jakob and Markus from the MakeHuman base mesh and dress them in the uniform.

    python build.py <makehuman/makehuman/data> [jakob|markus ...]

Needs: pip install numpy scipy; the data folder of https://github.com/makehumancommunity/makehuman (assets: CC0 1.0).
Writes src/people/<id>.bin. The faces are described by the numbers in shape.json, read off two photos by measure;
no photo and no part of one is stored. Units: 1 = 10 cm, face towards +z, the wearer's left is +x.

Steps: body from the morphs -> relaxed standing pose -> garments cut from the body surface, let fall as cloth
(position based dynamics) -> hair as single strands -> everything quantised to 16 bits.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
from base import (
    BONES,
    INDEX,
    SIDES,
    Body,
    Human,
    Pack,
    normals,
    put_mesh,
    smooth01,
    tight,
)
from clothes import ANKLE, HEM, WAIST, along, around, dress
from hair import grow

APP = Path(__file__).resolve().parents[2]
SHAPE = json.loads((Path(__file__).parent / "shape.json").read_text("utf-8"))
UNITS = "expression/units/caucasian/"
#: what the face can do: name -> morphs
FACE = {
    "open": {UNITS + "mouth-open": 1}, "wide": {UNITS + "mouth-retraction": 1}, "round": {UNITS + "mouth-pursing": 0.7, UNITS + "mouth-protusion": 0.5},
    "press": {UNITS + "mouth-compression": 1}, "part": {UNITS + "mouth-part-later": 1}, "smile": {UNITS + "mouth-corner-puller": 1},
    "blink": {UNITS + "eye-left-closure": 1, UNITS + "eye-right-closure": 1}, "brows": {UNITS + "eyebrows-left-up": 1, UNITS + "eyebrows-right-up": 1},
    "squint": {UNITS + "eye-left-slit": 1, UNITS + "eye-right-slit": 1},
}
#: edge loops around the lips from the rim to the inside, start vertices on the midline
LIPS = [455, 466, 467, 468, 474, 493]


def loop(faces, start, base):
    """Follows an edge loop from a vertex on the midline once around."""
    nb, fe = {}, {}
    for k, f in enumerate(faces):
        for a, b in zip(f, np.roll(f, -1)):
            nb.setdefault(a, set()).add(b)
            nb.setdefault(b, set()).add(a)
            fe.setdefault(a, set()).add(k)
    p = [start, max((q for q in nb[start] if base[q, 0] > 0.004), key=lambda q: base[q, 0])]
    while True:
        a, b = p[-2:]
        r = [c for c in nb[b] if c != a and not fe[c] & fe[b] & fe[a]] if len(nb[b]) == 4 else []
        if len(r) != 1 or r[0] in p:
            return p
        p.append(r[0])


def build(human, who):
    look, t0 = SHAPE[who], time.time()
    body = Body(human, look["morphs"], look.get("width", ()))
    x, w, j = body.x, body.w, body.joints
    faces = np.array(human.groups["body"])
    n = normals(x, faces)
    pack = Pack()

    # skin that is seen: head, neck, a little of the chest; hands
    head = w[:, [INDEX["head"], INDEX["neck"]]].sum(1) > 0.02
    head |= (x[:, 1] > 5.5) & (np.abs(x[:, 0]) < 0.95) & (x[:, 2] > 0)
    hand = np.zeros(len(x), bool)
    for s, q in SIDES.items():
        line = np.array([j[INDEX[b + s]] for b in ("up", "fore", "hand")])
        hand |= (along(x, line)[0] > 0.86) & (x[:, 0] * q > 1.6)
    skin = faces[(head | hand)[faces].all(1)]
    extra = {k: np.array(human.groups[f"helper-{k}"]) for k in ("upper-teeth", "lower-teeth", "tongue")}
    both = np.concatenate([skin, *extra.values()])
    # the upper teeth show a little under the lip, the tongue lies below them
    x[np.unique(extra["tongue"]), 1] -= 0.05
    x[np.unique(extra["upper-teeth"]), 1] -= 0.055
    used, both = tight(x, both)
    put_mesh(pack, "skin", x[used], both, w[used])
    kind = np.zeros(len(both), np.uint8)
    at = len(skin)
    for i, q in enumerate(extra.values()):
        kind[at:at + len(q)] = [1, 1, 2][i]
        at += len(q)
    # hands: 3 back, 4 palm, 5 and 6 the same of the thumb; places on their pictures
    ways = {}
    for s, m in body.palms.items():
        own, thumb = m["own"][skin].mean(1) > 0.5, m["of_thumb"][skin].min(1) > 0.5
        turn = body.turn[INDEX["hand" + s]]
        fn = np.cross(x[skin[:, 2]] - x[skin[:, 0]], x[skin[:, 3]] - x[skin[:, 1]])
        kind[:len(skin)][own] = np.where(thumb, np.where(fn @ (turn @ m["t_out"]) > 0, 5, 6), np.where(fn @ (turn @ m["out"]) > 0, 3, 4))[own]
        ways[s] = m
    pack.put("skin.kind", kind, np.uint8)
    right = x[used][:, 0] < 0
    held = np.flatnonzero(np.maximum(ways["L"]["own"], ways["R"]["own"])[used] > 0)
    spots = np.where(right[:, None], np.c_[ways["R"]["flat"], ways["R"]["thumb"]][used], np.c_[ways["L"]["flat"], ways["L"]["thumb"]][used])
    pack.put("hand.i", held, np.uint16)
    pack.put("hand.uv", spots[held].clip(-6, 6), np.int16, 0.0002)

    # lips: 1 on the red, falling to 0 at the rim
    lip = np.zeros(len(x))
    for k, s in enumerate(LIPS):
        lip[loop(human.groups["body"], s, human.base)] = [0.35, 1, 1, 1, 0.9, 0.8][k]
    pack.put("skin.lip", np.round(lip[used] * 255), np.uint8)

    # face morphs, only the vertices that move
    to = np.full(len(x), -1)
    to[used] = np.arange(len(used))
    for name, parts in FACE.items():
        d = np.zeros_like(x)
        for morph, amount in parts.items():
            human.morph(d, morph, amount)
        if name == "open":  # the base mesh leaves the tongue at the palate: it lies in the jaw and goes down with the lower teeth
            jaw, tongue = np.unique(extra["lower-teeth"]), np.unique(extra["tongue"])
            d[tongue] = np.stack([np.polyval(np.polyfit(x[jaw, 2], d[jaw, c], 1), x[tongue, 2]) for c in range(3)], 1) * [0, 1, 1]
        d = d[used]
        d[w[used][:, INDEX["head"]] < 0.5] *= 0.3
        m = np.linalg.norm(d, axis=1) > 0.0015
        pack.put(f"face.{name}.i", np.flatnonzero(m), np.uint16)
        pack.put(f"face.{name}.d", d[m], np.int16, 0.00005)

    garments, arm, cloth = dress(body, faces, look, x[human.rig["joints"]["foot.L____head"]].mean(0))
    for name, (gx, gf, gw) in garments.items():
        put_mesh(pack, name, gx, gf, gw)
    # pattern coordinates: region per face and u, v per vertex and region
    jx, jf, _ = garments["jacket"]
    top = j[INDEX["neck"]][1] + 0.1
    torso = np.stack([np.arctan2(jx[:, 0] / 1.9, (jx[:, 2] - 0.1) / 1.25) / (2 * np.pi) + 0.5, (jx[:, 1] - HEM) / (top - HEM)], 1)
    part = np.zeros(len(jf), np.uint8)
    sleeve = np.zeros((len(jx), 2))
    for k, (s, q) in enumerate(SIDES.items()):
        t, which, foot = along(jx, arm[s])
        side = jx[:, 0] * q > 0.6
        sleeve[side] = np.stack([around(jx, foot, arm[s], which, np.array([q, 0.35, 0.0])), t], 1)[side]
        c = jx[jf].mean(1)
        tc = along(c, arm[s])[0]
        armhole = (c[:, 0] * q > 1.72 + 0.12 * smooth01(5.0, 6.2, c[:, 1])) & (tc > 0.0) & ((c[:, 1] > 3.0) | (c[:, 0] * q > 2.0))
        part[armhole] = 1 + k
    pack.put("jacket.part", part, np.uint8)
    # red yoke: a hand's breadth along the shoulder from the collar to the tip; 0 = its edge
    wide = np.abs(jx[:, 0])
    bins = np.linspace(0.5, 2.6, 22)
    ridge = np.array([jx[np.abs(wide - b) < 0.12, 1].max() for b in bins])
    ridge = np.polyval(np.polyfit(bins, ridge, 3), bins)
    yoke = np.minimum(np.minimum(jx[:, 1] - np.interp(wide, bins, ridge) + 0.36, (2.02 - wide) * 1.4), (wide - 0.60) * 1.2 + np.where(jx[:, 2] < 0.1, 1, 0))
    pack.put("jacket.yoke", yoke.clip(-3, 3), np.int16, 0.0002)
    pack.put("jacket.uv", np.concatenate([torso, sleeve], 1), np.int16, 0.0002)
    tx = cloth
    uv = np.zeros((len(tx), 2))
    for q in (1, -1):
        s = tx[:, 0] * q >= -1e-6
        cx, cz = np.interp(tx[:, 1], [-7.4, -3.1, 1.2], [1.45, 1.27, 1.0]), np.interp(tx[:, 1], [-7.4, -3.1, 1.2], [0.15, 0.25, 0.05])
        uv[s] = np.stack([np.arctan2(tx[:, 0] * q - cx, tx[:, 2] - cz) / (2 * np.pi) + 0.5, (tx[:, 1] - ANKLE) / (WAIST - ANKLE)], 1)[s]
    pack.put("trousers.uv", uv, np.int16, 0.0002)

    eyes = []
    for k in "lr":
        e = x[np.unique(human.groups[f"helper-{k}-eye"])]
        eyes.append({"at": ((e.max(0) + e.min(0)) / 2).round(4).tolist(), "r": round(float((e.max(0) - e.min(0))[1] / 2), 4)})
    hairy, strands = grow(who, look, human, body, faces, n, pack, to)
    pack.put("skin.hair", np.round(hairy[used] * 255), np.uint8)
    mark = lambda i: x[i].round(4).tolist()
    size = pack.write(APP / f"src/people/{who}.bin", bones=[[b, INDEX[p] if p else -1, *j[i].round(4).tolist()] for i, (b, p) in enumerate(BONES)], eyes=eyes, hand=body.palms["L"]["joints"],
                      marks={"tip": mark(297), "nasion": mark(132), "sub": mark(5072), "mouth": mark(493), "corner": mark(10403), "chin": mark(747), "ear": mark(12038), "wing": mark(11760)},
                      foot=[round(float(x[np.unique(faces)][:, 1].min()), 3), *[round(float(x[human.rig["joints"]["foot.L____head"]].mean(0)[k]), 3) for k in (0, 2)]])
    print(f"{who}: {size / 1024:.0f} KB, skin {len(both)} quads, " + ", ".join(f"{k} {len(v[1])}" for k, v in garments.items()) + f", strands {strands}, {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    h = Human(Path(sys.argv[1]))
    for name in sys.argv[2:] or SHAPE:
        build(h, name)
