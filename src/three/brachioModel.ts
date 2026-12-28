import * as THREE from 'three';

/**
 * Create a rounded stadium/popsicle-stick ExtrudeGeometry spanning from (0,0) to (lengthCm, 0) along +X.
 */
export function createArmStickGeometry(
  lengthCm: number,
  widthCm: number,
  thicknessCm: number,
): THREE.ExtrudeGeometry {
  const r = widthCm / 2;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  shape.lineTo(lengthCm, -r);
  shape.absarc(lengthCm, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(0, r);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thicknessCm,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 16,
  });

  // Rotate so extrusion thickness lies along +Y (vertical height) and stick runs flat on XZ plane
  geom.rotateX(-Math.PI / 2);

  // Normalize UVs so wood grain runs along the arm length cleanly
  const uv = geom.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.14, uv.getY(i) * 0.45);
  }
  uv.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build an authentic translucent cobalt-blue SG90 micro-servo assembly.
 * Origin sits at the bottom-center of the servo output shaft axis (X=0, Z=0, Y=0 bottom).
 */
export function createSG90Servo(materials: {
  servoBlue: THREE.Material;
  servoGear: THREE.Material;
  metal: THREE.Material;
  hornWhite: THREE.Material;
}): THREE.Group {
  const group = new THREE.Group();

  // Main translucent rectangular body (SG90 proportions ~ 2.25 x 1.2 x 2.25 cm, shifted slightly along -X so shaft sits at X=0)
  const bodyW = 2.28;
  const bodyD = 1.22;
  const bodyH = 2.26;
  const shaftOffsetX = -0.55;

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW, bodyH, bodyD),
    materials.servoBlue,
  );
  body.position.set(shaftOffsetX, bodyH / 2, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Internal dark gear block silhouette visible inside translucent blue shell
  const innerGear = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW * 0.72, bodyH * 0.65, bodyD * 0.72),
    materials.servoGear,
  );
  innerGear.position.set(shaftOffsetX, bodyH * 0.42, 0);
  group.add(innerGear);

  // Mounting ears flange
  const earGeom = new THREE.BoxGeometry(bodyW + 0.96, 0.24, bodyD);
  const ears = new THREE.Mesh(earGeom, materials.servoBlue);
  ears.position.set(shaftOffsetX, bodyH - 0.62, 0);
  ears.castShadow = true;
  ears.receiveShadow = true;
  group.add(ears);

  // Mounting ear screws (brass/steel)
  const screwGeom = new THREE.CylinderGeometry(0.11, 0.11, 0.34, 10);
  [-1, 1].forEach((side) => {
    const screw = new THREE.Mesh(screwGeom, materials.metal);
    screw.position.set(shaftOffsetX + side * (bodyW / 2 + 0.28), bodyH - 0.62, 0);
    group.add(screw);
  });

  // Top gearbox dome collars
  const mainCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.6, 0.42, 20),
    materials.servoBlue,
  );
  mainCollar.position.set(0, bodyH + 0.21, 0);
  mainCollar.castShadow = true;
  group.add(mainCollar);

  const subCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.32, 0.36, 14),
    materials.servoBlue,
  );
  subCollar.position.set(-0.68, bodyH + 0.18, 0);
  group.add(subCollar);

  // White nylon output spline shaft
  const spline = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.34, 16),
    materials.hornWhite,
  );
  spline.position.set(0, bodyH + 0.48, 0);
  spline.castShadow = true;
  group.add(spline);

  // Cable grommet exit strain relief
  const grommet = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.26, 0.56),
    materials.servoGear,
  );
  grommet.position.set(shaftOffsetX - bodyW / 2 - 0.1, 0.48, 0);
  group.add(grommet);

  return group;
}

/**
 * Create a tapered white nylon SG90 servo horn aligned along +X.
 */
export function createServoHorn(
  hornMaterial: THREE.Material,
  metalMaterial: THREE.Material,
  lengthCm = 1.9,
): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.36, Math.PI / 2, (Math.PI * 3) / 2, false);
  shape.lineTo(lengthCm, -0.17);
  shape.absarc(lengthCm, 0, 0.17, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(0, 0.36);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geom.rotateX(-Math.PI / 2);

  const horn = new THREE.Mesh(geom, hornMaterial);
  horn.castShadow = true;
  g.add(horn);

  // Center mounting screw
  const screw = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.24, 10),
    metalMaterial,
  );
  screw.position.set(0, 0.12, 0);
  g.add(screw);

  return g;
}

/**
 * Build a multi-part fineliner / ballpoint pen whose tip sits exactly at local (0, 0, 0).
 */
export function createPlotterPen(inkColorHex: string): {
  group: THREE.Group;
  nibTipMat: THREE.MeshStandardMaterial;
  capAccentMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();

  const barrelMat = new THREE.MeshStandardMaterial({
    color: 0xf4f5f7,
    roughness: 0.36,
    metalness: 0.04,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x262a31,
    roughness: 0.85,
    metalness: 0.05,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xd0d5dd,
    roughness: 0.22,
    metalness: 0.9,
  });
  const capAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(inkColorHex),
    roughness: 0.32,
    metalness: 0.08,
  });
  const nibTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(inkColorHex),
    roughness: 0.4,
    metalness: 0.1,
  });

  // Fine nib touching y=0
  const nib = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.025, 0.32, 12), nibTipMat);
  nib.position.y = 0.16;
  group.add(nib);

  // Metallic ferrule collar
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.075, 0.45, 16), metalMat);
  ferrule.position.y = 0.54;
  ferrule.castShadow = true;
  group.add(ferrule);

  // Tapered cone section
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.17, 1.35, 20), gripMat);
  cone.position.y = 1.44;
  cone.castShadow = true;
  group.add(cone);

  // Ribbed dark grip band
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.42, 2.1, 20), gripMat);
  grip.position.y = 3.16;
  grip.castShadow = true;
  group.add(grip);

  // Subtle grip rings
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.025, 8, 20), barrelMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 2.4 + i * 0.45;
    group.add(ring);
  }

  // Main cylindrical body
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 5.8, 24), barrelMat);
  barrel.position.y = 7.1;
  barrel.castShadow = true;
  group.add(barrel);

  // Color-coded end cap
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 24), capAccentMat);
  cap.position.y = 10.55;
  cap.castShadow = true;
  group.add(cap);

  // Pocket clip
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, 0.2), metalMat);
  clip.position.set(0.48, 9.2, 0);
  clip.castShadow = true;
  group.add(clip);

  return { group, nibTipMat, capAccentMat };
}

/**
 * Create a curved 3-wire servo ribbon cable between two local points.
 */
export function createServoRibbonCable(
  start: THREE.Vector3,
  mid1: THREE.Vector3,
  mid2: THREE.Vector3,
  end: THREE.Vector3,
): THREE.Group {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
  const colors = [0xd97706, 0xdc2626, 0x3b2f2f]; // Signal orange, VCC red, GND brown

  colors.forEach((hex, idx) => {
    const offsetCurve = new THREE.CatmullRomCurve3(
      curve.getPoints(12).map((p, i) => {
        const spread = (idx - 1) * 0.1;
        const w = i === 0 || i === 12 ? 0.8 : 1;
        return new THREE.Vector3(p.x, p.y, p.z + spread * w);
      }),
    );
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(offsetCurve, 20, 0.055, 6, false),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.05 }),
    );
    tube.castShadow = true;
    group.add(tube);
  });

  return group;
}

/**
 * Create a flat beveled birch base box for mounting the shoulder servo and PCB.
 */
export function createBasePlinth(woodMat: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  const w = 11.4;
  const h = 6.2;
  const r = 0.6;
  const ox = -w / 2;
  const oy = -h / 2;

  shape.moveTo(ox + r, oy);
  shape.lineTo(ox + w - r, oy);
  shape.quadraticCurveTo(ox + w, oy, ox + w, oy + r);
  shape.lineTo(ox + w, oy + h - r);
  shape.quadraticCurveTo(ox + w, oy + h, ox + w - r, oy + h);
  shape.lineTo(ox + r, oy + h);
  shape.quadraticCurveTo(ox, oy + h, ox, oy + h - r);
  shape.lineTo(ox, oy + r);
  shape.quadraticCurveTo(ox, oy, ox + r, oy);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 1.05,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  geom.rotateX(-Math.PI / 2);

  const uv = geom.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.08, uv.getY(i) * 0.16);
  }
  uv.needsUpdate = true;
  geom.computeVertexNormals();

  const plinth = new THREE.Mesh(geom, woodMat);
  plinth.position.y = 0.18; // sits on rubber feet
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 4 rubber feet grounded at y=0
  const footMat = new THREE.MeshStandardMaterial({
    color: 0x22262d,
    roughness: 0.92,
    metalness: 0.02,
  });
  const footGeom = new THREE.CylinderGeometry(0.42, 0.46, 0.18, 16);
  [
    [-4.8, -2.2],
    [4.8, -2.2],
    [-4.8, 2.2],
    [4.8, 2.2],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeom, footMat);
    foot.position.set(fx, 0.09, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    group.add(foot);
  });

  return group;
}

/**
 * Create a mini Raspberry Pi Zero-style controller board sitting on the base plinth.
 */
export function createControllerBoard(
  pcbMat: THREE.Material,
  metalMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.16, 3.0), pcbMat);
  board.position.y = 0.08;
  board.castShadow = true;
  board.receiveShadow = true;
  g.add(board);

  // Main SoC IC chip
  const chipMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d21,
    roughness: 0.55,
    metalness: 0.15,
  });
  const chip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 1.15), chipMat);
  chip.position.set(0.2, 0.22, 0.15);
  chip.castShadow = true;
  g.add(chip);

  // Two micro-USB ports on the front edge
  [-1.2, 0.5].forEach((px) => {
    const usb = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.26, 0.48), metalMat);
    usb.position.set(px, 0.24, 1.32);
    g.add(usb);
  });

  // Mini HDMI port
  const hdmi = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.3, 0.52), metalMat);
  hdmi.position.set(-2.35, 0.26, 1.3);
  g.add(hdmi);

  // Instanced GPIO header pins (2x16 = 32 pins)
  const pinGeom = new THREE.CylinderGeometry(0.032, 0.032, 0.55, 6);
  const pinMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.28,
    metalness: 0.9,
  });
  const pins = new THREE.InstancedMesh(pinGeom, pinMat, 32);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let col = 0; col < 16; col++) {
    for (let row = 0; row < 2; row++) {
      dummy.position.set(-2.2 + col * 0.28, 0.4, -1.1 + row * 0.24);
      dummy.updateMatrix();
      pins.setMatrixAt(idx++, dummy.matrix);
    }
  }
  pins.instanceMatrix.needsUpdate = true;
  pins.computeBoundingSphere();
  g.add(pins);

  return g;
}
