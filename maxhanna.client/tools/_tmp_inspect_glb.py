import json
import math
import struct

def load_glb(path):
    data = open(path, "rb").read()
    offset = 12
    doc = None
    while offset < len(data):
        clen, ctype = struct.unpack("<II", data[offset:offset + 8])
        offset += 8
        chunk = data[offset:offset + clen]
        offset += clen
        if ctype == 0x4E4F534A:
            doc = json.loads(chunk.decode("utf-8"))
    return doc

def qrot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return (
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
    )

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )

def qconj(q):
    return (-q[0], -q[1], -q[2], q[3])

def add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])

def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])

def norm(v):
    l = math.sqrt(sum(c * c for c in v)) or 1
    return tuple(c / l for c in v)

def dot(a, b):
    return sum(x * y for x, y in zip(a, b))

doc = load_glb("src/assets/d2survivors/models/assassin/assassin.glb")
nodes = doc["nodes"]
parent = {}
for i, n in enumerate(nodes):
    for c in n.get("children", []):
        parent[c] = i

def world_xform(i):
    n = nodes[i]
    t = tuple(n.get("translation", [0, 0, 0]))
    r = tuple(n.get("rotation", [0, 0, 0, 1]))
    s = tuple(n.get("scale", [1, 1, 1]))
    if i not in parent:
        return t, r, s
    pt, pr, ps = world_xform(parent[i])
    st = tuple(t[k] * ps[k] for k in range(3))
    wt = add(pt, qrot(pr, st))
    wr = qmul(pr, r)
    ws = tuple(s[k] * ps[k] for k in range(3))
    return wt, wr, ws

by_name = {n.get("name"): i for i, n in enumerate(nodes)}
for name in ["wrist_R_JNT", "wrist_L_JNT", "R_weapon_attach", "L_weapon_attach", "hand_index_01_R_JNT", "hand_pinky_01_R_JNT", "hand_middle_01_R_JNT", "hand_thumb_01_R_JNT", "hand_index_01_L_JNT", "hand_pinky_01_L_JNT", "elbow_R_JNT", "elbow_L_JNT"]:
    i = by_name.get(name)
    if i is None:
        print(name, "MISSING")
        continue
    t, r, s = world_xform(i)
    print(name, "pos", tuple(round(c, 5) for c in t), "scale", tuple(round(c, 4) for c in s))
    for axis, v in [("+X", (1, 0, 0)), ("+Y", (0, 1, 0)), ("+Z", (0, 0, 1))]:
        w = qrot(r, v)
        print("   ", axis, tuple(round(c, 4) for c in w))

# Hand local vectors in bind space
for side in ["R", "L"]:
    wi = by_name.get(f"wrist_{side}_JNT")
    if wi is None:
        continue
    wt, wr, _ = world_xform(wi)
    finger_positions = {}
    for digit in ["index", "middle", "ring", "pinky"]:
        i = by_name.get(f"hand_{digit}_01_{side}_JNT")
        if i is not None:
            t, _, _ = world_xform(i)
            finger_positions[digit] = sub(t, wt)
    idx = finger_positions.get("index")
    pnk = finger_positions.get("pinky")
    if idx and pnk:
        across = sub(pnk, idx)
        finger_dir = norm(tuple(sum(p[k] for p in finger_positions.values()) for k in range(3)))
        normal = norm((finger_dir[1] * across[2] - finger_dir[2] * across[1],
                       finger_dir[2] * across[0] - finger_dir[0] * across[2],
                       finger_dir[0] * across[1] - finger_dir[1] * across[0]))
        print(side, "finger_dir", tuple(round(c, 4) for c in finger_dir), "across", tuple(round(c, 4) for c in norm(across)), "normal", tuple(round(c, 4) for c in normal))
    ai = by_name.get(f"{side}_weapon_attach")
    if ai is not None and wi is not None:
        at, ar, _ = world_xform(ai)
        print(side, "weapon_attach pos-wrist", tuple(round(c, 4) for c in sub(at, wt)))
