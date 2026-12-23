import * as THREE from 'three';

function createNameplateTexture(label) {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(10, 18, 28, 0.78)';
  ctx.beginPath();
  ctx.roundRect(8, 10, w - 16, h - 20, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Stylized 3D airport ground spotter avatar (neon hi-vis vest, reflective stripes,
 * ear-defender headset, binoculars, walking stride animation, floating nameplate)
 * so the Pilot can spot their friend standing beside or beneath the runway!
 */
export class SpotterAvatar {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.targetPos = new THREE.Vector3(42, 0, -220);
    this.targetYaw = 0;
    this.isMoving = false;
    this.walkPhase = 0;
    this.currentLabel = '';

    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 });
    const vestMat = new THREE.MeshStandardMaterial({
      color: 0xbef264,
      emissive: 0x4d7c0f,
      emissiveIntensity: 0.18,
      roughness: 0.6
    });
    const reflectMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.25,
      metalness: 0.7
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.72 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 });

    // Legs
    const legGeo = new THREE.CylinderGeometry(0.11, 0.09, 0.86, 10);
    this.leftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.leftLeg.position.set(-0.14, 0.43, 0);
    this.root.add(this.leftLeg);

    this.rightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.rightLeg.position.set(0.14, 0.43, 0);
    this.root.add(this.rightLeg);

    // Torso with neon hi-vis safety vest
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.28), vestMat);
    torso.position.set(0, 1.15, 0);
    this.root.add(torso);

    // Reflective safety vest bands
    for (const ry of [0.98, 1.24]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.055, 0.3), reflectMat);
      band.position.set(0, ry, 0);
      this.root.add(band);
    }

    // Head + aviation ear-defender headset
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), skinMat);
    head.position.set(0, 1.66, 0);
    this.root.add(head);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 8, 16, Math.PI), darkMat);
    band.position.set(0, 1.68, 0);
    this.root.add(band);

    for (const s of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10).rotateZ(Math.PI / 2), darkMat);
      cup.position.set(s * 0.2, 1.66, 0);
      this.root.add(cup);
    }

    // Binoculars held up forward (-Z)
    const binoGroup = new THREE.Group();
    binoGroup.position.set(0, 1.62, -0.24);
    for (const s of [-1, 1]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 10).rotateX(Math.PI / 2), darkMat);
      tube.position.x = s * 0.055;
      binoGroup.add(tube);
    }
    this.root.add(binoGroup);

    // Floating nameplate sprite
    this.nameMat = new THREE.SpriteMaterial({
      map: createNameplateTexture('SPOTTER'),
      transparent: true,
      depthTest: false
    });
    this.nameSprite = new THREE.Sprite(this.nameMat);
    this.nameSprite.position.set(0, 2.38, 0);
    this.nameSprite.scale.set(2.4, 0.6, 1);
    this.nameSprite.renderOrder = 20;
    this.root.add(this.nameSprite);

    this.root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  setName(name) {
    const clean = (name || 'SPOTTER').trim().slice(0, 16).toUpperCase();
    if (clean === this.currentLabel) return;
    this.currentLabel = clean;
    this.nameMat.map?.dispose();
    this.nameMat.map = createNameplateTexture(clean);
    this.nameMat.needsUpdate = true;
  }

  setVisible(visible) {
    this.root.visible = visible;
  }

  setPose(pose) {
    this.targetPos.set(pose.x, pose.y, pose.z);
    this.targetYaw = pose.yaw;
    this.isMoving = Boolean(pose.moving);
  }

  update(dt) {
    if (!this.root.visible) return;
    const alpha = 1 - Math.exp(-12 * dt);
    this.root.position.lerp(this.targetPos, alpha);

    let dyaw = ((this.targetYaw - this.root.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.root.rotation.y += dyaw * alpha;

    // Subtle leg stride animation when walking
    if (this.isMoving) {
      this.walkPhase += dt * 9.5;
      const swing = Math.sin(this.walkPhase) * 0.42;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
    } else {
      this.leftLeg.rotation.x *= 1 - alpha;
      this.rightLeg.rotation.x *= 1 - alpha;
    }
  }
}
