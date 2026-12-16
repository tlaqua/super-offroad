import * as THREE from "three";
import {
  ARENA_HALF_X,
  ARENA_HALF_Z,
  TRUCK_DEFS,
  getTerrainHeight,
  getTerrainSlope,
  getSurfaceType,
  getTrackDistance,
} from "./tracks.js";

export class StadiumRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b14);
    this.scene.fog = new THREE.FogExp2(0x090f1d, 0.0046);

    this.camera = new THREE.PerspectiveCamera(
      39,
      window.innerWidth / window.innerHeight,
      0.8,
      360
    );
    this.camMode = 0; // 0 = Classic Stadium, 1 = Broadcast Zoom, 2 = 3D Chase Cam
    this.camLookAt = new THREE.Vector3(0, 0, 0);
    this.shake = 0;
    this.demoAngle = 0;

    this.textures = this._createProceduralTextures();

    this.trackGroup = new THREE.Group();
    this.scene.add(this.trackGroup);

    this.truckMeshes = [];
    this.pickupMeshes = [];
    this.waterMeshes = [];
    this.particles = [];
    this.skids = [];
    this.skidCursor = 0;
    this.crowdMesh = null;
    this.crowdBase = [];
    this.waypointBeacon = null;

    this._setupEnvironment();
    this._setupLights();
    this._setupStadiumShell();
    this._setupTrucks();
    this._setupWaypointBeacon();
    this._setupParticlePool();
    this._setupSkidPool();

    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  addShake(amount) {
    this.shake = Math.min(1.5, this.shake + amount);
  }

  toggleCamera() {
    this.camMode = (this.camMode + 1) % 3;
    return ["CLASSIC STADIUM", "BROADCAST ZOOM", "3D CHASE CAM"][this.camMode];
  }

  /* ==========================================================================
     PROCEDURAL TEXTURES (Dirt, Smoke, Sponsors, Track Direction Chevrons, etc.)
     ========================================================================== */
  _createProceduralTextures() {
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    // 1. Seamless raked stadium dirt detail + bump map
    const size = 512;
    const dirtC = document.createElement("canvas");
    dirtC.width = size;
    dirtC.height = size;
    const dctx = dirtC.getContext("2d");

    const bumpC = document.createElement("canvas");
    bumpC.width = size;
    bumpC.height = size;
    const bctx = bumpC.getContext("2d");

    dctx.fillStyle = "#c8c2ba";
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const y = Math.random() * size;
      const h = 1 + Math.random() * 3.5;
      const shade = Math.floor(178 + (Math.random() - 0.5) * 44);
      dctx.fillStyle = `rgba(${shade},${shade - 4},${shade - 8},0.22)`;
      dctx.fillRect(0, y, size, h);
      const bVal = Math.floor(128 + (Math.random() - 0.5) * 70);
      bctx.fillStyle = `rgba(${bVal},${bVal},${bVal},0.35)`;
      bctx.fillRect(0, y, size, h);
    }

    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 0.7 + Math.random() * 2.6;
      const dark = Math.random() > 0.45;
      dctx.fillStyle = dark ? "rgba(85,68,54,0.22)" : "rgba(245,236,222,0.22)";
      bctx.fillStyle = dark ? "rgba(45,45,45,0.45)" : "rgba(220,220,220,0.45)";
      dctx.beginPath();
      dctx.arc(x, y, r, 0, Math.PI * 2);
      dctx.fill();
      bctx.beginPath();
      bctx.arc(x, y, r, 0, Math.PI * 2);
      bctx.fill();
    }

    const dirtMap = new THREE.CanvasTexture(dirtC);
    dirtMap.wrapS = dirtMap.wrapT = THREE.RepeatWrapping;
    dirtMap.repeat.set(14, 9);
    dirtMap.colorSpace = THREE.SRGBColorSpace;
    dirtMap.anisotropy = maxAniso;

    const dirtBump = new THREE.CanvasTexture(bumpC);
    dirtBump.wrapS = dirtBump.wrapT = THREE.RepeatWrapping;
    dirtBump.repeat.set(14, 9);
    dirtBump.anisotropy = maxAniso;

    // 2. Soft radial puff texture
    const puffC = document.createElement("canvas");
    puffC.width = 128;
    puffC.height = 128;
    const pctx = puffC.getContext("2d");
    const pGrad = pctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    pGrad.addColorStop(0.0, "rgba(255,255,255,1.0)");
    pGrad.addColorStop(0.35, "rgba(255,255,255,0.72)");
    pGrad.addColorStop(0.7, "rgba(255,255,255,0.22)");
    pGrad.addColorStop(1.0, "rgba(255,255,255,0.0)");
    pctx.fillStyle = pGrad;
    pctx.fillRect(0, 0, 128, 128);
    const puffTex = new THREE.CanvasTexture(puffC);
    puffTex.colorSpace = THREE.SRGBColorSpace;

    // 3. Soft oval ground shadow texture
    const shC = document.createElement("canvas");
    shC.width = 128;
    shC.height = 128;
    const sctx = shC.getContext("2d");
    const sGrad = sctx.createRadialGradient(64, 64, 14, 64, 64, 60);
    sGrad.addColorStop(0.0, "rgba(0,0,0,0.85)");
    sGrad.addColorStop(0.6, "rgba(0,0,0,0.42)");
    sGrad.addColorStop(1.0, "rgba(0,0,0,0.0)");
    sctx.fillStyle = sGrad;
    sctx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shC);

    // 4. Perimeter Arcade Sponsor Boards Texture
    const spC = document.createElement("canvas");
    spC.width = 1024;
    spC.height = 128;
    const spctx = spC.getContext("2d");
    const panels = [
      { bg: "#b91c1c", fg: "#fef08a", text: "NITRO PRO" },
      { bg: "#0f172a", fg: "#38bdf8", text: "IRONMAN 4x4" },
      { bg: "#d97706", fg: "#111827", text: "SUPER OFF ROAD" },
      { bg: "#1d4ed8", fg: "#f8fafc", text: "TURBO SHOCKS" },
    ];
    panels.forEach((p, idx) => {
      const x = idx * 256;
      spctx.fillStyle = p.bg;
      spctx.fillRect(x, 0, 256, 128);
      spctx.strokeStyle = "#ffffff";
      spctx.lineWidth = 4;
      spctx.strokeRect(x + 4, 6, 248, 116);
      spctx.fillStyle = p.fg;
      spctx.font = "900 italic 30px system-ui, sans-serif";
      spctx.textAlign = "center";
      spctx.textBaseline = "middle";
      spctx.fillText(p.text, x + 128, 66);
    });
    const sponsorTex = new THREE.CanvasTexture(spC);
    sponsorTex.wrapS = THREE.RepeatWrapping;
    sponsorTex.wrapT = THREE.ClampToEdgeWrapping;
    sponsorTex.repeat.set(4, 1);
    sponsorTex.colorSpace = THREE.SRGBColorSpace;
    sponsorTex.anisotropy = maxAniso;

    // 5. Checkered Start/Finish Line Texture
    const chkC = document.createElement("canvas");
    chkC.width = 512;
    chkC.height = 128;
    const cctx = chkC.getContext("2d");
    const sq = 32;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 16; x++) {
        cctx.fillStyle = (x + y) % 2 === 0 ? "#f8fafc" : "#111827";
        cctx.fillRect(x * sq, y * sq, sq, sq);
      }
    }
    const checkerTex = new THREE.CanvasTexture(chkC);
    checkerTex.colorSpace = THREE.SRGBColorSpace;
    checkerTex.anisotropy = maxAniso;

    // 6. Yellow/Black Hazard Chevron Texture for Jumps
    const chevC = document.createElement("canvas");
    chevC.width = 256;
    chevC.height = 64;
    const hctx = chevC.getContext("2d");
    hctx.fillStyle = "#facc15";
    hctx.fillRect(0, 0, 256, 64);
    hctx.fillStyle = "#18181b";
    for (let i = -64; i < 320; i += 48) {
      hctx.beginPath();
      hctx.moveTo(i, 64);
      hctx.lineTo(i + 24, 64);
      hctx.lineTo(i + 54, 0);
      hctx.lineTo(i + 30, 0);
      hctx.closePath();
      hctx.fill();
    }
    const chevronTex = new THREE.CanvasTexture(chevC);
    chevronTex.wrapS = THREE.RepeatWrapping;
    chevronTex.repeat.set(2, 1);
    chevronTex.colorSpace = THREE.SRGBColorSpace;

    // 7. Painted Track-Direction Chevrons (points DOWN on canvas -> +Z after rotateX(-PI/2))
    const dirC = document.createElement("canvas");
    dirC.width = 256;
    dirC.height = 256;
    const drctx = dirC.getContext("2d");
    drctx.clearRect(0, 0, 256, 256);
    const drawV = (yOff, alpha) => {
      drctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
      drctx.lineWidth = 22;
      drctx.lineCap = "round";
      drctx.lineJoin = "round";
      drctx.beginPath();
      drctx.moveTo(46, yOff);
      drctx.lineTo(128, yOff + 76);
      drctx.lineTo(210, yOff);
      drctx.stroke();
    };
    drawV(34, 0.45);
    drawV(114, 0.85);
    const dirArrowTex = new THREE.CanvasTexture(dirC);
    dirArrowTex.colorSpace = THREE.SRGBColorSpace;
    dirArrowTex.anisotropy = maxAniso;

    // 8. North Wall Jumbotron Banner
    const jumboC = document.createElement("canvas");
    jumboC.width = 1024;
    jumboC.height = 256;
    const jctx = jumboC.getContext("2d");
    const jGrad = jctx.createLinearGradient(0, 0, 1024, 256);
    jGrad.addColorStop(0, "#0f172a");
    jGrad.addColorStop(0.5, "#1e1b4b");
    jGrad.addColorStop(1, "#0f172a");
    jctx.fillStyle = jGrad;
    jctx.fillRect(0, 0, 1024, 256);
    jctx.strokeStyle = "#f59e0b";
    jctx.lineWidth = 10;
    jctx.strokeRect(10, 10, 1004, 236);
    jctx.fillStyle = "#fef08a";
    jctx.font = "900 italic 76px system-ui, sans-serif";
    jctx.textAlign = "center";
    jctx.fillText("SUPER OFF ROAD 3D", 512, 118);
    jctx.fillStyle = "#38bdf8";
    jctx.font = "800 32px system-ui, sans-serif";
    jctx.fillText("STADIUM CHAMPIONSHIP SERIES  •  FOLLOW THE CHEVRONS!", 512, 192);
    const jumbotronTex = new THREE.CanvasTexture(jumboC);
    jumbotronTex.colorSpace = THREE.SRGBColorSpace;

    // 9. Water Ripple Texture
    const watC = document.createElement("canvas");
    watC.width = 256;
    watC.height = 256;
    const wctx = watC.getContext("2d");
    wctx.fillStyle = "#0ea5e9";
    wctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) {
      wctx.strokeStyle = "rgba(224,242,254,0.22)";
      wctx.lineWidth = 2;
      wctx.beginPath();
      wctx.arc(Math.random() * 256, Math.random() * 256, 8 + Math.random() * 26, 0, Math.PI * 2);
      wctx.stroke();
    }
    const waterTex = new THREE.CanvasTexture(watC);
    waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
    waterTex.colorSpace = THREE.SRGBColorSpace;

    return {
      dirtMap,
      dirtBump,
      puffTex,
      shadowTex,
      sponsorTex,
      checkerTex,
      chevronTex,
      dirArrowTex,
      jumbotronTex,
      waterTex,
    };
  }

  _setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0c1428);

    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff8e7 });
    const coolMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
    const warmBounce = new THREE.MeshBasicMaterial({ color: 0x7c4a26 });

    for (const [x, y, z] of [
      [18, 16, 18],
      [-18, 16, 18],
      [18, 16, -18],
      [-18, 16, -18],
    ]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), lightMat);
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    }
    const skyRing = new THREE.Mesh(new THREE.PlaneGeometry(36, 10), coolMat);
    skyRing.position.set(0, 22, 0);
    skyRing.rotation.x = Math.PI / 2;
    envScene.add(skyRing);

    const floorBounce = new THREE.Mesh(new THREE.PlaneGeometry(45, 45), warmBounce);
    floorBounce.position.set(0, -12, 0);
    floorBounce.rotation.x = -Math.PI / 2;
    envScene.add(floorBounce);

    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    pmrem.dispose();
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x5c361c, 0.65);
    this.scene.add(hemi);

    const mainLight = new THREE.DirectionalLight(0xfff5e4, 2.15);
    mainLight.position.set(36, 76, 44);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 2048;
    mainLight.shadow.mapSize.height = 2048;
    mainLight.shadow.camera.near = 18;
    mainLight.shadow.camera.far = 175;
    mainLight.shadow.camera.left = -62;
    mainLight.shadow.camera.right = 62;
    mainLight.shadow.camera.top = 46;
    mainLight.shadow.camera.bottom = -46;
    mainLight.shadow.bias = -0.0004;
    this.scene.add(mainLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    rimLight.position.set(-48, 48, -36);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xfdba74, 0.45);
    fillLight.position.set(-34, 30, 42);
    this.scene.add(fillLight);
  }

  _setupStadiumShell() {
    const shell = new THREE.Group();

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78, metalness: 0.06 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 });
    const standMat = new THREE.MeshStandardMaterial({ color: 0x162033, roughness: 0.88 });
    const redRailMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.2 });
    const sponsorMat = new THREE.MeshStandardMaterial({
      map: this.textures.sponsorTex,
      roughness: 0.4,
      emissive: 0x222222,
      emissiveMap: this.textures.sponsorTex,
      emissiveIntensity: 0.35,
    });

    const walls = [
      { x: 0, z: -ARENA_HALF_Z - 1.25, w: ARENA_HALF_X * 2 + 4.4, d: 2.3, face: "S" },
      { x: 0, z: ARENA_HALF_Z + 1.25, w: ARENA_HALF_X * 2 + 4.4, d: 2.3, face: "N" },
      { x: -ARENA_HALF_X - 1.25, z: 0, w: 2.3, d: ARENA_HALF_Z * 2 + 2.2, face: "E" },
      { x: ARENA_HALF_X + 1.25, z: 0, w: 2.3, d: ARENA_HALF_Z * 2 + 2.2, face: "W" },
    ];
    for (const s of walls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, 2.8, s.d), concreteMat);
      m.position.set(s.x, 1.3, s.z);
      m.receiveShadow = true;
      m.castShadow = true;
      shell.add(m);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.14, 0.38, s.d + 0.14), redRailMat);
      rail.position.set(s.x, 2.85, s.z);
      shell.add(rail);

      const boardLen = s.face === "S" || s.face === "N" ? ARENA_HALF_X * 2 - 2 : ARENA_HALF_Z * 2 - 2;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(boardLen, 2.05), sponsorMat);
      if (s.face === "S") {
        board.position.set(0, 1.45, -ARENA_HALF_Z - 0.04);
      } else if (s.face === "N") {
        board.position.set(0, 1.45, ARENA_HALF_Z + 0.04);
        board.rotation.y = Math.PI;
      } else if (s.face === "E") {
        board.position.set(-ARENA_HALF_X - 0.04, 1.45, 0);
        board.rotation.y = Math.PI / 2;
      } else {
        board.position.set(ARENA_HALF_X + 0.04, 1.45, 0);
        board.rotation.y = -Math.PI / 2;
      }
      shell.add(board);
    }

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 180),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.95 })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.3;
    shell.add(apron);

    const crowdPositions = [];
    for (let tier = 0; tier < 5; tier++) {
      const y = 3.4 + tier * 2.1;
      const offset = 5.4 + tier * 3.1;

      const nStand = new THREE.Mesh(new THREE.BoxGeometry(ARENA_HALF_X * 2 + 16, 2.2, 3.2), standMat);
      nStand.position.set(0, y, -ARENA_HALF_Z - offset);
      shell.add(nStand);

      for (let sx = -52; sx <= 52; sx += 2.3) {
        if (Math.abs(sx) % 18 < 1.8) continue;
        crowdPositions.push([sx + (Math.random() - 0.5) * 0.6, y + 1.55, -ARENA_HALF_Z - offset + 0.5]);
      }

      for (const side of [-1, 1]) {
        const sStand = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, ARENA_HALF_Z * 2 + 8), standMat);
        sStand.position.set(side * (ARENA_HALF_X + offset), y, 0);
        shell.add(sStand);

        for (let sz = -30; sz <= 30; sz += 2.5) {
          if (Math.abs(sz) < 2.2) continue;
          crowdPositions.push([
            side * (ARENA_HALF_X + offset - 0.5),
            y + 1.55,
            sz + (Math.random() - 0.5) * 0.6,
          ]);
        }
      }
    }

    const crowdGeo = new THREE.CapsuleGeometry(0.42, 0.55, 4, 6);
    const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    this.crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdPositions.length);
    const dummy = new THREE.Object3D();
    const palette = [
      new THREE.Color(0xef4444),
      new THREE.Color(0x3b82f6),
      new THREE.Color(0xfacc15),
      new THREE.Color(0x22c55e),
      new THREE.Color(0xf97316),
      new THREE.Color(0xe2e8f0),
      new THREE.Color(0xa855f7),
    ];

    this.crowdBase = crowdPositions.map((pos, idx) => {
      dummy.position.set(pos[0], pos[1], pos[2]);
      dummy.updateMatrix();
      this.crowdMesh.setMatrixAt(idx, dummy.matrix);
      this.crowdMesh.setColorAt(idx, palette[idx % palette.length]);
      return { x: pos[0], y: pos[1], z: pos[2], phase: Math.random() * Math.PI * 2 };
    });
    this.crowdMesh.instanceMatrix.needsUpdate = true;
    this.crowdMesh.instanceColor.needsUpdate = true;
    shell.add(this.crowdMesh);

    const jumboGroup = new THREE.Group();
    jumboGroup.position.set(0, 19.5, -ARENA_HALF_Z - 21);
    const jFrame = new THREE.Mesh(new THREE.BoxGeometry(34, 9.2, 1.8), darkMetalMat);
    jumboGroup.add(jFrame);
    const jScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(32.2, 8.0),
      new THREE.MeshBasicMaterial({ map: this.textures.jumbotronTex })
    );
    jScreen.position.z = 0.96;
    jumboGroup.add(jScreen);
    for (const px of [-11, 11]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.85, 16, 8), darkMetalMat);
      leg.position.set(px, -11, 0);
      jumboGroup.add(leg);
    }
    shell.add(jumboGroup);

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff7ed,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const [cx, cz] of [
      [-ARENA_HALF_X - 5, -ARENA_HALF_Z - 5],
      [ARENA_HALF_X + 5, -ARENA_HALF_Z - 5],
      [-ARENA_HALF_X - 5, ARENA_HALF_Z + 5],
      [ARENA_HALF_X + 5, ARENA_HALF_Z + 5],
    ]) {
      const tower = new THREE.Group();
      tower.position.set(cx, 0, cz);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 31, 8), darkMetalMat);
      mast.position.y = 15.5;
      tower.add(mast);

      const head = new THREE.Group();
      head.position.y = 30.5;
      head.lookAt(-cx * 0.4, 0, -cz * 0.4);
      head.add(new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.2, 1.0), darkMetalMat));

      for (let r = -1; r <= 1; r++) {
        for (let c = -2; c <= 2; c++) {
          const bulb = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), bulbMat);
          bulb.position.set(c * 1.3, r * 0.9, 0.56);
          head.add(bulb);
        }
      }

      const beamGeo = new THREE.ConeGeometry(16, 46, 16, 1, true);
      beamGeo.translate(0, -23, 0);
      beamGeo.rotateX(-Math.PI / 2);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.z = 0.6;
      head.add(beam);

      tower.add(head);
      shell.add(tower);
    }

    this.scene.add(shell);
  }

  /* ==========================================================================
     HIGH-DETAIL 3D TRACK TERRAIN + PAINTED DIRECTION CHEVRONS
     ========================================================================== */
  _disposeObject(obj) {
    obj.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
  }

  buildTrack(track) {
    while (this.trackGroup.children.length > 0) {
      const obj = this.trackGroup.children.pop();
      this._disposeObject(obj);
    }
    this.waterMeshes = [];
    this._clearSkids();

    const w = ARENA_HALF_X * 2 + 4;
    const h = ARENA_HALF_Z * 2 + 4;
    const geo = new THREE.PlaneGeometry(w, h, 144, 96);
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
      const grain = Math.sin(x * 1.4 + z * 1.9) * Math.cos(x * 0.7 - z * 1.1) * 0.035;

      let r, g, b;
      if (surface === "mud") {
        r = 0.24 + grain * 0.5;
        g = 0.14 + grain * 0.35;
        b = 0.08 + grain * 0.25;
      } else if (surface === "water") {
        r = 0.16;
        g = 0.28;
        b = 0.38;
      } else if (surface === "dirt") {
        const rampHighlight = Math.min(0.24, Math.max(0, y) * 0.1);
        const groove = Math.abs(ratio - 0.32) < 0.24 ? -0.075 : 0;
        const outerEdge = ratio > 0.78 ? 0.06 : 0;
        r = track.dirtColor[0] * 1.12 + grain + rampHighlight + groove + outerEdge;
        g = track.dirtColor[1] * 1.12 + grain * 0.8 + rampHighlight + groove + outerEdge * 0.8;
        b = track.dirtColor[2] * 1.08 + grain * 0.5 + rampHighlight * 0.75 + groove * 0.6;
      } else if (surface === "berm") {
        r = track.dirtColor[0] * 0.82 + grain;
        g = track.dirtColor[1] * 0.82 + grain;
        b = track.dirtColor[2] * 0.78;
      } else {
        const stripe = Math.sin(x * 0.55) > 0 ? 0.045 : -0.025;
        r = track.infieldColor[0] + stripe + grain * 0.5;
        g = track.infieldColor[1] + stripe * 1.3 + grain * 0.5;
        b = track.infieldColor[2] + stripe * 0.6 + grain * 0.4;
      }

      colors[i * 3] = Math.min(1, Math.max(0, r));
      colors[i * 3 + 1] = Math.min(1, Math.max(0, g));
      colors[i * 3 + 2] = Math.min(1, Math.max(0, b));
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.textures.dirtMap,
      bumpMap: this.textures.dirtBump,
      bumpScale: 0.42,
      roughness: 0.88,
      metalness: 0.04,
    });
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.trackGroup.add(terrain);

    // Glossy wet mud overlays
    const wetMudMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2212,
      roughness: 0.16,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.15,
      transparent: true,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const m of track.mud) {
      const mg = new THREE.CircleGeometry(1, 28);
      mg.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(mg, wetMudMat);
      const my = getTerrainHeight(track, m.x, m.z);
      mesh.position.set(m.x, my + 0.07, m.z);
      mesh.scale.set(m.rx * 0.92, 1, m.rz * 0.92);
      mesh.rotation.y = m.rot;
      mesh.receiveShadow = true;
      this.trackGroup.add(mesh);
    }

    // Animated water hazards
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      map: this.textures.waterTex,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.82,
    });
    for (const wp of track.water) {
      const wg = new THREE.CircleGeometry(1, 32);
      wg.rotateX(-Math.PI / 2);
      const wm = new THREE.Mesh(wg, waterMat);
      wm.position.set(wp.x, -0.02, wp.z);
      wm.scale.set(wp.rx, 1, wp.rz);
      wm.rotation.y = wp.rot;
      wm.receiveShadow = true;
      this.trackGroup.add(wm);
      this.waterMeshes.push(wm);
    }

    // Painted Directional Chevrons along the racing line so track flow is unmistakable!
    this._buildTrackDirectionChevrons(track);

    // Jump ramps: chevron side boards + bright launch pylons
    const chevMat = new THREE.MeshStandardMaterial({
      map: this.textures.chevronTex,
      roughness: 0.5,
      emissive: 0x422006,
      emissiveIntensity: 0.3,
    });
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0x7c2d12,
      roughness: 0.35,
    });
    for (const j of track.jumps) {
      const yaw = Math.atan2(j.dx, j.dz);
      const sideX = -j.dz * (j.wid * 0.53);
      const sideZ = j.dx * (j.wid * 0.53);

      for (const s of [-1, 1]) {
        const px = j.x + sideX * s;
        const pz = j.z + sideZ * s;
        const py = getTerrainHeight(track, px, pz);

        const board = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, j.h * 0.65 + 0.55, j.len * 0.72),
          chevMat
        );
        board.position.set(px, py + 0.55, pz);
        board.rotation.y = yaw;
        board.castShadow = true;
        board.receiveShadow = true;
        this.trackGroup.add(board);

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 2.5, 8), pylonMat);
        pole.position.set(px, py + 1.25, pz);
        pole.castShadow = true;
        this.trackGroup.add(pole);
      }
    }

    this._buildTrackDelineators(track);
    this._buildInfieldTireIslands(track);
    this._buildStartFinishGantry(track);
  }

  _buildTrackDirectionChevrons(track) {
    const arrowGeo = new THREE.PlaneGeometry(4.4, 4.4);
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({
      map: this.textures.dirArrowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const wps = track.waypoints;
    for (let i = 0; i < wps.length; i++) {
      const a = wps[i];
      const b = wps[(i + 1) % wps.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz);

      // Place a painted guide chevron midpoint between each pair of waypoints
      const mx = a.x + dx * 0.5;
      const mz = a.z + dz * 0.5;
      if (getSurfaceType(track, mx, mz) === "water") continue;

      const my = getTerrainHeight(track, mx, mz);
      const sl = getTerrainSlope(track, mx, mz);
      const m = new THREE.Mesh(arrowGeo, arrowMat);
      m.position.set(mx, my + 0.16, mz);
      m.rotation.order = "YXZ";
      m.rotation.y = yaw;
      m.rotation.x = -Math.atan((sl.sx * dx + sl.sz * dz) / len);
      this.trackGroup.add(m);
    }
  }

  _buildTrackDelineators(track) {
    const postGeo = new THREE.CylinderGeometry(0.16, 0.2, 1.35, 8);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const wps = track.waypoints;

    for (let i = 0; i < wps.length; i++) {
      const a = wps[i];
      const b = wps[(i + 1) % wps.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const rx = -dz / len;
      const rz = dx / len;
      const steps = Math.max(2, Math.floor(len / 9));

      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const mx = a.x + dx * t;
        const mz = a.z + dz * t;
        const w = a.w + (b.w - a.w) * t;

        for (const side of [-1, 1]) {
          const px = mx + rx * side * (w + 1.3);
          const pz = mz + rz * side * (w + 1.3);
          if (Math.abs(px) > ARENA_HALF_X - 2.2 || Math.abs(pz) > ARENA_HALF_Z - 2.2) continue;
          if (getTrackDistance(track, px, pz).ratio < 1.04) continue;

          let nearBarrier = false;
          for (const bar of track.barriers) {
            if (Math.hypot(px - bar.x, pz - bar.z) < bar.r + 1.6) {
              nearBarrier = true;
              break;
            }
          }
          if (nearBarrier) continue;

          const py = getTerrainHeight(track, px, pz);
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(px, py + 0.65, pz);
          post.castShadow = true;

          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.28, 8), stripeMat);
          band.position.y = 0.25;
          post.add(band);
          this.trackGroup.add(post);
        }
      }
    }
  }

  _buildInfieldTireIslands(track) {
    const redTireMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72 });
    const whiteTireMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 });
    const innerMoundMat = new THREE.MeshStandardMaterial({
      color: 0x3f2e21,
      map: this.textures.dirtMap,
      roughness: 0.95,
    });
    const tireGeo = new THREE.TorusGeometry(0.72, 0.34, 8, 14);
    tireGeo.rotateX(Math.PI / 2);

    for (const b of track.barriers) {
      const grp = new THREE.Group();
      const by = getTerrainHeight(track, b.x, b.z);
      grp.position.set(b.x, by, b.z);

      const mound = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r * 0.72, b.r * 0.92, 1.35, 20),
        innerMoundMat
      );
      mound.position.y = 0.65;
      mound.receiveShadow = true;
      mound.castShadow = true;
      grp.add(mound);

      const tireCount = Math.max(10, Math.floor((2 * Math.PI * (b.r - 0.5)) / 1.55));
      const ringR = b.r - 0.65;
      for (let i = 0; i < tireCount; i++) {
        const ang = (i / tireCount) * Math.PI * 2;
        const tx = Math.cos(ang) * ringR;
        const tz = Math.sin(ang) * ringR;
        const mat = i % 2 === 0 ? redTireMat : whiteTireMat;

        for (let stack = 0; stack < 2; stack++) {
          const tire = new THREE.Mesh(tireGeo, mat);
          tire.position.set(tx, 0.38 + stack * 0.68, tz);
          tire.castShadow = true;
          tire.receiveShadow = true;
          grp.add(tire);
        }
      }

      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r * 0.34, b.r * 0.34, 2.2, 16),
        new THREE.MeshStandardMaterial({ map: this.textures.sponsorTex, roughness: 0.4 })
      );
      drum.position.y = 1.9;
      drum.castShadow = true;
      grp.add(drum);

      this.trackGroup.add(grp);
    }
  }

  _buildStartFinishGantry(track) {
    const wp0 = track.waypoints[0];
    const wp1 = track.waypoints[1];
    const angle = Math.atan2(wp1.x - wp0.x, wp1.z - wp0.z);
    const gy = getTerrainHeight(track, wp0.x, wp0.z);

    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(wp0.w * 1.92, 3.0),
      new THREE.MeshStandardMaterial({
        map: this.textures.checkerTex,
        roughness: 0.8,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = -angle;
    strip.position.set(wp0.x, gy + 0.12, wp0.z);
    strip.receiveShadow = true;
    this.trackGroup.add(strip);

    const arch = new THREE.Group();
    arch.position.set(wp0.x, gy, wp0.z);
    arch.rotation.y = angle;

    const steelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.65, roughness: 0.3 });
    const bannerMat = new THREE.MeshStandardMaterial({
      map: this.textures.sponsorTex,
      roughness: 0.35,
      emissive: 0x331100,
      emissiveIntensity: 0.4,
    });

    const halfSpan = wp0.w * 1.02;
    for (const side of [-1, 1]) {
      const px = side * halfSpan;
      for (const lz of [-0.45, 0.45]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 8.2, 8), steelMat);
        leg.position.set(px, 4.1, lz);
        leg.castShadow = true;
        arch.add(leg);
      }
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 1.5), steelMat);
      base.position.set(px, 0.3, 0);
      arch.add(base);
    }

    const header = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 1.8, 1.9, 1.1), bannerMat);
    header.position.set(0, 7.6, 0);
    header.castShadow = true;
    arch.add(header);

    [0xef4444, 0xfacc15, 0x22c55e, 0xfacc15, 0xef4444].forEach((col, i) => {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 8, 8),
        new THREE.MeshBasicMaterial({ color: col })
      );
      lamp.position.set((i - 2) * 2.2, 6.45, 0.4);
      arch.add(lamp);
    });

    this.trackGroup.add(arch);
  }

  /* ==========================================================================
     SCULPTED BAJA TROPHY TRUCKS + FIXED FORWARD HEADLIGHTS + 3D GUIDE ARROWS
     ========================================================================== */
  _createTrophyBodyGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-2.12, 0.88);
    shape.lineTo(-1.82, 0.88);
    shape.quadraticCurveTo(-1.72, 1.34, -1.25, 1.34);
    shape.quadraticCurveTo(-0.78, 1.34, -0.68, 0.88);
    shape.lineTo(0.68, 0.88);
    shape.quadraticCurveTo(0.78, 1.34, 1.25, 1.34);
    shape.quadraticCurveTo(1.72, 1.34, 1.82, 0.88);
    shape.lineTo(2.14, 0.96);
    shape.lineTo(2.16, 1.32);
    shape.quadraticCurveTo(1.96, 1.48, 0.92, 1.56);
    shape.lineTo(0.42, 2.08);
    shape.lineTo(-0.44, 2.08);
    shape.lineTo(-0.68, 1.54);
    shape.lineTo(-2.08, 1.48);
    shape.lineTo(-2.12, 0.88);

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: 1.82,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.1,
      bevelSegments: 3,
      curveSegments: 8,
    });
    extrude.translate(0, 0, -0.91);
    extrude.rotateY(-Math.PI / 2);
    extrude.computeVertexNormals();
    return extrude;
  }

  _createKnobbyWheel(accentColor) {
    const pivot = new THREE.Group();
    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.88, metalness: 0.05 });
    const alloyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.22 });
    const beadlockMat = new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.45, roughness: 0.3 });

    const tireGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.56, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, rubberMat);
    tire.castShadow = true;
    spinGroup.add(tire);

    const lugGeo = new THREE.BoxGeometry(0.58, 0.12, 0.14);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, rubberMat);
      lug.position.set(0, Math.cos(ang) * 0.64, Math.sin(ang) * 0.64);
      lug.rotation.x = -ang;
      spinGroup.add(lug);
    }

    const rimGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.59, 12);
    rimGeo.rotateZ(Math.PI / 2);
    spinGroup.add(new THREE.Mesh(rimGeo, alloyMat));

    const ringGeo = new THREE.TorusGeometry(0.36, 0.055, 6, 14);
    ringGeo.rotateY(Math.PI / 2);
    const outerRing = new THREE.Mesh(ringGeo, beadlockMat);
    outerRing.position.x = 0.29;
    spinGroup.add(outerRing);
    const innerRing = outerRing.clone();
    innerRing.position.x = -0.29;
    spinGroup.add(innerRing);

    return { pivot, spinGroup };
  }

  _createGuideArrow(colorHex) {
    // World-aligned 3D floating arrow pointing straight along +Z toward next checkpoint
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 1.05), mat);
    shaft.position.z = -0.35;
    const tipGeo = new THREE.ConeGeometry(0.62, 1.05, 4);
    tipGeo.rotateX(Math.PI / 2); // Apex points along +Z
    const tip = new THREE.Mesh(tipGeo, mat);
    tip.position.z = 0.65;

    grp.add(shaft, tip);
    grp.visible = false;
    this.scene.add(grp);
    return { grp, mat, baseColor: colorHex };
  }

  _setupWaypointBeacon() {
    // Ground-level glowing target beacon shown at nextCheckpoint when a local driver is lost!
    const grp = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.6, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.8, 12, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beam.position.y = 6;
    grp.add(ring, beam);
    grp.visible = false;
    this.scene.add(grp);
    this.waypointBeacon = { grp, ring, ringMat };
  }

  _setupTrucks() {
    const bodyGeo = this._createTrophyBodyGeometry();

    const darkFrameMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65, metalness: 0.35 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.9, roughness: 0.15 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1220, roughness: 0.08, metalness: 0.25, clearcoat: 1.0 });
    const headlightConeMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.15,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (const def of TRUCK_DEFS) {
      const root = new THREE.Group();
      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      const paintMat = new THREE.MeshPhysicalMaterial({
        color: def.color,
        roughness: 0.26,
        metalness: 0.34,
        clearcoat: 0.92,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.35,
      });

      const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      bodyGroup.add(bodyMesh);

      const skid = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.16, 0.85), chromeMat);
      skid.position.set(0, 0.78, 1.98);
      skid.rotation.x = -0.45;
      bodyGroup.add(skid);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.32, 3.3), darkFrameMat);
      frame.position.set(0, 0.78, 0);
      bodyGroup.add(frame);

      if (def.slot === 3) {
        [0xdc2626, 0xf97316, 0xfacc15].forEach((col, i) => {
          const s = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 0.05, 1.25),
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.25 })
          );
          s.position.set((i - 1) * 0.25, 1.56, 1.48);
          s.rotation.x = 0.12;
          bodyGroup.add(s);
        });
      } else {
        const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 });
        for (const sx of [-0.26, 0.26]) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.25), stripeMat);
          s.position.set(sx, 1.56, 1.48);
          s.rotation.x = 0.12;
          bodyGroup.add(s);
        }
      }

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.68, 0.1), glassMat);
      windshield.position.set(0, 1.84, 0.72);
      windshield.rotation.x = -0.74;
      bodyGroup.add(windshield);

      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.44, 0.92), glassMat);
      sideGlass.position.set(0, 1.84, 0.02);
      bodyGroup.add(sideGlass);

      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.65), darkFrameMat);
      scoop.position.set(0, 1.61, 1.38);
      bodyGroup.add(scoop);

      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.34, 0.14), darkFrameMat);
      grille.position.set(0, 1.22, 2.22);
      bodyGroup.add(grille);

      // FIXED: Forward-projecting LED Headlight Cones (+Z toward the dirt ahead!)
      const ledMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
      for (const hx of [-0.66, 0.66]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.16), ledMat);
        hl.position.set(hx, 1.25, 2.24);
        bodyGroup.add(hl);

        const coneGeo = new THREE.ConeGeometry(1.3, 6.2, 10, 1, true);
        coneGeo.translate(0, -3.1, 0); // Apex at origin (lamp), wide base at y = -6.2
        coneGeo.rotateX(-Math.PI / 2); // Wide base now extends FORWARD along +Z!
        const cone = new THREE.Mesh(coneGeo, headlightConeMat);
        cone.position.set(hx, 1.22, 2.3);
        cone.rotation.x = 0.16; // Gently angled downward onto the track
        bodyGroup.add(cone);
      }

      const lightBarHousing = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.18), darkFrameMat);
      lightBarHousing.position.set(0, 2.22, 0.34);
      bodyGroup.add(lightBarHousing);
      const lightBarGlow = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.08, 0.1), ledMat);
      lightBarGlow.position.set(0, 2.22, 0.42);
      bodyGroup.add(lightBarGlow);

      const cageMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
      for (const cx of [-0.74, 0.74]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.55, 8), cageMat);
        strut.position.set(cx, 1.82, -1.25);
        strut.rotation.x = -1.12;
        bodyGroup.add(strut);
      }
      const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.52, 8), cageMat);
      crossBar.rotation.z = Math.PI / 2;
      crossBar.position.set(0, 2.08, -0.58);
      bodyGroup.add(crossBar);

      const spare = new THREE.Mesh(
        new THREE.CylinderGeometry(0.54, 0.54, 0.42, 14),
        new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
      );
      spare.position.set(0, 1.58, -1.48);
      spare.rotation.x = 0.48;
      spare.castShadow = true;
      bodyGroup.add(spare);

      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
      for (const tx of [-0.75, 0.75]) {
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.12), tailMat);
        tl.position.set(tx, 1.24, -2.22);
        bodyGroup.add(tl);
      }
      for (const ex of [-0.52, 0.52]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.55, 8), chromeMat);
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(ex, 0.94, -2.28);
        bodyGroup.add(pipe);
      }

      const shockMat = new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.color,
        emissiveIntensity: 0.22,
        metalness: 0.6,
        roughness: 0.3,
      });
      const wheels = [];
      for (const [wx, wy, wz, isFront] of [
        [-1.22, 0.64, 1.25, true],
        [1.22, 0.64, 1.25, true],
        [-1.22, 0.64, -1.25, false],
        [1.22, 0.64, -1.25, false],
      ]) {
        const w = this._createKnobbyWheel(def.color);
        w.pivot.position.set(wx, wy, wz);
        root.add(w.pivot);
        wheels.push({ pivot: w.pivot, spinGroup: w.spinGroup, isFront, baseY: wy });

        const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.75, 6), shockMat);
        shock.position.set(wx * 0.76, 1.02, wz);
        shock.rotation.z = wx > 0 ? 0.38 : -0.38;
        bodyGroup.add(shock);
      }

      const flameGroup = new THREE.Group();
      const outerFlameMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const innerFlameMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      for (const ex of [-0.52, 0.52]) {
        const outer = new THREE.Mesh(new THREE.ConeGeometry(0.38, 3.0, 10), outerFlameMat);
        outer.rotation.x = -Math.PI / 2;
        outer.position.set(ex, 0.94, -3.7);
        flameGroup.add(outer);

        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.7, 8), innerFlameMat);
        inner.rotation.x = -Math.PI / 2;
        inner.position.set(ex, 0.94, -3.1);
        flameGroup.add(inner);
      }

      const nitroLight = new THREE.PointLight(0x38bdf8, 0, 18);
      nitroLight.position.set(0, 1.3, -3.0);
      flameGroup.add(nitroLight);
      flameGroup.visible = false;
      bodyGroup.add(flameGroup);

      const shadowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 5.4),
        new THREE.MeshBasicMaterial({
          map: this.textures.shadowTex,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
        })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      this.scene.add(shadowDisc);

      const guideArrow = this._createGuideArrow(def.color);

      this.scene.add(root);
      this.truckMeshes.push({
        root,
        bodyGroup,
        wheels,
        flameGroup,
        nitroLight,
        shadowDisc,
        guideArrow,
      });
    }
  }

  syncPickups(pickups, track, time) {
    while (this.pickupMeshes.length < pickups.length) {
      const grp = new THREE.Group();
      const nitroGroup = new THREE.Group();
      const bottle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.5, 1.45, 14),
        new THREE.MeshPhysicalMaterial({
          color: 0x0284c7,
          emissive: 0x0369a1,
          emissiveIntensity: 0.9,
          metalness: 0.6,
          roughness: 0.18,
          clearcoat: 1.0,
        })
      );
      const nozzle = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.5, 10),
        new THREE.MeshBasicMaterial({ color: 0xf97316 })
      );
      nozzle.position.y = 0.95;
      nitroGroup.add(bottle, nozzle);

      const cashMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.85, 0),
        new THREE.MeshPhysicalMaterial({
          color: 0x22c55e,
          emissive: 0x15803d,
          emissiveIntensity: 0.85,
          metalness: 0.5,
          roughness: 0.15,
          clearcoat: 1.0,
        })
      );

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.35, 20),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.9;

      grp.add(nitroGroup, cashMesh, halo);
      this.scene.add(grp);
      this.pickupMeshes.push({ grp, nitroGroup, cashMesh, halo });
    }

    for (let i = 0; i < this.pickupMeshes.length; i++) {
      const pm = this.pickupMeshes[i];
      const p = pickups[i];
      if (!p || !p.active) {
        pm.grp.visible = false;
        continue;
      }
      pm.grp.visible = true;
      pm.nitroGroup.visible = p.kind === "nitro";
      pm.cashMesh.visible = p.kind === "cash";
      const gy = getTerrainHeight(track, p.x, p.z);
      pm.grp.position.set(p.x, gy + 1.3 + Math.sin(time * 4.5 + i) * 0.28, p.z);
      pm.grp.rotation.y = time * 2.8 + i;
      pm.halo.scale.setScalar(0.9 + Math.sin(time * 6 + i) * 0.14);
    }
  }

  _setupParticlePool() {
    for (let i = 0; i < 200; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.puffTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.particles.push({
        sprite,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
        grow: 1.4,
        gravity: 8,
      });
    }
    this.particleCursor = 0;
  }

  spawnParticle(x, y, z, vx, vy, vz, colorHex, scale = 1.4, life = 0.55, additive = false, gravity = 6) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.sprite.position.set(x, y, z);
    p.sprite.material.color.setHex(colorHex);
    p.sprite.material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.sprite.material.opacity = additive ? 0.95 : 0.72;
    p.sprite.scale.setScalar(scale);
    p.sprite.visible = true;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = life;
    p.maxLife = life;
    p.baseScale = scale;
    p.grow = additive ? 0.6 : 1.75;
    p.gravity = gravity;
  }

  _setupSkidPool() {
    const geo = new THREE.PlaneGeometry(0.55, 1.35);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 180; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x2b170b,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.scene.add(m);
      this.skids.push(m);
    }
  }

  _clearSkids() {
    for (const s of this.skids) s.visible = false;
    this.skidCursor = 0;
  }

  _dropSkidMark(x, z, angle, track, isMud) {
    const s = this.skids[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % this.skids.length;
    const gy = getTerrainHeight(track, x, z);
    const sl = getTerrainSlope(track, x, z);
    s.position.set(x, gy + 0.08, z);
    s.rotation.set(0, angle, 0);
    s.rotation.x = -Math.atan(sl.sx * Math.sin(angle) + sl.sz * Math.cos(angle));
    s.material.color.setHex(isMud ? 0x1c0f07 : 0x3b2212);
    s.material.opacity = isMud ? 0.45 : 0.28;
    s.visible = true;
  }

  emitTruckFX(truck, track) {
    const speed = Math.hypot(truck.vx, truck.vz);
    const fx = Math.sin(truck.angle);
    const fz = Math.cos(truck.angle);
    const rx = fz;
    const rz = -fx;

    const bx = truck.x - fx * 2.05;
    const bz = truck.z - fz * 2.05;

    if (truck.nitroTimer > 0) {
      for (let i = 0; i < 2; i++) {
        this.spawnParticle(
          bx + (Math.random() - 0.5) * 0.9,
          truck.y + 0.95,
          bz + (Math.random() - 0.5) * 0.9,
          -fx * 11 + (Math.random() - 0.5) * 3,
          1.2 + Math.random() * 2.0,
          -fz * 11 + (Math.random() - 0.5) * 3,
          Math.random() > 0.35 ? 0xf97316 : 0x38bdf8,
          1.55,
          0.32,
          true,
          -2
        );
      }
    }

    if (truck.grounded && speed > 6.5) {
      const latSpeed = Math.abs(truck.vx * rx + truck.vz * rz);
      const drifting = latSpeed > 4.2 || truck.nitroTimer > 0 || truck.surface === "mud";

      if (drifting && Math.random() < 0.45) {
        for (const side of [-1.1, 1.1]) {
          this._dropSkidMark(bx + rx * side, bz + rz * side, truck.angle, track, truck.surface === "mud");
        }
      }

      if (Math.random() < (drifting ? 0.85 : 0.45)) {
        let col = 0xc99668;
        let sc = 1.65;
        let grav = 3.5;
        if (truck.surface === "mud") {
          col = 0x452613;
          sc = 1.5;
          grav = 11;
        } else if (truck.surface === "water") {
          col = 0xe0f2fe;
          sc = 1.8;
          grav = 9;
        }
        const side = Math.random() > 0.5 ? 1.05 : -1.05;
        this.spawnParticle(
          bx + rx * side + (Math.random() - 0.5) * 0.5,
          truck.y + 0.42,
          bz + rz * side + (Math.random() - 0.5) * 0.5,
          -fx * 2.5 + (Math.random() - 0.5) * 3.5,
          1.8 + Math.random() * 2.5,
          -fz * 2.5 + (Math.random() - 0.5) * 3.5,
          col,
          sc,
          0.62,
          false,
          grav
        );
      }
    }
  }

  emitBurst(x, y, z, colorHex, count = 12) {
    const additive = colorHex === 0x38bdf8 || colorHex === 0xfef08a || colorHex === 0x22c55e;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 7.5;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(a) * spd,
        2.8 + Math.random() * 5.2,
        Math.sin(a) * spd,
        colorHex,
        additive ? 1.4 : 2.1,
        0.52,
        additive,
        additive ? 5 : 8
      );
    }
  }

  update(trucks, track, pickups, dt, time, isDemo, focusTruck, localSlots = null) {
    if (this.crowdMesh && this.crowdBase.length > 0) {
      const dummy = new THREE.Object3D();
      for (let i = 0; i < this.crowdBase.length; i += 2) {
        const b = this.crowdBase[i];
        const hop = Math.max(0, Math.sin(time * 4.5 + b.phase)) * 0.35;
        dummy.position.set(b.x, b.y + hop, b.z);
        dummy.updateMatrix();
        this.crowdMesh.setMatrixAt(i, dummy.matrix);
      }
      this.crowdMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.textures.waterTex) {
      this.textures.waterTex.offset.x = time * 0.04;
      this.textures.waterTex.offset.y = time * 0.025;
    }

    let lostLocalTruck = null;
    const localSet = localSlots ? new Set(localSlots) : new Set(focusTruck ? [focusTruck.slot] : []);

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
        w.spinGroup.rotation.x = t.wheelSpin;
        w.pivot.position.y = w.baseY + (t.grounded ? 0 : -0.18);
      }

      const boosting = t.nitroTimer > 0;
      tm.flameGroup.visible = boosting;
      if (boosting) {
        const flicker = 0.8 + Math.random() * 0.55;
        tm.flameGroup.scale.set(1, 1, flicker);
        tm.nitroLight.intensity = 7.5 * flicker;
      } else {
        tm.nitroLight.intensity = 0;
      }

      const gy = getTerrainHeight(track, t.x, t.z);
      const alt = Math.max(0, t.y - gy);
      tm.shadowDisc.position.set(t.x, gy + 0.09, t.z);
      tm.shadowDisc.rotation.z = t.angle;
      const sScale = Math.max(0.45, 1.0 - alt * 0.075);
      tm.shadowDisc.scale.setScalar(sScale);
      tm.shadowDisc.material.opacity = Math.max(0.14, 0.65 - alt * 0.06);

      // Floating 3D Directional Guide Arrow for local human players (and ANY lost driver!)
      const showGuide = !isDemo && !t.finished && (localSet.has(t.slot) || t.wrongWay);
      tm.guideArrow.grp.visible = showGuide;
      if (showGuide) {
        const wp = track.waypoints[t.nextCheckpoint % track.waypoints.length];
        const toAngle = Math.atan2(wp.x - t.x, wp.z - t.z);
        const bob = Math.sin(time * (t.wrongWay ? 11 : 4.5)) * 0.25;
        tm.guideArrow.grp.position.set(t.x, t.y + 3.45 + bob, t.z);
        tm.guideArrow.grp.rotation.y = toAngle;

        if (t.wrongWay) {
          const pulse = 1.35 + Math.sin(time * 14) * 0.22;
          tm.guideArrow.grp.scale.setScalar(pulse);
          tm.guideArrow.mat.color.setHex(Math.sin(time * 16) > 0 ? 0xff2222 : 0xfacc15);
          tm.guideArrow.mat.opacity = 1.0;
          if (localSet.has(t.slot)) lostLocalTruck = t;
        } else {
          tm.guideArrow.grp.scale.setScalar(0.95);
          tm.guideArrow.mat.color.setHex(tm.guideArrow.baseColor);
          tm.guideArrow.mat.opacity = 0.78;
        }
      }

      this.emitTruckFX(t, track);
    }

    // Light up ground waypoint target beacon whenever a local driver is turned around!
    if (this.waypointBeacon) {
      if (lostLocalTruck) {
        const wp = track.waypoints[lostLocalTruck.nextCheckpoint % track.waypoints.length];
        const wy = getTerrainHeight(track, wp.x, wp.z);
        this.waypointBeacon.grp.visible = true;
        this.waypointBeacon.grp.position.set(wp.x, wy + 0.18, wp.z);
        const s = 1.0 + Math.sin(time * 9) * 0.18;
        this.waypointBeacon.ring.scale.setScalar(s);
      } else {
        this.waypointBeacon.grp.visible = false;
      }
    }

    this.syncPickups(pickups, track, time);

    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      p.sprite.material.opacity = ratio * 0.78;
      p.sprite.scale.setScalar(p.baseScale * (1 + (1 - ratio) * p.grow));
    }

    this.shake = Math.max(0, this.shake - dt * 2.8);
    const sx = (Math.random() - 0.5) * this.shake * 1.4;
    const sy = (Math.random() - 0.5) * this.shake * 1.4;

    if (isDemo) {
      this.demoAngle += dt * 0.14;
      this.camera.position.set(Math.sin(this.demoAngle) * 76, 42, Math.cos(this.demoAngle) * 72);
      this.camera.lookAt(0, 1, 0);
    } else if (this.camMode === 0 || !focusTruck) {
      const aspect = window.innerWidth / window.innerHeight;
      const zoomDist = aspect < 1.35 ? 1.26 : 1.0;
      const targetPos = new THREE.Vector3(sx, 82 * zoomDist + sy, 64 * zoomDist);
      this.camera.position.lerp(targetPos, Math.min(1, dt * 6));
      this.camLookAt.lerp(new THREE.Vector3(sx * 0.3, -1, 1.5), Math.min(1, dt * 8));
      this.camera.lookAt(this.camLookAt);
    } else if (this.camMode === 1) {
      const desired = new THREE.Vector3(
        focusTruck.x * 0.48 + focusTruck.vx * 0.18 + sx,
        50 + sy,
        focusTruck.z * 0.48 + focusTruck.vz * 0.18 + 44
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 5));
      this.camLookAt.lerp(
        new THREE.Vector3(focusTruck.x * 0.45, focusTruck.y * 0.3, focusTruck.z * 0.45),
        Math.min(1, dt * 7)
      );
      this.camera.lookAt(this.camLookAt);
    } else {
      const fx = Math.sin(focusTruck.angle);
      const fz = Math.cos(focusTruck.angle);
      const boostPull = focusTruck.nitroTimer > 0 ? 2.4 : 0;
      const desired = new THREE.Vector3(
        focusTruck.x - fx * (13.5 + boostPull) + sx,
        focusTruck.y + 6.8 + sy,
        focusTruck.z - fz * (13.5 + boostPull)
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 7.5));
      this.camLookAt.lerp(
        new THREE.Vector3(focusTruck.x + fx * 6, focusTruck.y + 1.4, focusTruck.z + fz * 6),
        Math.min(1, dt * 10)
      );
      this.camera.lookAt(this.camLookAt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}
