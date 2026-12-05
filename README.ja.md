# 🟦 Thirdworld.js (`TW`)

[![License: MIT](https://shields.io)](LICENSE)
[![Zero Dependencies](https://shields.io)]()
[![WebGL](https://shields.io)](https://korokorokun2006-web.github.io/thirdworld.js/)

**外部ライブラリ完全ゼロ・単一ファイル完結の純粋 3D ネイティブ WebGL & Web Audio ゲームエンジン**  
*Dimensional World Engines（次元三部作）* シリーズの 3D エンジンです（姉妹エンジン：[Secondworld.js (2D)](https://github.com/korokorokun2006-web/secondworld.js) / [Fourworld.js (4D)](https://github.com/korokorokun2006-web/fourworld.js)）。

[🇺🇸 English README](./README.md)

## ✨ 主な機能（全22章・オールインワン構成）
- **完全ゼロ依存・単一ファイル完結**: 外部ライブラリは一切不要。ブラウザ標準の WebGL 1.0/2.0 と Web Audio API のみで動作します。
- **Zero-GC（ガベージコレクション回避）設計**: 事前確保した `Float32Array` バッファ、オブジェクトプール、スクラッチ変数により、GC によるカクつきを防ぎます。
- **PBR-Lite レンダラー＆シャドウマッピング**: 平行光源＋複数点光源、3x3 PCF ソフトシャドウ、タンジェント空間法線マッピング（`Texture3D`）、視錐台カリング、半透明バックトゥフロントソート。
- **GPUインスタンシング・GPUスキニング＆3Dモデルローダー**: 1ドローコール大量描画 `InstancedMesh3D`（影投影対応）、最大32ボーンの GPU スキニング（`Skeleton3D`, `AnimationMixer3D`）、外部依存ゼロの `.obj` および `.gltf` / `.glb` バイナリローダー（`AssetLoader3D`）。
- **3D地形・物理演算＆剛体破砕**: `Octree3D` 空間分割、15軸 SAT OBB/AABB/球/カプセル `Physics3D`、段差乗り越え・動く床追従対応 `CharacterController3D`、傾斜・標高テクスチャスプラッティング地形 `Terrain3D`、4輪レイキャスト車両物理 `Vehicle3D`、3D ボロノイ凸多面体破砕 `Fracture3D`。
- **FBO空間ポータル・IK・ステルスAI**: 斜めクリッピング面対応 `Portal3D`、FABRIK＋ポールベクトル `IKSolver3D`、A* 経路探索 `NavGrid3D`、`BehaviorTree3D`、視線遮蔽対応 3D ステルス視界センサー `VisionSensor3D`。
- **ポストプロセス・空間音響＆日本語3D HUD**: HDR Bloom、FXAA、ビネット、3D ドップラー効果＆残響ゾーン、バイナリリプレイ＆24バイトネット同期、日本語動的グリフアトラス対応 `BitmapFont3D` + 3D空間ビルボード `BillboardText3D` + `UI3D`。

## 🚀 クイックスタート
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

## 📜 ライセンス
[MIT License](./LICENSE)
