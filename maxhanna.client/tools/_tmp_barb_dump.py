import json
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

doc, _ = load_glb("src/assets/d2survivors/models/barbarian/barbarian.glb")
skin_joints = set()
for skin in doc.get("skins", []):
    skin_joints.update(skin.get("joints", []))
nodes = []
for i, n in enumerate(doc["nodes"]):
    entry = {
        "index": i,
        "name": n.get("name", ""),
        "children": n.get("children", []),
        "joint": i in skin_joints,
    }
    for key in ("translation", "rotation", "scale", "matrix"):
        if key in n:
            entry[key] = n[key]
    nodes.append(entry)
roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
open("tools/_tmp_barb_skeleton.json", "w").write(json.dumps({"roots": roots, "nodes": nodes}))

w, wbin = load_glb("src/assets/d2survivors/models/weapons/hand_axe.glb")
p = w["meshes"][0]["primitives"][0]
acc = w["accessors"][p["attributes"]["POSITION"]]
view = w["bufferViews"][acc["bufferView"]]
start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
stride = view.get("byteStride", 12)
pts = [struct.unpack_from("<fff", wbin, start + i * stride) for i in range(acc["count"])]
open("tools/_tmp_axe_points.json", "w").write(json.dumps(pts))
print("nodes", len(nodes), "joints", len(skin_joints), "axe points", len(pts))
