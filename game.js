const CONFIG = {
  gridSize: 20,
  tickMs: 140,
  minTickMs: 70,
  tickStepMs: 5,
  foodCount: 3,
  goldenEvery: 5,
};

const LEAGUES = [
  { name: "Sunday League", fromTick: 121 },
  { name: "County League", fromTick: 101 },
  { name: "Championship", fromTick: 86 },
  { name: "Champions League", fromTick: 70 },
];

const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};

function makeRng() {
  return Math.random;
}

function tickForScore(score) {
  return Math.max(CONFIG.minTickMs, CONFIG.tickMs - CONFIG.tickStepMs * score);
}

function leagueForScore(score) {
  const tick = tickForScore(score);
  for (let i = 0; i < LEAGUES.length; i += 1) {
    if (tick >= LEAGUES[i].fromTick) return LEAGUES[i].name;
  }
  return LEAGUES[LEAGUES.length - 1].name;
}

function createGame({ gridSize, rng = makeRng() } = {}) {
  const size = gridSize ?? CONFIG.gridSize;

  const state = {
    gridSize: size,
    snake: [
      { x: Math.floor(size / 2), y: Math.floor(size / 2) },
      { x: Math.floor(size / 2) - 1, y: Math.floor(size / 2) },
    ],
    direction: "right",
    foods: [],
    score: 0,
    alive: true,
    won: false,
    spawns: 0,
    lastEat: null,
    wrapped: false,
  };

  let directionQueue = [];

  const placeFood = () => {
    const open = [];
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const onSnake = state.snake.some((segment) => segment.x === x && segment.y === y);
        const onFood = state.foods.some((food) => food.x === x && food.y === y);
        if (!onSnake && !onFood) {
          open.push({ x, y });
        }
      }
    }

    if (open.length === 0) {
      return null;
    }

    const idx = Math.floor(rng() * open.length);
    return open[idx];
  };

  const spawnFood = () => {
    const spot = placeFood();
    if (!spot) return null;
    state.spawns += 1;
    return { x: spot.x, y: spot.y, golden: state.spawns % CONFIG.goldenEvery === 0 };
  };

  const ensureFoods = () => {
    while (state.foods.length < CONFIG.foodCount) {
      const nextFood = spawnFood();
      if (!nextFood) break;
      state.foods.push(nextFood);
    }
    if (state.foods.length === 0) {
      // The board is completely full: a defined end instead of silent starvation.
      state.won = true;
    }
  };

  ensureFoods();

  const setDirection = (dir) => {
    if (!DIRECTIONS[dir]) return;
    const lastQueued = directionQueue.length
      ? directionQueue[directionQueue.length - 1]
      : state.direction;
    if (dir === lastQueued || OPPOSITE[dir] === lastQueued) return;
    if (directionQueue.length >= 2) return;
    directionQueue.push(dir);
  };

  const step = () => {
    if (!state.alive || state.won) return;

    if (directionQueue.length > 0) {
      state.direction = directionQueue.shift();
    }
    const head = state.snake[0];
    const delta = DIRECTIONS[state.direction];
    const next = { x: head.x + delta.x, y: head.y + delta.y };

    if (next.x < 0) {
      next.x = size - 1;
      state.wrapped = true;
    }
    if (next.y < 0) {
      next.y = size - 1;
      state.wrapped = true;
    }
    if (next.x >= size) {
      next.x = 0;
      state.wrapped = true;
    }
    if (next.y >= size) {
      next.y = 0;
      state.wrapped = true;
    }

    // Fairness: when the head is not eating this tick, the tail tip counts as
    // free — it vacates its cell this very tick, so tail chases stay survivable.
    const willEat = state.foods.some((food) => food.x === next.x && food.y === next.y);
    const bodyToCheck = willEat ? state.snake : state.snake.slice(0, -1);
    if (bodyToCheck.some((segment) => segment.x === next.x && segment.y === next.y)) {
      state.alive = false;
      return;
    }

    state.snake.unshift(next);

    if (willEat) {
      const foodIndex = state.foods.findIndex(
        (food) => food.x === next.x && food.y === next.y
      );
      const eaten = state.foods[foodIndex];
      state.score += eaten.golden ? 5 : 1;
      state.lastEat = { x: eaten.x, y: eaten.y, golden: eaten.golden };
      state.foods.splice(foodIndex, 1);
      ensureFoods();
    } else {
      state.snake.pop();
    }
  };

  const reset = () => {
    state.snake = [
      { x: Math.floor(size / 2), y: Math.floor(size / 2) },
      { x: Math.floor(size / 2) - 1, y: Math.floor(size / 2) },
    ];
    state.direction = "right";
    directionQueue = [];
    state.score = 0;
    state.alive = true;
    state.won = false;
    state.spawns = 0;
    state.lastEat = null;
    state.wrapped = false;
    state.foods = [];
    ensureFoods();
  };

  return { state, step, setDirection, reset };
}

function setupUI() {
  const canvas = document.getElementById("board");
  const scoreValue = document.getElementById("scoreValue");
  const bestValue = document.getElementById("bestValue");
  const leagueValue = document.getElementById("leagueValue");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayText = document.getElementById("overlayText");
  const startBtn = document.getElementById("startBtn");
  const restartBtn = document.getElementById("restartBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  const soundBtn = document.getElementById("soundBtn");
  const dirButtons = Array.from(document.querySelectorAll(".dir"));

  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");

  const game = createGame({ gridSize: CONFIG.gridSize });

  // Logical drawing units; the backing store is scaled by devicePixelRatio so
  // sprites and pitch lines stay crisp on HiDPI screens.
  const LOGICAL_SIZE = 480;

  const rootStyles = getComputedStyle(document.documentElement);
  const COLORS = {
    grass: "#2a7c3f",
    snake: rootStyles.getPropertyValue("--snake").trim() || "#d64545",
    snakeHead: rootStyles.getPropertyValue("--snake-head").trim() || "#a82d2d",
    food: rootStyles.getPropertyValue("--food").trim() || "#c6452d",
    gold: "#f7c948",
  };
  const CONFETTI_COLORS = ["#f7c948", "#e85d4a", "#7bd389", "#5db7f7", "#f0a6ca", "#ffffff"];

  const headImage = new Image();
  const foodImage = new Image();
  let headReady = false;
  let foodReady = false;
  headImage.onload = () => {
    headReady = true;
  };
  foodImage.onload = () => {
    foodReady = true;
  };
  headImage.src = "img/mokio.webp";
  foodImage.src = "img/ball.webp";

  const mobileQuery = window.matchMedia("(max-width: 600px)");

  let running = false;
  let lastTime = 0;
  let accumulator = 0;
  const effects = [];
  let wrapPulse = 0;
  let flashPulse = 0;
  let shakePulse = 0;

  const BEST_KEY = "mokio-best";
  const MUTE_KEY = "mokio-muted";
  const storageGet = (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const storageSet = (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable (private mode etc.) — play on without persistence */
    }
  };

  let muted = storageGet(MUTE_KEY) === "1";
  let best = Number.parseInt(storageGet(BEST_KEY) ?? "", 10);
  if (!Number.isFinite(best) || best < 0) best = 0;

  const music = new Audio("theme.mp3");
  music.loop = true;
  music.volume = 0.35;

  let audioCtx = null;
  const ensureAudioCtx = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch {
      // Construction or resume can throw on locked-down audio setups;
      // callers treat null as "sound unavailable", never as fatal.
      return null;
    }
  };

  const blip = (freq, duration, type, slideTo, peak = 0.07) => {
    if (muted) return;
    try {
      const ac = ensureAudioCtx();
      if (!ac) return;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + duration);
      }
      gain.gain.setValueAtTime(peak, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration);
    } catch {
      /* Audio can fail (blocked autoplay, missing device) — never let it kill the game loop */
    }
  };

  const sfxEat = (golden) =>
    golden ? blip(880, 0.16, "square", 1420) : blip(520, 0.11, "square", 780);
  const sfxDeath = () => blip(320, 0.5, "sawtooth", 55, 0.1);
  const sfxWrap = () => blip(190, 0.09, "triangle", 360, 0.045);
  let celebrateTimers = [];
  const sfxCelebrate = () => {
    blip(523, 0.14, "square");
    celebrateTimers.push(window.setTimeout(() => blip(659, 0.14, "square"), 130));
    celebrateTimers.push(window.setTimeout(() => blip(784, 0.28, "square"), 260));
  };

  let musicBlocked = false;

  const applyMuteButton = () => {
    if (!soundBtn) return;
    soundBtn.textContent = musicBlocked
      ? "Sound: Blocked"
      : muted
        ? "Sound: Off"
        : "Sound: On";
    soundBtn.setAttribute("aria-pressed", muted || musicBlocked ? "false" : "true");
    music.muted = muted;
  };

  // Autoplay policies reject play() until a user gesture happens. Surface the
  // rejection on #soundBtn instead of swallowing it, and retry on every start.
  const playMusic = () => {
    if (muted) return;
    music
      .play()
      .then(() => {
        if (musicBlocked) {
          musicBlocked = false;
          applyMuteButton();
        }
      })
      .catch(() => {
        musicBlocked = true;
        applyMuteButton();
      });
  };

  const DEATH_QUIPS = [
    "Tackled from behind — by your own tail.",
    "The referee saw nothing. Your run did.",
    "Sent off for handling the ball. All of them.",
    "A beautiful run, ruined at the byline.",
  ];

  let runStartBest = best;
  let celebratedBest = false;

  const pitchCanvas = document.createElement("canvas");
  let pitchPx = 0;

  const buildPitch = (px) => {
    pitchCanvas.width = px;
    pitchCanvas.height = px;
    const pctx = pitchCanvas.getContext("2d");
    const scale = px / LOGICAL_SIZE;
    pctx.setTransform(scale, 0, 0, scale, 0, 0);

    pctx.fillStyle = COLORS.grass;
    pctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    const cell = LOGICAL_SIZE / game.state.gridSize;

    for (let i = 0; i < 8; i += 1) {
      pctx.fillStyle = i % 2 === 0 ? "#348f49" : "#2d8442";
      pctx.fillRect(0, (LOGICAL_SIZE / 8) * i, LOGICAL_SIZE, LOGICAL_SIZE / 8);
    }

    // Touchlines sit ON the canvas edge so the playable grid lives inside them.
    pctx.strokeStyle = "rgba(255,255,255,0.92)";
    pctx.lineWidth = 4;
    pctx.strokeRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    pctx.beginPath();
    pctx.moveTo(LOGICAL_SIZE / 2, 0);
    pctx.lineTo(LOGICAL_SIZE / 2, LOGICAL_SIZE);
    pctx.stroke();

    pctx.beginPath();
    pctx.arc(LOGICAL_SIZE / 2, LOGICAL_SIZE / 2, cell * 2.2, 0, Math.PI * 2);
    pctx.stroke();

    pctx.beginPath();
    pctx.arc(LOGICAL_SIZE / 2, LOGICAL_SIZE / 2, 4, 0, Math.PI * 2);
    pctx.fillStyle = "rgba(255,255,255,0.92)";
    pctx.fill();

    const boxDepth = cell * 3;
    const boxWidth = cell * 6;
    const goalDepth = cell * 1.3;
    const goalWidth = cell * 2.8;
    const boxY = LOGICAL_SIZE / 2 - boxWidth / 2;

    pctx.strokeRect(0, boxY, boxDepth, boxWidth);
    pctx.strokeRect(LOGICAL_SIZE - boxDepth, boxY, boxDepth, boxWidth);
    pctx.strokeRect(0, LOGICAL_SIZE / 2 - goalWidth / 2, goalDepth, goalWidth);
    pctx.strokeRect(
      LOGICAL_SIZE - goalDepth,
      LOGICAL_SIZE / 2 - goalWidth / 2,
      goalDepth,
      goalWidth
    );

    pctx.strokeStyle = "rgba(255,255,255,0.08)";
    pctx.lineWidth = 1;
    for (let i = 1; i < game.state.gridSize; i += 1) {
      pctx.beginPath();
      pctx.moveTo(i * cell, 0);
      pctx.lineTo(i * cell, LOGICAL_SIZE);
      pctx.stroke();
      pctx.beginPath();
      pctx.moveTo(0, i * cell);
      pctx.lineTo(LOGICAL_SIZE, i * cell);
      pctx.stroke();
    }
  };

  const resizeCanvas = () => {
    const cssSize = canvas.clientWidth || LOGICAL_SIZE;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const px = Math.max(1, Math.round(cssSize * dpr));
    if (canvas.width !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const scale = canvas.width / LOGICAL_SIZE;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (pitchPx !== canvas.width) {
      pitchPx = canvas.width;
      buildPitch(canvas.width);
    }
  };

  const setOverlay = (show, title = "", text = "", focusTarget = null) => {
    overlay.classList.toggle("show", show);
    if (title) overlayTitle.textContent = title;
    if (text) overlayText.textContent = text;
    // A class-only hide leaves Start/Restart tabbable: Enter on the invisible
    // Restart button would wipe a live run. Pull them out of the tab order
    // while hidden and restore (plus focus the intended button) when shown.
    [startBtn, restartBtn].forEach((btn) => {
      if (!btn) return;
      if (show) {
        btn.removeAttribute("tabindex");
        btn.removeAttribute("aria-hidden");
      } else {
        btn.setAttribute("tabindex", "-1");
        btn.setAttribute("aria-hidden", "true");
        if (document.activeElement === btn) btn.blur();
      }
    });
    if (show && focusTarget) {
      window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
    }
  };

  const cellCenter = (cellX, cellY) => {
    const cell = LOGICAL_SIZE / game.state.gridSize;
    return { x: cellX * cell + cell / 2, y: cellY * cell + cell / 2, cell };
  };

  const popAt = (cellX, cellY, color) => {
    const c = cellCenter(cellX, cellY);
    effects.push({ kind: "pop", x: c.x, y: c.y, cell: c.cell, age: 0, ttl: 0.3, color });
  };

  const floatText = (text, cellX, cellY, color) => {
    const c = cellCenter(cellX, cellY);
    effects.push({
      kind: "float",
      text,
      x: Math.min(Math.max(c.x, 44), LOGICAL_SIZE - 44),
      y: Math.max(c.y - c.cell * 0.5, 20),
      age: 0,
      ttl: 1,
      color,
    });
  };

  const confettiBurst = (count) => {
    for (let i = 0; i < count; i += 1) {
      effects.push({
        kind: "confetti",
        x: Math.random() * LOGICAL_SIZE,
        y: -20 - Math.random() * LOGICAL_SIZE * 0.3,
        vx: (Math.random() - 0.5) * 46,
        vy: 130 + Math.random() * 170,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 9,
        size: 4 + Math.random() * 5,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        age: 0,
        ttl: 1.9,
      });
    }
  };

  const updateHUD = () => {
    scoreValue.textContent = String(game.state.score);
    if (bestValue) bestValue.textContent = String(Math.max(best, game.state.score));
    if (leagueValue) leagueValue.textContent = leagueForScore(game.state.score);
  };

  const clearRunEffects = () => {
    effects.length = 0;
    wrapPulse = 0;
    flashPulse = 0;
    shakePulse = 0;
    celebrateTimers.forEach((timerId) => window.clearTimeout(timerId));
    celebrateTimers = [];
  };

  const beginRun = () => {
    runStartBest = best;
    celebratedBest = false;
    accumulator = 0;
    lastTime = 0;
  };

  const start = () => {
    ensureAudioCtx();
    if (!game.state.alive) {
      game.reset();
    }
    beginRun();
    clearRunEffects();
    running = true;
    setOverlay(false);
    playMusic();
  };

  const pause = () => {
    running = false;
    music.pause();
    if (game.state.alive && !game.state.won) {
      setOverlay(true, "Paused", "Press resume to continue.");
    }
  };

  const resume = () => {
    if (game.state.alive && !game.state.won) {
      ensureAudioCtx();
      beginRun();
      running = true;
      setOverlay(false);
      playMusic();
    }
  };

  const restart = () => {
    ensureAudioCtx();
    game.reset();
    beginRun();
    clearRunEffects();
    running = true;
    setOverlay(false);
    playMusic();
  };

  const toggleMute = () => {
    if (musicBlocked && !muted) {
      // Sound was wanted but the browser blocked it — this click is a retry.
      ensureAudioCtx();
      playMusic();
      return;
    }
    muted = !muted;
    storageSet(MUTE_KEY, muted ? "1" : "0");
    musicBlocked = false;
    applyMuteButton();
    if (!muted) {
      // Unmuting is the second chance to unlock audio: retry playback.
      ensureAudioCtx();
      playMusic();
    }
  };

  const handleGameOver = () => {
    running = false;
    music.pause();
    shakePulse = 1;
    flashPulse = 1;
    sfxDeath();
    storageSet(BEST_KEY, String(best));
    const quip = DEATH_QUIPS[Math.floor(Math.random() * DEATH_QUIPS.length)];
    let text = quip;
    if (best > runStartBest) {
      text += ` New best: ${best}!`;
    }
    setOverlay(true, "Game Over", text, restartBtn);
  };

  const handleWin = () => {
    running = false;
    music.pause();
    sfxCelebrate();
    storageSet(BEST_KEY, String(best));
    setOverlay(
      true,
      "Champions!",
      `Every blade of grass claimed — final score ${game.state.score}.`,
      restartBtn
    );
    confettiBurst(140);
  };

  const draw = () => {
    ctx.save();
    if (shakePulse > 0) {
      const magnitude = shakePulse * 6;
      ctx.translate((Math.random() - 0.5) * magnitude, (Math.random() - 0.5) * magnitude);
    }

    ctx.drawImage(pitchCanvas, 0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    const cell = LOGICAL_SIZE / game.state.gridSize;

    if (wrapPulse > 0) {
      ctx.strokeStyle = `rgba(255,255,255,${(0.6 * wrapPulse).toFixed(3)})`;
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, LOGICAL_SIZE - 10, LOGICAL_SIZE - 10);
    }

    game.state.snake.forEach((segment, idx) => {
      if (idx === 0) return;
      ctx.fillStyle = COLORS.snake;
      ctx.fillRect(segment.x * cell + 1, segment.y * cell + 1, cell - 2, cell - 2);
    });

    // Subtle highlight on the tail tip: teaches the fair tail-chase rule.
    if (game.state.snake.length > 2) {
      const tail = game.state.snake[game.state.snake.length - 1];
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 2;
      ctx.strokeRect(tail.x * cell + 2, tail.y * cell + 2, cell - 4, cell - 4);
    }

    // Foods render above the body and head so an adjacent ball is never hidden.
    game.state.foods.forEach((food) => {
      const fx = food.x * cell + 2;
      const fy = food.y * cell + 2;
      const fsize = cell - 4;
      if (food.golden) {
        const glow = 0.45 + 0.2 * Math.sin(performance.now() / 150);
        // The glow rect overhangs half a cell past the food cell; on an edge
        // row/column it must reappear across the wrap seam, not clip flat.
        const glowOffsets = [[0, 0]];
        if (food.x === 0) glowOffsets.push([LOGICAL_SIZE, 0]);
        if (food.x === game.state.gridSize - 1) glowOffsets.push([-LOGICAL_SIZE, 0]);
        if (food.y === 0) glowOffsets.push([0, LOGICAL_SIZE]);
        if (food.y === game.state.gridSize - 1) glowOffsets.push([0, -LOGICAL_SIZE]);
        for (const [ox, oy] of glowOffsets) {
          const cx = fx + fsize / 2 + ox;
          const cy = fy + fsize / 2 + oy;
          const gradient = ctx.createRadialGradient(cx, cy, 2, cx, cy, cell * 0.95);
          gradient.addColorStop(0, `rgba(247,201,72,${glow.toFixed(3)})`);
          gradient.addColorStop(1, "rgba(247,201,72,0)");
          ctx.fillStyle = gradient;
          ctx.fillRect(fx - cell * 0.5 + ox, fy - cell * 0.5 + oy, cell * 2, cell * 2);
        }
      }
      if (foodReady) {
        ctx.drawImage(foodImage, fx, fy, fsize, fsize);
        if (food.golden) {
          ctx.fillStyle = "rgba(247,201,72,0.5)";
          ctx.beginPath();
          ctx.arc(fx + fsize / 2, fy + fsize / 2, fsize / 2 - 1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = food.golden ? COLORS.gold : COLORS.food;
        ctx.fillRect(fx, fy, fsize, fsize);
      }
    });

    const head = game.state.snake[0];
    if (headReady) {
      const hx = head.x * cell + 1;
      const hy = head.y * cell + 1;
      const segSize = cell - 2;
      const headScale = mobileQuery.matches ? 1 : 1.25;
      const headSize = segSize * headScale;
      const radius = headSize / 2;
      const centerX = hx + segSize / 2;
      const centerY = hy + segSize / 2;
      const paintHeadAt = (cx, cy) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(headImage, cx - radius, cy - radius, headSize, headSize);
        ctx.restore();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.12)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      };
      paintHeadAt(centerX, centerY);
      // The 1.25x head pokes past its cell; where that sliver crosses a board
      // edge, draw the wrapped twin on the opposite side instead of clipping.
      const offX =
        centerX < radius
          ? LOGICAL_SIZE
          : centerX > LOGICAL_SIZE - radius
            ? -LOGICAL_SIZE
            : 0;
      const offY =
        centerY < radius
          ? LOGICAL_SIZE
          : centerY > LOGICAL_SIZE - radius
            ? -LOGICAL_SIZE
            : 0;
      if (offX) paintHeadAt(centerX + offX, centerY);
      if (offY) paintHeadAt(centerX, centerY + offY);
      if (offX && offY) paintHeadAt(centerX + offX, centerY + offY);
    } else {
      ctx.fillStyle = COLORS.snakeHead;
      ctx.fillRect(head.x * cell + 1, head.y * cell + 1, cell - 2, cell - 2);
    }

    effects.forEach((fx) => {
      const t = Math.min(1, fx.age / fx.ttl);
      if (fx.kind === "pop") {
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3 * (1 - t) + 1;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.cell * (0.25 + 0.55 * t), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (fx.kind === "float") {
        ctx.save();
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = fx.color;
        ctx.font = "bold 16px Georgia, serif";
        ctx.textAlign = "center";
        ctx.fillText(fx.text, fx.x, fx.y - t * 24);
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - t * 0.7;
        ctx.translate(fx.x, fx.y);
        ctx.rotate(fx.rot);
        ctx.fillStyle = fx.color;
        ctx.fillRect(-fx.size / 2, -fx.size / 2, fx.size, fx.size * 0.62);
        ctx.restore();
      }
    });

    if (flashPulse > 0) {
      ctx.fillStyle = `rgba(214,69,69,${(0.32 * flashPulse).toFixed(3)})`;
      ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);
    }

    ctx.restore();
  };

  const tick = (time) => {
    // The next frame is scheduled in a finally block so a thrown audio or
    // render error can never permanently freeze the game loop.
    try {
      if (!lastTime) lastTime = time;
      // Clamp huge frames (tab hide/refocus) so the snake never teleports.
      const delta = Math.min(time - lastTime, 250);
      lastTime = time;
      accumulator += delta;
      const dt = delta / 1000;

      while (accumulator >= tickForScore(game.state.score)) {
        // Capture the interval BEFORE stepping: eating raises the score and
        // shrinks the following interval, but this tick must pay the old one
        // or every golden eat would smuggle in an extra step.
        const interval = tickForScore(game.state.score);
        if (running && game.state.alive && !game.state.won) {
          game.step();

          if (game.state.wrapped) {
            game.state.wrapped = false;
            wrapPulse = 1;
            sfxWrap();
          }
          if (game.state.lastEat) {
            const eat = game.state.lastEat;
            game.state.lastEat = null;
            popAt(eat.x, eat.y, eat.golden ? COLORS.gold : "rgba(255,255,255,0.9)");
            floatText(eat.golden ? "+5" : "+1", eat.x, eat.y, eat.golden ? COLORS.gold : "#ffffff");
            sfxEat(eat.golden);
          }

          updateHUD();

          if (game.state.score > best) {
            best = game.state.score;
            storageSet(BEST_KEY, String(best));
            // Celebrate once per run whenever the run beats its starting
            // best — including a fresh player's first-ever points (0 -> N).
            if (!celebratedBest) {
              celebratedBest = true;
              floatText("NEW BEST!", game.state.gridSize / 2 - 1, 1, COLORS.gold);
              confettiBurst(60);
              sfxCelebrate();
            }
          }

          if (!game.state.alive) {
            handleGameOver();
          } else if (game.state.won) {
            handleWin();
          }
        }
        accumulator -= interval;
      }

      for (let i = effects.length - 1; i >= 0; i -= 1) {
        const fx = effects[i];
        fx.age += dt;
        if (fx.kind === "confetti") {
          fx.x += fx.vx * dt;
          fx.y += fx.vy * dt;
          fx.rot += fx.vr * dt;
          if (fx.y > LOGICAL_SIZE + 20) fx.age = fx.ttl;
        }
        if (fx.age >= fx.ttl) effects.splice(i, 1);
      }
      wrapPulse = Math.max(0, wrapPulse - dt * 3.2);
      flashPulse = Math.max(0, flashPulse - dt * 2.4);
      shakePulse = Math.max(0, shakePulse - dt * 1.8);

      draw();
    } finally {
      requestAnimationFrame(tick);
    }
  };

  const KEY_DIRS = {
    arrowup: "up",
    w: "up",
    arrowdown: "down",
    s: "down",
    arrowleft: "left",
    a: "left",
    arrowright: "right",
    d: "right",
  };

  const onKey = (event) => {
    const key = event.key.toLowerCase();
    const dir = KEY_DIRS[key];
    if (dir) {
      event.preventDefault();
      game.setDirection(dir);
      return;
    }
    if (key === " ") {
      event.preventDefault();
      if (!game.state.alive || game.state.won) {
        restart();
      } else if (running) {
        pause();
      } else {
        resume();
      }
    }
  };

  document.addEventListener("keydown", onKey);
  startBtn.addEventListener("click", start);
  restartBtn.addEventListener("click", restart);
  pauseBtn.addEventListener("click", pause);
  resumeBtn.addEventListener("click", resume);
  if (soundBtn) soundBtn.addEventListener("click", toggleMute);
  window.addEventListener("resize", resizeCanvas);
  // Tab hidden: browsers pause rAF, so on refocus `time - lastTime` would
  // dump a huge clamped delta (up to 250ms of catch-up steps) at once.
  // Reset the clock instead — the next frame starts from a zero delta. The
  // 250ms clamp stays as a belt-and-braces guard for other stall sources.
  document.addEventListener("visibilitychange", () => {
    lastTime = 0;
  });
  dirButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioCtx();
      const dir = btn.dataset.dir;
      if (dir) game.setDirection(dir);
    });
  });

  applyMuteButton();
  resizeCanvas();
  setOverlay(
    true,
    "Press Start",
    "Happy birthday, Mokio — love [you]\nUse arrow keys or WASD to move. Edges wrap around.",
    startBtn
  );
  updateHUD();
  requestAnimationFrame(tick);
}

setupUI();
