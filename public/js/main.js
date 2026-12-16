import { TRACKS, TRUCK_DEFS } from "./tracks.js";
import { SoundEngine } from "./audio.js";
import { createTruckState, stepTruckPhysics, resolveTruckCollisions } from "./physics.js";
import { computeAIInput } from "./ai.js";
import { StadiumRenderer } from "./renderer.js";
import { NetClient, applyPackedTruck } from "./net.js";

const $ = (id) => document.getElementById(id);

const UPGRADE_ITEMS = [
  { key: "tires", label: "MUD TIRES", desc: "Grip & Mud Speed", baseCost: 1500, max: 5 },
  { key: "shocks", label: "PRO SHOCKS", desc: "Smooth Jump Landings", baseCost: 1500, max: 5 },
  { key: "topSpeed", label: "TURBO V8", desc: "Higher Top Speed", baseCost: 2000, max: 5 },
  { key: "accel", label: "GEARBOX", desc: "Faster Corner Launch", baseCost: 1800, max: 5 },
  { key: "nitroPack", label: "+3 NITROS", desc: "Stock Up Boosts!", baseCost: 1000, max: 99 },
];

const PRIZE_MONEY = [4500, 2800, 1600, 900];
const POST_FINISH_GRACE_SEC = 15.0;

class SuperOffRoadGame {
  constructor() {
    this.renderer = new StadiumRenderer($("game-canvas"));
    this.audio = new SoundEngine();

    this.mode = "demo"; // demo | countdown | racing | shop
    this.local2P = false;
    this.trackIndex = 0;
    this.track = TRACKS[0];

    this.trucks = [];
    this.profiles = [null, null, null, null];
    this.pickups = [];
    this.raceElapsed = 0;
    this.countdownVal = 3;
    this.countdownTimer = 0;
    this.finishOrder = [];
    this.finishGraceTimer = null;

    this.keys = {};
    this.touchInput = { left: false, right: false, gas: false, brake: false };
    this.touchEnabled = this._detectTouchDevice();
    this.nitroQueued = [false, false];

    this.net = new NetClient({
      onRoster: (msg, hostChanged) => this.handleRoster(msg, hostChanged),
      onPlayerLeft: (msg) => this.handlePlayerLeft(msg),
      onRaceStart: (msg) => this.startRace(msg.trackIndex),
      onRemoteTruck: (msg) => {
        if (msg.s >= 0 && msg.s < 4 && this.trucks[msg.s]) {
          applyPackedTruck(this.trucks[msg.s], msg.d);
        }
      },
      onHostSnapshot: (msg) => this.handleHostSnapshot(msg),
      onRemoteEvent: (msg) => this.handleRemoteEvent(msg),
      onDisconnect: () => {
        this.showToast("CONNECTION LOST — CONTINUING WITH AI!");
        for (let i = 0; i < 4; i++) {
          if (this.trucks[i] && i !== this.net.mySlot) {
            this.trucks[i].isAI = true;
            this.trucks[i].name = TRUCK_DEFS[i].aiName;
          }
        }
        this._syncShopHostControls();
        if (this.mode === "racing") this._checkRaceEnd();
      },
    });

    this._initDemo();
    this._bindInputs();
    this._bindUI();
    this._readRoomFromURL();
    this._syncTouchVisibility();

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  _detectTouchDevice() {
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const isIPad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    return coarse || isIPad || "ontouchstart" in window || navigator.maxTouchPoints > 0;
  }

  _syncTouchVisibility() {
    const activeRace = this.mode === "racing" || this.mode === "countdown";
    const show = this.touchEnabled && activeRace;
    $("touch-controls").classList.toggle("hidden", !show);
    document.body.classList.toggle("touch-active", show);
    const btn = $("btn-touch-toggle");
    if (btn) {
      btn.classList.toggle("active", this.touchEnabled);
      btn.textContent = this.touchEnabled ? "📱 TOUCH: ON" : "📱 TOUCH: OFF";
    }
    if (!show) {
      this.touchInput.left = false;
      this.touchInput.right = false;
      this.touchInput.gas = false;
      this.touchInput.brake = false;
    }
  }

  _syncShopHostControls() {
    if (this.mode !== "shop") return;
    const canStartNext = !this.net.connected || this.net.isHost;
    $("btn-next-race").classList.toggle("hidden", !canStartNext);
    $("shop-wait-msg").classList.toggle("hidden", canStartNext);
  }

  _readRoomFromURL() {
    const params = new URLSearchParams(location.search);
    const r = params.get("room");
    if (r) $("input-room").value = r.toUpperCase().slice(0, 16);
  }

  _initDemo() {
    this.track = TRACKS[0];
    this.renderer.buildTrack(this.track);
    this.trucks = [0, 1, 2, 3].map((slot) => {
      const t = createTruckState(slot, this.track);
      t.isAI = true;
      return t;
    });
    this.pickups = [];
    this._spawnTrackPickups();
  }

  _bindInputs() {
    window.addEventListener("keydown", (e) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        if (document.activeElement?.tagName !== "INPUT") e.preventDefault();
      }
      if (!this.keys[e.code]) {
        if (e.code === "Space" || e.code === "KeyN" || e.code === "ShiftLeft") {
          this.nitroQueued[0] = true;
        }
        if (e.code === "ShiftRight" || e.code === "Enter") {
          this.nitroQueued[1] = true;
        }
      }
      this.keys[e.code] = true;
      this.audio.unlock();
    });

    window.addEventListener("keyup", (e) => {
      this.keys[e.code] = false;
    });

    const steerPad = $("tc-steer-pad");
    const btnLeft = $("tc-left");
    const btnRight = $("tc-right");
    let steerPointerId = null;

    const updateSteerFromX = (clientX) => {
      const rect = steerPad.getBoundingClientRect();
      const mid = rect.left + rect.width * 0.5;
      const deadZone = rect.width * 0.05;
      this.touchInput.left = clientX < mid - deadZone;
      this.touchInput.right = clientX > mid + deadZone;
      btnLeft.classList.toggle("pressed", this.touchInput.left);
      btnRight.classList.toggle("pressed", this.touchInput.right);
    };

    const releaseSteer = () => {
      steerPointerId = null;
      this.touchInput.left = false;
      this.touchInput.right = false;
      btnLeft.classList.remove("pressed");
      btnRight.classList.remove("pressed");
    };

    steerPad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.audio.unlock();
      steerPointerId = e.pointerId;
      try { steerPad.setPointerCapture(e.pointerId); } catch {}
      updateSteerFromX(e.clientX);
    });
    steerPad.addEventListener("pointermove", (e) => {
      if (e.pointerId !== steerPointerId) return;
      e.preventDefault();
      updateSteerFromX(e.clientX);
    });
    steerPad.addEventListener("pointerup", (e) => {
      if (e.pointerId === steerPointerId) releaseSteer();
    });
    steerPad.addEventListener("pointercancel", (e) => {
      if (e.pointerId === steerPointerId) releaseSteer();
    });

    const bindPointerHold = (id, prop) => {
      const el = $(id);
      let activeId = null;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.audio.unlock();
        activeId = e.pointerId;
        try { el.setPointerCapture(e.pointerId); } catch {}
        this.touchInput[prop] = true;
        el.classList.add("pressed");
      });
      const release = (e) => {
        if (e.pointerId !== activeId) return;
        activeId = null;
        this.touchInput[prop] = false;
        el.classList.remove("pressed");
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    };

    bindPointerHold("tc-gas", "gas");
    bindPointerHold("tc-brake", "brake");

    const nitroBtn = $("tc-nitro");
    nitroBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.audio.unlock();
      this.nitroQueued[0] = true;
      nitroBtn.classList.add("pressed");
    });
    const endNitroPress = () => nitroBtn.classList.remove("pressed");
    nitroBtn.addEventListener("pointerup", endNitroPress);
    nitroBtn.addEventListener("pointercancel", endNitroPress);
  }

  _bindUI() {
    $("btn-rand-room").addEventListener("click", () => {
      const code = "DIRT-" + Math.random().toString(36).slice(2, 6).toUpperCase();
      $("input-room").value = code;
    });

    $("btn-join-online").addEventListener("click", async () => {
      this.audio.unlock();
      this.local2P = false;
      const name = ($("input-name").value || "DRIVER").trim().slice(0, 14);
      const room = ($("input-room").value || "ARENA-1").trim().toUpperCase().slice(0, 16);
      $("lobby-status").textContent = "Connecting to Cloudflare Durable Object...";
      $("lobby-setup").classList.add("hidden");
      $("lobby-room").classList.remove("hidden");
      $("room-display-code").textContent = room;

      try {
        await this.net.connect(room, name);
        const url = new URL(location.href);
        url.searchParams.set("room", room);
        history.replaceState({}, "", url);
      } catch {
        $("lobby-status").textContent = "Offline Mode — Solo vs 3 AI Ready!";
        this.net.mySlot = 0;
        this.net.hostSlot = 0;
        this.renderRoster([{ slot: 0, name }]);
      }
    });

    $("btn-local-2p").addEventListener("click", () => {
      this.audio.unlock();
      this.net.disconnect();
      this.local2P = true;
      this.net.mySlot = 0;
      this.profiles = [null, null, null, null];
      this.startRace(0);
    });

    $("btn-copy-link").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        this.showToast("INVITE LINK COPIED! SHARE WITH FRIENDS!");
      } catch {
        this.showToast("SHARE THIS PAGE URL TO INVITE FRIENDS!");
      }
    });

    $("btn-start-race").addEventListener("click", () => {
      this.audio.unlock();
      const idx = Number($("select-track").value) || 0;
      this.profiles = [null, null, null, null];
      if (this.net.connected) {
        this.net.sendStartRace(idx);
      } else {
        this.startRace(idx);
      }
    });

    $("btn-leave-room").addEventListener("click", () => {
      this.net.disconnect();
      $("lobby-room").classList.add("hidden");
      $("lobby-setup").classList.remove("hidden");
    });

    $("btn-next-race").addEventListener("click", () => {
      const nextIdx = (this.trackIndex + 1) % TRACKS.length;
      if (this.net.connected && this.net.isHost) {
        this.net.sendStartRace(nextIdx);
      } else if (!this.net.connected) {
        this.startRace(nextIdx);
      }
    });

    $("btn-touch-toggle").addEventListener("click", () => {
      this.touchEnabled = !this.touchEnabled;
      this._syncTouchVisibility();
      this.showToast(this.touchEnabled ? "📱 TOUCH CONTROLS ENABLED" : "⌨️ TOUCH CONTROLS HIDDEN");
    });

    $("btn-mute").addEventListener("click", () => {
      this.audio.setMuted(!this.audio.muted);
      $("btn-mute").textContent = this.audio.muted ? "🔇 MUTED" : "🔊 SFX";
    });

    $("btn-cam").addEventListener("click", () => {
      const label = this.renderer.toggleCamera();
      this.showToast(`CAMERA: ${label}`);
    });

    $("btn-lobby-return").addEventListener("click", () => {
      // Cleanly disconnect from the online room so other players aren't kept waiting!
      this.net.disconnect();
      this.mode = "demo";
      this.audio.updateEngine(0, false, false, false);
      $("hud").classList.add("hidden");
      $("wrong-way-banner").classList.add("hidden");
      $("shop-overlay").classList.add("hidden");
      $("lobby-room").classList.add("hidden");
      $("lobby-setup").classList.remove("hidden");
      $("lobby-overlay").classList.remove("hidden");
      this._syncTouchVisibility();
    });
  }

  handlePlayerLeft(msg) {
    const label = msg.name || TRUCK_DEFS[msg.slot]?.label || "PLAYER";
    if (msg.newHostSlot === this.net.mySlot) {
      this.showToast(`👑 ${label} LEFT — YOU ARE NOW HOST! AI TOOK OVER!`);
    } else {
      this.showToast(`🤖 ${label} LEFT — AI TOOK OVER THEIR TRUCK!`);
    }
  }

  handleRoster(msg, hostChanged) {
    this.renderRoster(msg.players);
    const isHost = this.net.isHost;
    $("btn-start-race").disabled = !isHost;
    $("select-track").disabled = !isHost;
    $("btn-start-race").textContent = isHost
      ? `🔥 START RACE (${msg.humanCount}P + ${Math.max(0, 4 - msg.humanCount)} AI)`
      : "⏳ WAITING FOR ROOM HOST TO START...";
    $("lobby-status").textContent = isHost
      ? `You are HOST (Slot ${this.net.mySlot + 1} ${TRUCK_DEFS[this.net.mySlot]?.label || ""})`
      : `Connected as Slot ${this.net.mySlot + 1} (${TRUCK_DEFS[this.net.mySlot]?.label || "SPECTATOR"})`;

    // Immediately unlock Speed Shop "Next Race" button if previous host disconnected!
    this._syncShopHostControls();

    // Live mid-race human/AI slot handoff
    if (this.mode === "racing" || this.mode === "countdown") {
      const bySlot = new Map(msg.players.map((p) => [p.slot, p]));
      for (const t of this.trucks) {
        const human = bySlot.get(t.slot);
        if (human) {
          t.isAI = false;
          t.name = human.name;
        } else {
          t.isAI = true;
          t.name = TRUCK_DEFS[t.slot].aiName;
        }
      }

      // If all remaining human players already finished, end the race right away!
      if (this.mode === "racing") {
        this._checkRaceEnd();
      }
    } else if (hostChanged && isHost && this.mode === "shop") {
      this.showToast("👑 HOST LEFT — YOU CAN START THE NEXT RACE!");
    }
  }

  renderRoster(players) {
    const bySlot = new Map(players.map((p) => [p.slot, p]));
    const html = TRUCK_DEFS.map((def) => {
      const p = bySlot.get(def.slot);
      const isMe = p && def.slot === this.net.mySlot;
      const badge = p ? (isMe ? "YOU" : "HUMAN") : "AI BOT";
      const label = p ? p.name : def.aiName;
      return `
        <div class="roster-slot" style="border-left-color:${def.css}">
          <span>${def.label}: ${label}</span>
          <small>${badge}</small>
        </div>
      `;
    }).join("");
    $("roster-slots").innerHTML = html;
  }

  startRace(trackIndex) {
    this.trackIndex = trackIndex % TRACKS.length;
    this.track = TRACKS[this.trackIndex];
    this.renderer.buildTrack(this.track);

    const rosterBySlot = new Map(this.net.roster.map((p) => [p.slot, p]));

    this.trucks = [0, 1, 2, 3].map((slot) => {
      const prev = this.profiles[slot];
      const t = createTruckState(slot, this.track, prev);

      if (this.local2P) {
        t.isAI = slot >= 2;
        t.name = slot === 0 ? "PLAYER 1" : slot === 1 ? "PLAYER 2" : TRUCK_DEFS[slot].aiName;
      } else if (this.net.connected) {
        const p = rosterBySlot.get(slot);
        t.isAI = !p;
        t.name = p ? p.name : TRUCK_DEFS[slot].aiName;
      } else {
        t.isAI = slot !== 0;
        t.name = slot === 0 ? ($("input-name").value || "PLAYER 1").trim() : TRUCK_DEFS[slot].aiName;
      }
      return t;
    });

    this.pickups = [];
    this._spawnTrackPickups();
    this.finishOrder = [];
    this.finishGraceTimer = null;
    this.raceElapsed = 0;
    this.countdownVal = 3;
    this.countdownTimer = 0.95;
    this.mode = "countdown";

    $("lobby-overlay").classList.add("hidden");
    $("shop-overlay").classList.add("hidden");
    $("wrong-way-banner").classList.add("hidden");
    $("hud").classList.remove("hidden");
    $("hud-track-name").textContent = `${this.trackIndex + 1}. ${this.track.name}`;
    $("hud-room-tag").textContent = this.local2P
      ? "2P LOCAL"
      : this.net.connected
      ? `ROOM ${this.net.room}`
      : "SOLO + 3 AI";

    this._syncTouchVisibility();
    this._showCountdown("3");
    this.audio.playBeep(false);
    this._renderScoreboard();
  }

  _spawnTrackPickups() {
    const wps = this.track.waypoints;
    this.pickups = [];
    for (let i = 0; i < 4; i++) {
      const wp = wps[(i * 3 + 2) % wps.length];
      this.pickups.push({
        x: wp.x + (Math.random() - 0.5) * 4.5,
        z: wp.z + (Math.random() - 0.5) * 4.5,
        kind: i % 2 === 0 ? "nitro" : "cash",
        active: true,
        respawn: 0,
      });
    }
  }

  _showCountdown(text) {
    const el = $("countdown-banner");
    el.textContent = text;
    el.classList.remove("hidden");
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "pop 0.35s ease-out";
  }

  showToast(msg) {
    const el = $("toast-banner");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  _getLocalSlots() {
    if (this.local2P) return [0, 1];
    return this.net.mySlot >= 0 ? [this.net.mySlot] : [];
  }

  _updateWrongWayBanner() {
    const banner = $("wrong-way-banner");
    const lost = this._getLocalSlots()
      .map((s) => this.trucks[s])
      .filter((t) => t && t.wrongWay && !t.finished);

    if (lost.length > 0 && this.mode === "racing") {
      const labels = lost.map((t) => TRUCK_DEFS[t.slot].label).join(" & ");
      banner.textContent =
        lost.length === 1 && !this.local2P
          ? "⚠️ WRONG WAY! FOLLOW YOUR ARROW!"
          : `⚠️ ${labels}: WRONG WAY! FOLLOW YOUR ARROW!`;
      banner.style.borderColor = TRUCK_DEFS[lost[0].slot].css;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  _getHumanInput(playerIdx) {
    if (playerIdx === 0) {
      const useArrows = !this.local2P;
      let gas = !!(this.keys["KeyW"] || (useArrows && this.keys["ArrowUp"]) || this.touchInput.gas);
      let brake = !!(this.keys["KeyS"] || (useArrows && this.keys["ArrowDown"]) || this.touchInput.brake);
      let left = !!(this.keys["KeyA"] || (useArrows && this.keys["ArrowLeft"]) || this.touchInput.left);
      let right = !!(this.keys["KeyD"] || (useArrows && this.keys["ArrowRight"]) || this.touchInput.right);
      let nitro = this.nitroQueued[0];
      this.nitroQueued[0] = false;

      const gp = navigator.getGamepads ? navigator.getGamepads()[0] : null;
      if (gp) {
        if (gp.axes[0] < -0.25) left = true;
        if (gp.axes[0] > 0.25) right = true;
        if (gp.buttons[0]?.pressed || gp.buttons[7]?.pressed) gas = true;
        if (gp.buttons[6]?.pressed) brake = true;
        if (gp.buttons[1]?.pressed || gp.buttons[2]?.pressed || gp.buttons[5]?.pressed) {
          if (!this._gpNitroHeld) nitro = true;
          this._gpNitroHeld = true;
        } else {
          this._gpNitroHeld = false;
        }
      }
      return { gas, brake, left, right, nitro };
    }

    const nitro = this.nitroQueued[1];
    this.nitroQueued[1] = false;
    return {
      gas: !!this.keys["ArrowUp"],
      brake: !!this.keys["ArrowDown"],
      left: !!this.keys["ArrowLeft"],
      right: !!this.keys["ArrowRight"],
      nitro,
    };
  }

  handleHostSnapshot(msg) {
    if (this.net.isHost) return;
    if (msg.ai) {
      for (const [slotStr, packed] of Object.entries(msg.ai)) {
        const s = Number(slotStr);
        if (this.trucks[s] && s !== this.net.mySlot) {
          applyPackedTruck(this.trucks[s], packed);
        }
      }
    }
    if (msg.pk) {
      msg.pk.forEach((p, idx) => {
        if (!this.pickups[idx]) this.pickups[idx] = { x: 0, z: 0, kind: "nitro", active: false, respawn: 0 };
        if (p) {
          this.pickups[idx].x = p[0];
          this.pickups[idx].z = p[1];
          this.pickups[idx].kind = p[2] ? "nitro" : "cash";
          this.pickups[idx].active = true;
        } else {
          this.pickups[idx].active = false;
        }
      });
    }
  }

  handleRemoteEvent(msg) {
    const t = this.trucks[msg.s];
    if (!t) return;
    if (msg.kind === "nitro") {
      t.nitroTimer = 0.85;
      this.renderer.emitBurst(t.x, t.y + 1, t.z, 0x38bdf8, 8);
    } else if (msg.kind === "pickup" && this.pickups[msg.idx]) {
      this.pickups[msg.idx].active = false;
      this.pickups[msg.idx].respawn = 7.5;
    } else if (msg.kind === "finish") {
      t.finished = true;
      if (!this.finishOrder.includes(t.slot)) this.finishOrder.push(t.slot);
      this._checkRaceEnd();
    } else if (msg.kind === "force_end") {
      this._endRaceNow();
    }
  }

  _stepPickups(dt) {
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (!p.active) {
        if (this.net.isHost) {
          p.respawn -= dt;
          if (p.respawn <= 0) {
            const wp = this.track.waypoints[Math.floor(Math.random() * this.track.waypoints.length)];
            p.x = wp.x + (Math.random() - 0.5) * 5;
            p.z = wp.z + (Math.random() - 0.5) * 5;
            p.kind = Math.random() < 0.58 ? "nitro" : "cash";
            p.active = true;
          }
        }
        continue;
      }

      for (const t of this.trucks) {
        const isLocalSim = this.local2P
          ? true
          : t.slot === this.net.mySlot || (t.isAI && this.net.isHost);
        if (!isLocalSim) continue;

        if (Math.hypot(t.x - p.x, t.z - p.z) < 2.6) {
          p.active = false;
          p.respawn = 7.5;
          if (p.kind === "nitro") {
            t.nitros = Math.min(12, t.nitros + 1);
            this.renderer.emitBurst(p.x, t.y + 1.2, p.z, 0x38bdf8, 12);
          } else {
            t.cash += 500;
            this.renderer.emitBurst(p.x, t.y + 1.2, p.z, 0x22c55e, 12);
          }
          if (t.slot === this.net.mySlot || (this.local2P && t.slot < 2)) {
            this.audio.playPickup(p.kind);
            this.showToast(p.kind === "nitro" ? "🔥 +1 NITRO PICKUP!" : "💵 +$500 TRACK CASH!");
          }
          this.net.sendEvent("pickup", { idx: i });
          break;
        }
      }
    }
  }

  _checkRaceEnd() {
    if (this.mode !== "racing") return;
    const humans = this.trucks.filter((t) => !t.isAI);
    const humansDone = humans.length > 0 && humans.every((t) => t.finished);

    if (humansDone || this.finishOrder.length >= 3) {
      this._endRaceNow();
      return;
    }

    // Start a 15-second finish countdown as soon as any human finishes so AFK players never stall the heat
    const anyHumanFinished = humans.some((t) => t.finished);
    if (anyHumanFinished && this.finishGraceTimer === null) {
      this.finishGraceTimer = POST_FINISH_GRACE_SEC;
      this.showToast(`⏱️ ${POST_FINISH_GRACE_SEC}s LEFT FOR REMAINING DRIVERS!`);
    }
  }

  _endRaceNow() {
    if (this.mode !== "racing") return;
    const remaining = this.trucks
      .filter((t) => !this.finishOrder.includes(t.slot))
      .sort((a, b) => b.progressScore - a.progressScore);
    for (const r of remaining) this.finishOrder.push(r.slot);

    this.finishOrder.forEach((slot, rank) => {
      const t = this.trucks[slot];
      t.cash += PRIZE_MONEY[rank] || 500;
      if (t.isAI) {
        const keys = ["tires", "shocks", "topSpeed", "accel"];
        const k = keys[Math.floor(Math.random() * keys.length)];
        if (t.upgrades[k] < 4) t.upgrades[k] += 1;
        t.nitros = Math.min(8, t.nitros + 2);
      }
      this.profiles[slot] = {
        name: t.name,
        isAI: t.isAI,
        cash: t.cash,
        nitros: t.nitros,
        upgrades: { ...t.upgrades },
      };
    });

    this.mode = "shop";
    this.finishGraceTimer = null;
    $("wrong-way-banner").classList.add("hidden");
    this._syncTouchVisibility();
    this.audio.updateEngine(0, false, false, false);
    this.audio.playFinish();
    this._openSpeedShop();
  }

  _openSpeedShop() {
    $("shop-overlay").classList.remove("hidden");

    const resultsHtml = this.finishOrder
      .map((slot, idx) => {
        const t = this.trucks[slot];
        const def = TRUCK_DEFS[slot];
        const medal = ["🥇 1ST", "🥈 2ND", "🥉 3RD", "4TH"][idx];
        return `
          <div class="res-item" style="border-top-color:${def.css}">
            <div><strong>${medal}</strong></div>
            <div>${t.name}</div>
            <div style="color:#4ade80">+$${PRIZE_MONEY[idx]}</div>
          </div>
        `;
      })
      .join("");
    $("race-results").innerHTML = resultsHtml;

    const mySlot = this.local2P ? 0 : Math.max(0, this.net.mySlot);
    const renderShopCards = () => {
      const prof = this.profiles[mySlot];
      $("shop-cash").textContent = `$${prof.cash}`;
      $("shop-nitros").textContent = `${prof.nitros}`;

      $("shop-grid").innerHTML = UPGRADE_ITEMS.map((item) => {
        const isNitro = item.key === "nitroPack";
        const curLvl = isNitro ? prof.nitros : prof.upgrades[item.key];
        const maxed = !isNitro && curLvl >= item.max;
        const cost = isNitro ? item.baseCost : item.baseCost + curLvl * 600;
        const canAfford = !maxed && prof.cash >= cost;
        return `
          <div class="shop-card ${canAfford ? "" : "disabled"}" data-key="${item.key}" data-cost="${cost}">
            <h4>${item.label}</h4>
            <div class="lvl">${isNitro ? `OWNED: ${curLvl}` : `LVL ${curLvl} / ${item.max}`}</div>
            <div style="font-size:0.7rem;color:#94a3b8;margin-bottom:6px">${item.desc}</div>
            <div class="price">${maxed ? "MAXED" : "$" + cost}</div>
          </div>
        `;
      }).join("");

      $("shop-grid").querySelectorAll(".shop-card:not(.disabled)").forEach((el) => {
        el.addEventListener("click", () => {
          const key = el.dataset.key;
          const cost = Number(el.dataset.cost);
          if (prof.cash < cost) return;
          prof.cash -= cost;
          if (key === "nitroPack") prof.nitros = Math.min(15, prof.nitros + 3);
          else prof.upgrades[key] += 1;
          this.audio.playPickup("cash");
          renderShopCards();
        });
      });
    };

    renderShopCards();
    this._syncShopHostControls();
  }

  _renderScoreboard() {
    const ranked = [...this.trucks].sort((a, b) => b.progressScore - a.progressScore);
    const posMap = new Map(ranked.map((t, i) => [t.slot, i + 1]));
    const ord = ["", "1ST", "2ND", "3RD", "4TH"];

    $("scoreboard").innerHTML = this.trucks
      .map((t) => {
        const def = TRUCK_DEFS[t.slot];
        const pos = posMap.get(t.slot);
        const pips =
          t.nitros > 0
            ? Array.from({ length: Math.min(t.nitros, 10) })
                .map(() => `<span class="nitro-pip"></span>`)
                .join("")
            : `<span class="nitro-empty">NO NITRO</span>`;
        const tag = t.isAI ? "AI" : t.slot === this.net.mySlot ? "YOU" : "P" + (t.slot + 1);
        return `
          <div class="player-card ${t.nitroTimer > 0 ? "nitro-active" : ""}" style="border-top-color:${def.css}">
            <div class="card-head">
              <span>${t.name} <small style="opacity:.65">(${tag})</small></span>
              <span class="card-pos">${ord[pos]}</span>
            </div>
            <div class="card-stats">
              <span>LAP ${t.lap}/${this.track.laps}</span>
              <span style="color:#4ade80;font-weight:800">$${t.cash}</span>
            </div>
            <div class="nitro-bar">${pips}</div>
          </div>
        `;
      })
      .join("");
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const timeSec = now * 0.001;
    const localSlots = this._getLocalSlots();

    if (this.mode === "demo") {
      for (const t of this.trucks) {
        const aiIn = computeAIInput(t, this.track, this.pickups, dt);
        stepTruckPhysics(t, aiIn, this.track, dt);
      }
      resolveTruckCollisions(this.trucks);
      this.renderer.update(this.trucks, this.track, this.pickups, dt, timeSec, true, null, []);
    } else if (this.mode === "countdown") {
      this.countdownTimer -= dt;
      if (this.countdownTimer <= 0) {
        this.countdownVal -= 1;
        if (this.countdownVal > 0) {
          this._showCountdown(String(this.countdownVal));
          this.audio.playBeep(false);
          this.countdownTimer = 0.9;
        } else {
          this._showCountdown("GO!!!");
          this.audio.playBeep(true);
          this.mode = "racing";
          setTimeout(() => $("countdown-banner").classList.add("hidden"), 700);
        }
      }
      this.renderer.update(
        this.trucks,
        this.track,
        this.pickups,
        dt,
        timeSec,
        false,
        this.trucks[Math.max(0, this.net.mySlot)],
        localSlots
      );
    } else if (this.mode === "racing") {
      this.raceElapsed += dt;

      // Post-finish grace countdown prevents AFK drivers from holding up the race
      if (this.finishGraceTimer !== null) {
        this.finishGraceTimer -= dt;
        if (this.finishGraceTimer <= 0) {
          if (this.net.isHost) this.net.sendEvent("force_end");
          this._endRaceNow();
          requestAnimationFrame((t) => this.loop(t));
          return;
        }
      }

      const callbacks = {
        onNitro: (truck) => {
          const isLocalPlayer = truck.slot === this.net.mySlot || (this.local2P && truck.slot < 2);
          if (isLocalPlayer) {
            this.audio.playNitro();
            this.renderer.addShake(0.65);
          }
          this.renderer.emitBurst(truck.x, truck.y + 0.9, truck.z, 0x38bdf8, 10);
          if (truck.slot === this.net.mySlot) this.net.sendEvent("nitro");
        },
        onLand: (truck, impact) => {
          this.renderer.emitBurst(truck.x, truck.y + 0.2, truck.z, 0xc28a5b, 10);
          if (truck.slot === this.net.mySlot || (this.local2P && truck.slot < 2)) {
            this.audio.playBump(Math.min(1.2, impact / 15));
            this.renderer.addShake(0.35);
          }
        },
        onWallHit: (truck) => {
          if (truck.slot === this.net.mySlot) this.audio.playBump(0.5);
        },
        onLap: (truck) => {
          if (truck.slot === this.net.mySlot || (this.local2P && truck.slot < 2)) {
            this.audio.playBeep(true);
            this.showToast(
              truck.lap === this.track.laps
                ? `⚡ ${TRUCK_DEFS[truck.slot].label}: FINAL LAP! HIT NITRO!`
                : `${TRUCK_DEFS[truck.slot].label}: LAP ${truck.lap} / ${this.track.laps}`
            );
          }
        },
        onFinish: (truck) => {
          truck.finishTime = this.raceElapsed;
          if (!this.finishOrder.includes(truck.slot)) this.finishOrder.push(truck.slot);
          if (truck.slot === this.net.mySlot) {
            this.net.sendEvent("finish");
            this.showToast("🏁 CHECKERED FLAG!");
          }
          this._checkRaceEnd();
        },
      };

      for (const t of this.trucks) {
        if (this.local2P) {
          const inp =
            t.slot < 2 && !t.finished
              ? this._getHumanInput(t.slot)
              : computeAIInput(t, this.track, this.pickups, dt);
          stepTruckPhysics(t, inp, this.track, dt, callbacks);
        } else {
          const isMyTruck = t.slot === this.net.mySlot;
          if (isMyTruck) {
            const inp = t.finished ? computeAIInput(t, this.track, this.pickups, dt) : this._getHumanInput(0);
            stepTruckPhysics(t, inp, this.track, dt, callbacks);
          } else if (t.isAI && this.net.isHost) {
            const aiIn = computeAIInput(t, this.track, this.pickups, dt);
            stepTruckPhysics(t, aiIn, this.track, dt, callbacks);
          } else {
            t.x += t.vx * dt;
            t.z += t.vz * dt;
            t.wheelSpin += Math.hypot(t.vx, t.vz) * dt * 1.5;
            if (t.nitroTimer > 0) t.nitroTimer = Math.max(0, t.nitroTimer - dt);
          }
        }
      }

      resolveTruckCollisions(this.trucks, (x, y, z, force) => {
        this.renderer.emitBurst(x, y, z, 0xfef08a, 8);
        this.audio.playBump(Math.min(1.1, force / 16));
      });

      this._stepPickups(dt);
      this.net.maybeSync(now, this.trucks, this.pickups);

      const me = this.trucks[Math.max(0, this.net.mySlot)];
      if (me) {
        const spdRatio = Math.min(1, Math.hypot(me.vx, me.vz) / 32);
        this.audio.updateEngine(spdRatio, me.nitroTimer > 0, !me.grounded, true);
      }

      if (!this._lastHud || now - this._lastHud > 100) {
        this._lastHud = now;
        this._renderScoreboard();
        this._updateWrongWayBanner();
      }

      this.renderer.update(this.trucks, this.track, this.pickups, dt, timeSec, false, me, localSlots);
    } else if (this.mode === "shop") {
      this.renderer.update(this.trucks, this.track, this.pickups, dt, timeSec, true, null, []);
    }

    requestAnimationFrame((t) => this.loop(t));
  }
}

new SuperOffRoadGame();
