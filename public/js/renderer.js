import * as THREE from "three";
import {
  ARENA_HALF_X,
  ARENA_HALF_Z,
  TRUCK_DEFS,
  getTerrainHeight,
  getSurfaceType,
  getTrackDistance,
} from "./tracks.js";

export class StadiumRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b101d);
    this.scene.fog = new THREE.Fog(0x0b101d, 105, 225);

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 1, 300);
    this.camMode = 0; // 0 = Classic Full-Stadium Arcade, 1 = Dynamic Follow Zoom
    this.shake = 0;
    this.demoAngle = 0;

    this.trackGroup = new THREE.Group();
    this.scene.add(this.trackGroup);

    this.truckMeshes = [];
    this.pickupMeshes = [];
    this.particles = [];

    this._setupLights();
    this._setupStadiumShell();
    this._setupTrucks();
    this._setupParticlePool();

    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  addShake(amount) {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  toggleCamera() {
    this.camMode = (this.camMode + 1) % 2;
    return this.camMode === 0 ? "CLASSIC STADIUM" : "DYNAMIC ZOOM";
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x452b18, 0.72);
    this.scene.add(hemi);

    // Main stadium floodlight with real-time shadows
    const dir = new THREE.DirectionalLight(0xfff6e5, 1.85);
    dir.position.set(35, 72, 42);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 2048;
    dir.shadow.mapSize.height = 2048;
    dir.shadow.camera.near = 15;
    dir.shadow.camera.far = 170;
    dir.shadow.camera.left = -64;
    dir.shadow.camera.right = 64;
    dir.shadow.camera.top = 48;
    dir.shadow.camera.bottom = -48;
    dir.shadow.bias = -0.0005;
    this.scene.add(dir);

    // Warm rim light from opposite floodlight tower
    const rim = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rim.position.set(-45, 45, -35);
    this.scene.add(rim);
  }

  _setupStadiumShell() {
    const shell = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.75 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
    const standMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5, roughness: 0.5 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });

    // Concrete jersey walls around the arena
    const wallSpecs = [
      { x: 0, z: -ARENA_HALF_Z - 1.2, w: ARENA_HALF_X * 2 + 4, d: 2.2 },
      { x: 0, z: ARENA_HALF_Z + 1.2, w: ARENA_HALF_X * 2 + 4, d: 2.2 },
      { x: -ARENA_HALF_X - 1.2, z: 0, w: 2.2, d: ARENA_HALF_Z * 2 + 2 },
      { x: ARENA_HALF_X + 1.2, z: 0, w: 2.2, d: ARENA_HALF_Z * 2 + 2 },
    ];
    for (const s of wallSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, 3.0, s.d), wallMat);
      m.position.set(s.x, 1.3, s.z);
      m.receiveShadow = true;
      m.castShadow = true;
      shell.add(m);

      // Red top rail stripe
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.1, 0.45, s.d + 0.1), redMat);
      stripe.position.set(s.x, 2.95, s.z);
      shell.add(stripe);
    }

    // Tiered stadium bleachers behind north & side walls
    for (let tier = 0; tier < 4; tier++) {
      const northStand = new THREE.Mesh(
        new THREE.BoxGeometry(ARENA_HALF_X * 2 + 12, 2.4, 3.5),
        standMat
      );
      northStand.position.set(0, 3.2 + tier * 2.2, -ARENA_HALF_Z - 5.5 - tier * 3.4);
      shell.add(northStand);

      // Colorful spectator dots along the bleachers
      for (let sx = -50; sx <= 50; sx += 3.2) {
        const dot = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.9, 0.9),
          new THREE.MeshBasicMaterial({
            color: [0xef4444, 0x3b82f6, 0xfacc15, 0x22c55e, 0xf8fafc][Math.floor(Math.abs(sx + tier * 7)) % 5],
          })
        );
        dot.position.set(sx + (tier % 2) * 1.1, 4.7 + tier * 2.2, -ARENA_HALF_Z - 4.7 - tier * 3.4);
        shell.add(dot);
      }
    }

    // 4 Corner Stadium Floodlight Towers
    const corners = [
      [-ARENA_HALF_X - 4, -ARENA_HALF_Z - 4],
      [ARENA_HALF_X + 4, -ARENA_HALF_Z - 4],
      [-ARENA_HALF_X - 4, ARENA_HALF_Z + 4],
      [ARENA_HALF_X + 4, ARENA_HALF_Z + 4],
    ];
    for (const [cx, cz] of corners) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 26, 8), towerMat);
      pole.position.set(cx, 13, cz);
      shell.add(pole);

      const bank = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 1.4), bulbMat);
      bank.position.set(cx, 25.5, cz);
      bank.lookAt(0, 0, 0);
      shell.add(bank);
    }

    this.scene.add(shell);
  }

  buildTrack(track) {
    // Clear previous track meshes
    while (this.trackGroup.children.length > 0) {
      const obj = this.trackGroup.children.pop();
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    }

    // High-resolution vertex-colored 3D terrain mesh
    const w = ARENA_HALF_X * 2 + 4;
    const h = ARENA_HALF_Z * 2 + 4;
    const geo = new THREE.PlaneGeometry(w, h, 112, 74);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(track, x, z);
      pos.setY(i, y);

      const surface = getSurfaceType(track, x, z);
      const { ratio } = getTrackDistance(track, x, z);
      const grain = (Math.sin(x * 1.9 + z * 2.3) * 0.5 + 0.5) * 0.06;

      let r, g, b;
      if (surface === "mud") {
        r = 0.25 + grain * 0.4;
        g = 0.14 + grain * 0.3;
        b = 0.08 + grain * 0.2;
      } else if (surface === "water") {
        r = 0.14;
        g = 0.26;
        b = 0.34;
      } else if (surface === "dirt") {
        // Darker racing groove near track center, brighter dust on edges & ramps
        const rampBright = Math.min(0.18, y * 0.075);
        const groove = Math.abs(ratio - 0.35) < 0.22 ? -0.045 : 0;
        r = track.dirtColor[0] + grain + rampBright + groove;
        g = track.dirtColor[1] + grain * 0.7 + rampBright + groove;
        b = track.dirtColor[2] + grain * 0.4 + rampBright * 0.8;
      } else if (surface === "berm") {
        r = track.dirtColor[0] * 0.75 + grain;
        g = track.dirtColor[1] * 0.78 + grain;
        b = track.dirtColor[2] * 0.75;
      } else {
        r = track.infieldColor[0] + grain * 0.6;
        g = track.infieldColor[1] + grain * 0.6;
        b = track.infieldColor[2] + grain * 0.5;
      }

      colors[i * 3] = Math.min(1, Math.max(0, r));
      colors[i * 3 + 1] = Math.min(1, Math.max(0, g));
      colors[i * 3 + 2] = Math.min(1, Math.max(0, b));
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.03,
    });
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.trackGroup.add(terrain);

    // Translucent water puddles
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.15,
      metalness: 0.25,
      transparent: true,
      opacity: 0.72,
    });
    for (const wp of track.water) {
      const wg = new THREE.CircleGeometry(1, 24);
      wg.rotateX(-Math.PI / 2);
      const wm = new THREE.Mesh(wg, waterMat);
      wm.position.set(wp.x, -0.04, wp.z);
      wm.scale.set(wp.rx, 1, wp.rz);
      wm.rotation.y = wp.rot;
      this.trackGroup.add(wm);
    }

    // Jump side marker pylons (yellow/orange arcade cones so ramps stand out!)
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0x713f12, roughness: 0.4 });
    for (const j of track.jumps) {
      const sideX = -j.dz * (j.wid * 0.52);
      const sideZ = j.dx * (j.wid * 0.52);
      for (const s of [-1, 1]) {
        const px = j.x + sideX * s;
        const pz = j.z + sideZ * s;
        const py = getTerrainHeight(track, px, pz);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.7, 6), pylonMat);
        cone.position.set(px, py + 0.85, pz);
        cone.castShadow = true;
        this.trackGroup.add(cone);
      }
    }

    // Infield barriers (stacked tires + red/white hay bales)
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65 });
    for (const b of track.barriers) {
      const by = getTerrainHeight(track, b.x, b.z);
      const mound = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.86, b.r, 1.5, 16), coreMat);
      mound.position.set(b.x, by + 0.75, b.z);
      mound.castShadow = true;
      mound.receiveShadow = true;
      this.trackGroup.add(mound);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.72, b.r * 0.86, 0.35, 16), tireMat);
      cap.position.set(b.x, by + 1.6, b.z);
      this.trackGroup.add(cap);
    }

    // Checkered Start / Finish Line & Overhead Gantry
    this._buildStartFinishGantry(track);
  }

  _buildStartFinishGantry(track) {
    const wp0 = track.waypoints[0];
    const wp1 = track.waypoints[1];
    const angle = Math.atan2(wp1.x - wp0.x, wp1.z - wp0.z);

    // Painted checkered strip
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d");
    const sq = 32;
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#ffffff" : "#111111";
        ctx.fillRect(x * sq, y * sq, sq, sq);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(wp0.w * 1.9, 2.6),
      new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = -angle;
    strip.position.set(wp0.x, getTerrainHeight(track, wp0.x, wp0.z) + 0.1, wp0.z);
    this.trackGroup.add(strip);

    // Overhead Start Arch
    const archGroup = new THREE.Group();
    archGroup.position.set(wp0.x, getTerrainHeight(track, wp0.x, wp0.z), wp0.z);
    archGroup.rotation.y = angle;

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.4, roughness: 0.4 });
    const bannerMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x450a0a });
    const halfSpan = wp0.w * 0.98;

    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.5, 0.7), pillarMat);
    pL.position.set(-halfSpan, 3.75, 0);
    pL.castShadow = true;
    archGroup.add(pL);

    const pR = pL.clone();
    pR.position.x = halfSpan;
    archGroup.add(pR);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 1.2, 1.5, 0.9), bannerMat);
    topBar.position.set(0, 7.2, 0);
    topBar.castShadow = true;
    archGroup.add(topBar);

    this.trackGroup.add(archGroup);
  }

  _setupTrucks() {
    for (const def of TRUCK_DEFS) {
      const root = new THREE.Group();
      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      const paintMat = new THREE.MeshStandardMaterial({
        color: def.color,
        roughness: 0.35,
        metalness: 0.25,
      });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
      const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.8, roughness: 0.2 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.7 });

      // Lifted truck bed & hood
      const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.8, 3.8), paintMat);
      lowerBody.position.set(0, 1.15, 0);
      lowerBody.castShadow = true;
      bodyGroup.add(lowerBody);

      // Ironman signature red racing stripe on slot 3
      if (def.slot === 3) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 0.84, 3.84),
          new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 })
        );
        stripe.position.set(0, 1.16, 0);
        bodyGroup.add(stripe);
      }

      // Cab
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 1.55), paintMat);
      cab.position.set(0, 1.82, 0.15);
      cab.castShadow = true;
      bodyGroup.add(cab);

      // Windshield
      const wind = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.56, 1.6), glassMat);
      wind.position.set(0, 1.82, 0.18);
      bodyGroup.add(wind);

      // Rollbar + KC stadium light pods on roof
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.15, 0.18), chromeMat);
      bar.position.set(0, 2.32, -0.35);
      bodyGroup.add(bar);

      const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      for (const lx of [-0.45, 0.45]) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.16, 8), lampMat);
        lamp.rotation.x = Math.PI / 2;
        lamp.position.set(lx, 2.48, -0.32);
        bodyGroup.add(lamp);
      }

      // Front bumper
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 0.35), chromeMat);
      bumper.position.set(0, 0.92, 2.02);
      bodyGroup.add(bumper);

      // 4 Oversized Off-Road Knobby Tires
      const wheels = [];
      const wheelGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.55, 14);
      wheelGeo.rotateZ(Math.PI / 2);
      const hubGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.58, 8);
      hubGeo.rotateZ(Math.PI / 2);

      const wheelPos = [
        [-1.18, 0.68, 1.25, true],
        [1.18, 0.68, 1.25, true],
        [-1.18, 0.68, -1.25, false],
        [1.18, 0.68, -1.25, false],
      ];

      for (const [wx, wy, wz, isFront] of wheelPos) {
        const pivot = new THREE.Group();
        pivot.position.set(wx, wy, wz);
        const tire = new THREE.Mesh(wheelGeo, darkMat);
        tire.castShadow = true;
        const hub = new THREE.Mesh(hubGeo, chromeMat);
        tire.add(hub);
        pivot.add(tire);
        root.add(pivot);
        wheels.push({ pivot, tire, isFront });
      }

      // Twin Nitro Exhaust Flame Cones + Glow Light
      const flameGroup = new THREE.Group();
      const outerFlameMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92 });
      const innerFlameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

      for (const ex of [-0.52, 0.52]) {
        const outer = new THREE.Mesh(new THREE.ConeGeometry(0.36, 2.4, 8), outerFlameMat);
        outer.rotation.x = -Math.PI / 2;
        outer.position.set(ex, 0.95, -3.0);
        flameGroup.add(outer);

        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.4, 6), innerFlameMat);
        inner.rotation.x = -Math.PI / 2;
        inner.position.set(ex, 0.95, -2.55);
        flameGroup.add(inner);
      }

      const nitroLight = new THREE.PointLight(0x38bdf8, 0, 14);
      nitroLight.position.set(0, 1.3, -2.6);
      flameGroup.add(nitroLight);
      flameGroup.visible = false;
      bodyGroup.add(flameGroup);

      // Ground Drop Shadow (critical visual cue during big jumps!)
      const shadowDisc = new THREE.Mesh(
        new THREE.CircleGeometry(2.0, 16),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      this.scene.add(shadowDisc);

      this.scene.add(root);
      this.truckMeshes.push({ root, bodyGroup, wheels, flameGroup, nitroLight, shadowDisc });
    }
  }

  syncPickups(pickups, track, time) {
    // Ensure mesh pool matches pickups array
    while (this.pickupMeshes.length < pickups.length) {
      const grp = new THREE.Group();
      const nitroMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 1.45, 10),
        new THREE.MeshStandardMaterial({
          color: 0x0284c7,
          emissive: 0x0369a1,
          emissiveIntensity: 0.9,
          metalness: 0.5,
          roughness: 0.25,
        })
      );
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.45, 8),
        new THREE.MeshBasicMaterial({ color: 0xf97316 })
      );
      cap.position.y = 0.92;
      nitroMesh.add(cap);

      const cashMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.85, 0),
        new THREE.MeshStandardMaterial({
          color: 0x22c55e,
          emissive: 0x15803d,
          emissiveIntensity: 0.8,
          metalness: 0.4,
          roughness: 0.2,
        })
      );

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.8;

      grp.add(nitroMesh, cashMesh, ring);
      this.scene.add(grp);
      this.pickupMeshes.push({ grp, nitroMesh, cashMesh });
    }

    for (let i = 0; i < this.pickupMeshes.length; i++) {
      const pm = this.pickupMeshes[i];
      const p = pickups[i];
      if (!p || !p.active) {
        pm.grp.visible = false;
        continue;
      }
      pm.grp.visible = true;
      pm.nitroMesh.visible = p.kind === "nitro";
      pm.cashMesh.visible = p.kind === "cash";
      const gy = getTerrainHeight(track, p.x, p.z);
      pm.grp.position.set(p.x, gy + 1.25 + Math.sin(time * 4.5 + i) * 0.28, p.z);
      pm.grp.rotation.y = time * 2.6 + i;
    }
  }

  _setupParticlePool() {
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    for (let i = 0; i < 180; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({ mesh, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, scale: 1 });
    }
    this.particleCursor = 0;
  }

  spawnParticle(x, y, z, vx, vy, vz, colorHex, scale = 1, life = 0.45) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.mesh.position.set(x, y, z);
    p.mesh.material.color.setHex(colorHex);
    p.mesh.material.opacity = 0.9;
    p.mesh.scale.setScalar(scale);
    p.mesh.visible = true;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = life;
    p.maxLife = life;
    p.scale = scale;
  }

  emitTruckFX(truck) {
    const speed = Math.hypot(truck.vx, truck.vz);
    const bx = truck.x - Math.sin(truck.angle) * 1.9;
    const bz = truck.z - Math.cos(truck.angle) * 1.9;

    // Nitro fiery jet exhaust trail
    if (truck.nitroTimer > 0) {
      for (let i = 0; i < 2; i++) {
        this.spawnParticle(
          bx + (Math.random() - 0.5) * 0.9,
          truck.y + 0.9,
          bz + (Math.random() - 0.5) * 0.9,
          -Math.sin(truck.angle) * 9 + (Math.random() - 0.5) * 3,
          1.5 + Math.random() * 2.5,
          -Math.cos(truck.angle) * 9 + (Math.random() - 0.5) * 3,
          Math.random() > 0.35 ? 0xf97316 : 0x38bdf8,
          1.35,
          0.32
        );
      }
    }

    // Surface rooster-tail spray (dirt dust, mud clods, water splash)
    if (truck.grounded && speed > 7 && Math.random() < 0.7) {
      let col = 0xc28a5b;
      let sc = 0.95;
      if (truck.surface === "mud") {
        col = 0x4a2c16;
        sc = 1.1;
      } else if (truck.surface === "water") {
        col = 0xbae6fd;
        sc = 1.15;
      }
      this.spawnParticle(
        bx + (Math.random() - 0.5) * 1.4,
        truck.y + 0.35,
        bz + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 3.5,
        2.0 + Math.random() * 2.8,
        (Math.random() - 0.5) * 3.5,
        col,
        sc,
        0.48
      );
    }
  }

  emitBurst(x, y, z, colorHex, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 7;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * spd,
        3 + Math.random() * 5,
        Math.sin(a) * spd,
        colorHex,
        1.1,
        0.45
      );
    }
  }

  update(trucks, track, pickups, dt, time, isDemo, focusTruck) {
    // Update trucks
    for (let i = 0; i < trucks.length; i++) {
      const t = trucks[i];
      const tm = this.truckMeshes[i];

      tm.root.position.set(t.x, t.y, t.z);
      tm.root.rotation.y = t.angle;
      tm.bodyGroup.position.y = -t.suspBounce;
      tm.bodyGroup.rotation.x = t.pitch;
      tm.bodyGroup.rotation.z = t.roll;

      for (const w of tm.wheels) {
        if (w.isFront) w.pivot.rotation.y = t.steerVisual;
        w.tire.rotation.x = t.wheelSpin;
      }

      const boosting = t.nitroTimer > 0;
      tm.flameGroup.visible = boosting;
      if (boosting) {
        const flicker = 0.8 + Math.random() * 0.55;
        tm.flameGroup.scale.set(1, 1, flicker);
        tm.nitroLight.intensity = 5.5 * flicker;
      } else {
        tm.nitroLight.intensity = 0;
      }

      // Update ground shadow underneath truck (shrinks & softens with altitude)
      const gy = getTerrainHeight(track, t.x, t.z);
      const alt = Math.max(0, t.y - gy);
      tm.shadowDisc.position.set(t.x, gy + 0.08, t.z);
      const sScale = Math.max(0.45, 1.0 - alt * 0.08);
      tm.shadowDisc.scale.setScalar(sScale);
      tm.shadowDisc.material.opacity = Math.max(0.14, 0.44 - alt * 0.045);

      this.emitTruckFX(t);
    }

    // Update pickups
    this.syncPickups(pickups, track, time);

    // Update pooled particles
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 12 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      p.mesh.material.opacity = ratio * 0.9;
      p.mesh.scale.setScalar(p.scale * (0.5 + (1 - ratio) * 0.9));
    }

    // Camera positioning
    this.shake = Math.max(0, this.shake - dt * 2.8);
    const sx = (Math.random() - 0.5) * this.shake * 1.4;
    const sy = (Math.random() - 0.5) * this.shake * 1.4;

    if (isDemo) {
      this.demoAngle += dt * 0.16;
      this.camera.position.set(
        Math.sin(this.demoAngle) * 72,
        46,
        Math.cos(this.demoAngle) * 68
      );
      this.camera.lookAt(0, 0, 0);
    } else if (this.camMode === 0 || !focusTruck) {
      // Classic 1989 Arcade Isometric Stadium Full-Track View!
      const aspect = window.innerWidth / window.innerHeight;
      const zoomDist = aspect < 1.35 ? 1.28 : 1.0;
      const targetPos = new THREE.Vector3(sx, 78 * zoomDist + sy, 58 * zoomDist);
      this.camera.position.lerp(targetPos, Math.min(1, dt * 6));
      this.camera.lookAt(sx * 0.3, -2, 2);
    } else {
      // Dynamic semi-overhead follow camera zoomed slightly toward player
      const desired = new THREE.Vector3(
        focusTruck.x * 0.42 + sx,
        52 + sy,
        focusTruck.z * 0.42 + 44
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 5));
      this.camera.lookAt(focusTruck.x * 0.35, 0, focusTruck.z * 0.35);
    }

    this.renderer.render(this.scene, this.camera);
  }
}
