function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function computeAIInput(truck, track, pickups, dt) {
  const wps = track.waypoints;
  const wp = wps[truck.nextCheckpoint];
  const wpNext = wps[(truck.nextCheckpoint + 1) % wps.length];

  // Ironman (slot 3) is slightly sharper and bolder, just like the 1989 arcade
  const isIronman = truck.slot === 3;

  // Target point with lateral racing line offset so AI trucks battle side-by-side
  const segDx = wpNext.x - wp.x;
  const segDz = wpNext.z - wp.z;
  const segLen = Math.hypot(segDx, segDz) || 1;
  const perpX = -segDz / segLen;
  const perpZ = segDx / segLen;

  let tx = wp.x + perpX * truck.laneOffset;
  let tz = wp.z + perpZ * truck.laneOffset;

  // Opportunistically swerve toward nearby Nitro or Cash pickups
  for (const p of pickups) {
    if (!p.active) continue;
    const dp = Math.hypot(p.x - truck.x, p.z - truck.z);
    if (dp < 11.5) {
      const toP = Math.atan2(p.x - truck.x, p.z - truck.z);
      if (Math.abs(normalizeAngle(toP - truck.angle)) < 0.65) {
        tx = p.x;
        tz = p.z;
        break;
      }
    }
  }

  const speed = Math.hypot(truck.vx, truck.vz);

  // Unstick routine if pinned against a wall or hay bale
  if (speed < 2.2) {
    truck.stuckTimer += dt;
    if (truck.stuckTimer > 0.75) {
      truck.reverseTimer = 0.55;
      truck.stuckTimer = 0;
    }
  } else {
    truck.stuckTimer = Math.max(0, truck.stuckTimer - dt * 2);
  }

  if (truck.reverseTimer > 0) {
    truck.reverseTimer -= dt;
    return { gas: false, brake: true, left: truck.slot % 2 === 0, right: truck.slot % 2 !== 0, nitro: false };
  }

  const desiredAngle = Math.atan2(tx - truck.x, tz - truck.z);
  const diff = normalizeAngle(desiredAngle - truck.angle);

  const left = diff > 0.11;
  const right = diff < -0.11;
  const sharpTurn = Math.abs(diff) > 1.05 && speed > 17;

  // Tactical Nitro usage: straightaways, escaping mud, or final-lap sprint
  let wantNitro = false;
  if (truck.nitros > 0 && truck.nitroTimer <= 0 && truck.nitroCooldown <= 0) {
    const aligned = Math.abs(diff) < 0.24;
    const inMud = truck.surface === "mud" && aligned;
    const finalLapPush = truck.lap === track.laps && aligned && Math.random() < dt * (isIronman ? 1.4 : 0.9);
    const straightBlast = aligned && speed > 16 && Math.random() < dt * (isIronman ? 0.55 : 0.34);
    wantNitro = inMud || finalLapPush || straightBlast;
  }

  return {
    gas: !sharpTurn,
    brake: sharpTurn,
    left,
    right,
    nitro: wantNitro,
  };
}
