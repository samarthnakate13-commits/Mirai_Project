import VantaBase, { VANTA } from 'vanta/src/_base.js';
import { rn, ri, mobileCheck } from 'vanta/src/helpers.js';

let THREE = (typeof window === 'object' && window.THREE) || null;

// Mirai target palette only: Burnt orange, Dark orange, Light orange, Ink black, Warm sand
const MIRAI_RINGS_PALETTE = [
  0xD9541E, // Burnt orange (main)
  0xA83D12, // Dark orange
  0xE88A5E, // Light orange
  0x111111, // Ink black
  0xC9BFA8, // Warm sand
];

class Rings extends VantaBase {
  static initClass() {
    this.prototype.defaultOptions = {
      backgroundColor: 0xF3EEE3,
      color: 0xD9541E,
    };

    this.prototype.colors = MIRAI_RINGS_PALETTE;
  }

  constructor(userOptions) {
    THREE = userOptions.THREE || THREE;
    super(userOptions);
  }

  nextPaletteColor() {
    if (typeof this._colorSeed !== 'number') {
      this._colorSeed = 1337;
    }
    this._colorSeed = (this._colorSeed * 1664525 + 1013904223) >>> 0;
    return this.colors[this._colorSeed % this.colors.length];
  }

  material(color) {
    return new THREE.MeshLambertMaterial({
      color,
    });
  }

  genRing(color, radius, width, startAng, ang, y, speed) {
    if (ang == null) { ang = Math.PI * 1.4; }
    if (y == null) { y = 0; }
    if (speed == null) { speed = 1; }
    if (!this.rings) { this.rings = []; }

    if (radius < 1) { radius = 1; }
    const extrudeSettings = {
      depth: 0.4,
      bevelEnabled: false,
      steps: 1,
      curveSegments: ~~((64 * ang) / 6.14),
    };
    const shape = new THREE.Shape();
    shape.absarc(0, 0, radius + width, 0, ang, false);
    shape.lineTo(radius * Math.cos(ang), radius * Math.sin(ang));
    shape.absarc(0, 0, radius, ang, 0, true);

    const geo = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    const mat = this.material(color);
    if (ri(0, 1) === 0 || radius > 60) {
      mat.transparent = true;
      mat.opacity = Math.max(50 / radius + rn(-0.3, 0.3), 0.1);
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.rotation.z = startAng;
    mesh.position.y = y;
    mesh.speed = speed * 0.001;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.rings.push(mesh);
    this.cont.add(mesh);

    // gen child using deterministic Mirai palette
    if (radius < 20 && ang < Math.PI * 1.3 && ri(0, 2)) {
      try {
        this.genRing(
          this.nextPaletteColor(),
          radius + rn(-1, 3),
          width + rn(-2, 0),
          startAng + ang,
          ang + rn(-0.5, 0.5),
          y + rn(-3, 1),
          speed
        );
      } catch {
        // Ignore degenerate child ring geometry
      }
    }
    return mesh;
  }

  onInit() {
    let width;
    this._colorSeed = 1337;
    this.cont = new THREE.Group();
    this.cont.position.set(30, 0, 0);
    this.cont.rotation.x = 0.06667;
    this.cont.rotation.z = 0.16667;
    this.scene.add(this.cont);

    const n = mobileCheck() ? 30 : 60;
    for (let i = 0; i < n; i++) {
      let radius;
      if (ri(0, 3)) {
        radius = rn(2, 4) + rn(1, 30) * rn(1, 2) * rn(1, 2) * rn(1, 2);
        if (mobileCheck()) radius *= 0.5;
        width = rn(0, 3.5) + rn(0, 3.5) - ri(0, radius / 4) - radius / 50;
      } else {
        radius = rn(1, 3) * rn(2, 4);
        width = rn(1, 2) * rn(1, 2) * rn(1.1, 1.5);
      }

      const minWidth = Math.pow(2, ri(0, 4)) * 0.05;
      if (width < minWidth) { width = minWidth; }

      this.genRing(
        this.nextPaletteColor(),
        radius,
        width,
        rn(0, 1000),
        rn(1, 6),
        rn(0, 50 / (radius + 1) + 5) + 5 / width / (radius + 0.5),
        Math.max(-rn(0.5, 2), rn(1, 50 - radius / 2) - radius / 2) * 0.25
      );
    }

    this.camera = new THREE.PerspectiveCamera(25, this.width / this.height, 10, 10000);
    this.camera.position.set(0, 150, 200);
    this.scene.add(this.camera);

    const ambience = new THREE.AmbientLight(0xffffff, 0.5);
    this.scene.add(ambience);

    this.pointLight = new THREE.PointLight(0xffffff, 0.5);
    this.pointLight.position.set(0, 150, 200);
    this.scene.add(this.pointLight);

    this.spot = new THREE.SpotLight(0xffffff, 1);
    this.spot.position.set(-15, 50, 100);
    this.spot.penumbra = 1;
    this.spot.angle = 0.5;
    this.spot.decay = 1;
    this.spot.distance = 300;
    this.spot.target = this.cont;

    return this.scene.add(this.spot);
  }

  onUpdate() {
    let diff;
    if (this.helper != null) {
      this.helper.update();
    }
    if (this.controls != null) {
      this.controls.update();
    }

    const c = this.camera;
    if (Math.abs(c.tx - c.position.x) > 0.01) {
      diff = c.tx - c.position.x;
      c.position.x += diff * 0.02;
    }
    if (Math.abs(c.ty - c.position.y) > 0.01) {
      diff = c.ty - c.position.y;
      c.position.y += diff * 0.02;
    }
    c.lookAt(new THREE.Vector3(0, 25, 7));
    c.near = Math.max(c.position.z * 0.5 - 20, 1);
    c.updateProjectionMatrix();

    for (const r of Array.from(this.rings != null ? this.rings : [])) {
      r.rotation.z += r.speed;
    }

    const t = this.t * 0.001;
    this.cont.rotation.x += Math.sin(t) * 0.0001;
    return (this.cont.rotation.z += Math.cos(t) * 0.00007);
  }

  onMouseMove(x, y) {
    const c = this.camera;
    if (!c.oy) {
      c.oy = c.position.y;
      c.ox = c.position.x;
    }
    c.tx = c.ox + (x - 0.5) * 50;
    return (c.ty = c.oy - y * 50);
  }
}

Rings.initClass();
export default VANTA.register('RINGS', Rings);
