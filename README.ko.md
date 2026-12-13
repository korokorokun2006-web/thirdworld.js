# Thirdworld.js (`v1.0.0`)

[English](./README.md) | [日本語](./README.ja.md) | **한국어**

[![Zero Dependencies/WebGL Native/Zero-GC](./banner-3d.jpg)](https://korokorokun2006-web.github.io/thirdworld.js/)
[![License(English): MIT](./LICENSE)](LICENSE)
[![License(日本語): MIT](./LICENSE.ja)](LICENSE.ja)
[![License(한국어): MIT](./LICENSE.ko)](LICENSE.ko)

**외부 라이브러리 의존성 제로 · 순수 3D 네이티브 WebGL 게임 엔진.**
Three.js나 Babylon.js, 외부 물리 엔진을 전혀 사용하지 않고 바닥부터 구축했습니다. PBR-Lite 메탈릭/러프니스 셰이딩, PCF 섀도우 매핑, GPU 인스턴싱, GPU 스켈레탈 스키닝 + glTF 2.0 / GLB / OBJ 로더, 15축 SAT OBB 물리 엔진, 레이캐스트 비히클, 보로노이 3D 파쇄, 경사 클리핑(Oblique-clipped) 심리스 포털, 동적 다국어/한글 3D UI까지 통합되어 있습니다.

> **Dimensional Trilogy (차원 3부작)**:
> - **Secondworld.js (`SW`)** — 순수 2D WebGL 게임 엔진 ([![Secondworld.js](https://shields.io)](https://github.com/korokorokun2006-web/secondworld.js))
> - **Thirdworld.js (`TW`)** — 순수 3D WebGL 게임 엔진 ([![Thirdworld.js](https://shields.io)](https://github.com/korokorokun2006-web/thirdworld.js))
> - **Fourworld.js (`FW`)** — 순수 4D WebGL 게임 엔진 ([![Fourworld.js](https://shields.io)](https://github.com/korokorokun2006-web/fourworld.js))

---

## ✨ 주요 기능

- **네이티브 WebGL PBR-Lite 렌더러 & 그림자**: 메탈릭/러프니스 GGX 라이팅, 코탄젠트 프레임 노멀 매핑, PCF 소프트 섀도우 맵, 프로시저럴 `SkyDome3D`, 거리 안개(Distance Fog), 프러스텀 컬링 및 뒤에서 앞으로(Back-to-front) 투명도 정렬을 지원합니다.
- **GPU 인스턴싱, 모프 타겟 & 스켈레탈 스키닝**: 하드웨어 인스턴싱 `InstancedMesh3D`(인스턴스 그림자 패스 포함), `MorphGeometry3D`, `Skeleton3D`(최대 32개 GPU 본), `AnimationMixer3D`(SLERP 크로스페이드) 및 외부 의존성 없는 `AssetLoader3D`(`.gltf`, `.glb`, `.obj`)를 내장했습니다.
- **3D 강체 물리, 비히클 & 보로노이 파쇄**: 풀링된 `Octree3D` 광역 충돌 판정, 15축 SAT `OBB` / `AABB` / `Sphere` / `Capsule` 충돌 해결사, `CharacterController3D`(충돌 및 슬라이드, 계단 오프셋, 경사 제한, 이동 플랫폼), `ConstraintSolver3D`(스프링, 거리, 힌지 조인트), `Vehicle3D`(레이캐스트 서스펜션), `Fracture3D`(3D 볼록 보로노이 파쇄)를 제공합니다.
- **연속 지형, 포털 & 포스트 프로세싱**: `Terrain3D`(fBm 하이트맵, 높이/경사 텍스처 스플래팅, 청크 LOD), `Portal3D` & `PortalSystem3D`(Lengyel 경사 근평면 클리핑을 적용한 FBO 가상 카메라 및 심리스 텔레포트), `PostProcessor3D`(블룸, FXAA, 비네트, 컬러 그레이딩)를 포함합니다.
- **3D IK, 길찾기, 스텔스 AI & 공간 오디오**: 폴 벡터(Pole Vector)를 지원하는 3D FABRIK `IKSolver3D`, `NavGrid3D`(A* + 스트링 풀링 스무딩), `BehaviorTree3D`, `VisionSensor3D`(레이캐스트 차폐 지원 3D 시야각), `DungeonGenerator3D`, `Audio3D`(3D 도플러 + 스테레오 리버브 존), `ReplayRecorder3D` 및 24바이트 양자화 `NetSync3D`를 지원합니다.
- **동적 다국어 비트맵 폰트 & 3D HUD**: `BitmapFont3D`(온디맨드 한글/CJK 글리프 아틀라스), 월드 공간 `BillboardText3D`, 단일 드로우 콜 스크린 공간 `UI3D`(지연 데미지 HP 바, 버튼, 타자기 대화 상자)를 제공합니다.

---

## 🚀 빠른 시작 (Quick Start)

### 설치

```bash
npm install thirdworld.js
```

또는 ES Modules / `<script>` 태그에서 직접 불러와 사용할 수 있습니다:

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

  // PCF 그림자가 적용된 방향광(Directional Light) 추가
  const sun = new TW.DirectionalLight(0xffffff, 1.4, new TW.Vector3(-0.5, -1.0, -0.4));
  scene.add(sun);

  // 물리 엔진이 적용된 PBR-Lite 메탈릭 다면체 생성
  const mat = new TW.Material3D({ baseColor: 0x38bdf8, metallic: 0.7, roughness: 0.25 });
  const mesh = new TW.Entity3D(TW.createPolyhedron('icosahedron', 1.2, 1), mat, {
    collider: { type: 'sphere', radius: 1.2 }
  });
  mesh.position.set(0, 3, 0);
  scene.add(mesh);

  // 지면 평면 콜라이더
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

## 🎮 기본 카메라 조작 (`Camera3D.attachControls`)

| 모드 | 입력 | 동작 |
| :--- | :--- | :--- |
| **`orbit`** | **좌클릭 드래그 / 마우스 휠** | 타겟 중심 회전 / 줌 인 및 줌 아웃 |
| **`fps` / `fly`** | **`W` `A` `S` `D` / 방향키** | 수평 이동 (`Shift` 키로 달리기) |
| **`fly`** | **`Space` (`E`) / `Q` (`Ctrl`)** | 수직 상승 / 하강 |
| **`fps` / `fly`** | **마우스 드래그 / 포인터 락** | 시점 회전 (Yaw / Pitch) |

---

## 🌌 Dimensional Trilogy (차원 3부작) 비교

| 기능 및 사양 | Secondworld.js (`SW`) | Thirdworld.js (`TW`) | Fourworld.js (`FW`) |
| :--- | :--- | :--- | :--- |
| **대상 차원** | 2D (`X, Y`) | **3D (`X, Y, Z`)** | 4D (`X, Y, Z, W`) |
| **회전군** | `SO(2)` (각도) | **`SO(3)` (사원수 / 오일러)** | `SO(4)` (이중 사원수 `Rotor4D`, 6평면) |
| **공간 분할** | `Quadtree2D` (2² = 4) | **`Octree3D` (2³ = 8)** | `Hexadecatree4D` (2⁴ = 16) |
| **렌더링 코어** | 배치 스프라이트/폴리곤 | **PBR-Lite + PCF 섀도우 + GPU 인스턴싱** | Zero-GC 4D 초평면 슬라이서 & 4D 투시 투영 |
| **외부 의존성** | 0 | **0** | 0 |

---

## 📄 라이선스

MIT License © 2026 Thirdworld.js Contributors
