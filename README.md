# 🟦 Thirdworld.js (`TW`)

[![License: MIT](https://shields.io)](LICENSE)
[![Zero Dependencies](https://shields.io)]()
[![WebGL](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)

**Pure, zero-dependency, single-file native WebGL & Web Audio 3D game engine.**  
Part of the *Dimensional World Engines* series alongside [Secondworld.js (2D)](https://github.com/korokorokun2006-web/secondworld.js) and [Fourworld.js (4D)](https://github.com/korokorokun2006-web/fourworld.js).

## ✨ Key Features (22 Chapters, All-in-One)
- **Zero External Dependencies & Single-File**: Built 100% from scratch on WebGL 1.0/2.0 and Web Audio API.
- **Zero-GC Architecture**: Pre-allocated `Float32Array` buffers, object pools, and scratch math instances prevent GC stutter.
- **PBR-Lite Renderer & Shadows**: Directional + multi-point lights, 3x3 PCF soft shadow mapping, cotangent-space normal mapping (`Texture3D`), frustum culling, and back-to-front alpha sorting.
- **GPU Instancing, Skinning & Model Loaders**: Single-draw-call `InstancedMesh3D` (with shadows), 32-bone GPU skinning (`Skeleton3D`, `AnimationMixer3D`), and built-in zero-dependency `.obj` and `.gltf`/`.glb` binary loaders (`AssetLoader3D`).
- **3D Terrain, Physics & Destruction**: `Octree3D` spatial partitioning, 15-axis SAT OBB/AABB/Sphere/Capsule `Physics3D`, `CharacterController3D` (collide & slide, step offset, moving platforms), `Terrain3D` heightmap splatting, `Vehicle3D` 4-wheel raycast suspension, and `Fracture3D` 3D Voronoi convex polyhedron shattering.
- **FBO Portals, IK & AI**: Seamless `Portal3D` (with Lengyel oblique near-plane clipping), FABRIK + pole-vector `IKSolver3D`, A* `NavGrid3D`, `BehaviorTree3D`, and 3D `VisionSensor3D`.
- **Post-Processing, Audio & Japanese 3D UI**: HDR Bloom, FXAA, vignette, 3D Doppler & reverb zones, binary replay & 24B net-sync, and dynamic Japanese `BitmapFont3D` + `BillboardText3D` + `UI3D`.

## 🚀 Quick Start
```javascript
import TW from './thirdworld.js';

const game = new TW.Game(document.getElementById('canvas'));
game.renderer.enablePostProcessing({ bloom: { enabled: true } });

const scene = new TW.Scene3D();
scene.add(new TW.SkyDome3D());
scene.add(new TW.DirectionalLight(0xffffff, 1.3));

const box = new TW.Entity3D(TW.createBox(1, 1, 1), new TW.Material3D({ baseColor: 0x38bdf8 }));
scene.add(box);

game.setScene(scene).start();
```

## 📜 License
[MIT License](./LICENSE)
