"""Turn the original CAD exports into print-ready STLs and small web models.

Every part is put in one shared frame:
  mount frame  +X along the handlebar, +Y up, +Z forward, arm underside at Y=0
  print frame  flat top face down on the bed (Z=0), stem cavity facing up

usage: python tools/build_models.py <folder with the original exports>
needs: pip install numpy trimesh scipy networkx lxml shapely
"""
import json, struct, sys
from pathlib import Path
import numpy as np, trimesh

SRC = Path(sys.argv[1]); ROOT = Path(__file__).resolve().parent.parent
STL, WEB = ROOT / "models", ROOT / "site/public/models"
STL.mkdir(exist_ok=True); WEB.mkdir(parents=True, exist_ok=True)
PLA = 1.24  # g/cm3
unit = lambda v: v / np.linalg.norm(v)


def load(name):
    m = trimesh.load(SRC / name)
    if isinstance(m, trimesh.Scene):
        m = trimesh.util.concatenate(m.dump())
    return m


def big_normal(m, near):
    """Area-weighted normal of the flat faces that point roughly along `near`."""
    n, a = m.face_normals, m.area_faces
    k = n @ unit(np.array(near, float)) > .985
    q, i = np.unique(np.round(n[k], 3), axis=0, return_inverse=True)
    best = np.argmax(np.bincount(i.ravel(), a[k]))
    s = i.ravel() == best
    return unit((n[k][s] * a[k][s][:, None]).sum(0))


def platform(name, side, up, fwd):
    """Body in mount frame. Internal voids are dropped: the slicer's infill does that job."""
    m = load(name)
    m = max(m.split(only_watertight=False), key=lambda b: b.volume)
    y = big_normal(m, up); x = big_normal(m, side); x = unit(x - y * (x @ y)); z = np.cross(x, y)
    if z @ np.array(fwd, float) < 0: x, z = -x, -z
    m.vertices = m.vertices @ np.array([x, y, z]).T
    lo, hi = m.bounds
    m.vertices[:, 0] -= (lo[0] + hi[0]) / 2
    # stem arm is the rearmost part: its underside is Y=0
    rear = m.vertices[m.vertices[:, 2] < m.bounds[0][2] + 20]
    m.vertices[:, 1] -= rear[:, 1].min()
    # handlebar arm axis is Z=0. Arms are the widest feature behind the front bar/cradle.
    s = m.section([0, 1, 0], [0, 12, 0]).vertices
    wide = s[(np.abs(s[:, 0]) > 55)]
    z_ = np.sort(wide[:, 2]); gap = np.argmax(np.diff(z_)); arm = z_[: gap + 1]
    m.vertices[:, 2] -= (arm.min() + arm.max()) / 2
    return m


def stand(name):
    """Spacer ring in mount frame: hole axis along X, pad down, hole floor at Y=0."""
    m = load(name)
    ax = big_normal(m, [0, 1, 0]); pad = unit(np.array([0, 0, 1.0]) - ax * ax[2])
    x, y = ax, -pad
    m.vertices = m.vertices @ np.array([x, y, np.cross(x, y)]).T
    m.vertices -= [m.bounds[:, 0].mean(), 0, m.bounds[:, 2].mean()]
    v = m.vertices[np.abs(m.vertices[:, 2]) < 9]
    ys = np.sort(v[:, 1]); mid = (m.bounds[0][1] + m.bounds[1][1]) / 2
    sec = m.section([0, 0, 1], [0, 0, 0]).vertices[:, 1]
    sec = np.unique(np.round(sec, 2))          # pad bottom, hole floor, hole roof, ring top
    m.vertices[:, 1] -= sec[np.argmax(np.diff(sec))]
    return m


def to_print(m):
    p = m.copy(); v = p.vertices.copy()
    p.vertices = np.c_[v[:, 0], v[:, 2], -v[:, 1]]          # rotation, top face down
    p.vertices -= [*p.bounds.mean(0)[:2], p.bounds[0][2]]
    return p


def flat_ring(m):
    p = m.copy(); v = p.vertices.copy()
    p.vertices = np.c_[v[:, 2], v[:, 1], -v[:, 0]]
    p.vertices -= [*p.bounds.mean(0)[:2], p.bounds[0][2]]
    return p


def min_square(p):
    h = p.convex_hull.vertices[:, :2]; best = (1e9, 0)
    for d in range(0, 90):
        a = np.radians(d); r = h @ np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
        best = min(best, (float(np.ptp(r, axis=0).max()), d))
    return best


def glb(m, path):
    v = np.round(m.vertices * 100).astype("<i2"); f = m.faces.astype("<u2")
    assert len(v) < 65536
    vb = np.c_[v, np.zeros(len(v), "<i2")].astype("<i2").tobytes(); fb = f.tobytes(); fb += b"\0" * (-len(fb) % 4)
    j = {"asset": {"version": "2.0"}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
         "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "scale": [.01] * 3}],
         "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
         "accessors": [{"bufferView": 0, "componentType": 5122, "count": len(v), "type": "VEC3", "min": v.min(0).tolist(), "max": v.max(0).tolist()},
                       {"bufferView": 1, "componentType": 5123, "count": f.size, "type": "SCALAR"}],
         "bufferViews": [{"buffer": 0, "byteLength": len(vb), "byteStride": 8, "target": 34962},
                         {"buffer": 0, "byteOffset": len(vb), "byteLength": len(fb), "target": 34963}],
         "buffers": [{"byteLength": len(vb) + len(fb)}]}
    js = json.dumps(j, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(vb) + len(fb), 0x004E4942) + vb + fb
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)


def toolpath(p, layers=36, pts=44):
    """Outer contour of evenly spaced layers, so the site can move a nozzle along the real part."""
    out = []
    for z in np.linspace(.4, p.bounds[1][2] - .4, layers):
        s = p.section([0, 0, 1], [0, 0, z]); loops = sorted(s.discrete, key=len)[-4:]
        path = np.concatenate([l[:, :2] for l in loops]); d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        t = np.linspace(0, d[-1], pts)
        out.append([round(float(z), 1), *np.round(np.c_[np.interp(t, d, path[:, 0]), np.interp(t, d, path[:, 1])].ravel(), 1).tolist()])
    return out


parts, info = {}, {}
parts["tt-bar"] = platform("TT-Bar.stl", [1, 0, 0], [0, 1, -.1], [0, 0, -1])
parts["lc-tt-bar"] = platform("lc-tt-bar.stl", [1, 0, 0], [0, 1, -.09], [0, 0, 1])
parts["tt-boom"] = platform("TT-Boom.3mf", [1, 0, 0], [0, 0, -1], [0, -1, 0])
parts["lc-tt-boom"] = platform("Tuttibar/tt-boom-v2mf.3mf", [1, 0, 0], [0, 0, -1], [0, 1, 0])
for h in (2, 10, 18): parts[f"slipstand-bar-{h}mm"] = stand(f"TT-SlipStandBar-TPU-{h}mm.stl")
for h in (2, 8, 18): parts[f"slipstand-aero-{h}mm"] = stand(f"TT-SlipStandAero-TPU-{h}mm.stl")

for name, m in parts.items():
    p = flat_ring(m) if "stand" in name else to_print(m)
    assert m.is_watertight and p.is_watertight and p.volume > 0, name
    p.export(STL / f"{name}.stl"); glb(m, WEB / f"{name}.glb")
    sq, ang = min_square(p)
    info[name] = {"size": np.round(p.extents, 1).tolist(), "solid_cm3": round(p.volume / 1000, 1), "min_bed": round(sq, 0), "bed_angle": ang,
                  "bounds": np.round(m.bounds, 1).tolist(), "triangles": len(m.faces)}
strap = load("TT-Strap-280mm.stl"); v = strap.vertices.copy(); strap.vertices = np.c_[v[:, 0], v[:, 2], -v[:, 1]]
strap.vertices -= [*strap.bounds.mean(0)[:2], strap.bounds[0][2]]; strap.export(STL / "strap-280mm.stl")
info["strap-280mm"] = {"size": np.round(strap.extents, 1).tolist(), "solid_cm3": round(strap.volume / 1000, 1)}
(WEB / "toolpath.json").write_text(json.dumps(toolpath(to_print(parts["tt-bar"])), separators=(",", ":")))
(ROOT / "models/parts.json").write_text(json.dumps(info, indent=1))
for k, i in info.items(): print(k, i)
