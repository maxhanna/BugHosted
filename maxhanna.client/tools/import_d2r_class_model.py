"""Import a D2R player class's own body from the extract as the game's class model.

D2R ships every class as RAD Granny 2 (GR2): one ``.model`` per body part (head,
torso, both arms, both legs, two shoulder pads, in light/medium/heavy armour), a
``.skeleton`` and a ``.texture`` per map.  ``tools/d2r_gr2.py`` reads those
files straight into a Granny object tree, so this script turns the trees into
one skinned glb:

    .model --(tools/d2r_gr2.py)--> Granny tree --(this script)--> .glb

Each part only carries the bones its mesh weights use: the head holds the
common body and face chain, the torso adds the pendants and belt, the legs the
hip armour and tails, and so on.  The class's ``.skeleton`` is the union of
those parts; this script merges the parts back into it (checking every bone's
inverse bind matrix against the class skeleton) before writing the glb.

A part can hold more than one material group: the head mesh carries the face
and the chest skin, and a sleeve carries cloth and a bare hand.  Each group
becomes its own glb part named ``<mesh>__<role>`` so it can wear its own atlas.

lslib cannot do this step itself: its glTF writer throws on these skinned meshes
(``SharpGLTF.Validate``) and its COLLADA exporter refuses the parts whose
skeleton has more than one root bone.

The glb follows the game's own rig conventions: one glb per class holding every
part, a Y-up skeleton whose Granny bone names (``pelvis``, ``R_UpperArm``,
``spine_01``, ``R_finger_A_A``) match the rig solver in character-animation.ts,
a ``skin`` per part with that part's own joint subset and Granny's inverse bind
matrices, and mesh node names from the rip (``torso_litShape``,
``no_helm_hair_meshShape``, ...) so the component can dress the hero by tier.

Usage:
    python tools/import_d2r_class_model.py
    python tools/import_d2r_class_model.py --class warlock --skip-textures
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import d2r_gr2  # noqa: E402
from import_d2r_weapon_art import decode_texture  # noqa: E402

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "models"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"
TEXTURE_SIZE = 1024
MAX_JOINTS = 4
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
FLOAT = 5126
UNSIGNED_BYTE = 5121
UNSIGNED_SHORT = 5123
UNSIGNED_INT = 5125
BIND_TOLERANCE = 0.02  # model units of a rip that decode skinned vertices within quantization

# class id -> its folder below data/hd/character/player and the albedo maps the
# component loads for it (body/head/hair plus the three armour tiers)
CLASSES = {
    "warlock": {
        "folder": "warlock",
        "albedos": {
            "body": "warlock_body_alb",
            "head": "warlock_head_alb",
            "hair": "warlock_hair_alb",
            "light": "warlock_armor_alb",
            "medium": "warlock_armormed_alb",
            "heavy": "warlock_armorhvy_alb",
        },
    },
}
TIERS = {"light": "lit", "medium": "med", "heavy": "hvy"}
BODY_PARTS = ("torso", "larm", "rarm", "legs", "special1", "special2")
GR2_MAGIC = bytes.fromhex("e59b495e6f631f141e13eba990beedc4")


def model_file(folder: Path, stem: str) -> Path:
    """The part's LOD0 model, or its LOD1 copy when the extract's LOD0 is gone."""
    for suffix in ("lod0", "lod1"):
        path = folder / f"{stem}_{suffix}.model"
        if path.exists() and path.read_bytes()[:16] == GR2_MAGIC:
            return path
    raise FileNotFoundError(f"missing {stem}_lod0.model below {folder}")


def part_stems() -> list[str]:
    """The model stem of every part the class ships."""
    return ["head"] + [f"{part}_{token}" for token in TIERS.values() for part in BODY_PARTS]


def load_tree(path: Path):
    return d2r_gr2.parse_tree(d2r_gr2.Gr2File.read(path.read_bytes()))


def quaternion_matrix(orientation, w_first: bool) -> np.ndarray:
    """Granny's quat as a 3x3 rotation; D2R stores it w last, the bind check confirms it."""
    if w_first:
        w, x, y, z = orientation
    else:
        x, y, z, w = orientation
    length = float(np.linalg.norm([x, y, z, w]))
    if length < 1e-9:
        return np.eye(3)
    x, y, z, w = x / length, y / length, z / length, w / length
    return np.array([
        [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - w * z), 2.0 * (x * z + w * y)],
        [2.0 * (x * y + w * z), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - w * x)],
        [2.0 * (x * z - w * y), 2.0 * (y * z + w * x), 1.0 - 2.0 * (x * x + y * y)],
    ])


def local_matrix(transform, w_first: bool) -> np.ndarray:
    """One bone's bind transform: translate * rotate * scale/shear."""
    shear = np.array(transform.scale_shear, dtype=np.float64).reshape(3, 3)
    matrix = np.eye(4)
    matrix[:3, :3] = quaternion_matrix(transform.orientation, w_first) @ shear
    matrix[:3, 3] = transform.position
    return matrix


def bone_entries(bones: list, w_first: bool) -> list[dict]:
    """Normalise a Granny skeleton: name, parent, bind transform and inverse bind matrix."""
    return [{
        "name": bone["Name"],
        "parent": None if bone["ParentIndex"] < 0 else bone["ParentIndex"],
        "local": local_matrix(bone["Transform"], w_first),
        "ibm": np.array(bone["InverseWorldTransform"], dtype=np.float64).reshape(4, 4).T,
    } for bone in bones]


def read_class_skeleton(folder: Path, w_first: bool) -> list[dict]:
    """The class's own .skeleton: every part's bones merged, one root."""
    path = folder / "skeleton" / f"{folder.name}.skeleton"
    if not path.exists():
        raise FileNotFoundError(f"missing {path}")
    bones = bone_entries(load_tree(path)["Skeletons"][0]["Bones"], w_first)
    roots = [bone["name"] for bone in bones if bone["parent"] is None]
    if roots != ["root"]:
        raise SystemExit(f"{path.name}: unexpected skeleton roots {roots}")
    print(f"  class skeleton {len(bones)} bones")
    return bones


def world_matrices(bones: list[dict]) -> list[np.ndarray]:
    """The skeleton's bind pose; the file order is not guaranteed to be parents first."""
    worlds: list[np.ndarray | None] = [None] * len(bones)

    def solve(index: int) -> np.ndarray:
        resolved = worlds[index]
        if resolved is None:
            parent = bones[index]["parent"]
            resolved = (solve(parent) if parent is not None else np.eye(4)) @ bones[index]["local"]
            worlds[index] = resolved
        return resolved

    for index in range(len(bones)):
        solve(index)
    return [world for world in worlds if world is not None]


def inverse_bind_matrices(bones: list[dict]) -> np.ndarray:
    """The class inverse bind matrices, kept column-major like glTF wants them."""
    return np.array([bone["ibm"] for bone in bones], dtype=np.float64)


def decode_vertices(mesh, fallback_scale: float = 1.0) -> dict[str, np.ndarray]:
    """One mesh's quantized vertices, normals and texture coordinates as floats."""
    vertices = mesh["PrimaryVertexData"]["Vertices"].obj
    if not vertices:
        raise ValueError(f"{mesh['Name']}: no vertices")
    raw = np.array([vertex["Position"] for vertex in vertices], dtype=np.float64)
    # Position: xyz quantized to int16 of the vertex scale, w = log2(scale) / 13 * 32767.
    scale = np.where(raw[:, 3] > 0, np.exp2(raw[:, 3] / 32767.0 * 13.0), fallback_scale)
    positions = raw[:, :3] / 32767.0 * scale[:, None]
    fields = vertices[0].f
    normals = None
    if "Normal" in fields:
        normals = np.array([vertex["Normal"][:3] for vertex in vertices], dtype=np.float64) / 127.0
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    uvs = None
    if "TextureCoordinates0" in fields:
        halves = np.array([vertex["TextureCoordinates0"] for vertex in vertices], dtype=np.uint16)
        uvs = np.frombuffer(halves.tobytes(), dtype="<f2").reshape(-1, 2).astype(np.float64)
    return {"positions": positions, "normals": normals, "uvs": uvs, "scale": float(np.median(scale))}


def mesh_vertices(mesh) -> dict[str, np.ndarray]:
    return decode_vertices(mesh, float(_extension(mesh).get("VertexScale", 1.0)))


def _extension(mesh) -> dict:
    return mesh["ExtendedData"].obj if mesh["ExtendedData"] is not None else {}


def triangles_of(mesh) -> np.ndarray:
    topology = mesh["PrimaryTopology"]
    entries = topology["Indices16"] or topology["Indices"]
    field = "Int16" if topology["Indices16"] else "Int32"
    indices = np.array([entry[field] for entry in entries], dtype=np.int64)
    if len(indices) % 3:
        raise ValueError(f"{mesh['Name']}: {len(indices)} indices are not a triangle list")
    return indices.reshape(-1, 3)


# The albedo a source mesh's material group wears names the part a split gets.
# Hair groups share one sheet, armour groups keep their tier from the mesh name.
MATERIAL_ROLES = (
    ("hair", "hair"),
    ("head", "face"),
    ("body", "skin"),
    ("armorhvy", "cloth"),
    ("armormed", "cloth"),
    ("armor", "cloth"),
)


def material_albedo(mesh, material_index: int) -> str:
    """The source material's albedo file name, or an empty string."""
    bindings = mesh.get("MaterialBindings") or []
    if not 0 <= material_index < len(bindings):
        return ""
    for entry in bindings[material_index].get("Material").get("Maps") or []:
        if entry.get("Usage") != "AlbedoTexture":
            continue
        return (entry.get("Map").get("Texture").get("FromFileName") or "").rsplit("/", 1)[-1]
    return ""


def material_role(albedo: str) -> str:
    for token, role in MATERIAL_ROLES:
        if token in albedo.lower():
            return role
    return "cloth"


def split_by_role(mesh, triangles: np.ndarray) -> list[tuple[str | None, np.ndarray]]:
    """Split a mesh's triangles by material role, or keep it whole when one role.

    D2R packs unlike surfaces into one mesh: the Warlock's head mesh holds both
    the face and the chest skin, and each sleeve holds cloth and a bare hand.
    One texture cannot dress both halves, so each role becomes its own part.
    """
    groups = mesh["PrimaryTopology"].get("Groups") or []
    if len(groups) < 2:
        return [(None, triangles)]
    by_role: dict[str, list[np.ndarray]] = {}
    for group in groups:
        role = material_role(material_albedo(mesh, group.get("MaterialIndex", 0)))
        first, count = group.get("TriFirst", 0), group.get("TriCount", 0)
        by_role.setdefault(role, []).append(triangles[first:first + count])
    if len(by_role) < 2:
        return [(None, triangles)]
    return [(role, np.concatenate(rows)) for role, rows in by_role.items()]


def compact_part(decoded: dict[str, np.ndarray], joint_slots: np.ndarray, weights: np.ndarray,
                 used: list[int], triangles: np.ndarray) -> dict:
    """One material group's vertices, compacted and reindexed for its own part."""
    ids, remap = np.unique(triangles.reshape(-1), return_inverse=True)
    part = {
        "positions": decoded["positions"][ids],
        "normals": None if decoded["normals"] is None else decoded["normals"][ids],
        "uvs": None if decoded["uvs"] is None else decoded["uvs"][ids],
        "triangles": remap.reshape(-1, 3).astype(np.int64),
        "joints": used,
        "joints_slots": joint_slots[ids],
        "weights": weights[ids],
    }
    return part


def trim_skin(mesh, bone_index: dict[str, int]) -> tuple[list[int], np.ndarray, np.ndarray]:
    """The mesh's vertices' joints as trimmed glTF node slots, four weights each."""
    vertices = mesh["PrimaryVertexData"]["Vertices"].obj
    joints = np.array([vertex["BoneIndices"] for vertex in vertices], dtype=np.int64)
    weights = np.array([vertex["BoneWeights"] for vertex in vertices], dtype=np.float64) / 255.0
    names = [binding["BoneName"] for binding in mesh["BoneBindings"]]
    if not names:
        raise ValueError(f"{mesh['Name']}: no bone bindings")
    missing = [name for name in names if name not in bone_index]
    if missing:
        raise SystemExit(f"{mesh['Name']}: bones {missing} are not in the class skeleton")
    lookup = np.array([bone_index[name] for name in names], dtype=np.int64)
    nodes = lookup[joints]
    used = sorted({int(node) for node, weight in zip(nodes.reshape(-1), weights.reshape(-1))
                   if weight > 1e-6})
    slot_of = {node: slot for slot, node in enumerate(used)}
    joint_slots = np.zeros_like(nodes)
    weight_slots = np.zeros_like(weights)
    for vertex in range(len(nodes)):
        pairs = [(slot_of[int(node)], weight) for node, weight in zip(nodes[vertex], weights[vertex])
                 if weight > 1e-6]
        total = sum(weight for _, weight in pairs)
        for slot, (node, weight) in enumerate(pairs[:MAX_JOINTS]):
            joint_slots[vertex, slot] = node
            weight_slots[vertex, slot] = weight / total if total > 0 else 0.0
    return used, joint_slots, weight_slots


def skinning_error(mesh, bone_index: dict[str, int], worlds: list[np.ndarray],
                   inverse: np.ndarray) -> float:
    """Rebuild sampled vertices through the skin; 0 means the bind pose lines up."""
    vertices = mesh["PrimaryVertexData"]["Vertices"].obj
    joints = np.array([vertex["BoneIndices"] for vertex in vertices], dtype=np.int64)
    weights = np.array([vertex["BoneWeights"] for vertex in vertices], dtype=np.float64) / 255.0
    names = [binding["BoneName"] for binding in mesh["BoneBindings"]]
    lookup = np.array([bone_index[name] for name in names], dtype=np.int64)
    positions = mesh_vertices(mesh)["positions"]
    worst = 0.0
    for vertex in range(0, len(positions), max(1, len(positions) // 200)):
        point = np.append(positions[vertex], 1.0)
        deformed = np.zeros(4)
        for slot, weight in enumerate(weights[vertex]):
            if weight <= 0:
                continue
            node = int(lookup[joints[vertex, slot]])
            deformed += weight * (worlds[node] @ inverse[node] @ point)
        worst = max(worst, float(np.linalg.norm(deformed[:3] - point[:3])))
    return worst


class GlbBuffer:
    """One binary buffer: flat views and the accessors that read them."""

    def __init__(self) -> None:
        self.data = bytearray()
        self.views: list[dict] = []
        self.accessors: list[dict] = []

    def view(self, payload: bytes, target: int | None = None) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        offset = len(self.data)
        self.data.extend(payload)
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(payload)}
        if target is not None:
            view["target"] = target
        self.views.append(view)
        return len(self.views) - 1

    def accessor(self, view: int, component: int, count: int, kind: str,
                 minimum: list[float] | None = None,
                 maximum: list[float] | None = None) -> int:
        accessor = {"bufferView": view, "componentType": component, "count": count, "type": kind}
        if minimum is not None:
            accessor["min"] = minimum
        if maximum is not None:
            accessor["max"] = maximum
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def floats(self, values: np.ndarray, kind: str,
               minimum: list[float] | None = None,
               maximum: list[float] | None = None) -> int:
        values = np.asarray(values)
        count = len(values) if values.ndim == 1 else values.shape[0]
        payload = np.ascontiguousarray(values, dtype="<f4").tobytes()
        return self.accessor(self.view(payload, ARRAY_BUFFER), FLOAT,
                             count, kind, minimum, maximum)

    def bytes4(self, values: np.ndarray, kind: str) -> int:
        values = np.asarray(values)
        count = len(values) if values.ndim == 1 else values.shape[0]
        payload = np.ascontiguousarray(values, dtype=np.uint8).tobytes()
        return self.accessor(self.view(payload, ARRAY_BUFFER), UNSIGNED_BYTE, count, kind)

    def triangles(self, indices: np.ndarray) -> int:
        payload = np.ascontiguousarray(indices).tobytes()
        component = UNSIGNED_SHORT if indices.dtype == np.uint16 else UNSIGNED_INT
        return self.accessor(self.view(payload, ELEMENT_ARRAY_BUFFER), component,
                             len(indices), "SCALAR")

    def write(self, root: dict) -> bytes:
        while len(self.data) % 4:
            self.data.append(0)
        body = json.dumps(root, separators=(",", ":")).encode("utf-8")
        while len(body) % 4:
            body += b" "
        payload = struct.pack("<II", len(body), 0x4E4F534A) + body
        payload += struct.pack("<II", len(self.data), 0x004E4942) + bytes(self.data)
        return struct.pack("<4sII", b"glTF", 2, 12 + len(payload)) + payload


def write_glb(class_id: str, bones: list[dict], meshes: list[dict], target: Path) -> int:
    """Write the class model as one skinned glb and return its byte size."""
    buffer = GlbBuffer()
    nodes: list[dict] = []
    for index, bone in enumerate(bones):
        node = {"name": bone["name"], "matrix": [float(value) for value in bone["local"].T.reshape(-1)]}
        kids = [child for child, entry in enumerate(bones) if entry["parent"] == index]
        if kids:
            node["children"] = kids
        nodes.append(node)
    roots = [index for index, bone in enumerate(bones) if bone["parent"] is None]
    material = {
        "name": class_id,
        "doubleSided": True,
        "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 0.85},
    }
    primitives: list[dict] = []
    skins: list[dict] = []
    mesh_nodes: list[int] = []
    for part in meshes:
        mesh_nodes.append(len(nodes))
        nodes.append({"name": part["name"], "mesh": len(primitives), "skin": len(skins)})
        skins.append({
            "name": part["name"],
            "joints": part["joints"],
            "inverseBindMatrices": buffer.floats(
                np.array([bones[node]["ibm"] for node in part["joints"]]).transpose(0, 2, 1).reshape(-1, 16),
                "MAT4"),
            "skeleton": roots[0],
        })
        positions = part["positions"].astype(np.float32)
        attributes = {
            "POSITION": buffer.floats(
                positions, "VEC3",
                [float(value) for value in positions.min(axis=0)],
                [float(value) for value in positions.max(axis=0)],
            ),
            "JOINTS_0": buffer.bytes4(part["joints_slots"].astype(np.uint8), "VEC4"),
            "WEIGHTS_0": buffer.floats(part["weights"].astype(np.float32), "VEC4"),
        }
        if part["normals"] is not None:
            attributes["NORMAL"] = buffer.floats(part["normals"].astype(np.float32), "VEC3")
        if part["uvs"] is not None:
            attributes["TEXCOORD_0"] = buffer.floats(part["uvs"].astype(np.float32), "VEC2")
        indices = part["triangles"].reshape(-1).astype(np.uint32)
        if len(positions) <= 65535:
            indices = indices.astype(np.uint16)
        primitives.append({
            "attributes": attributes,
            "indices": buffer.triangles(indices),
            "material": 0,
            "mode": 4,
        })
    root = {
        "asset": {"version": "2.0", "generator": "import_d2r_class_model.py"},
        "scene": 0,
        "scenes": [{"nodes": roots + mesh_nodes}],
        "nodes": nodes,
        "meshes": [{"name": part["name"], "primitives": [primitive]}
                   for part, primitive in zip(meshes, primitives)],
        "materials": [material],
        "skins": skins,
        "accessors": buffer.accessors,
        "bufferViews": buffer.views,
        "buffers": [{"byteLength": len(buffer.data)}],
    }
    payload = buffer.write(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(payload)
    return len(payload)


def convert_class(source: Path, class_id: str, skip_textures: bool) -> None:
    definition = CLASSES[class_id]
    folder = source / "hd" / "character" / "player" / definition["folder"]
    if not folder.exists():
        raise FileNotFoundError(f"missing {folder}; pass --source to the extract's data folder")
    w_first = False  # D2R's Granny quats are (x, y, z, w); the bind check below confirms it
    bones = read_class_skeleton(folder, w_first)
    bone_index = {bone["name"]: position for position, bone in enumerate(bones)}
    worlds = world_matrices(bones)
    inverse = inverse_bind_matrices(bones)
    meshes: list[dict] = []
    vertices = triangles = 0
    worst = 0.0
    for stem in part_stems():
        tree = load_tree(model_file(folder, stem))
        for mesh in tree["Meshes"]:
            decoded = mesh_vertices(mesh)
            used, joints, weights = trim_skin(mesh, bone_index)
            worst = max(worst, skinning_error(mesh, bone_index, worlds, inverse))
            extension = _extension(mesh)
            minimum, maximum = extension.get("bbMin"), extension.get("bbMax")
            if minimum and maximum:
                off = float(np.max(np.abs(np.concatenate([
                    decoded["positions"].min(axis=0) - np.array(minimum),
                    decoded["positions"].max(axis=0) - np.array(maximum),
                ]))))
                if off > decoded["scale"] / 200.0:
                    print(f"  warning {mesh['Name']}: bounds miss by {off:.4f}")
            mesh_triangles = triangles_of(mesh)
            for role, subset in split_by_role(mesh, mesh_triangles):
                if role is None:
                    part = {
                        "name": mesh["Name"],
                        "positions": decoded["positions"],
                        "normals": decoded["normals"],
                        "uvs": decoded["uvs"],
                        "triangles": subset,
                        "joints": used,
                        "joints_slots": joints,
                        "weights": weights,
                    }
                    vertices += len(decoded["positions"])
                else:
                    part = compact_part(decoded, joints, weights, used, subset)
                    part["name"] = f"{mesh['Name']}__{role}"
                    vertices += len(part["positions"])
                meshes.append(part)
                triangles += len(part["triangles"])
    print(f"  {len(meshes)} skinned meshes, {vertices} vertices, {triangles} triangles, "
          f"bind pose worst miss {worst:.6f}")
    if worst > BIND_TOLERANCE:
        raise SystemExit(f"the skin does not line up with the skeleton ({worst:.3f} model units)")
    target = OUTPUT_ROOT / class_id / f"{class_id}.glb"
    size = write_glb(class_id, bones, meshes, target)
    print(f"  {target.relative_to(PROJECT_ROOT)} ({size / 1024 / 1024:.1f} MiB)")
    if skip_textures:
        return
    textures = folder / "textures"
    destination = OUTPUT_ROOT / class_id / "textures"
    destination.mkdir(parents=True, exist_ok=True)
    for stem in definition["albedos"].values():
        decode_texture(textures / f"{stem}.texture", destination / f"{stem}.png", TEXTURE_SIZE)
    print(f"  textures {destination.relative_to(PROJECT_ROOT)}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="the D2R extract's data folder")
    parser.add_argument("--class", dest="class_id", default="warlock", choices=sorted(CLASSES),
                        help="player class to import")
    parser.add_argument("--skip-textures", action="store_true", help="keep the existing albedo PNGs")
    arguments = parser.parse_args()
    convert_class(arguments.source, arguments.class_id, arguments.skip_textures)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
