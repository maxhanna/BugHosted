"""Resolve every Reign of the Warlock skill to its D2R visual data.

The D2R extraction keeps gameplay timing and rendered graphics in separate
files:

* ``data/global/excel/skills.txt`` names a skill's client/server missiles,
  ``srvoverlay`` and client lifecycle functions;
* ``data/global/excel/missiles.txt`` holds physics, frame timing, loop bounds
  and the spawned submissiles/explosion missiles;
* ``data/hd/missiles/missiles.json`` maps a missile key to its HD JSON file,
  whose dependency lists name the particle/model/texture files D2R renders;
* ``data/global/overlays`` and ``data/hd/overlays`` hold legacy and HD overlays;
* ``data/local/lng/strings/skills.json`` maps skill string keys to names.

This script joins those files for every ``charclass == "war"`` row and writes
``src/assets/d2survivors/warlock_spell_visuals.json``.  Missing missile,
submissile, HD asset or overlay keys are recorded in the manifest's ``missing``
list and printed as warnings; nothing is silently replaced with a default.

Usage:
    python tools/resolve_d2r_warlock_visuals.py
    python tools/resolve_d2r_warlock_visuals.py --source "D:/d2r extract"
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path
from typing import Any, Iterable

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path("D:/d2r extract")
DEFAULT_OUTPUT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "warlock_spell_visuals.json"
TICK_RATE = 25

CLIENT_MISSILE_FIELDS = ("cltmissile", "cltmissilea", "cltmissileb", "cltmissilec", "cltmissiled")
SERVER_MISSILE_FIELDS = ("srvmissile", "srvmissilea", "srvmissileb", "srvmissilec")
SUBMISSILE_FIELDS = (
    "ExplosionMissile",
    "SubMissile1", "SubMissile2", "SubMissile3",
    "HitSubMissile1", "HitSubMissile2", "HitSubMissile3", "HitSubMissile4",
    "CltSubMissile1", "CltSubMissile2", "CltSubMissile3",
    "CltHitSubMissile1", "CltHitSubMissile2", "CltHitSubMissile3", "CltHitSubMissile4",
)
MISSILE_FIELDS = (
    "Missile", "*ID", "CelFile", "InitSteps", "AnimLen", "AnimSpeed", "NumDirections",
    "LoopAnim", "SubLoop", "SubStart", "SubStop", "Vel", "MaxVel", "VelLev", "Accel",
    "Range", "Radius", "Size", "Trans", "ProgOverlay", "MissileWeaponVFX",
    "Explosion", "CltCalc1", "SrvCalc1", *SUBMISSILE_FIELDS,
)
NUMERIC_TIMING_FIELDS = ("InitSteps", "AnimLen", "AnimSpeed", "NumDirections", "LoopAnim",
                         "SubLoop", "SubStart", "SubStop", "Vel", "MaxVel", "Accel")
WEAPON_TOKENS = ("dagger", "sword", "axe", "mace", "staff", "spear", "wand", "javelin")


def resolve_data_dir(source: Path) -> Path:
    """Accept either the extract root (contains ``data``) or its ``data`` folder."""
    candidate = source / "data"
    if (candidate / "global" / "excel" / "skills.txt").exists():
        return candidate
    if (source / "global" / "excel" / "skills.txt").exists():
        return source
    raise SystemExit(f"D2R extraction not found (missing global/excel/skills.txt): {source}")


def read_table(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", errors="replace", newline="") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))


def clean(value: Any) -> str:
    return "" if value is None else str(value).strip()


def normalize_missile(value: Any) -> str:
    return re.sub(r"\s+", "_", clean(value).lower())


def parse_number(value: Any) -> int | None:
    text = clean(value)
    if not text:
        return None
    try:
        return int(float(text))
    except ValueError:
        return None


def number_or_none(row: dict[str, str], key: str) -> int | None:
    return parse_number(row.get(key))


def unique(values: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        if value and value not in seen:
            seen.add(value)
            result.append(value)
    return result


class WarlockResolver:
    def __init__(self, data_dir: Path, extract_root: Path) -> None:
        self.data_dir = data_dir
        self.extract_root = extract_root
        self.skills_path = data_dir / "global" / "excel" / "skills.txt"
        self.missiles_path = data_dir / "global" / "excel" / "missiles.txt"
        self.strings_path = data_dir / "local" / "lng" / "strings" / "skills.json"
        self.hd_missiles_dir = data_dir / "hd" / "missiles"
        self.hd_registry_path = self.hd_missiles_dir / "missiles.json"

        self.skills = read_table(self.skills_path)
        self.missiles = read_table(self.missiles_path)
        self.missile_rows: dict[str, dict[str, str]] = {
            normalize_missile(row.get("Missile")): row
            for row in self.missiles if normalize_missile(row.get("Missile"))
        }
        self.strings = json.loads(self.strings_path.read_text(encoding="utf-8-sig"))
        self.hd_registry: dict[str, Any] = json.loads(
            self.hd_registry_path.read_text(encoding="utf-8-sig")
        )
        self.overlay_index = self._index_overlays()
        self.particle_overlay_dirs = self._index_particle_overlay_dirs()
        self.missing: list[dict[str, Any]] = []
        self._missing_seen: set[tuple[str, str, str]] = set()
        self._hd_cache: dict[str, dict[str, Any]] = {}
        self._overlay_cache: dict[str, dict[str, Any]] = {}

    # ------------------------------------------------------------------ indexes
    def _relative_data_path(self, path: Path) -> str:
        try:
            return path.relative_to(self.extract_root).as_posix()
        except ValueError:
            return path.as_posix()

    def _index_overlays(self) -> dict[str, dict[str, list[str]]]:
        index: dict[str, dict[str, list[str]]] = {}
        for kind, base in (
            ("legacy", self.data_dir / "global" / "overlays"),
            ("hd", self.data_dir / "hd" / "overlays"),
        ):
            if not base.is_dir():
                continue
            for path in sorted(base.rglob("*")):
                if not path.is_file():
                    continue
                stem = path.stem.lower()
                entry = index.setdefault(stem, {"legacy": [], "hd": []})
                entry[kind].append(self._relative_data_path(path))
        return index

    def _index_particle_overlay_dirs(self) -> dict[str, list[str]]:
        base = self.data_dir / "hd" / "vfx" / "particles" / "overlays"
        index: dict[str, list[str]] = {}
        if not base.is_dir():
            return index
        for directory in sorted(p for p in base.rglob("*") if p.is_dir()):
            files = sorted(
                self._relative_data_path(p)
                for p in directory.iterdir()
                if p.is_file() and p.suffix.lower() == ".particles"
            )
            if files:
                index[directory.name.lower()] = files
        return index

    def add_missing(self, kind: str, key: str, skill: str, field: str, detail: str = "") -> None:
        dedupe_key = (kind, key, skill)
        if dedupe_key in self._missing_seen:
            return
        self._missing_seen.add(dedupe_key)
        entry = {"kind": kind, "key": key, "skill": skill, "field": field}
        if detail:
            entry["detail"] = detail
        self.missing.append(entry)

    # ------------------------------------------------------------- localization
    def resolve_skill_string(self, row: dict[str, str]) -> tuple[str, str, bool]:
        skill = clean(row.get("skill"))
        pascal = "".join(part[:1].upper() + part[1:] for part in re.split(r"[^A-Za-z0-9]+", skill) if part)
        by_key = {clean(entry.get("Key")): entry for entry in self.strings}
        # The row name is often a shortened key (Levitate -> LevitateName with
        # display text "Levitation Mastery").  Check the direct string key first.
        for key in (f"{pascal}Name", f"{pascal}AN"):
            entry = by_key.get(key)
            if entry and clean(entry.get("enUS")):
                return key, clean(entry.get("enUS")), True

        def alnum(value: str) -> str:
            return re.sub(r"[^a-z0-9]+", "", value.lower())

        def tokens(value: str) -> list[str]:
            parts = re.findall(r"[A-Za-z0-9]+", value)
            result = []
            for part in parts:
                result.extend(piece.lower() for piece in re.findall(r"[A-Z]?[a-z]+|[0-9]+", part))
            return sorted(token.rstrip("s") for token in result if token)

        desired_alnum = alnum(skill)
        desired_tokens = tokens(skill)
        name_entries = [
            entry for entry in self.strings
            if clean(entry.get("Key")).lower().endswith("name") and clean(entry.get("enUS"))
        ]
        # Prefer exact text, then punctuation-free text (Hex Bane -> "Hex: Bane"),
        # then a reordered/singular string key (BaneHexName, MiasmaChainName).
        for entry in name_entries:
            if clean(entry.get("enUS")).lower() == skill.lower():
                return clean(entry.get("Key")), clean(entry.get("enUS")), True
        for entry in name_entries:
            if alnum(clean(entry.get("enUS"))) == desired_alnum:
                return clean(entry.get("Key")), clean(entry.get("enUS")), True
        for entry in name_entries:
            key_stem = clean(entry.get("Key"))[:-4]
            if tokens(key_stem) == desired_tokens:
                return clean(entry.get("Key")), clean(entry.get("enUS")), True
        return f"{pascal}Name", skill, False

    # ---------------------------------------------------------------- overlays
    def resolve_overlay(self, raw_name: str, skill: str, field: str) -> dict[str, Any] | None:
        name = clean(raw_name)
        if not name or name.lower() == "null":
            return None
        normalized = normalize_missile(name)
        cache_key = normalized
        if cache_key in self._overlay_cache:
            cached = dict(self._overlay_cache[cache_key])
            if not cached.get("found"):
                self.add_missing("overlay", normalized, skill, field, "not found in global/overlays or hd/overlays")
            return cached

        entry = self.overlay_index.get(normalized)
        if not entry:
            # Also accept an explicit filename such as "apocalypse.dcc".
            stem = Path(name).stem.lower()
            entry = self.overlay_index.get(stem)
        if entry:
            legacy = entry.get("legacy", [])
            hd = entry.get("hd", [])
            hd_json = next((path for path in hd if path.lower().endswith(".json")), None)
            result: dict[str, Any] = {
                "key": normalized,
                "found": bool(legacy or hd),
                "legacyPath": legacy[0] if legacy else None,
                "legacyPaths": legacy,
                "hdPath": hd[0] if hd else None,
                "hdPaths": hd,
                "hdDefinition": self._load_hd_definition(hd_json, skill, field) if hd_json else None,
            }
        else:
            result = {
                "key": normalized,
                "found": False,
                "legacyPath": None,
                "legacyPaths": [],
                "hdPath": None,
                "hdPaths": [],
                "hdDefinition": None,
            }
            self.add_missing("overlay", normalized, skill, field, "not found in global/overlays or hd/overlays")
        self._overlay_cache[cache_key] = result
        return dict(result)

    # ------------------------------------------------------------------- HD data
    def _load_hd_definition(self, relative_path: str | None, skill: str, field: str) -> dict[str, Any] | None:
        if not relative_path:
            return None
        path = self.extract_root / relative_path
        if not path.is_file():
            self.add_missing("hd-dependency", relative_path, skill, field, "HD JSON file does not exist")
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, json.JSONDecodeError) as error:
            self.add_missing("hd-dependency", relative_path, skill, field, f"cannot read HD JSON: {error}")
            return None

    def _resolve_dependencies(self, definition: dict[str, Any], skill: str, field: str) -> dict[str, Any]:
        dependencies = definition.get("dependencies") or {}
        resolved: dict[str, Any] = {}
        for kind, items in dependencies.items():
            entries: list[dict[str, Any]] = []
            if not isinstance(items, list):
                continue
            for item in items:
                raw_path = clean(item.get("path") if isinstance(item, dict) else item)
                if not raw_path:
                    continue
                relative = raw_path.replace("\\", "/")
                if not relative.startswith("data/"):
                    relative = f"data/{relative}"
                exists = (self.extract_root / relative).is_file()
                entries.append({"path": relative, "exists": exists})
            resolved[kind] = entries
        return resolved

    def _particle_variants(self, dependencies: dict[str, Any]) -> dict[str, Any]:
        """List weapon variants and related particle files beside referenced particles."""
        particle_paths = [
            entry["path"] for entry in dependencies.get("particles", [])
            if entry.get("path", "").lower().endswith(".particles")
        ]
        weapon_variants: dict[str, str] = {}
        particle_variants: list[str] = []
        for relative in particle_paths:
            disk_path = self.extract_root / relative
            directory = disk_path.parent
            if not directory.is_dir():
                continue
            # Only the particle's own directory: soaringstrike and bladedance
            # keep their seven weapon variants side by side there.  Recursing
            # into a shared folder such as vfx/missiles would pull in unrelated
            # systems (387 files for vfx_empty).
            for candidate in sorted(directory.glob("*.particles")):
                candidate_path = self._relative_data_path(candidate)
                if candidate_path not in particle_variants:
                    particle_variants.append(candidate_path)
                stem = candidate.stem.lower()
                tokens = stem.split("_")
                for token in WEAPON_TOKENS:
                    if token in tokens and token not in weapon_variants:
                        weapon_variants[token] = candidate_path
        return {
            "weaponVariants": weapon_variants,
            "particleVariants": particle_variants,
        }

    def resolve_hd_missile(self, key: str, skill: str, field: str) -> dict[str, Any]:
        cache_key = key
        if cache_key in self._hd_cache:
            return dict(self._hd_cache[cache_key])

        if key not in self.hd_registry:
            result = {
                "status": "missing-registry-key",
                "registryKey": key,
                "mappedName": None,
                "jsonPath": None,
                "dependencies": {},
                "entities": [],
                "weaponVariants": {},
                "particleVariants": [],
            }
            self.add_missing("hd-missile", key, skill, field, "key not present in hd/missiles/missiles.json")
        else:
            mapped_raw = self.hd_registry.get(key)
            mapped = normalize_missile(mapped_raw) if mapped_raw else ""
            if not mapped or mapped == "null":
                # Explicit null entries are D2R's no-visual/maker missiles; their
                # children carry the art, so this is not a missing asset key.
                result = {
                    "status": "no-hd-asset",
                    "registryKey": key,
                    "mappedName": None,
                    "jsonPath": None,
                    "dependencies": {},
                    "entities": [],
                    "weaponVariants": {},
                    "particleVariants": [],
                }
            else:
                json_rel = f"data/hd/missiles/{mapped}.json"
                json_path = self.extract_root / json_rel
                if not json_path.is_file():
                    result = {
                        "status": "missing-file",
                        "registryKey": key,
                        "mappedName": mapped,
                        "jsonPath": json_rel,
                        "dependencies": {},
                        "entities": [],
                        "weaponVariants": {},
                        "particleVariants": [],
                    }
                    self.add_missing("hd-missile", mapped, skill, field, f"mapped JSON file not found: {json_rel}")
                else:
                    try:
                        definition = json.loads(json_path.read_text(encoding="utf-8-sig"))
                    except (OSError, json.JSONDecodeError) as error:
                        definition = {}
                        self.add_missing("hd-missile", mapped, skill, field, f"cannot read {json_rel}: {error}")
                    dependencies = self._resolve_dependencies(definition, skill, field)
                    variants = self._particle_variants(dependencies)
                    result = {
                        "status": "resolved",
                        "registryKey": key,
                        "mappedName": mapped,
                        "jsonPath": json_rel,
                        "dependencies": dependencies,
                        "entities": [
                            {
                                "name": clean(entity.get("name")),
                                "components": [
                                    {
                                        "type": clean(component.get("type")),
                                        "name": clean(component.get("name")),
                                        "filename": clean(component.get("filename"))
                                        if clean(component.get("filename")) else None,
                                    }
                                    for component in entity.get("components", [])
                                    if isinstance(component, dict)
                                ],
                            }
                            for entity in definition.get("entities", [])
                            if isinstance(entity, dict)
                        ],
                        **variants,
                    }
        self._hd_cache[cache_key] = result
        return dict(result)

    # ----------------------------------------------------------------- missiles
    def _missile_row_summary(self, row: dict[str, str]) -> dict[str, Any]:
        fields = {key: clean(row.get(key)) for key in MISSILE_FIELDS if clean(row.get(key))}
        init_raw = parse_number(row.get("InitSteps"))
        init_steps = init_raw if init_raw and init_raw > 0 else 1
        numeric = {key: parse_number(row.get(key)) for key in NUMERIC_TIMING_FIELDS}
        sub_loop = bool(numeric.get("SubLoop"))
        sub_start = numeric.get("SubStart") or 0
        sub_stop = numeric.get("SubStop") or 0
        return {
            "id": parse_number(row.get("*ID")),
            "name": clean(row.get("Missile")),
            "celFile": clean(row.get("CelFile")) or None,
            "initStepsRaw": init_raw,
            "initSteps": init_steps,
            "initSeconds": init_steps / TICK_RATE,
            "initStepsAdjusted": bool(init_raw is None or init_raw <= 0),
            "animLen": numeric.get("AnimLen"),
            "animSpeed": numeric.get("AnimSpeed"),
            "numDirections": numeric.get("NumDirections"),
            "loopAnim": bool(numeric.get("LoopAnim")),
            "subLoop": sub_loop,
            "subStart": sub_start if sub_loop else None,
            "subStop": sub_stop if sub_loop else None,
            "loop": {
                "enabled": sub_loop,
                "start": sub_start if sub_loop else None,
                "stop": sub_stop if sub_loop else None,
            },
            "vel": numeric.get("Vel"),
            "maxVel": numeric.get("MaxVel"),
            "accel": numeric.get("Accel"),
            "range": clean(row.get("Range")) or None,
            "radius": clean(row.get("Radius")) or None,
            "fields": fields,
        }

    def resolve_missile_tree(
        self,
        roots: list[tuple[str, str]],
        skill: str,
        source_label: str,
    ) -> tuple[dict[str, Any], list[str]]:
        resolved: dict[str, Any] = {}
        root_keys: list[str] = []
        visiting: set[str] = set()

        def walk(key: str, parent: str, field: str) -> None:
            if key in visiting:
                return
            row = self.missile_rows.get(key)
            if row is None:
                self.add_missing("missile", key, skill, field, f"key not found in missiles.txt (from {parent})")
                if key not in resolved:
                    resolved[key] = {
                        "key": key,
                        "found": False,
                        "id": None,
                        "name": None,
                        "hd": self.resolve_hd_missile(key, skill, field),
                        "submissiles": [],
                    }
                return

            if key in resolved:
                return
            visiting.add(key)
            summary = self._missile_row_summary(row)
            summary["key"] = key
            summary["found"] = True
            summary["hd"] = self.resolve_hd_missile(key, skill, field)
            edges: list[dict[str, Any]] = []
            for sub_field in SUBMISSILE_FIELDS:
                raw = clean(row.get(sub_field))
                normalized = normalize_missile(raw)
                if not normalized or normalized == "null":
                    continue
                edge = {
                    "field": sub_field,
                    "name": raw,
                    "key": normalized,
                    "found": normalized in self.missile_rows,
                }
                child_row = self.missile_rows.get(normalized)
                edge["missileId"] = parse_number(child_row.get("*ID")) if child_row else None
                edges.append(edge)
            summary["submissiles"] = edges
            resolved[key] = summary
            for edge in edges:
                walk(edge["key"], key, edge["field"])
            visiting.remove(key)

        for key, field in roots:
            if not key:
                continue
            root_keys.append(key)
            walk(key, f"skill:{skill}", field)

        return resolved, unique(root_keys)

    # ------------------------------------------------------------------- skills
    def _related_assets(self, skill: str) -> dict[str, Any]:
        snake = re.sub(r"[^a-z0-9]+", "_", skill.lower()).strip("_")
        alnum = re.sub(r"[^a-z0-9]+", "", skill.lower())
        related_overlays: list[str] = []
        for stem, entry in sorted(self.overlay_index.items()):
            if stem == snake or re.sub(r"[^a-z0-9]+", "", stem) == alnum:
                related_overlays.extend(entry.get("legacy", []))
                related_overlays.extend(entry.get("hd", []))
        overlay_particles: list[str] = []
        for directory_name, files in sorted(self.particle_overlay_dirs.items()):
            if directory_name == snake or directory_name.endswith(f"_{snake}"):
                overlay_particles.extend(files)
        return {
            "relatedOverlays": sorted(set(related_overlays)),
            "relatedOverlayParticles": sorted(set(overlay_particles)),
        }

    def resolve_skill(self, row: dict[str, str]) -> dict[str, Any]:
        skill = clean(row.get("skill"))
        string_key, display_name, strings_found = self.resolve_skill_string(row)
        field_values: dict[str, str] = {}
        for key in (*CLIENT_MISSILE_FIELDS, *SERVER_MISSILE_FIELDS, "srvoverlay",
                    "useServerMissilesOnRemoteClients", "lob",
                    "cltstfunc", "cltdofunc", "cltstopfunc", "cltcalc1", "cltcalc2",
                    "srvcalc1", "srvcalc2"):
            value = clean(row.get(key))
            if value:
                field_values[key] = value

        client_roots: list[tuple[str, str]] = []
        for field in CLIENT_MISSILE_FIELDS:
            key = normalize_missile(row.get(field))
            if key and key != "null":
                client_roots.append((key, field))
        server_roots: list[tuple[str, str]] = []
        for field in SERVER_MISSILE_FIELDS:
            key = normalize_missile(row.get(field))
            if key and key != "null":
                server_roots.append((key, field))
        client_missiles = unique(key for key, _ in client_roots)
        server_missiles = unique(key for key, _ in server_roots)

        use_server = bool(parse_number(row.get("useServerMissilesOnRemoteClients")))
        if use_server:
            visual_roots = server_roots
            visual_source = "server"
        elif client_roots:
            visual_roots = client_roots
            visual_source = "client"
        elif server_roots:
            visual_roots = server_roots
            visual_source = "server-fallback"
        else:
            visual_roots = []
            visual_source = "none"

        missiles, visual_missiles = self.resolve_missile_tree(visual_roots, skill, visual_source)
        # Also record the unselected side's direct missile rows so the manifest
        # documents both gameplay and visual routing.  They are resolved with a
        # separate edge list to avoid pulling unused server-only art into visual roots.
        other_roots = client_roots if use_server else (server_roots if client_roots else [])
        other_missiles, _ = self.resolve_missile_tree(other_roots, skill, "server" if use_server else "client")
        for key, missile in other_missiles.items():
            missiles.setdefault(key, missile)

        overlay = self.resolve_overlay(row.get("srvoverlay", ""), skill, "srvoverlay")
        related = self._related_assets(skill)
        if not strings_found:
            self.add_missing("skill-string", string_key, skill, "skill", "display name not found in strings/skills.json")

        return {
            "id": parse_number(row.get("*Id")),
            "name": skill,
            "displayName": display_name,
            "stringKey": string_key,
            "stringsFound": strings_found,
            "charclass": clean(row.get("charclass")),
            "skilldesc": clean(row.get("skilldesc")) or None,
            "clientMissiles": client_missiles,
            "serverMissiles": server_missiles,
            "useServerMissilesOnRemoteClients": use_server,
            "visualMissiles": visual_missiles,
            "visualMissileSource": visual_source,
            "missileFields": {
                field: normalize_missile(row.get(field))
                for field in (*CLIENT_MISSILE_FIELDS, *SERVER_MISSILE_FIELDS)
                if normalize_missile(row.get(field)) and normalize_missile(row.get(field)) != "null"
            },
            "srvoverlay": clean(row.get("srvoverlay")) or None,
            "overlay": overlay,
            "lob": bool(parse_number(row.get("lob"))),
            "cltstfunc": parse_number(row.get("cltstfunc")) or 0,
            "cltdofunc": parse_number(row.get("cltdofunc")) or 0,
            "cltstopfunc": parse_number(row.get("cltstopfunc")) or 0,
            "cltcalc1": clean(row.get("cltcalc1")) or None,
            "cltcalc2": clean(row.get("cltcalc2")) or None,
            "srvcalc1": clean(row.get("srvcalc1")) or None,
            "srvcalc2": clean(row.get("srvcalc2")) or None,
            "missiles": missiles,
            **related,
        }

    def resolve_all(self) -> dict[str, Any]:
        skills = [
            self.resolve_skill(row)
            for row in self.skills
            if clean(row.get("charclass")) == "war"
        ]
        skills.sort(key=lambda skill: (skill.get("id") is None, skill.get("id") or 0))
        return {
            "schemaVersion": 1,
            "generator": "tools/resolve_d2r_warlock_visuals.py",
            "tickRate": TICK_RATE,
            "skillCount": len(skills),
            "skills": skills,
            "missing": self.missing,
        }


def resolve_source_root(source: Path) -> tuple[Path, Path]:
    data_dir = resolve_data_dir(source)
    # The manifest stores extract-relative paths prefixed with "data/".
    extract_root = data_dir.parent if data_dir.name.lower() == "data" else data_dir
    return data_dir, extract_root


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE,
                        help="D2R extract root or data directory")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT,
                        help="generated manifest path")
    args = parser.parse_args(argv)

    data_dir, extract_root = resolve_source_root(args.source)
    resolver = WarlockResolver(data_dir, extract_root)
    manifest = resolver.resolve_all()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for item in manifest["missing"]:
        detail = f" ({item['detail']})" if item.get("detail") else ""
        print(f"warning: missing {item['kind']} '{item['key']}' for {item['skill']} "
              f"[{item['field']}]{detail}", file=sys.stderr)
    print(f"resolved {manifest['skillCount']} Warlock skills -> {args.output}")
    print(f"missing asset keys: {len(manifest['missing'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
