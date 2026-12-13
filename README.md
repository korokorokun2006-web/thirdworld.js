# Thirdworld.js (`v1.0.0`)

**English** | [日本語](./README.ja.md)

[![Zero Dependencies](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![WebGL Native](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![Zero-GC](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![License: MIT](https://shields.io)](LICENSE)

**A pure, zero-dependency 3D native WebGL game engine.**
Built from scratch without Three.js, Babylon.js, or external physics engines—featuring PBR-lite metallic/roughness shading, PCF shadow mapping, GPU instancing, GPU skeletal skinning + glTF 2.0 / GLB / OBJ loaders, 15-axis SAT OBB physics, raycast vehicles, Voronoi 3D fracture, oblique-clipped seamless portals, and dynamic Japanese 3D UI.

> Part of the **Dimensional Trilogy**:
> - **Secondworld.js (`SW`)** — Pure 2D WebGL Game Engine ([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — Pure 3D WebGL Game Engine ([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js
))
> - **Fourworld.js (`FW`)** — Pure 4D WebGL Game Engine ([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))
---

## ✨ Key Features

- **Native WebGL PBR-Lite Renderer & Shadows**: Metallic/roughness GGX lighting, cotangent-frame normal mapping, PCF soft shadow maps, procedural `SkyDome3D`, distance fog, frustum culling, and back-to-front transparent sorting.
- **GPU Instancing, Morph Targets & Skeletal Skinning**: Hardware-instanced `InstancedMesh3D` (with instanced shadow pass), `MorphGeometry3D`, `Skeleton3D` (up to 32 GPU bones), `AnimationMixer3D` (SLERP cross-fade), and zero-dependency `AssetLoader3D` (`.gltf`, `.glb`, `.obj`).
- **3D Rigid-Body Physics, Vehicles & Voronoi Fracture**: Pooled `Octree3D` broadphase, 15-axis SAT `OBB` / `AABB` / `Sphere` / `Capsule` collision solver, `CharacterController3D` (collide & slide, step offset, slope limits, moving platforms), `ConstraintSolver3D` (Spring, Distance, Hinge joints), `Vehicle3D` (raycast suspension), and `Fracture3D` (3D convex Voronoi shattering).
- **Continuous Terrain, Portals & Post-Processing**: `Terrain3D` (fBm heightmap, height/slope texture splatting, chunk LOD), `Portal3D` & `PortalSystem3D` (FBO virtual camera with Lengyel oblique near-plane clipping + seamless teleportation), and `PostProcessor3D` (Bloom, FXAA, Vignette, Color Grading).
- **3D IK, Pathfinding, Stealth AI & Spatial Audio**: 3D FABRIK `IKSolver3D` with pole vectors, `NavGrid3D` (A* + string-pulling smoothing), `BehaviorTree3D`, `VisionSensor3D` (raycast-occluded 3D vision cones), `DungeonGenerator3D`, `Audio3D` (3D Doppler + stereo reverb zones), `ReplayRecorder3D`, and 24-byte quantized `NetSync3D`.
- **Dynamic Japanese Bitmap Font & 3D HUD**: `BitmapFont3D` (on-demand Japanese/CJK glyph atlas), world-space `BillboardText3D`, and single-draw-call screen-space `UI3D` (delayed-damage HP bars, buttons, typewriter dialog boxes).

---

## 🚀 Quick Start

### Installation

```bash
npm install thirdworld.js
```

Or import directly via ES Modules / `<script>` tag:

```html
<canvas id="game-canvas" style="width: 100vw; height: 100vh; display: block;"></canvas>
<script type="module">
  import TW from './thirdworld.js';

  const canvas = document.getElementById('game-canvas');
  const game = new TW.Game(canvas);
  game.enableDebugHUD(true);

  const scene = new TW.Scene3D();
  scene.skyDome = new TW.SkyDome3D();
  scene.grid = new TW.Grid3D();
  scene.camera.attachControls(game.input, { mode: 'orbit' });

  // Add Directional Light with PCF Shadows
  const sun = new TW.DirectionalLight(0xffffff, 1.4, new TW.Vector3(-0.5, -1.0, -0.4));
  scene.add(sun);

  // Create a PBR-Lite metallic polyhedron with physics
  const mat = new TW.Material3D({ baseColor: 0x38bdf8, metallic: 0.7, roughness: 0.25 });
  const mesh = new TW.Entity3D(TW.createPolyhedron('icosahedron', 1.2, 1), mat, {
    collider: { type: 'sphere', radius: 1.2 }
  });
  mesh.position.set(0, 3, 0);
  scene.add(mesh);

  // Ground plane collider
  const ground = new TW.Entity3D(TW.createBox(20, 1, 20), new TW.Material3D({ baseColor: 0x1e293b }), {
    isStatic: true,
    collider: { type: 'aabb', halfExtents: new TW.Vector3(10, 0.5, 10) }
  });
  ground.position.set(0, -0.5, 0);
  scene.add(ground);

  game.setScene(scene);
  game.start();
</script>
```

---

## 🎮 Default Camera Controls (`Camera3D.attachControls`)

| Mode | Input | Action |
| :--- | :--- | :--- |
| **`orbit`** | **Left Drag / Wheel** | Orbit around target / Zoom in & out |
| **`fps` / `fly`** | **`W` `A` `S` `D` / Arrows** | Move horizontally (`Shift` to sprint) |
| **`fly`** | **`Space` (`E`) / `Q` (`Ctrl`)** | Ascend / Descend vertically |
| **`fps` / `fly`** | **Mouse Drag / Pointer Lock** | Look rotation (Yaw / Pitch) |

---

## 🌌 Dimensional Trilogy Comparison

| Feature | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **Dimension** | 2D (`X, Y`) | **3D (`X, Y, Z`)** | 4D (`X, Y, Z, W`) |
| **Rotation Group** | `SO(2)` (Angle) | **`SO(3)` (Quaternion / Euler)** | `SO(4)` (Double-Quaternion `Rotor4D`, 6 Planes) |
| **Spatial Partition** | `Quadtree2D` (2² = 4) | **`Octree3D` (2³ = 8)** | `Hexadecatree4D` (2⁴ = 16) |
| **Rendering Core** | Batched Sprite/Polygon | **PBR-Lite + PCF Shadows + GPU Instancing** | Zero-GC 4D Hyperplane Slicer & 4D Perspective |
| **Dependencies** | 0 | **0** | 0 |

---

## 📄 License

MIT License © 2026 Thirdworld.js Contributors

