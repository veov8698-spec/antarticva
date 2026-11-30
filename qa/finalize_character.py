"""Empacota o rig final do personagem com texturas 2K e valida o GLB de runtime."""
from __future__ import annotations

import hashlib
import io
import json
import math
from pathlib import Path
import struct
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "rig-work" / "explorer_new.glb"
OUTPUT = ROOT / "src" / "assets" / "character" / "explorer_new.glb"
REPORT = ROOT / "qa" / "output" / "character-final-report.json"
MAX_TEXTURE_SIZE = 2048


def read_glb(path: Path):
    data = path.read_bytes()
    magic, version, declared = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or declared != len(data):
        raise ValueError(f"GLB inválido: {path}")
    offset = 12
    document = None
    binary = None
    while offset < len(data):
        length, kind = struct.unpack_from("<II", data, offset)
        offset += 8
        chunk = data[offset : offset + length]
        offset += length
        if kind == 0x4E4F534A:
            document = json.loads(chunk.decode("utf-8"))
        elif kind == 0x004E4942:
            binary = chunk
    if document is None or binary is None:
        raise ValueError("GLB sem chunk JSON/BIN")
    return document, binary


def accessor_values(document, binary, index, limit=None):
    accessor = document["accessors"][index]
    view = document["bufferViews"][accessor["bufferView"]]
    component_type = accessor["componentType"]
    formats = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
    widths = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[accessor["type"]]
    fmt = "<" + formats[component_type] * components
    width = widths[component_type] * components
    stride = view.get("byteStride", width)
    base = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    count = accessor["count"] if limit is None else min(limit, accessor["count"])
    normalized = accessor.get("normalized", False)
    for i in range(count):
        values = list(struct.unpack_from(fmt, binary, base + i * stride))
        if normalized:
            if component_type == 5121:
                values = [v / 255.0 for v in values]
            elif component_type == 5123:
                values = [v / 65535.0 for v in values]
            else:
                raise NotImplementedError("Tipo normalizado não tratado")
        yield values


def write_accessor_vector(document, binary, index, vertex, values):
    accessor = document["accessors"][index]
    view = document["bufferViews"][accessor["bufferView"]]
    component_type = accessor["componentType"]
    formats = {5121: "B", 5123: "H", 5125: "I", 5126: "f"}
    widths = {5121: 1, 5123: 2, 5125: 4, 5126: 4}
    components = {"VEC4": 4}[accessor["type"]]
    if len(values) != components or component_type not in formats:
        raise ValueError("Formato de accessor não suportado para escrita")
    width = widths[component_type] * components
    stride = view.get("byteStride", width)
    base = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    struct.pack_into("<" + formats[component_type] * components, binary, base + vertex * stride, *values)


def stabilize_backpack_weights(document, binary):
    """Fixa o volume da mochila sem remover o osso nem deformar sua geometria."""
    nodes = document.get("nodes", [])
    backpack_node = next((i for i, n in enumerate(nodes) if n.get("name") == "BackpackSwing"), None)
    spine_node = next((i for i, n in enumerate(nodes) if n.get("name") == "mixamorig:Spine2"), None)
    result = {"rigidVertices": 0, "boundaryVerticesTransferredToSpine2": 0, "affectedVertices": 0}
    if backpack_node is None or spine_node is None:
        result["status"] = "bones-not-found"
        return result
    for node in nodes:
        if "mesh" not in node or "skin" not in node:
            continue
        skin = document["skins"][node["skin"]]
        skin_joints = skin["joints"]
        if backpack_node not in skin_joints or spine_node not in skin_joints:
            continue
        backpack_joint = skin_joints.index(backpack_node)
        spine_joint = skin_joints.index(spine_node)
        for primitive in document["meshes"][node["mesh"]].get("primitives", []):
            attributes = primitive["attributes"]
            if "JOINTS_0" not in attributes or "WEIGHTS_0" not in attributes:
                continue
            joints_accessor = attributes["JOINTS_0"]
            weights_accessor = attributes["WEIGHTS_0"]
            joints = list(accessor_values(document, binary, joints_accessor))
            weights = list(accessor_values(document, binary, weights_accessor))
            for i, (joint_row, weight_row) in enumerate(zip(joints, weights)):
                backpack_slots = [k for k, joint in enumerate(joint_row) if joint == backpack_joint and weight_row[k] > 1e-8]
                if not backpack_slots:
                    continue
                result["affectedVertices"] += 1
                backpack_weight = sum(weight_row[k] for k in backpack_slots)
                if backpack_weight >= 0.45:
                    joint_row = [backpack_joint, 0, 0, 0]
                    weight_row = [1.0, 0.0, 0.0, 0.0]
                    result["rigidVertices"] += 1
                else:
                    for k in backpack_slots:
                        weight = weight_row[k]
                        weight_row[k] = 0.0
                        if spine_joint in joint_row:
                            weight_row[joint_row.index(spine_joint)] += weight
                        else:
                            joint_row[k] = spine_joint
                            weight_row[k] = weight
                    result["boundaryVerticesTransferredToSpine2"] += 1
                for k, weight in enumerate(weight_row):
                    if weight <= 1e-8:
                        weight_row[k] = 0.0
                        joint_row[k] = 0
                write_accessor_vector(document, binary, joints_accessor, i, joint_row)
                write_accessor_vector(document, binary, weights_accessor, i, weight_row)
    result["status"] = "rigid-volume-with-soft-boundary"
    return result


def main():
    document, binary = read_glb(SOURCE)
    image_by_view = {image["bufferView"]: image for image in document.get("images", []) if "bufferView" in image}
    texture_report = []
    new_binary = bytearray()

    for index, view in enumerate(document.get("bufferViews", [])):
        start = view.get("byteOffset", 0)
        payload = binary[start : start + view["byteLength"]]
        image = image_by_view.get(index)
        if image is not None:
            with Image.open(io.BytesIO(payload)) as source_image:
                source_size = list(source_image.size)
                image = source_image.convert("RGB")
                if max(image.size) > MAX_TEXTURE_SIZE:
                    scale = MAX_TEXTURE_SIZE / max(image.size)
                    size = tuple(max(1, round(v * scale)) for v in image.size)
                    image = image.resize(size, Image.Resampling.LANCZOS)
                encoded = io.BytesIO()
                image.save(encoded, format="JPEG", quality=94, optimize=True, subsampling=0)
                payload = encoded.getvalue()
                texture_report.append({
                    "imageIndex": document["images"].index(image_by_view[index]),
                    "mimeType": image_by_view[index].get("mimeType"),
                    "sourceSize": source_size,
                    "outputSize": list(image.size),
                    "sourceBytes": view["byteLength"],
                    "outputBytes": len(payload),
                })
        while len(new_binary) % 4:
            new_binary.append(0)
        view["byteOffset"] = len(new_binary)
        view["byteLength"] = len(payload)
        new_binary.extend(payload)

    while len(new_binary) % 4:
        new_binary.append(0)
    document["buffers"][0]["byteLength"] = len(new_binary)
    backpack_report = stabilize_backpack_weights(document, new_binary)
    document.setdefault("asset", {}).setdefault("extras", {})["antarcticaRuntime"] = {
        "meshSource": "character_optimized.glb",
        "textureMaxSize": MAX_TEXTURE_SIZE,
        "rigJoints": len(document.get("skins", [{}])[0].get("joints", [])) if document.get("skins") else 0,
        "backpackStabilization": backpack_report["status"],
    }

    weight_min = math.inf
    weight_max = -math.inf
    nonfinite_weights = 0
    zero_weight_vertices = 0
    triangles = 0
    vertices = 0
    max_influences = 0
    attribute_issues = {"nonfiniteNormals": 0, "zeroNormals": 0, "nonfiniteTangents": 0, "zeroTangents": 0}
    normal_length_range = [math.inf, -math.inf]
    tangent_length_range = [math.inf, -math.inf]
    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            attributes = primitive["attributes"]
            count = document["accessors"][attributes["POSITION"]]["count"]
            vertices += count
            triangles += document["accessors"][primitive["indices"]]["count"] // 3 if "indices" in primitive else count // 3
            for semantic in ("NORMAL", "TANGENT"):
                if semantic not in attributes:
                    continue
                for vector in accessor_values(document, bytes(new_binary), attributes[semantic]):
                    xyz = vector[:3]
                    finite = all(math.isfinite(v) for v in vector)
                    length = math.sqrt(sum(v * v for v in xyz)) if finite else 0
                    if semantic == "NORMAL":
                        if not finite:
                            attribute_issues["nonfiniteNormals"] += 1
                        if length < 1e-8:
                            attribute_issues["zeroNormals"] += 1
                        normal_length_range[0] = min(normal_length_range[0], length)
                        normal_length_range[1] = max(normal_length_range[1], length)
                    else:
                        if not finite:
                            attribute_issues["nonfiniteTangents"] += 1
                        if length < 1e-8:
                            attribute_issues["zeroTangents"] += 1
                        tangent_length_range[0] = min(tangent_length_range[0], length)
                        tangent_length_range[1] = max(tangent_length_range[1], length)
            if "WEIGHTS_0" not in attributes:
                continue
            for weights in accessor_values(document, bytes(new_binary), attributes["WEIGHTS_0"]):
                if not all(math.isfinite(v) and v >= 0 for v in weights):
                    nonfinite_weights += 1
                total = sum(weights)
                weight_min = min(weight_min, total)
                weight_max = max(weight_max, total)
                if total <= 0:
                    zero_weight_vertices += 1
                max_influences = max(max_influences, sum(v > 1e-8 for v in weights))

    if zero_weight_vertices or nonfinite_weights:
        raise ValueError("Pesos inválidos no personagem final")
    if not (0.95 <= weight_min <= weight_max <= 1.05):
        raise ValueError(f"Soma de pesos fora do tolerado: {weight_min}..{weight_max}")
    if max_influences > 4:
        raise ValueError(f"Mais de quatro influências: {max_influences}")
    if any(attribute_issues.values()):
        raise ValueError(f"Normais/tangentes inválidas: {attribute_issues}")

    json_bytes = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((-len(json_bytes)) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(new_binary)
    output = bytearray(struct.pack("<4sII", b"glTF", 2, total))
    output.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    output.extend(json_bytes)
    output.extend(struct.pack("<II", len(new_binary), 0x004E4942))
    output.extend(new_binary)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(output)
    REPORT.parent.mkdir(parents=True, exist_ok=True)

    report = {
        "status": "passed",
        "source": str(SOURCE),
        "sourceBytes": SOURCE.stat().st_size,
        "sourceSha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "output": str(OUTPUT),
        "outputBytes": len(output),
        "sha256": hashlib.sha256(output).hexdigest(),
        "vertices": vertices,
        "triangles": triangles,
        "skins": len(document.get("skins", [])),
        "joints": [len(skin.get("joints", [])) for skin in document.get("skins", [])],
        "maxInfluences": max_influences,
        "weightSumMin": weight_min,
        "weightSumMax": weight_max,
        "zeroWeightVertices": zero_weight_vertices,
        "nonfiniteWeights": nonfinite_weights,
        "attributeIssues": attribute_issues,
        "normalLengthRange": normal_length_range,
        "tangentXyzLengthRange": tangent_length_range,
        "backpackStabilization": backpack_report,
        "textures": texture_report,
        "textureMaxSize": MAX_TEXTURE_SIZE,
    }
    REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Falha ao finalizar personagem: {error}", file=sys.stderr)
        raise
