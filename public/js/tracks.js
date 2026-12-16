export const ARENA_HALF_X = 52;
export const ARENA_HALF_Z = 33;

export const TRUCK_DEFS = [
  { slot: 0, label: "RED", color: 0xe62e2d, css: "#ef4444", aiName: "RED VIPER" },
  { slot: 1, label: "BLUE", color: 0x2563eb, css: "#3b82f6", aiName: "BLUE THUNDER" },
  { slot: 2, label: "YELLOW", color: 0xeab308, css: "#eab308", aiName: "GOLD RUSH" },
  { slot: 3, label: "IRONMAN", color: 0xdbe4ee, css: "#cbd5e1", aiName: "IRONMAN IVAN" },
];

export const TRACKS = [
  {
    name: "FANDANGO BOWL",
    laps: 4,
    dirtColor: [0.64, 0.37, 0.21],
    infieldColor: [0.27, 0.33, 0.21],
    waypoints: [
      { x: 0, z: 22, w: 9.2 },
      { x: 26, z: 22, w: 9.0 },
      { x: 40, z: 12, w: 8.8 },
      { x: 40, z: -12, w: 8.8 },
      { x: 25, z: -22, w: 9.0 },
      { x: 4, z: -18, w: 8.8 },
      { x: -8, z: -6, w: 8.6 },
      { x: -24, z: -21, w: 9.0 },
      { x: -40, z: -12, w: 8.8 },
      { x: -40, z: 12, w: 8.8 },
      { x: -25, z: 22, w: 9.0 },
    ],
    jumps: [
      { x: 16, z: 22, dx: 1, dz: 0, len: 10, wid: 9, h: 2.3 },
      { x: 40, z: 0, dx: 0, dz: -1, len: 9, wid: 8.5, h: 2.0 },
      { x: -40, z: 0, dx: 0, dz: 1, len: 9, wid: 8.5, h: 2.1 },
    ],
    bumps: [
      { x: 18, z: -21, r: 4.5, h: 0.75 },
      { x: 11, z: -19, r: 4.0, h: 0.7 },
      { x: -16, z: 22, r: 4.2, h: 0.65 },
    ],
    mud: [
      { x: -20, z: -19, rx: 8.5, rz: 4.8, rot: 0.35 },
      { x: 30, z: -18, rx: 7.0, rz: 4.5, rot: -0.4 },
    ],
    water: [
      { x: -7, z: -6, rx: 6.5, rz: 5.0, rot: 0.2 },
    ],
    barriers: [
      { x: 16, z: 2, r: 7.2 },
      { x: -24, z: 5, r: 6.0 },
    ],
  },
  {
    name: "IRONMAN CANYON",
    laps: 4,
    dirtColor: [0.68, 0.34, 0.19],
    infieldColor: [0.36, 0.25, 0.17],
    waypoints: [
      { x: -6, z: 23, w: 8.8 },
      { x: 24, z: 23, w: 8.6 },
      { x: 41, z: 13, w: 8.5 },
      { x: 39, z: -4, w: 8.4 },
      { x: 16, z: -4, w: 8.2 },
      { x: 14, z: -21, w: 8.4 },
      { x: 38, z: -23, w: 8.5 },
      { x: 0, z: -24, w: 8.6 },
      { x: -34, z: -21, w: 8.8 },
      { x: -41, z: -4, w: 8.6 },
      { x: -16, z: 2, w: 8.4 },
      { x: -38, z: 16, w: 8.6 },
    ],
    jumps: [
      { x: 12, z: 23, dx: 1, dz: 0, len: 10, wid: 8.5, h: 2.5 },
      { x: -14, z: -22.5, dx: -1, dz: 0, len: 10, wid: 8.5, h: 2.6 },
      { x: -26, z: -1, dx: 0.95, dz: 0.25, len: 8.5, wid: 7.5, h: 1.9 },
    ],
    bumps: [
      { x: 28, z: -4, r: 4.2, h: 0.85 },
      { x: 22, z: -4, r: 4.0, h: 0.85 },
      { x: -27, z: 12, r: 4.5, h: 0.75 },
    ],
    mud: [
      { x: 36, z: 4, rx: 6.5, rz: 5.5, rot: 0.1 },
      { x: -38, z: -12, rx: 7.0, rz: 5.5, rot: -0.25 },
      { x: 15, z: -13, rx: 5.8, rz: 5.0, rot: 0 },
    ],
    water: [
      { x: -20, z: 19, rx: 7.2, rz: 4.5, rot: -0.2 },
    ],
    barriers: [
      { x: 28, z: 9, r: 4.6 },
      { x: -3, z: 11, r: 4.8 },
      { x: -5, z: -11, r: 5.2 },
    ],
  },
  {
    name: "THUNDER FIGURE-8",
    laps: 4,
    dirtColor: [0.58, 0.36, 0.22],
    infieldColor: [0.22, 0.28, 0.24],
    waypoints: [
      { x: -12, z: 12, w: 9.2 },
      { x: 0, z: 0, w: 10.2 },
      { x: 18, z: -18, w: 9.0 },
      { x: 38, z: -18, w: 8.8 },
      { x: 42, z: 0, w: 8.8 },
      { x: 38, z: 18, w: 8.8 },
      { x: 18, z: 18, w: 9.0 },
      { x: 0, z: 0, w: 10.2 },
      { x: -18, z: -18, w: 9.0 },
      { x: -38, z: -18, w: 8.8 },
      { x: -42, z: 0, w: 8.8 },
      { x: -38, z: 18, w: 8.8 },
    ],
    jumps: [
      { x: 42, z: 0, dx: 0, dz: 1, len: 10, wid: 8.8, h: 2.5 },
      { x: -42, z: 0, dx: 0, dz: 1, len: 10, wid: 8.8, h: 2.5 },
      { x: 28, z: -18, dx: 1, dz: 0, len: 9, wid: 8.5, h: 2.0 },
      { x: -28, z: -18, dx: -1, dz: 0, len: 9, wid: 8.5, h: 2.0 },
    ],
    bumps: [
      { x: 28, z: 18, r: 4.5, h: 0.75 },
      { x: -28, z: 18, r: 4.5, h: 0.75 },
    ],
    mud: [
      { x: 11, z: 11, rx: 6.2, rz: 4.2, rot: -0.75 },
      { x: -11, z: -11, rx: 6.2, rz: 4.2, rot: -0.75 },
    ],
    water: [
      { x: 0, z: 0, rx: 5.5, rz: 5.5, rot: 0 },
    ],
    barriers: [
      { x: 28, z: 0, r: 6.8 },
      { x: -28, z: 0, r: 6.8 },
    ],
  },
];

// Distance from point (x, z) to line segment AB
function distToSegment(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const c1 = wx * vx + wz * vz;
  if (c1 <= 0) return Math.hypot(px - ax, pz - az);
  const c2 = vx * vx + vz * vz;
  if (c2 <= c1) return Math.hypot(px - bx, pz - bz);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

function inEllipse(x, z, e) {
  const dx = x - e.x;
  const dz = z - e.z;
  const c = Math.cos(-e.rot);
  const s = Math.sin(-e.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const n = (lx * lx) / (e.rx * e.rx) + (lz * lz) / (e.rz * e.rz);
  return n <= 1.0 ? 1.0 - n : 0;
}

export function getTrackDistance(track, x, z) {
  const wps = track.waypoints;
  let minRatio = 999;
  let minDist = 999;
  for (let i = 0; i < wps.length; i++) {
    const a = wps[i];
    const b = wps[(i + 1) % wps.length];
    const d = distToSegment(x, z, a.x, a.z, b.x, b.z);
    const avgW = (a.w + b.w) * 0.5;
    const ratio = d / avgW;
    if (ratio < minRatio) {
      minRatio = ratio;
      minDist = d;
    }
  }
  return { dist: minDist, ratio: minRatio };
}

export function getSurfaceType(track, x, z) {
  for (const w of track.water) {
    if (inEllipse(x, z, w) > 0) return "water";
  }
  for (const m of track.mud) {
    if (inEllipse(x, z, m) > 0) return "mud";
  }
  const { ratio } = getTrackDistance(track, x, z);
  if (ratio <= 1.0) return "dirt";
  if (ratio <= 1.25) return "berm";
  return "offtrack";
}

export function getTerrainHeight(track, x, z) {
  let y = 0;

  // Gentle outer stadium banking near walls
  const edgeX = Math.max(0, Math.abs(x) - (ARENA_HALF_X - 5));
  const edgeZ = Math.max(0, Math.abs(z) - (ARENA_HALF_Z - 5));
  y += (edgeX * edgeX + edgeZ * edgeZ) * 0.035;

  // Tabletop dirt jumps (raised cosine profile aligned along dx,dz)
  for (const j of track.jumps) {
    const rx = x - j.x;
    const rz = z - j.z;
    const along = rx * j.dx + rz * j.dz;
    const across = -rx * j.dz + rz * j.dx;
    const halfL = j.len * 0.5;
    const halfW = j.wid * 0.5;
    if (Math.abs(along) < halfL && Math.abs(across) < halfW) {
      const fL = 0.5 * (1 + Math.cos((Math.PI * along) / halfL));
      const fW = 0.5 * (1 + Math.cos((Math.PI * across) / halfW));
      y += j.h * fL * Math.pow(fW, 0.5);
    }
  }

  // Washboard mogul bumps
  for (const b of track.bumps) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.r) {
      y += b.h * 0.5 * (1 + Math.cos((Math.PI * d) / b.r));
    }
  }

  // Slight water puddle basin dip
  for (const w of track.water) {
    const f = inEllipse(x, z, w);
    if (f > 0) y -= 0.42 * f;
  }

  // Slight mud rut dip
  for (const m of track.mud) {
    const f = inEllipse(x, z, m);
    if (f > 0) y -= 0.16 * f;
  }

  // Subtle dirt undulation
  y += Math.sin(x * 0.16) * Math.cos(z * 0.19) * 0.12;
  return y;
}

export function getTerrainSlope(track, x, z) {
  const e = 0.45;
  const hx1 = getTerrainHeight(track, x + e, z);
  const hx0 = getTerrainHeight(track, x - e, z);
  const hz1 = getTerrainHeight(track, x, z + e);
  const hz0 = getTerrainHeight(track, x, z - e);
  return {
    sx: (hx1 - hx0) / (2 * e),
    sz: (hz1 - hz0) / (2 * e),
  };
}

export function getStartGrid(track) {
  const wp0 = track.waypoints[0];
  const wp1 = track.waypoints[1];
  const dx = wp1.x - wp0.x;
  const dz = wp1.z - wp0.z;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  const angle = Math.atan2(fx, fz);

  // Classic staggered 2x2 stadium starting grid behind the finish line
  const offsets = [
    { back: 3.5, side: -2.4 },
    { back: 3.5, side: 2.4 },
    { back: 8.0, side: -2.4 },
    { back: 8.0, side: 2.4 },
  ];

  return offsets.map((o) => {
    const x = wp0.x - fx * o.back + rx * o.side;
    const z = wp0.z - fz * o.back + rz * o.side;
    return { x, z, y: getTerrainHeight(track, x, z), angle };
  });
}
