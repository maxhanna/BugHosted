import json
import math
import re
import struct

def load_glb(path):
    data = open(path, "rb").read()
    offset = 12
    doc = None
    binary = None
    while offset < len(data):
        clen, ctype = struct.unpack("<II", data[offset:offset + 8])
        offset += 8
        chunk = data[offset:offset + clen]
        offset += clen
        if ctype == 0x4E4F534A:
            doc = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            binary = chunk
    return doc, binary

def qrot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx))

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return (aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
            aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz)

def add(a, b): return (a[0]+b[0], a[1]+b[1], a[2]+b[2])

doc, binary = load_glb("src/assets/d2survivors/models/barbarian/barbarian.glb")
nodes = doc["nodes"]
skin_joints = set()
for skin in doc.get("skins", []):
    skin_joints.update(skin.get("joints", []))
parent = {}
for i, n in enumerate(nodes):
    for c in n.get("children", []):
        parent[c] = i

def world(i):
    n = nodes[i]
    if "matrix" in n:
        print("MATRIX NODE", n.get("name"), n["matrix"])
    t = tuple(n.get("translation", [0, 0, 0]))
    r = tuple(n.get("rotation", [0, 0, 0, 1]))
    s = tuple(n.get("scale", [1, 1, 1]))
    if i not in parent:
        return t, r, s
    pt, pr, ps = world(parent[i])
    st = tuple(t[k] * ps[k] for k in range(3))
    wt = add(pt, qrot(pr, st))
    wr = qmul(pr, r)
    ws = tuple(s[k] * ps[k] for k in range(3))
    return wt, wr, ws

print("nodes", len(nodes), "skins", len(doc.get("skins", [])), "joints", len(skin_joints))
print("meshes", [m.get("name") for m in doc.get("meshes", [])][:30])
pat = re.compile(r"wrist|attach|hand|finger|thumb|forearm|fore_arm|lwr|elbow|upr|arm", re.I)
for i, n in enumerate(nodes):
    name = n.get("name", "")
    if not pat.search(name):
        continue
    t, r, s = world(i)
    par = nodes[parent[i]].get("name") if i in parent else "-"
    print(f"{i:3d} {'J' if i in skin_joints else ' '} {name:36s} parent={par:28s} pos=({t[0]:.5f},{t[1]:.5f},{t[2]:.5f}) scale=({s[0]:.3f},{s[1]:.3f},{s[2]:.3f})")

for wid in ["axe", "hand_axe", "throwing_axe", "war_axe", "double_axe"]:
    wdoc, wbin = load_glb(f"src/assets/d2survivors/models/weapons/{wid}.glb")
    p = wdoc["meshes"][0]["primitives"][0]
    acc = wdoc["accessors"][p["attributes"]["POSITION"]]
    print(wid, "min", acc.get("min"), "max", acc.get("max"), "node names", [n.get("name") for n in wdoc["nodes"]])
