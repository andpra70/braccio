import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraPreset,
  InkColor,
  MachineConfig,
  ToolpathData,
} from '../types/brachio';
import { solveInverseKinematics } from '../core/kinematics';
import { sampleToolpath } from '../core/playback';
import {
  createArmStickGeometry,
  createBasePlinth,
  createControllerBoard,
  createPlotterPen,
  createServoHorn,
  createServoRibbonCable,
  createSG90Servo,
} from '../three/brachioModel';
import { createMatTexture, createPcbTexture, createWoodTexture } from '../three/textures';

interface Brachio3DViewerProps {
  toolpath: ToolpathData;
  machine: MachineConfig;
  inkColor: InkColor;
  showTravelLines: boolean;
  showGhostPath: boolean;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  timelineRef: React.MutableRefObject<number>;
  isPlayingRef: React.MutableRefObject<boolean>;
  speedRef: React.MutableRefObject<number>;
  onPlaybackTick: (timeline: number, progress: number, penDown: boolean, x: number, y: number, deg1: number, deg2: number) => void;
  onPlaybackEnd: () => void;
}

const PAPER_TOP_Y = 0.05;
const PEN_LIFT_HEIGHT = 0.62;
const INNER_ARM_Y = 3.85;
const OUTER_ARM_Y = 1.25;

// Reusable math objects outside animation loop (zero GC)
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getCameraGoal(preset: CameraPreset, centerZ: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
  switch (preset) {
    case 'top':
      return {
        pos: new THREE.Vector3(0, 29.5, centerZ + 0.01),
        target: new THREE.Vector3(0, 0, centerZ),
      };
    case 'side':
      return {
        pos: new THREE.Vector3(24, 6.2, centerZ + 1.5),
        target: new THREE.Vector3(0, 1.8, centerZ + 1.2),
      };
    case 'arm':
      return {
        pos: new THREE.Vector3(11.5, 9.2, 6.8),
        target: new THREE.Vector3(1.5, 2.2, -3.5),
      };
    case 'perspective':
    default:
      return {
        pos: new THREE.Vector3(15.5, 16.5, 11.8),
        target: new THREE.Vector3(0, 1.0, centerZ + 0.8),
      };
  }
}

export function Brachio3DViewer({
  toolpath,
  machine,
  inkColor,
  showTravelLines,
  showGhostPath,
  cameraPreset,
  cameraTrigger,
  timelineRef,
  isPlayingRef,
  speedRef,
  onPlaybackTick,
  onPlaybackEnd,
}: Brachio3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Store latest props in refs so the persistent Three.js loop never restarts
  const propsRef = useRef({
    toolpath,
    machine,
    inkColor,
    showTravelLines,
    showGhostPath,
    onPlaybackTick,
    onPlaybackEnd,
  });
  propsRef.current = {
    toolpath,
    machine,
    inkColor,
    showTravelLines,
    showGhostPath,
    onPlaybackTick,
    onPlaybackEnd,
  };

  // Internal handles exposed to reactive effects below
  const sceneHandlesRef = useRef<{
    redrawPaper: () => void;
    rebuildGeometry: () => void;
    rebuildTravelLines: () => void;
    updateInkMaterials: (hex: string) => void;
    setCameraGoal: (preset: CameraPreset) => void;
    wake: () => void;
  } | null>(null);

  // One-time Three.js scene initialization
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL non disponibile in questo browser. Usa la vista Percorso 2D.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    container.appendChild(renderer.domElement);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const bgHex = 0xeceef1;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 42, 95);

    // Studio environment reflection (critical for metallic pen clips, screws, translucent SG90 plastic)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(
      36,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 600),
      0.5,
      140,
    );

    const initPaperCenterZ =
      -((propsRef.current.machine.bounds[1] + propsRef.current.machine.bounds[3]) / 2) / 10;
    const initGoal = getCameraGoal(cameraPreset, initPaperCenterZ);
    camera.position.copy(initGoal.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initGoal.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 8;
    controls.maxDistance = 54;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.update();

    let transitionActive = false;
    controls.addEventListener('start', () => {
      transitionActive = false;
    });

    // Balanced warm/cool 3-point studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdce8f8, 0xc9b8a3, 0.92);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.55);
    keyLight.position.set(16, 26, 14);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -20;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.03;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xcfe0ff, 0.65);
    rimLight.position.set(-18, 12, -22);
    scene.add(rimLight);

    // Subtle desk table plane extending to horizon fog
    const deskPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({
        color: 0xe6e9ee,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    deskPlane.rotation.x = -Math.PI / 2;
    deskPlane.position.y = -0.4;
    deskPlane.receiveShadow = true;
    scene.add(deskPlane);

    // Shared procedural PBR materials
    const woodTexLight = createWoodTexture(maxAnisotropy, false);
    const woodTexDark = createWoodTexture(maxAnisotropy, true);
    const pcbTex = createPcbTexture(maxAnisotropy);

    const woodLightMat = new THREE.MeshStandardMaterial({
      map: woodTexLight,
      roughness: 0.72,
      metalness: 0.02,
    });
    const woodBaseMat = new THREE.MeshStandardMaterial({
      map: woodTexDark,
      roughness: 0.78,
      metalness: 0.02,
    });
    const servoBlueMat = new THREE.MeshPhysicalMaterial({
      color: 0x1664d8,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.88,
    });
    const servoGearMat = new THREE.MeshStandardMaterial({
      color: 0x1c222b,
      roughness: 0.55,
      metalness: 0.3,
    });
    const hornWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      roughness: 0.42,
      metalness: 0.04,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xd0d6de,
      roughness: 0.24,
      metalness: 0.9,
    });
    const pcbMat = new THREE.MeshStandardMaterial({
      map: pcbTex,
      roughness: 0.48,
      metalness: 0.18,
    });

    // Cutting mat (top face flush at y = 0)
    const matW = 30;
    const matD = 24;
    const matOffsetZ = -6.2;
    let matTexture = createMatTexture(maxAnisotropy, propsRef.current.machine, matW, matD, matOffsetZ);
    const matGeo = new THREE.BoxGeometry(matW, 0.36, matD);
    const matSideMat = new THREE.MeshStandardMaterial({
      color: 0x8d97a5,
      roughness: 0.88,
      metalness: 0.02,
    });
    const matTopMat = new THREE.MeshStandardMaterial({
      map: matTexture,
      roughness: 0.86,
      metalness: 0.02,
    });
    const cuttingMat = new THREE.Mesh(matGeo, [
      matSideMat,
      matSideMat,
      matTopMat,
      matSideMat,
      matSideMat,
      matSideMat,
    ]);
    cuttingMat.position.set(0, -0.18, matOffsetZ);
    cuttingMat.receiveShadow = true;
    scene.add(cuttingMat);

    // Real-time drawing paper canvas (1024 px wide, proportional height)
    const paperCanvas = document.createElement('canvas');
    paperCanvas.width = 1024;
    paperCanvas.height = 738;
    const paperCtx = paperCanvas.getContext('2d')!;
    const paperTex = new THREE.CanvasTexture(paperCanvas);
    paperTex.colorSpace = THREE.SRGBColorSpace;
    paperTex.anisotropy = maxAnisotropy;

    const paperMat = new THREE.MeshStandardMaterial({
      map: paperTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const paperEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xe6e4df,
      roughness: 0.95,
    });

    const paperGroup = new THREE.Group();
    scene.add(paperGroup);
    let paperMesh: THREE.Mesh | null = null;
    const tapeGroup = new THREE.Group();
    scene.add(tapeGroup);

    const tapeMat = new THREE.MeshStandardMaterial({
      color: 0xeee5c8,
      roughness: 0.82,
      metalness: 0.0,
      transparent: true,
      opacity: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // Optional pen-up travel lines in 3D space
    const travelLinesGroup = new THREE.Group();
    scene.add(travelLinesGroup);

    // === BrachioGraph Mechanical Hierarchy ===
    const basePlinth = createBasePlinth(woodBaseMat);
    basePlinth.position.set(-2.2, 0, 1.35);
    scene.add(basePlinth);

    // Mini Raspberry Pi Zero controller board mounted to the left of the shoulder servo
    const pcb = createControllerBoard(pcbMat, metalMat);
    pcb.position.set(-4.35, 1.31, 1.35);
    scene.add(pcb);

    // Shoulder SG90 servo centered exactly at world origin (0, 0)
    const shoulderServo = createSG90Servo({
      servoBlue: servoBlueMat,
      servoGear: servoGearMat,
      metal: metalMat,
      hornWhite: hornWhiteMat,
    });
    shoulderServo.position.set(0, 1.31, 0);
    scene.add(shoulderServo);

    // Servo ribbon cable from shoulder servo to PCB
    const shoulderCable = createServoRibbonCable(
      new THREE.Vector3(-1.78, 1.8, 0),
      new THREE.Vector3(-2.3, 1.75, 0.25),
      new THREE.Vector3(-2.5, 1.55, 0.75),
      new THREE.Vector3(-2.95, 1.62, 0.65),
    );
    scene.add(shoulderCable);

    // Rotating Shoulder Joint (theta1 around +Y)
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(0, INNER_ARM_Y, 0);
    scene.add(shoulderPivot);

    const shoulderHorn = createServoHorn(hornWhiteMat, metalMat, 2.1);
    shoulderHorn.position.set(0, -0.02, 0);
    shoulderPivot.add(shoulderHorn);

    // Inner arm birch stick container (rebuilt cleanly when L1 changes)
    const innerArmHolder = new THREE.Group();
    shoulderPivot.add(innerArmHolder);

    // Elbow mount group positioned at (L1, 0, 0) inside shoulderPivot
    const elbowMount = new THREE.Group();
    shoulderPivot.add(elbowMount);

    // Elbow SG90 servo hangs upside down beneath inner arm tip (authentic BrachioGraph design!)
    const elbowServo = createSG90Servo({
      servoBlue: servoBlueMat,
      servoGear: servoGearMat,
      metal: metalMat,
      hornWhite: hornWhiteMat,
    });
    elbowServo.rotation.x = Math.PI; // flip upside-down so output shaft points DOWN
    elbowServo.position.set(0, -0.06, 0);
    elbowMount.add(elbowServo);

    // Small wooden reinforcing pad on top of inner arm over elbow servo
    const elbowPad = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.22, 1.55),
      woodBaseMat,
    );
    elbowPad.position.set(-0.55, 0.48, 0);
    elbowPad.castShadow = true;
    elbowMount.add(elbowPad);

    // Rotating Elbow Joint (theta2 around +Y)
    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, OUTER_ARM_Y - INNER_ARM_Y, 0);
    elbowMount.add(elbowPivot);

    const elbowHorn = createServoHorn(hornWhiteMat, metalMat, 1.9);
    elbowHorn.position.set(0, 0.34, 0);
    elbowPivot.add(elbowHorn);

    // Outer arm birch stick container
    const outerArmHolder = new THREE.Group();
    elbowPivot.add(outerArmHolder);

    // End effector (pen clamp + pen-lift servo + fineliner pen) positioned at (L2, 0, 0) inside elbowPivot
    const tipMount = new THREE.Group();
    elbowPivot.add(tipMount);

    // Wooden clothespin/clamp collar holding the pen vertically at (0, 0)
    const clampBlock = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.72, 1.55),
      woodBaseMat,
    );
    clampBlock.position.set(-0.28, 0.28, 0);
    clampBlock.castShadow = true;
    clampBlock.receiveShadow = true;
    tipMount.add(clampBlock);

    const clampRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.49, 0.08, 10, 22),
      hornWhiteMat,
    );
    clampRing.rotation.x = Math.PI / 2;
    clampRing.position.set(0, 0.45, 0);
    tipMount.add(clampRing);

    // 3rd SG90 Micro-Servo mounted horizontally on outer arm for pen lift
    // Under XYZ Euler (0, PI/2, PI/2), local (x, y, z) -> world (z, x, y), so shaft points along +Z.
    const liftScale = 0.72;
    const liftServo = createSG90Servo({
      servoBlue: servoBlueMat,
      servoGear: servoGearMat,
      metal: metalMat,
      hornWhite: hornWhiteMat,
    });
    liftServo.rotation.z = Math.PI / 2;
    liftServo.rotation.y = Math.PI / 2;
    liftServo.scale.setScalar(liftScale);
    liftServo.position.set(-2.1, 1.56, -0.78);
    tipMount.add(liftServo);

    // Animated lifting horn arm seated exactly on the servo spline shaft
    const liftHornPivot = new THREE.Group();
    liftHornPivot.position.set(-2.1, 1.56, -0.78 + 2.74 * liftScale);
    tipMount.add(liftHornPivot);
    const liftHornArm = createServoHorn(hornWhiteMat, metalMat, 2.05);
    liftHornArm.rotation.x = Math.PI / 2;
    liftHornPivot.add(liftHornArm);

    // Fineliner pen centered exactly at (0, 0) inside tipMount
    const penAssembly = createPlotterPen(propsRef.current.inkColor);
    tipMount.add(penAssembly.group);

    // Ribbon cable looping gracefully along inner arm toward elbow servo
    let armCableGroup: THREE.Group | null = null;

    // Build / rebuild arm sticks, paper mesh, and mat texture when MachineConfig changes
    const rebuildGeometry = () => {
      const m = propsRef.current.machine;
      const L1 = m.innerArm / 10;
      const L2 = m.outerArm / 10;

      // Inner arm stick
      while (innerArmHolder.children.length > 0) {
        const child = innerArmHolder.children[0] as THREE.Mesh;
        child.geometry?.dispose();
        innerArmHolder.remove(child);
      }
      const innerStick = new THREE.Mesh(
        createArmStickGeometry(L1, 1.42, 0.34),
        woodLightMat,
      );
      innerStick.castShadow = true;
      innerStick.receiveShadow = true;
      innerArmHolder.add(innerStick);

      elbowMount.position.set(L1, 0, 0);

      // Dynamic ribbon cable along inner arm
      if (armCableGroup) {
        shoulderPivot.remove(armCableGroup);
        armCableGroup.traverse((obj) => {
          if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        });
      }
      armCableGroup = createServoRibbonCable(
        new THREE.Vector3(0.4, 0.38, 0.55),
        new THREE.Vector3(L1 * 0.35, 0.9, 0.95),
        new THREE.Vector3(L1 * 0.72, 0.65, 0.75),
        new THREE.Vector3(L1 - 0.6, -0.35, 0.65),
      );
      shoulderPivot.add(armCableGroup);

      // Outer arm stick
      while (outerArmHolder.children.length > 0) {
        const child = outerArmHolder.children[0] as THREE.Mesh;
        child.geometry?.dispose();
        outerArmHolder.remove(child);
      }
      const outerStick = new THREE.Mesh(
        createArmStickGeometry(L2, 1.32, 0.32),
        woodLightMat,
      );
      outerStick.castShadow = true;
      outerStick.receiveShadow = true;
      outerArmHolder.add(outerStick);

      tipMount.position.set(L2, 0, 0);

      // Update paper mesh size and position
      const [xmin, ymin, xmax, ymax] = m.bounds;
      const pW = (xmax - xmin) / 10;
      const pH = (ymax - ymin) / 10;
      const pCenterX = ((xmin + xmax) / 2) / 10;
      const pCenterZ = -((ymin + ymax) / 2) / 10;

      // Keep crisp texture aspect ratio
      paperCanvas.width = 1024;
      paperCanvas.height = Math.max(256, Math.round(1024 * (pH / pW)));

      if (paperMesh) {
        paperMesh.geometry.dispose();
        paperGroup.remove(paperMesh);
      }
      paperMesh = new THREE.Mesh(
        new THREE.BoxGeometry(pW, 0.04, pH),
        [paperEdgeMat, paperEdgeMat, paperMat, paperEdgeMat, paperEdgeMat, paperEdgeMat],
      );
      paperMesh.position.set(pCenterX, PAPER_TOP_Y - 0.02, pCenterZ);
      paperMesh.receiveShadow = true;
      paperMesh.castShadow = true;
      paperGroup.add(paperMesh);

      // Corner masking tape strips
      while (tapeGroup.children.length > 0) {
        const c = tapeGroup.children[0] as THREE.Mesh;
        c.geometry?.dispose();
        tapeGroup.remove(c);
      }
      const corners = [
        [pCenterX - pW / 2, pCenterZ - pH / 2, Math.PI / 4],
        [pCenterX + pW / 2, pCenterZ - pH / 2, -Math.PI / 4],
        [pCenterX - pW / 2, pCenterZ + pH / 2, -Math.PI / 4],
        [pCenterX + pW / 2, pCenterZ + pH / 2, Math.PI / 4],
      ];
      corners.forEach(([cx, cz, rot]) => {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.56), tapeMat);
        strip.rotation.x = -Math.PI / 2;
        strip.rotation.z = rot;
        strip.position.set(cx, PAPER_TOP_Y + 0.015, cz);
        tapeGroup.add(strip);
      });

      // Refresh cutting mat reachable arc texture
      const oldMatTex = matTexture;
      matTexture = createMatTexture(maxAnisotropy, m, matW, matD, matOffsetZ);
      matTopMat.map = matTexture;
      matTopMat.needsUpdate = true;
      oldMatTex.dispose();

      rebuildTravelLines();
      redrawPaper(true);
    };

    // Rebuild 3D dashed amber pen-up travel lines
    const rebuildTravelLines = () => {
      while (travelLinesGroup.children.length > 0) {
        const obj = travelLinesGroup.children[0] as THREE.Line;
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
        travelLinesGroup.remove(obj);
      }

      if (!propsRef.current.showTravelLines) return;

      const segs = propsRef.current.toolpath.segments;
      const pts: number[] = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (!s.penDown) {
          pts.push(s.from.x / 10, PAPER_TOP_Y + 0.25, -s.from.y / 10);
          pts.push(s.to.x / 10, PAPER_TOP_Y + 0.25, -s.to.y / 10);
        }
      }
      if (pts.length === 0) return;

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xc86d14,
        transparent: true,
        opacity: 0.48,
      });
      const lines = new THREE.LineSegments(geo, mat);
      travelLinesGroup.add(lines);
    };

    // Incremental paper canvas drawing tracker
    let lastDrawnTimeline = -1;
    let lastInkHex = '';
    let lastGhostState = false;
    let lastToolpathRef: ToolpathData | null = null;

    const redrawPaper = (forceFull = false) => {
      const { toolpath: tp, machine: m, inkColor: hex, showGhostPath: ghost } = propsRef.current;
      const t = timelineRef.current;
      const needsReset =
        forceFull ||
        lastToolpathRef !== tp ||
        lastInkHex !== hex ||
        lastGhostState !== ghost ||
        t < lastDrawnTimeline;

      const [xmin, ymin, xmax, ymax] = m.bounds;
      const cw = paperCanvas.width;
      const ch = paperCanvas.height;
      const toX = (px: number) => ((px - xmin) / (xmax - xmin)) * cw;
      const toY = (py: number) => ((ymax - py) / (ymax - ymin)) * ch;

      if (needsReset) {
        paperCtx.fillStyle = '#fcfcfa';
        paperCtx.fillRect(0, 0, cw, ch);

        // Subtle paper grain
        paperCtx.fillStyle = 'rgba(24, 27, 32, 0.015)';
        for (let i = 0; i < 650; i++) {
          const rx = (i * 157) % cw;
          const ry = (i * 211) % ch;
          paperCtx.fillRect(rx, ry, 2, 1);
        }

        // Subtle printable margin border
        const mx = (m.margin / (xmax - xmin)) * cw;
        const my = (m.margin / (ymax - ymin)) * ch;
        paperCtx.strokeStyle = 'rgba(29, 94, 232, 0.14)';
        paperCtx.lineWidth = 1.2;
        paperCtx.setLineDash([6, 6]);
        paperCtx.strokeRect(mx, my, cw - mx * 2, ch - my * 2);
        paperCtx.setLineDash([]);

        // Optional light graphite preview of planned strokes
        if (ghost && tp.strokes.length > 0) {
          paperCtx.strokeStyle = 'rgba(90, 98, 112, 0.18)';
          paperCtx.lineWidth = 1.25;
          paperCtx.lineCap = 'round';
          paperCtx.lineJoin = 'round';
          paperCtx.beginPath();
          for (const stroke of tp.strokes) {
            if (stroke.length < 2) continue;
            paperCtx.moveTo(toX(stroke[0].x), toY(stroke[0].y));
            for (let i = 1; i < stroke.length; i++) {
              paperCtx.lineTo(toX(stroke[i].x), toY(stroke[i].y));
            }
          }
          paperCtx.stroke();
        }

        lastDrawnTimeline = 0;
        lastInkHex = hex;
        lastGhostState = ghost;
        lastToolpathRef = tp;
      }

      // Draw all ink segments from lastDrawnTimeline up to t
      if (tp.segments.length > 0 && t >= lastDrawnTimeline) {
        paperCtx.strokeStyle = hex;
        paperCtx.lineWidth = 2.05;
        paperCtx.lineCap = 'round';
        paperCtx.lineJoin = 'round';
        paperCtx.beginPath();
        let drewAnything = false;

        for (let i = 0; i < tp.segments.length; i++) {
          const s = tp.segments[i];
          if (s.cumEnd < lastDrawnTimeline) continue;
          if (s.cumStart > t) break;
          if (!s.penDown) continue;

          const span = Math.max(1e-6, s.cumEnd - s.cumStart);
          const fStart = Math.max(0, Math.min(1, (lastDrawnTimeline - s.cumStart) / span));
          const fEnd = Math.max(0, Math.min(1, (t - s.cumStart) / span));
          if (fEnd <= fStart) continue;

          const x1 = s.from.x + (s.to.x - s.from.x) * fStart;
          const y1 = s.from.y + (s.to.y - s.from.y) * fStart;
          const x2 = s.from.x + (s.to.x - s.from.x) * fEnd;
          const y2 = s.from.y + (s.to.y - s.from.y) * fEnd;

          paperCtx.moveTo(toX(x1), toY(y1));
          paperCtx.lineTo(toX(x2), toY(y2));
          drewAnything = true;
        }

        if (drewAnything || needsReset) {
          paperCtx.stroke();
          paperTex.needsUpdate = true;
        }
        lastDrawnTimeline = t;
      }
    };

    const updateInkMaterials = (hex: string) => {
      penAssembly.nibTipMat.color.set(hex);
      penAssembly.capAccentMat.color.set(hex);
    };

    const setCameraGoal = (preset: CameraPreset) => {
      const m = propsRef.current.machine;
      const cz = -((m.bounds[1] + m.bounds[3]) / 2) / 10;
      const g = getCameraGoal(preset, cz);
      _camGoalPos.copy(g.pos);
      _camGoalTarget.copy(g.target);
      transitionActive = true;
    };

    // Initial geometry build
    rebuildGeometry();

    // Smooth pen vertical height state
    let currentPenOffsetY = PEN_LIFT_HEIGHT;
    let currentLiftHornAngle = 0.52;
    let lastTime = performance.now();
    let lastHudUpdate = 0;
    let lastHudTimeline = -1;
    let frameId = 0;
    let disposed = false;

    const tick = (now: number) => {
      if (disposed) return;

      const delta = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const { toolpath: tp, machine: m } = propsRef.current;

      // Advance simulation clock if playing
      if (isPlayingRef.current && tp.segments.length > 0) {
        const baseMmPerSec = 42;
        const nextT = timelineRef.current + delta * baseMmPerSec * speedRef.current;
        if (nextT >= tp.totalTimeline) {
          timelineRef.current = tp.totalTimeline;
          isPlayingRef.current = false;
          propsRef.current.onPlaybackEnd();
        } else {
          timelineRef.current = nextT;
        }
      }

      // Sample current plotter target
      const home = { x: 0, y: Math.max(20, m.bounds[1]) };
      const sample = sampleToolpath(tp, timelineRef.current, home);

      // Exact 2-link BrachioGraph IK
      const ik = solveInverseKinematics(sample.position.x, sample.position.y, m);
      shoulderPivot.rotation.y = ik.theta1;
      elbowPivot.rotation.y = ik.theta2;

      // Smooth damped pen lift and servo horn angle
      const targetPenY = sample.penDown ? PAPER_TOP_Y - OUTER_ARM_Y : PAPER_TOP_Y - OUTER_ARM_Y + PEN_LIFT_HEIGHT;
      const targetHorn = sample.penDown ? -0.18 : 0.48;
      currentPenOffsetY = THREE.MathUtils.damp(currentPenOffsetY, targetPenY, 18, delta);
      currentLiftHornAngle = THREE.MathUtils.damp(currentLiftHornAngle, targetHorn, 18, delta);

      penAssembly.group.position.y = currentPenOffsetY;
      liftHornPivot.rotation.z = currentLiftHornAngle;

      // Update live paper ink texture incrementally
      redrawPaper(false);

      // Smooth camera preset transition
      if (transitionActive) {
        camera.position.lerp(_camGoalPos, 1 - Math.exp(-7 * delta));
        controls.target.lerp(_camGoalTarget, 1 - Math.exp(-7 * delta));
        if (
          camera.position.distanceTo(_camGoalPos) < 0.06 &&
          controls.target.distanceTo(_camGoalTarget) < 0.06
        ) {
          camera.position.copy(_camGoalPos);
          controls.target.copy(_camGoalTarget);
          transitionActive = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Throttle React HUD readout updates (~15 Hz) and avoid idle re-renders when paused
      const shouldPushHud =
        (isPlayingRef.current && now - lastHudUpdate > 65) ||
        timelineRef.current !== lastHudTimeline;
      if (shouldPushHud) {
        lastHudUpdate = now;
        lastHudTimeline = timelineRef.current;
        propsRef.current.onPlaybackTick(
          timelineRef.current,
          sample.progress,
          sample.penDown,
          ik.tip.x,
          ik.tip.y,
          ik.deg1,
          ik.deg2,
        );
      }

      // Pace frames cleanly on software WebGL
      if (isSoftwareGl) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(() => tick(performance.now()), 65);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const wake = () => {
      // No-op when running continuously; triggers immediate redraw state check
      redrawPaper(false);
    };

    sceneHandlesRef.current = {
      redrawPaper: () => redrawPaper(true),
      rebuildGeometry,
      rebuildTravelLines,
      updateInkMaterials,
      setCameraGoal,
      wake,
    };

    // Compile shaders upfront on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Start loop
    frameId = requestAnimationFrame(tick);

    // Resize observer for crisp container-fitted canvas
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, entry.contentRect.width);
        const h = Math.max(100, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // WebGL context loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contesto WebGL interrotto. Ricarica la pagina o usa la vista Percorso 2D.');
    };
    const onContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      sceneHandlesRef.current = null;
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (mat) {
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
      woodTexLight.dispose();
      woodTexDark.dispose();
      pcbTex.dispose();
      matTexture.dispose();
      paperTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // React to geometry / machine changes without tearing down WebGL
  useEffect(() => {
    sceneHandlesRef.current?.rebuildGeometry();
  }, [machine.innerArm, machine.outerArm, machine.bounds[0], machine.bounds[1], machine.bounds[2], machine.bounds[3], machine.margin, machine.elbowSide]);

  // React to toolpath / travel / ghost / ink updates
  useEffect(() => {
    sceneHandlesRef.current?.rebuildTravelLines();
    sceneHandlesRef.current?.redrawPaper();
  }, [toolpath, showTravelLines, showGhostPath]);

  useEffect(() => {
    sceneHandlesRef.current?.updateInkMaterials(inkColor);
    sceneHandlesRef.current?.redrawPaper();
  }, [inkColor]);

  // React to camera preset triggers
  useEffect(() => {
    if (cameraTrigger > 0) {
      sceneHandlesRef.current?.setCameraGoal(cameraPreset);
    }
  }, [cameraPreset, cameraTrigger]);

  return (
    <div className="relative w-full h-full bg-[#ECEEF1]">
      <div ref={containerRef} className="w-full h-full" />
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#ECEEF1] p-6">
          <div className="max-w-md rounded-xl border border-[#D6DBE2] bg-white p-6 text-center shadow-sm">
            <h3 className="font-display text-lg font-semibold text-[#181B20]">
              Anteprima 3D non disponibile
            </h3>
            <p className="mt-2 text-sm text-[#5A6270]">{webglError}</p>
          </div>
        </div>
      )}
    </div>
  );
}
