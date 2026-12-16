import {
  ARENA_HALF_X,
  ARENA_HALF_Z,
  getSurfaceType,
  getTerrainHeight,
  getTerrainSlope,
  getStartGrid,
  TRUCK_DEFS,
} from "./tracks.js";

const GRAVITY = 38.0;
export const TRUCK_RADIUS = 1.55;

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createTruckState(slot, track, prevProfile = null) {
  const grid = getStartGrid(track)[slot];
  const def = TRUCK_DEFS[slot];

  const upgrades = prevProfile
    ? { ...prevProfile.upgrades }
    : { tires: 0, shocks: 0, topSpeed: 0, accel: 0 };

  return {
    slot,
    name: prevProfile?.name || def.aiName,
    isAI: prevProfile ? prevProfile.isAI : slot !== 0,
    x: grid.x,
    y: grid.y,
    z: grid.z,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: grid.angle,
    angVel: 0,
    steerVisual: 0,
    wheelSpin: 0,
    pitch: 0,
    roll: 0,
    suspBounce: 0,
    grounded: true,
    surface: "dirt",

    // Classic Super Off Road Nitro + Cash + Upgrades
    nitros: prevProfile ? Math.max(5, prevProfile.nitros) : 5,
    nitroTimer: 0,
    nitroCooldown: 0,
    cash: prevProfile ? prevProfile.cash : 0,
    upgrades,

    // Lap, checkpoint & lost-driver tracking
    lap: 1,
    nextCheckpoint: 1,
    checkpointsPassed: 0,
    finished: false,
    finishTime: 0,
    progressScore: 0,
    wrongWay: false,
    wrongWayTimer: 0,
    guideAngle: grid.angle,

    // AI helper state
    stuckTimer: 0,
    reverseTimer: 0,
    laneOffset: (slot - 1.5) * 1.45,
  };
}

export function triggerNitro(truck) {
  if (truck.nitros <= 0 || truck.nitroCooldown > 0) return false;
  truck.nitros -= 1;
  truck.nitroTimer = 0.88;
  truck.nitroCooldown = 0.34;

  // Immediate punchy arcade surge!
  const fx = Math.sin(truck.angle);
  const fz = Math.cos(truck.angle);
  truck.vx += fx * 11.5;
  truck.vz += fz * 11.5;
  truck.pitch = -0.22;
  return true;
}

/**
 * Fluid wall-glance physics: redirects impact momentum along the wall in your
 * turning/glance direction and adds a smooth rotational kick instead of
 * dead-stopping or cranking the truck backward.
 */
function applyWallDeflection(truck, nx, nz, steerInput) {
  const vn = truck.vx * nx + truck.vz * nz;
  if (vn >= 0) return false;

  const impact = -vn;
  // Two tangents along the wall: CCW (leftward along arena perimeter) vs CW
  const tCcwX = -nz;
  const tCcwZ = nx;

  const fx = Math.sin(truck.angle);
  const fz = Math.cos(truck.angle);
  const noseDot = fx * tCcwX + fz * tCcwZ;
  const velDot = truck.vx * tCcwX + truck.vz * tCcwZ;

  // Combine current nose heading, slide velocity, and active steering input
  const glanceScore = noseDot + (velDot / 20.0) * 0.5 + steerInput * 0.65;
  const tx = glanceScore >= 0 ? tCcwX : -tCcwX;
  const tz = glanceScore >= 0 ? tCcwZ : -tCcwZ;

  const vt = truck.vx * tx + truck.vz * tz;
  const rebound = truck.grounded ? 0.24 : 0.28;
  const glideTransfer = truck.grounded ? 0.28 : 0.38;

  const newVn = impact * rebound;
  const newVt = vt * 0.9 + impact * glideTransfer;

  truck.vx = nx * newVn + tx * newVt;
  truck.vz = nz * newVn + tz * newVt;

  // Fluid angular kick into the corner / glance direction
  const wallAngle = Math.atan2(tx, tz);
  const diff = normalizeAngle(wallAngle - truck.angle);
  const impactScale = Math.min(1.0, impact / 15.0);

  if (impact > 2.5) {
    truck.angle += diff * (truck.grounded ? 0.1 : 0.14) * impactScale;
    const kick = diff * impactScale * (truck.grounded ? 2.8 : 4.4);
    truck.angVel = Math.max(-4.8, Math.min(4.8, truck.angVel + kick));
  }

  return true;
}

export function stepTruckPhysics(truck, input, track, dt, callbacks = {}) {
  const prevX = truck.x;
  const prevZ = truck.z;

  const upg = truck.upgrades;
  const maxSpeedBase = 28.5 + upg.topSpeed * 2.1;
  const accelBase = 34.0 + upg.accel * 3.8;
  const tireBonus = upg.tires * 0.14;
  const shockBonus = upg.shocks * 0.14;

  if (truck.nitroTimer > 0) truck.nitroTimer = Math.max(0, truck.nitroTimer - dt);
  if (truck.nitroCooldown > 0) truck.nitroCooldown = Math.max(0, truck.nitroCooldown - dt);

  if (input.nitro) {
    if (triggerNitro(truck) && callbacks.onNitro) {
      callbacks.onNitro(truck);
    }
  }

  const boosting = truck.nitroTimer > 0;
  const surface = getSurfaceType(track, truck.x, truck.z);
  truck.surface = surface;

  // Forward & right unit vectors
  const fx = Math.sin(truck.angle);
  const fz = Math.cos(truck.angle);
  const rx = fz;
  const rz = -fx;

  let fwdSpeed = truck.vx * fx + truck.vz * fz;
  let latSpeed = truck.vx * rx + truck.vz * rz;

  // Steering: NEVER invert steering in mid-air or on a wall bounce!
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  truck.steerVisual += (steerInput * 0.55 - truck.steerVisual) * Math.min(1, dt * 14);

  const speedFactor = truck.grounded ? Math.min(1, Math.abs(fwdSpeed) / 7.0 + 0.32) : 1.0;
  const turnRate = (truck.grounded ? 3.35 : 1.85) * (1 + tireBonus * 0.25);
  const intentionallyReversing = truck.grounded && input.brake && !input.gas && fwdSpeed < -1.5;
  const reverseSign = intentionallyReversing ? -1 : 1;

  truck.angle += (steerInput * turnRate * speedFactor * reverseSign + truck.angVel) * dt;
  truck.angVel *= Math.max(0, 1 - (truck.grounded ? 7.8 : 5.2) * dt);

  // Recompute basis after turn
  const nfx = Math.sin(truck.angle);
  const nfz = Math.cos(truck.angle);
  const nrx = nfz;
  const nrz = -nfx;

  fwdSpeed = truck.vx * nfx + truck.vz * nfz;
  latSpeed = truck.vx * nrx + truck.vz * nrz;

  // Surface drag & lateral drift grip
  let drag = 0.72;
  let grip = 5.2 + upg.tires * 0.85;
  let speedCap = maxSpeedBase;

  if (surface === "mud") {
    drag = boosting ? 0.9 : Math.max(1.55, 2.75 - tireBonus * 1.4);
    grip = 3.4 + upg.tires * 0.55;
    speedCap = boosting ? maxSpeedBase * 1.15 : maxSpeedBase * (0.58 + tireBonus * 0.28);
  } else if (surface === "water") {
    drag = boosting ? 0.85 : 1.65;
    grip = 3.9 + upg.tires * 0.5;
    speedCap = boosting ? maxSpeedBase * 1.2 : maxSpeedBase * 0.78;
  } else if (surface === "offtrack" || surface === "berm") {
    drag = boosting ? 0.85 : 1.45;
    grip = 4.2 + upg.tires * 0.5;
    speedCap = boosting ? maxSpeedBase * 1.15 : maxSpeedBase * 0.82;
  }

  if (boosting) {
    speedCap = maxSpeedBase * 1.45;
  }

  // Throttle / Brake / Reverse
  if (truck.grounded) {
    if (input.gas) {
      fwdSpeed += accelBase * dt;
    } else if (input.brake) {
      if (fwdSpeed > 1.5) {
        fwdSpeed -= 42.0 * dt;
      } else {
        fwdSpeed -= 18.0 * dt;
      }
    }

    if (boosting) {
      fwdSpeed += 46.0 * dt;
    }

    fwdSpeed *= Math.max(0, 1 - drag * dt);
    latSpeed *= Math.max(0, 1 - grip * dt);

    if (fwdSpeed > speedCap) {
      fwdSpeed += (speedCap - fwdSpeed) * Math.min(1, dt * 6);
    }
    if (fwdSpeed < -11.5) fwdSpeed = -11.5;

    truck.vx = nfx * fwdSpeed + nrx * latSpeed;
    truck.vz = nfz * fwdSpeed + nrz * latSpeed;
  } else if (boosting) {
    truck.vx += nfx * 20.0 * dt;
    truck.vz += nfz * 20.0 * dt;
  }

  // Integrate XZ position
  truck.x += truck.vx * dt;
  truck.z += truck.vz * dt;

  // Stadium outer wall collisions with fluid glance & turn kick
  const boundX = ARENA_HALF_X - TRUCK_RADIUS;
  const boundZ = ARENA_HALF_Z - TRUCK_RADIUS;
  let hitWall = false;

  if (truck.x > boundX) {
    truck.x = boundX;
    if (applyWallDeflection(truck, -1, 0, steerInput)) hitWall = true;
  } else if (truck.x < -boundX) {
    truck.x = -boundX;
    if (applyWallDeflection(truck, 1, 0, steerInput)) hitWall = true;
  }

  if (truck.z > boundZ) {
    truck.z = boundZ;
    if (applyWallDeflection(truck, 0, -1, steerInput)) hitWall = true;
  } else if (truck.z < -boundZ) {
    truck.z = -boundZ;
    if (applyWallDeflection(truck, 0, 1, steerInput)) hitWall = true;
  }

  // Infield tire-wall island barriers with fluid glance
  for (const b of track.barriers) {
    const dx = truck.x - b.x;
    const dz = truck.z - b.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const minD = b.r + TRUCK_RADIUS;
    if (dist < minD) {
      const nx = dx / dist;
      const nz = dz / dist;
      truck.x = b.x + nx * minD;
      truck.z = b.z + nz * minD;
      if (applyWallDeflection(truck, nx, nz, steerInput)) hitWall = true;
    }
  }

  if (hitWall && callbacks.onWallHit) {
    callbacks.onWallHit(truck);
  }

  // 3D Terrain Height & Jump Launch Physics
  const groundY = getTerrainHeight(track, truck.x, truck.z);
  const slope = getTerrainSlope(track, truck.x, truck.z);
  const slopeVy = truck.vx * slope.sx + truck.vz * slope.sz;

  if (truck.grounded) {
    if (truck.vy > 4.2 && slopeVy < truck.vy - 2.6) {
      truck.grounded = false;
      truck.y += truck.vy * dt;
    } else {
      truck.y = groundY;
      truck.vy = slopeVy;
    }
  } else {
    truck.vy -= GRAVITY * dt;
    truck.y += truck.vy * dt;

    if (truck.y <= groundY) {
      const impact = Math.abs(truck.vy);
      truck.y = groundY;
      truck.vy = 0;
      truck.grounded = true;
      truck.suspBounce = Math.min(0.45, impact * 0.028);

      const speedRetain = Math.min(0.98, 0.84 + shockBonus * 0.35);
      if (impact > 7) {
        truck.vx *= speedRetain;
        truck.vz *= speedRetain;
        if (callbacks.onLand) callbacks.onLand(truck, impact);
      }
    }
  }

  // Visual pitch, body roll & wheel spin
  const targetPitch = truck.grounded
    ? -Math.atan(slope.sx * nfx + slope.sz * nfz) * 0.9 - (boosting ? 0.14 : 0)
    : Math.max(-0.42, Math.min(0.32, -truck.vy * 0.025));

  const targetRoll = Math.max(-0.28, Math.min(0.28, latSpeed * 0.025));
  truck.pitch += (targetPitch - truck.pitch) * Math.min(1, dt * 11);
  truck.roll += (targetRoll - truck.roll) * Math.min(1, dt * 10);
  truck.suspBounce *= Math.max(0, 1 - dt * 10);
  truck.wheelSpin += fwdSpeed * dt * 1.5;

  // Checkpoint, Jump-Safe Finish Line & Wrong-Way Guidance
  updateCheckpointsAndGuidance(truck, track, prevX, prevZ, dt, callbacks);
}

function advanceLap(truck, track, callbacks) {
  truck.lap += 1;
  if (truck.lap > track.laps) {
    truck.lap = track.laps;
    truck.finished = true;
    truck.wrongWay = false;
    if (callbacks.onFinish) callbacks.onFinish(truck);
  } else if (callbacks.onLap) {
    callbacks.onLap(truck);
  }
}

function updateCheckpointsAndGuidance(truck, track, prevX, prevZ, dt, callbacks) {
  if (truck.finished) {
    truck.wrongWay = false;
    return;
  }

  const wps = track.waypoints;
  const n = wps.length;
  const target = wps[truck.nextCheckpoint];
  const d = Math.hypot(truck.x - target.x, truck.z - target.z);

  if (truck.nextCheckpoint === 0) {
    const wp0 = wps[0];
    const wp1 = wps[1];
    const fdx = wp1.x - wp0.x;
    const fdz = wp1.z - wp0.z;
    const flen = Math.hypot(fdx, fdz) || 1;
    const fx = fdx / flen;
    const fz = fdz / flen;

    const prevDot = (prevX - wp0.x) * fx + (prevZ - wp0.z) * fz;
    const currDot = (truck.x - wp0.x) * fx + (truck.z - wp0.z) * fz;
    const latDist = Math.abs((truck.x - wp0.x) * -fz + (truck.z - wp0.z) * fx);

    const crossedFinishPlane =
      prevDot <= 2.2 && currDot >= -1.5 && currDot > prevDot && latDist < wp0.w * 2.0;

    if (crossedFinishPlane || d < wp0.w * 1.8) {
      truck.checkpointsPassed += 1;
      truck.nextCheckpoint = 1;
      advanceLap(truck, track, callbacks);
    }
  } else {
    const nextIdx = (truck.nextCheckpoint + 1) % n;
    const nextWp = wps[nextIdx];
    const dNext = Math.hypot(truck.x - nextWp.x, truck.z - nextWp.z);

    if (d < target.w * 1.68) {
      truck.checkpointsPassed += 1;
      truck.nextCheckpoint = nextIdx;
    } else if (nextIdx !== 0 && dNext < nextWp.w * 1.32) {
      truck.checkpointsPassed += 2;
      truck.nextCheckpoint = (nextIdx + 1) % n;
    }
  }

  const activeWp = wps[truck.nextCheckpoint];
  const toX = activeWp.x - truck.x;
  const toZ = activeWp.z - truck.z;
  const distToNext = Math.hypot(toX, toZ) || 0.001;
  const toAngle = Math.atan2(toX, toZ);
  truck.guideAngle = toAngle;

  const speed = Math.hypot(truck.vx, truck.vz);
  const angleErr = Math.abs(normalizeAngle(toAngle - truck.angle));
  const velToward = (truck.vx * toX + truck.vz * toZ) / distToNext;

  if ((angleErr > 1.82 && speed > 2.2) || velToward < -3.2) {
    truck.wrongWayTimer += dt;
  } else {
    truck.wrongWayTimer = Math.max(0, truck.wrongWayTimer - dt * 2.8);
  }
  truck.wrongWay = truck.wrongWayTimer > 0.5;

  truck.progressScore = truck.finished
    ? 100000 - truck.finishTime
    : truck.checkpointsPassed * 200 - distToNext;
}

export function resolveTruckCollisions(trucks, onBump) {
  const minDist = TRUCK_RADIUS * 2.02;
  for (let i = 0; i < trucks.length; i++) {
    for (let j = i + 1; j < trucks.length; j++) {
      const a = trucks[i];
      const b = trucks[j];
      if (Math.abs(a.y - b.y) > 2.2) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      if (dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.5;
        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const relVel = rvx * nx + rvz * nz;
        if (relVel < 0) {
          const impulse = -0.82 * relVel;
          a.vx -= impulse * nx;
          a.vz -= impulse * nz;
          b.vx += impulse * nx;
          b.vz += impulse * nz;
          if (onBump && Math.abs(relVel) > 4.5) {
            onBump(
              (a.x + b.x) * 0.5,
              (a.y + b.y) * 0.5 + 0.8,
              (a.z + b.z) * 0.5,
              Math.abs(relVel)
            );
          }
        }
      }
    }
  }
}
