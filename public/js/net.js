export class NetClient {
  constructor(handlers) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.room = "ARENA-1";
    this.mySlot = 0;
    this.hostSlot = 0;
    this.humanSlots = new Set([0]);
    this.roster = [];
    this.lastSendTime = 0;
    this.pingTimer = null;
  }

  get isHost() {
    return !this.connected || this.mySlot === this.hostSlot;
  }

  get hasOtherHumans() {
    return this.connected && this.humanSlots.size > 1;
  }

  connect(room, name) {
    this.disconnect();
    this.room = room.toUpperCase();
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/api/ws?room=${encodeURIComponent(this.room)}&name=${encodeURIComponent(name)}`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error("Connection timed out"));
        }
      }, 6000);

      ws.addEventListener("open", () => {
        this.connected = true;
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
          }
        }, 25000);
      });

      ws.addEventListener("message", (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }

        if (msg.type === "welcome") {
          this.mySlot = msg.slot;
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve(msg);
          }
          return;
        }

        if (msg.type === "roster") {
          this.hostSlot = msg.hostSlot;
          this.roster = msg.players;
          this.humanSlots = new Set(msg.players.map((p) => p.slot));
          if (this.handlers.onRoster) this.handlers.onRoster(msg);
          return;
        }

        if (msg.type === "race_start") {
          if (this.handlers.onRaceStart) this.handlers.onRaceStart(msg);
          return;
        }

        if (msg.type === "u" && this.handlers.onRemoteTruck) {
          this.handlers.onRemoteTruck(msg);
          return;
        }

        if (msg.type === "h" && this.handlers.onHostSnapshot) {
          this.handlers.onHostSnapshot(msg);
          return;
        }

        if (msg.type === "ev" && this.handlers.onRemoteEvent) {
          this.handlers.onRemoteEvent(msg);
          return;
        }
      });

      ws.addEventListener("close", () => {
        this.connected = false;
        clearInterval(this.pingTimer);
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error("WebSocket closed"));
        } else if (this.handlers.onDisconnect) {
          this.handlers.onDisconnect();
        }
      });

      ws.addEventListener("error", () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error("WebSocket error"));
        }
      });
    });
  }

  disconnect() {
    clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.connected = false;
    this.humanSlots = new Set([0]);
  }

  send(obj) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(obj));
  }

  sendStartRace(trackIndex) {
    this.send({ type: "start_race", trackIndex });
  }

  sendEvent(kind, payload = {}) {
    if (!this.hasOtherHumans) return; // Save Free Plan requests when playing solo!
    this.send({ type: "ev", kind, ...payload });
  }

  // Send compact 15Hz telemetry ONLY when 2+ humans share the room
  maybeSync(nowMs, trucks, pickups) {
    if (!this.hasOtherHumans) return;
    if (nowMs - this.lastSendTime < 66) return;
    this.lastSendTime = nowMs;

    const mine = trucks[this.mySlot];
    if (mine && this.mySlot >= 0) {
      this.send({
        type: "u",
        d: packTruck(mine),
      });
    }

    // Host broadcasts AI-controlled trucks and shared track pickups
    if (this.isHost) {
      const aiData = {};
      for (const t of trucks) {
        if (t.isAI) aiData[t.slot] = packTruck(t);
      }
      this.send({
        type: "h",
        ai: aiData,
        pk: pickups.map((p) => (p.active ? [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, p.kind === "nitro" ? 1 : 0] : null)),
      });
    }
  }
}

function r1(n) {
  return Math.round(n * 100) / 100;
}

function packTruck(t) {
  return [
    r1(t.x),
    r1(t.y),
    r1(t.z),
    r1(t.vx),
    r1(t.vy),
    r1(t.vz),
    r1(t.angle),
    t.nitroTimer > 0 ? 1 : 0,
    t.nitros,
    t.lap,
    t.checkpointsPassed,
    t.cash,
    t.finished ? 1 : 0,
  ];
}

export function applyPackedTruck(truck, arr) {
  if (!arr || arr.length < 13) return;
  // Smooth interpolation toward authoritative remote state
  truck.x += (arr[0] - truck.x) * 0.45;
  truck.y += (arr[1] - truck.y) * 0.45;
  truck.z += (arr[2] - truck.z) * 0.45;
  truck.vx = arr[3];
  truck.vy = arr[4];
  truck.vz = arr[5];
  truck.angle = arr[6];
  if (arr[7]) truck.nitroTimer = Math.max(truck.nitroTimer, 0.25);
  truck.nitros = arr[8];
  truck.lap = arr[9];
  truck.checkpointsPassed = arr[10];
  truck.cash = arr[11];
  truck.finished = !!arr[12];
}
