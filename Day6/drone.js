const canvas = document.querySelector("#flight-view");
const context = canvas.getContext("2d");
const select = document.querySelector("#aircraft-select");
const leftStick = document.querySelector("#left-stick");
const rightStick = document.querySelector("#right-stick");
const gimbalSlider = document.querySelector("#gimbal-slider");
const soundToggle = document.querySelector("#sound-toggle");
const toast = document.querySelector("#toast");

const aircraft = {
  avata: { name: "AVATA", speed: 14, acceleration: 5, capacity: 100, camera: "4K · 60 FPS", style: "AGILE FLIGHT" },
  air3s: { name: "AIR 3S", speed: 19, acceleration: 4, capacity: 100, camera: "4K · 60 FPS", style: "SMOOTH FLIGHT" },
  mini5: { name: "MINI 5 PRO", speed: 16, acceleration: 4.5, capacity: 100, camera: "4K · 60 FPS", style: "CINEMATIC FLIGHT" }
};

const flight = {
  x: 0,
  z: 0,
  altitude: 24,
  velocityX: 0,
  velocityZ: 0,
  yaw: 0,
  gimbal: -12,
  battery: 100,
  captures: 0,
  checkpoints: 0,
  seconds: 0,
  lastFrame: 0,
  toastTimeout: null
};

const waypoints = [
  { x: 45, z: -180 },
  { x: 180, z: -390 },
  { x: -110, z: -610 }
];

const controls = {
  left: { x: 0, y: 0 },
  right: { x: 0, y: 0 },
  keys: new Set()
};

let currentAircraft = aircraft[select.value];
let sound = null;
let viewWidth = 0;
let viewHeight = 0;
let pixelRatio = 1;
let flashUntil = 0;

const terrainColor = (x, z) => {
  const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  if (hash > 0.68) return "#849677";
  if (hash > 0.34) return "#819374";
  return "#7e9072";
};

function terrainHeight(x, z) {
  return 3
    + Math.sin(x * 0.008 + z * 0.003) * 3.2
    + Math.sin(x * 0.019 - z * 0.012) * 1.4
    + Math.cos(z * 0.016) * 1.1;
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  viewWidth = rect.width;
  viewHeight = rect.height;
  canvas.width = Math.round(viewWidth * pixelRatio);
  canvas.height = Math.round(viewHeight * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function project(worldX, worldZ, elevation) {
  const dx = worldX - flight.x;
  const dz = worldZ - flight.z;
  const cosine = Math.cos(flight.yaw);
  const sine = Math.sin(flight.yaw);
  const depth = dx * sine - dz * cosine;
  if (depth < 3) return null;
  const sideways = dx * cosine + dz * sine;
  const focal = Math.min(viewWidth, viewHeight) * 0.92;
  const horizon = viewHeight * 0.44 - flight.gimbal * 2.7;
  return {
    x: viewWidth / 2 + sideways * focal / depth,
    y: horizon + (flight.altitude - elevation) * focal / depth,
    depth
  };
}

function drawSky() {
  const horizon = viewHeight * 0.44 - flight.gimbal * 2.7;
  const sky = context.createLinearGradient(0, 0, 0, horizon + 40);
  sky.addColorStop(0, "#75a9a9");
  sky.addColorStop(0.52, "#b0c9bd");
  sky.addColorStop(1, "#e0d4b8");
  context.fillStyle = sky;
  context.fillRect(0, 0, viewWidth, viewHeight);

  const sunX = viewWidth * 0.78 - Math.sin(flight.yaw * 0.5) * 90;
  const sunY = Math.max(75, horizon * 0.48);
  const sunGlow = context.createRadialGradient(sunX, sunY, 8, sunX, sunY, 100);
  sunGlow.addColorStop(0, "rgba(255, 245, 206, 0.7)");
  sunGlow.addColorStop(0.15, "rgba(255, 239, 198, 0.25)");
  sunGlow.addColorStop(1, "rgba(255, 239, 198, 0)");
  context.fillStyle = sunGlow;
  context.fillRect(sunX - 100, sunY - 100, 200, 200);
  context.fillStyle = "rgba(255, 243, 214, 0.68)";
  context.beginPath();
  context.arc(sunX, sunY, 15, 0, Math.PI * 2);
  context.fill();

  drawMountainLayer(horizon, 0.28, "#738f8b", 0);
  drawMountainLayer(horizon, 0.16, "#869d91", 1);
}

function drawMountainLayer(horizon, amplitude, color, layer) {
  context.beginPath();
  context.moveTo(0, horizon + 15);
  const shift = flight.yaw * 80 + flight.x * (layer ? 0.006 : 0.003);
  for (let x = 0; x <= viewWidth + 10; x += 10) {
    const shape = Math.sin((x + shift) * 0.006 + layer) * 0.55
      + Math.sin((x + shift) * 0.013 + 1.8) * 0.28
      + Math.sin((x + shift) * 0.022) * 0.14;
    context.lineTo(x, horizon - 22 - shape * viewHeight * amplitude);
  }
  context.lineTo(viewWidth, horizon + 30);
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

function drawTerrain() {
  const columns = 26;
  const rows = 28;
  const cell = 32;
  const startX = Math.floor(flight.x / cell) * cell - columns * cell / 2;
  const startZ = Math.floor(flight.z / cell) * cell - rows * cell + 2;
  const tiles = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const worldX = startX + column * cell;
      const worldZ = startZ + row * cell;
      const corners = [
        project(worldX, worldZ, terrainHeight(worldX, worldZ)),
        project(worldX + cell, worldZ, terrainHeight(worldX + cell, worldZ)),
        project(worldX + cell, worldZ + cell, terrainHeight(worldX + cell, worldZ + cell)),
        project(worldX, worldZ + cell, terrainHeight(worldX, worldZ + cell))
      ];
      if (corners.some((corner) => !corner)) continue;
      const centerDepth = corners.reduce((sum, point) => sum + point.depth, 0) / corners.length;
      tiles.push({
        corners,
        centerDepth,
        color: terrainColor(Math.floor(worldX / (cell * 4)), Math.floor(worldZ / (cell * 4)))
      });
    }
  }

  tiles.sort((first, second) => second.centerDepth - first.centerDepth);
  for (const tile of tiles) {
    context.beginPath();
    context.moveTo(tile.corners[0].x, tile.corners[0].y);
    for (let corner = 1; corner < tile.corners.length; corner += 1) {
      context.lineTo(tile.corners[corner].x, tile.corners[corner].y);
    }
    context.closePath();
    context.fillStyle = tile.color;
    context.fill();
    context.strokeStyle = tile.color;
    context.lineWidth = 1;
    context.stroke();
  }

  drawRiver();
}

function drawRiver() {
  context.save();
  context.beginPath();
  for (let index = 0; index <= 45; index += 1) {
    const worldZ = flight.z - 750 + index * 19;
    const worldX = 105 + Math.sin(worldZ * 0.009) * 92 + Math.sin(worldZ * 0.021) * 24;
    const left = project(worldX - 8, worldZ, terrainHeight(worldX - 8, worldZ) - 0.5);
    const right = project(worldX + 8, worldZ, terrainHeight(worldX + 8, worldZ) - 0.5);
    if (!left || !right) continue;
    if (index === 0) context.moveTo(left.x, left.y);
    else context.lineTo(left.x, left.y);
  }
  for (let index = 45; index >= 0; index -= 1) {
    const worldZ = flight.z - 750 + index * 19;
    const worldX = 105 + Math.sin(worldZ * 0.009) * 92 + Math.sin(worldZ * 0.021) * 24;
    const right = project(worldX + 8, worldZ, terrainHeight(worldX + 8, worldZ) - 0.5);
    if (right) context.lineTo(right.x, right.y);
  }
  context.closePath();
  context.fillStyle = "rgba(104, 161, 161, 0.88)";
  context.fill();
  context.restore();
}

function drawTrees() {
  const nearestX = Math.floor(flight.x / 42) * 42;
  const nearestZ = Math.floor(flight.z / 39) * 39;
  for (let row = 0; row < 24; row += 1) {
    for (let column = -10; column <= 10; column += 1) {
      const seed = Math.abs(Math.sin(row * 73.1 + column * 37.7) * 48321.12) % 1;
      if (seed > 0.63) continue;
      const worldX = nearestX + column * 42 + Math.sin(row * 2 + column) * 11;
      const worldZ = nearestZ - row * 39 - 20 + Math.sin(column * 2.4 + row) * 12;
      const point = project(worldX, worldZ, terrainHeight(worldX, worldZ));
      if (!point || point.y > viewHeight * 0.92 || point.y < viewHeight * 0.18) continue;
      const variation = Math.abs(Math.sin(worldX * 0.11 + worldZ * 0.23));
      const size = Math.max(1.1, Math.min(8, 460 / point.depth)) * (0.72 + variation * 0.55);
      context.fillStyle = variation > 0.5 ? "#496d57" : "#54745b";
      context.beginPath();
      context.ellipse(point.x, point.y, size, size * 0.74, 0, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(201, 210, 166, 0.2)";
      context.beginPath();
      context.ellipse(point.x - size * 0.2, point.y - size * 0.2, size * 0.48, size * 0.37, 0, 0, Math.PI * 2);
      context.fill();
    }
  }
}

function drawWaypoint() {
  if (flight.checkpoints >= waypoints.length) return;
  const target = waypoints[flight.checkpoints];
  const point = project(target.x, target.z, terrainHeight(target.x, target.z) + 7);
  if (!point || point.y < 0 || point.y > viewHeight || point.x < -30 || point.x > viewWidth + 30) return;
  const size = Math.max(9, Math.min(55, 3300 / point.depth));
  const pulse = 1 + Math.sin(flight.seconds * 3.4) * 0.08;
  context.save();
  context.translate(point.x, point.y);
  context.scale(pulse, pulse);
  context.strokeStyle = "rgba(190, 255, 215, 0.85)";
  context.lineWidth = Math.max(1, 3 * size / 30);
  context.shadowColor = "#83ffd0";
  context.shadowBlur = 14;
  context.beginPath();
  context.arc(0, 0, size, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  context.moveTo(-size * 0.65, 0);
  context.lineTo(size * 0.65, 0);
  context.moveTo(0, -size * 0.65);
  context.lineTo(0, size * 0.65);
  context.stroke();
  context.restore();
}

function render() {
  const horizon = viewHeight * 0.44 - flight.gimbal * 2.7;
  const roll = controls.right.x;
  context.save();
  context.translate(viewWidth / 2, horizon);
  context.rotate(-roll * 0.035);
  context.translate(-viewWidth / 2, -horizon);
  drawSky();
  drawTerrain();
  drawTrees();
  drawWaypoint();
  context.restore();

  if (performance.now() < flashUntil) {
    context.fillStyle = `rgba(255, 255, 255, ${Math.max(0, (flashUntil - performance.now()) / 180) * 0.72})`;
    context.fillRect(0, 0, viewWidth, viewHeight);
  }
}

function updateFlight(delta) {
  const dt = Math.min(delta, 0.05);
  const gimbalInput = (controls.keys.has("KeyE") ? 1 : 0) - (controls.keys.has("KeyQ") ? 1 : 0);
  if (gimbalInput) {
    gimbalSlider.value = String(Math.max(-90, Math.min(25, Number(gimbalSlider.value) + gimbalInput * dt * 30)));
  }
  const leftX = controls.left.x + (controls.keys.has("KeyD") ? 1 : 0) - (controls.keys.has("KeyA") ? 1 : 0);
  const leftY = controls.left.y + (controls.keys.has("KeyS") ? 1 : 0) - (controls.keys.has("KeyW") ? 1 : 0);
  const rightX = controls.right.x + (controls.keys.has("ArrowRight") ? 1 : 0) - (controls.keys.has("ArrowLeft") ? 1 : 0);
  const rightY = controls.right.y + (controls.keys.has("ArrowDown") ? 1 : 0) - (controls.keys.has("ArrowUp") ? 1 : 0);
  const yawInput = Math.max(-1, Math.min(1, leftX));
  const throttleInput = Math.max(-1, Math.min(1, -leftY));
  const pitchInput = Math.max(-1, Math.min(1, -rightY));
  const rollInput = Math.max(-1, Math.min(1, rightX));
  const forward = pitchInput * currentAircraft.speed;
  const strafe = rollInput * currentAircraft.speed * 0.72;
  const targetX = Math.sin(flight.yaw) * forward + Math.cos(flight.yaw) * strafe;
  const targetZ = -Math.cos(flight.yaw) * forward + Math.sin(flight.yaw) * strafe;
  const response = Math.min(1, dt * currentAircraft.acceleration);

  flight.velocityX += (targetX - flight.velocityX) * response;
  flight.velocityZ += (targetZ - flight.velocityZ) * response;
  flight.x += flight.velocityX * dt;
  flight.z += flight.velocityZ * dt;
  flight.yaw = (flight.yaw + yawInput * dt * 0.8 + Math.PI * 2) % (Math.PI * 2);
  flight.altitude = Math.max(2, Math.min(120, flight.altitude + throttleInput * dt * 7));
  flight.gimbal = Number(gimbalSlider.value);
  flight.seconds += dt;
  flight.battery = Math.max(0, flight.battery - dt * (0.007 + Math.abs(forward) * 0.0007 + Math.abs(throttleInput) * 0.003));

  if (flight.checkpoints < waypoints.length) {
    const target = waypoints[flight.checkpoints];
    if (Math.hypot(target.x - flight.x, target.z - flight.z) < 22) {
      flight.checkpoints += 1;
      document.querySelector("#checkpoint-count").innerHTML = `${flight.checkpoints} <small>/ 3</small>`;
      showToast(flight.checkpoints === waypoints.length ? "FLIGHT PATH COMPLETE" : "WAYPOINT REACHED");
    }
  }

  updateReadouts();
  updateSound(throttleInput, pitchInput);
}

function updateReadouts() {
  const speed = Math.hypot(flight.velocityX, flight.velocityZ);
  const startDistance = Math.hypot(flight.x, flight.z);
  const heading = Math.round(flight.yaw * 180 / Math.PI) % 360;
  document.querySelector("#flight-state").textContent = speed > 0.5 ? "IN FLIGHT" : "READY TO FLY";
  document.querySelector("#altitude").textContent = flight.altitude.toFixed(1);
  document.querySelector("#speed").textContent = speed.toFixed(1);
  document.querySelector("#distance").textContent = Math.round(startDistance);
  document.querySelector("#gimbal-readout").textContent = Math.round(flight.gimbal);
  document.querySelector("#heading").textContent = `${String(heading).padStart(3, "0")}°`;
  document.querySelector("#battery-level").style.width = `${flight.battery}%`;
  document.querySelector("#battery-readout").textContent = `${Math.ceil(flight.battery)}%`;

  if (flight.checkpoints < waypoints.length) {
    const target = waypoints[flight.checkpoints];
    const distance = Math.round(Math.hypot(target.x - flight.x, target.z - flight.z));
    document.querySelector("#waypoint-bearing").textContent = `WAYPOINT · ${distance} m`;
    document.querySelector("#checkpoint-hint").textContent = `${distance} m to the next marker`;
  } else {
    document.querySelector("#waypoint-bearing").textContent = "FLIGHT PATH COMPLETE";
    document.querySelector("#checkpoint-hint").textContent = "Nice flying. Keep exploring.";
    document.querySelector(".waypoint-arrow").textContent = "✓";
  }
}

function frame(time) {
  if (!flight.lastFrame) flight.lastFrame = time;
  const delta = (time - flight.lastFrame) / 1000;
  flight.lastFrame = time;
  updateFlight(delta);
  render();
  requestAnimationFrame(frame);
}

function setStickPosition(stick, state, event) {
  const bounds = stick.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const radius = bounds.width * 0.34;
  const offsetX = event.clientX - centerX;
  const offsetY = event.clientY - centerY;
  const magnitude = Math.hypot(offsetX, offsetY);
  const scale = magnitude > radius ? radius / magnitude : 1;
  state.x = offsetX * scale / radius;
  state.y = offsetY * scale / radius;
  const knob = stick.querySelector(".stick-knob");
  knob.style.left = `${50 + state.x * 34}%`;
  knob.style.top = `${50 + state.y * 34}%`;
}

function resetStick(stick, state) {
  state.x = 0;
  state.y = 0;
  stick.classList.remove("is-active");
  const knob = stick.querySelector(".stick-knob");
  knob.style.left = "50%";
  knob.style.top = "50%";
}

function bindStick(stick, state) {
  stick.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    stick.setPointerCapture(event.pointerId);
    stick.classList.add("is-active");
    setStickPosition(stick, state, event);
  });
  stick.addEventListener("pointermove", (event) => {
    if (stick.hasPointerCapture(event.pointerId)) setStickPosition(stick, state, event);
  });
  stick.addEventListener("pointerup", () => resetStick(stick, state));
  stick.addEventListener("pointercancel", () => resetStick(stick, state));
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(flight.toastTimeout);
  flight.toastTimeout = setTimeout(() => toast.classList.remove("is-visible"), 1500);
}

function takePhoto() {
  flight.captures += 1;
  document.querySelector("#capture-count").textContent = String(flight.captures).padStart(2, "0");
  flashUntil = performance.now() + 180;
  showToast("PHOTO CAPTURED");
}

function startSound() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) {
    showToast("AUDIO IS NOT AVAILABLE IN THIS BROWSER");
    return;
  }
  const audioContext = new AudioContext();
  const master = audioContext.createGain();
  const filter = audioContext.createBiquadFilter();
  const oscillator = audioContext.createOscillator();
  const overtone = audioContext.createOscillator();
  const lfo = audioContext.createOscillator();
  const lfoGain = audioContext.createGain();

  master.gain.value = 0;
  filter.type = "lowpass";
  filter.frequency.value = 850;
  oscillator.type = "sawtooth";
  oscillator.frequency.value = 82;
  overtone.type = "triangle";
  overtone.frequency.value = 164;
  lfo.type = "sine";
  lfo.frequency.value = 13;
  lfoGain.gain.value = 0.06;
  lfo.connect(lfoGain);
  lfoGain.connect(master.gain);
  oscillator.connect(filter);
  overtone.connect(filter);
  filter.connect(master);
  master.connect(audioContext.destination);
  oscillator.start();
  overtone.start();
  lfo.start();
  sound = { audioContext, master, oscillator, overtone };
}

function updateSound(throttle, pitch) {
  if (!sound) return;
  const activity = Math.min(1, Math.abs(throttle) * 0.5 + Math.abs(pitch) * 0.5);
  const now = sound.audioContext.currentTime;
  const baseFrequency = 75 + activity * 42 + Math.hypot(flight.velocityX, flight.velocityZ) * 1.4;
  sound.master.gain.setTargetAtTime(0.025 + activity * 0.045, now, 0.12);
  sound.oscillator.frequency.setTargetAtTime(baseFrequency, now, 0.1);
  sound.overtone.frequency.setTargetAtTime(baseFrequency * 2.03, now, 0.1);
}

bindStick(leftStick, controls.left);
bindStick(rightStick, controls.right);
window.addEventListener("resize", resizeCanvas);
resizeCanvas();
requestAnimationFrame(frame);

window.addEventListener("keydown", (event) => {
  const supported = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  if (supported.includes(event.code)) {
    event.preventDefault();
    controls.keys.add(event.code);
  }
});
window.addEventListener("keyup", (event) => controls.keys.delete(event.code));
window.addEventListener("blur", () => {
  controls.keys.clear();
  resetStick(leftStick, controls.left);
  resetStick(rightStick, controls.right);
});

select.addEventListener("change", () => {
  currentAircraft = aircraft[select.value];
  document.querySelector("#aircraft-caption").textContent = `${currentAircraft.name} · ${currentAircraft.style}`;
  document.querySelector("#camera-mode").textContent = currentAircraft.camera;
  showToast(`${currentAircraft.name} SELECTED`);
});

gimbalSlider.addEventListener("input", () => {
  document.querySelector("#gimbal-readout").textContent = gimbalSlider.value;
});

document.querySelector("#capture-button").addEventListener("click", takePhoto);
soundToggle.addEventListener("click", async () => {
  if (!sound) {
    startSound();
    if (sound) await sound.audioContext.resume();
  }
  if (!sound) return;
  const enabled = soundToggle.getAttribute("aria-pressed") !== "true";
  soundToggle.setAttribute("aria-pressed", String(enabled));
  soundToggle.setAttribute("aria-label", enabled ? "Disable drone sound" : "Enable drone sound");
  document.querySelector("#sound-icon").textContent = enabled ? "♫" : "♪";
  sound.master.gain.setTargetAtTime(enabled ? 0.045 : 0, sound.audioContext.currentTime, 0.12);
});
