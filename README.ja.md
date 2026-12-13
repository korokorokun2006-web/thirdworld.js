# Thirdworld.js (`v1.0.0`)

[English](./README.md) | **日本語**

[![Zero Dependencies](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![WebGL Native](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![Zero-GC](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![License: MIT](https://shields.io)](LICENSE)

**外部ライブラリ依存ゼロ・ピュア3DネイティブWebGLゲームエンジン。**
Three.jsやBabylon.js、外部物理エンジンを一切使わずゼロから構築。PBR-Lite（メタリック・ラフネス）シェーディング、PCFシャドウマップ、GPUインスタンシング、GPUスキニング＆glTF 2.0 / GLB / OBJローダー、15軸SAT OBB物理、レイキャストビークル、3Dボロノイ破砕、斜め近クリップ面付きシームレスポータル、動的日本語3D UIまでを単一ファイルに統合しています。

> **Dimensional Trilogy（次元三部作）**:
> - **Secondworld.js (`SW`)** — 純粋2D WebGLゲームエンジン([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — 純粋3D WebGLゲームエンジン([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js))
> - **Fourworld.js (`FW`)** — 純粋4D WebGLゲームエンジン([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))

---

## ✨ 主な機能

- **ネイティブWebGL PBR-Lite レンダラー & シャドウ**: GGXスペキュラ、接空間法線マップ、PCFソフトシャドウマップ、プロシージャル `SkyDome3D`、距離フォグ、フラスタムカリング、半透明バックトゥフロントソート。
- **GPUインスタンシング・モーフ・スケルタルアニメーション**: 影描画にも対応した `InstancedMesh3D`、`MorphGeometry3D`、最大32ボーンGPUスキニング `Skeleton3D`、SLERPクロスフェード対応 `AnimationMixer3D`、依存ゼロの `AssetLoader3D`（`.gltf`, `.glb`, `.obj`）。
- **3D剛体物理・ビークル・ボロノイ破砕**: プール化 `Octree3D` 広域判定、15軸SAT `OBB` / `AABB` / `Sphere` / `Capsule` 衝突解決、`CharacterController3D`（壁ずり・段差乗り越え・坂道制限・移動床追従）、`ConstraintSolver3D`（バネ・距離・ヒンジジョイント）、`Vehicle3D`（レイキャストサスペンション）、`Fracture3D`（3D凸多面体ボロノイ破砕）。
- **連続ハイトマップ地形・シームレスポータル・ポストプロセス**: 傾斜＆高度テクスチャスプラッティング・チャンクLOD対応 `Terrain3D`、Lengyel斜め近クリップ面を用いたFBO仮想カメラ空間ポータル＆ミラー `PortalSystem3D`、`PostProcessor3D`（ブルーム・FXAA・ビネット・カラーグレーディング）。
- **3D IK・経路探索・ステルスAI・空間オーディオ**: ポールベクトル対応3D FABRIK `IKSolver3D`、ストリングプリング平滑化付きA* `NavGrid3D`、`BehaviorTree3D`、レイキャスト遮蔽対応ステルス視界コーン `VisionSensor3D`、`DungeonGenerator3D`、3Dドップラー＆残響ゾーン `Audio3D`、`ReplayRecorder3D`、24バイト量子化通信 `NetSync3D`。
- **動的日本語ビットマップフォント & 3D HUD**: 日本語/マルチバイト文字を動的アトラス化する `BitmapFont3D`、ワールド空間 `BillboardText3D`、1ドローコール描画のスクリーン空間 `UI3D`（遅延ダメージゲージ・ボタン・タイプライター会話ウィンドウ）。

---

## 🚀 クイックスタート

### インストール

```bash
npm install thirdworld.js
```

または ES Modules / `<script>` タグから直接読み込んで使用できます：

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

  // PCFシャドウ付きの平行光源を追加
  const sun = new TW.DirectionalLight(0xffffff, 1.4, new TW.Vector3(-0.5, -1.0, -0.4));
  scene.add(sun);

  // PBR-Lite マテリアル付きの3D多面体エンティティを生成
  const mat = new TW.Material3D({ baseColor: 0x38bdf8, metallic: 0.7, roughness: 0.25 });
  const mesh = new TW.Entity3D(TW.createPolyhedron('icosahedron', 1.2, 1), mat, {
    collider: { type: 'sphere', radius: 1.2 }
  });
  mesh.position.set(0, 3, 0);
  scene.add(mesh);

  // 地面コライダーを配置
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

## 🎮 デフォルトカメラ操作 (`Camera3D.attachControls`)

| モード | 操作 | 動作 |
| :--- | :--- | :--- |
| **`orbit`** | **左ドラッグ / ホイール** | ターゲット中心の周回回転 / ズーム |
| **`fps` / `fly`** | **`W` `A` `S` `D` / 矢印キー** | 水平移動 (`Shift` でダッシュ) |
| **`fly`** | **`Space` (`E`) / `Q` (`Ctrl`)** | 上昇 / 下降 |
| **`fps` / `fly`** | **マウスドラッグ / ポインターロック** | 視点回転 (Yaw / Pitch) |

---

## 🌌 Dimensional Trilogy（次元三部作）比較

| 機能・仕様 | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **対象次元** | 2D (`X, Y`) | **3D (`X, Y, Z`)** | 4D (`X, Y, Z, W`) |
| **回転群** | `SO(2)` (角度) | **`SO(3)` (四元数 / オイラー角)** | `SO(4)` (二重四元数 `Rotor4D` / 6平面) |
| **空間分割** | `Quadtree2D` (2² = 4) | **`Octree3D` (2³ = 8)** | `Hexadecatree4D` (2⁴ = 16) |
| **描画コア** | バッチスプライト / ポリゴン | **PBR-Lite + PCFシャドウ + GPUインスタンシング** | Zero-GC 4D超平面スライサー & 4D透視投影 |
| **外部依存** | 0 | **0** | 0 |

---

## 📄 ライセンス

MIT License © 2026 Thirdworld.js Contributors
