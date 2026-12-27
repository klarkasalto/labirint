(() => {
  'use strict';

  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d');
  const playersEl = document.getElementById('players');
  const statusEl = document.getElementById('status');
  const btnPlay = document.getElementById('btnPlay');
  const overlay = document.getElementById('overlay');
  const ovTitle = document.getElementById('ovTitle');
  const ovText = document.getElementById('ovText');
  const btnAgain = document.getElementById('btnAgain');
  const btnClose = document.getElementById('btnClose');
  const btnReplay = document.getElementById('btnReplay');
  const replayOptionsEl = document.getElementById('replayOptions');
  const replayControlsEl = document.getElementById('replayControls');
  const replayPrevEl = document.getElementById('replayPrev');
  const replayPlayEl = document.getElementById('replayPlay');
  const replayNextEl = document.getElementById('replayNext');
  const replaySpeedEl = document.getElementById('replaySpeed');
  const sMode = document.getElementById('sMode');
  const sPlayers = document.getElementById('sPlayers');
  const sPlayersLbl = document.getElementById('sPlayersLbl');
  const rowPlayers = document.getElementById('rowPlayers');
  const rowSeed = document.getElementById('rowSeed');
  const sWidth = document.getElementById('sWidth');
  const sRows = document.getElementById('sRows');
  const sStyle = document.getElementById('sStyle');
  const sSeed = document.getElementById('sSeed');
  const btnSeed = document.getElementById('btnSeed');
  const shareCode = document.getElementById('shareCode');
  const countersEl = document.getElementById('counters');
  const modeHint = document.getElementById('modeHint');
  const logEl = document.getElementById('log');
  const helpEl = document.getElementById('help');
  const networkPanel = document.getElementById('networkPanel');
  const roomCodeEl = document.getElementById('roomCode');
  const btnCreateRoom = document.getElementById('btnCreateRoom');
  const btnJoinRoom = document.getElementById('btnJoinRoom');
  const btnReady = document.getElementById('btnReady');
  const networkStatusEl = document.getElementById('networkStatus');
  const inventoryEl = document.getElementById('inventory');
  const modalEl = document.getElementById('modal');
  const modalCard = document.getElementById('modalCard');
  const modShopsEl = document.getElementById('modShops');
  const modOpenEl = document.getElementById('modOpen');
  const modSlowEl = document.getElementById('modSlow');
  const modTeleportEl = document.getElementById('modTeleport');

  const MODE_BOT = 'bot';
  const MODE_HOST = 'host';
  const MODE_BLIND = 'blind';
  const MODE_ONLINE = 'online';

  const PLAYER_COLORS = ['#ff5252', '#4fc3f7', '#ffd740', '#8bc34a'];
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const SEED_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  const ITEM_PRICE = { key: 10, radar: 10, crown: 20, horus: 20, antiKey: 20 };
  const ITEM_LABEL = { key: 'Ключ', radar: 'Радар', crown: 'Корона', horus: 'Хорус', antiKey: 'Антиключ' };
  const ITEM_ICON = { key: '\uD83D\uDD11', radar: '\uD83D\uDCE1', crown: '\uD83D\uDC51', horus: '\u2728', antiKey: '\uD83D\uDD12' };
  const ITEM_DESC = {
    key: 'Пробить стену в выбранном направлении — проход остаётся навсегда',
    radar: 'Проверить стены во всех 4 соседних клетках',
    crown: 'Одноразовая защита флага от кражи',
    horus: 'Мгновенный телепорт в случайную клетку',
    antiKey: 'Создать постоянную стену в выбранном направлении',
  };
  const COIN_PER_CELL = 1;
  const DIR_PICK = [[0, -1, '\u2191'], [0, 1, '\u2193'], [-1, 0, '\u2190'], [1, 0, '\u2192']];

  const settings = { mode: MODE_HOST, players: 2, cols: 10, rows: 10, vision: 3, style: 2 };

  let code = '';
  let genSeed = '';
  let rng = Math.random;
  const mods = { shops: true, open: false, slow: false, teleport: false };
  let shops = new Set();
  let slowTraps = new Set();
  let teleportTraps = new Set();
  let winnerReplay = null;
  let replayTimer = null;
  let replaying = false;
  let gameEvents = [];
  let gameStartPositions = [];
  let replayState = null;
  const net = {
    peer: null, conn: null, host: false, myIndex: 0,
    ready: false, remoteReady: false, connected: false,
    remoteConfig: null, winner: null,
  };

  let hWalls = [];
  let vWalls = [];
  let flag = null;
  let exit = { x: 0, y: 0 };
  let players = [];
  let current = 0;
  let running = false;
  let statusTimer = null;
  let toastActive = false;
  let blindSteps = 0;
  let blindWalls = 0;
  let blindMoved = false;
  let blindState = 'ready';
  let blindStart = 0;
  let blindClock = null;
  let hostLog = [];
  let peeking = false;
  let peekUntil = 0;

  const key = (x, y) => x + ',' + y;

  function edgeKey(x, y, dx, dy) {
    if (dx === 1) return 'v:' + x + ',' + y;
    if (dx === -1) return 'v:' + (x - 1) + ',' + y;
    if (dy === 1) return 'h:' + x + ',' + y;
    return 'h:' + x + ',' + (y - 1);
  }

  function addPenalty(p, amount) {
    p.scorePenalty = (p.scorePenalty || 0) + amount;
  }

  function scoreFor(p) {
    const base = settings.cols * settings.rows * 5;
    return Math.max(0, base - (p.scorePenalty || 0));
  }

  function wallPenalty(p, dx, dy) {
    if (!p.wallHits) p.wallHits = {};
    const k = edgeKey(p.x, p.y, dx, dy);
    p.wallHits[k] = (p.wallHits[k] || 0) + 1;
    const knownAfterCorridor = p.runLength >= Math.max(settings.cols, settings.rows);
    const count = p.wallHits[k];
    const penalty = knownAfterCorridor ? 6 : count === 1 ? 2 : count === 2 ? 4 : 6;
    addPenalty(p, penalty);
    return penalty;
  }

  const AUTO_HIDE = ['players', 'counters', 'modeHint', 'status', 'log', 'help'];
  function syncContainers() {
    for (const id of AUTO_HIDE) {
      const el = document.getElementById(id);
      const has = el.childElementCount > 0 || (el.textContent || '').trim().length > 0;
      el.style.display = has ? '' : 'none';
    }
  }

  const clampSize = (v, max, min) => {
    if (isNaN(v) || v === null || v === '') return min;
    return Math.max(min, Math.min(max, Math.floor(v)));
  };

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randomSeed(len) {
    let s = '';
    for (let i = 0; i < len; i++) s += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
    return s;
  }

  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const LOOP_PCT = { 1: 0, 2: 0.25, 3: 0.5, 4: 0.8 };

  function knockWall(ax, ay, bx, by) {
    if (bx === ax + 1) vWalls[ay][ax] = false;
    else if (bx === ax - 1) vWalls[ay][bx] = false;
    else if (by === ay + 1) hWalls[ay][ax] = false;
    else hWalls[by][ax] = false;
  }

  function generateRooms() {
    const cols = settings.cols;
    const rows = settings.rows;
    const style = settings.style;
    hWalls = Array.from({ length: rows - 1 }, () => Array(cols).fill(true));
    vWalls = Array.from({ length: rows }, () => Array(cols - 1).fill(true));

    if (style === 7) {
      primMaze(cols, rows);
    } else {
      dfsCarve(cols, rows, style === 5);
    }

    if (style === 6) blastRooms(cols, rows);
    if (LOOP_PCT[style] > 0) removeLoops(LOOP_PCT[style], cols, rows);
  }

  function shuffledDirs(biased) {
    if (!biased) return shuffle(DIRS.slice());
    const weighted = [];
    for (const [dx, dy] of DIRS) {
      let w = 1;
      if (dx === 1) w = 4;
      else if (dy === 1) w = 3;
      for (let i = 0; i < w; i++) weighted.push([dx, dy]);
    }
    return shuffle(weighted);
  }

  function dfsCarve(cols, rows, biased) {
    const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
    const carve = (x, y) => {
      visited[y][x] = true;
      for (const [dx, dy] of shuffledDirs(biased)) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || visited[ny][nx]) continue;
        knockWall(x, y, nx, ny);
        carve(nx, ny);
      }
    };
    carve(0, 0);
  }

  function primMaze(cols, rows) {
    const inMaze = Array.from({ length: rows }, () => Array(cols).fill(false));
    const frontier = new Set();
    const addFrontier = (x, y) => {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (!inMaze[ny][nx]) frontier.add(nx + ',' + ny);
      }
    };
    inMaze[0][0] = true;
    addFrontier(0, 0);
    while (frontier.size > 0) {
      const list = Array.from(frontier);
      const pick = list[Math.floor(rng() * list.length)];
      frontier.delete(pick);
      const [x, y] = pick.split(',').map(Number);
      const carved = [];
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (inMaze[ny][nx]) carved.push({ x: nx, y: ny });
      }
      if (!carved.length) continue;
      const t = carved[Math.floor(rng() * carved.length)];
      knockWall(x, y, t.x, t.y);
      inMaze[y][x] = true;
      addFrontier(x, y);
    }
  }

  function blastRooms(cols, rows) {
    const rooms = Math.max(2, Math.floor((cols * rows) / 90));
    for (let i = 0; i < rooms; i++) {
      const w = 3 + Math.floor(rng() * 4);
      const h = 3 + Math.floor(rng() * 3);
      const x = 1 + Math.floor(rng() * Math.max(1, cols - w - 1));
      const y = 1 + Math.floor(rng() * Math.max(1, rows - h - 1));
      for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
          if (yy > 0) hWalls[yy - 1][xx] = false;
          if (yy < rows - 1) hWalls[yy][xx] = false;
          if (xx > 0) vWalls[yy][xx - 1] = false;
          if (xx < cols - 1) vWalls[yy][xx] = false;
        }
      }
    }
  }

  function removeLoops(pct, cols, rows) {
    const walls = [];
    for (let y = 0; y < rows - 1; y++)
      for (let x = 0; x < cols; x++)
        if (hWalls[y][x]) walls.push([y, x, 'h']);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols - 1; x++)
        if (vWalls[y][x]) walls.push([y, x, 'v']);
    shuffle(walls);
    const n = Math.floor(walls.length * pct);
    for (let i = 0; i < n; i++) {
      const [y, x, t] = walls[i];
      if (t === 'h') hWalls[y][x] = false;
      else vWalls[y][x] = false;
    }
  }

  function wallAt(x, y, dx, dy) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) return true;
    if (dx === 1) return vWalls[y][Math.min(x, settings.cols - 2)];
    if (dx === -1) return vWalls[y][nx];
    if (dy === 1) return hWalls[Math.min(y, settings.rows - 2)][x];
    return hWalls[ny][x];
  }

  function openNeighbors(x, y) {
    let n = 0;
    for (const [dx, dy] of DIRS) if (!wallAt(x, y, dx, dy)) n++;
    return n;
  }

  function visibleCells(p) {
    for (let dy = -settings.vision; dy <= settings.vision; dy++) {
      for (let dx = -settings.vision; dx <= settings.vision; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > settings.vision) continue;
        const x = p.x + dx;
        const y = p.y + dy;
        if (x < 0 || y < 0 || x >= settings.cols || y >= settings.rows) continue;
        p.explored.add(key(x, y));
      }
    }
  }

  function setStatus(text, toast) {
    statusEl.textContent = text;
    syncContainers();
    if (toast) {
      toastActive = true;
      if (statusTimer) clearTimeout(statusTimer);
      statusEl.classList.add('toast');
      statusTimer = setTimeout(() => {
        toastActive = false;
        statusEl.classList.remove('toast');
        render();
      }, 1400);
    }
  }

  function flashMoveStatus() {
    statusEl.classList.remove('move-feedback');
    void statusEl.offsetWidth;
    statusEl.classList.add('move-feedback');
    setTimeout(() => statusEl.classList.remove('move-feedback'), 450);
  }

  function logLine(line) {
    hostLog.push(line);
    if (hostLog.length > 40) hostLog.shift();
    updateLog();
  }

  function updateLog() {
    logEl.innerHTML = '';
    for (const line of hostLog.slice(-10)) {
      const d = document.createElement('div');
      d.textContent = line;
      logEl.appendChild(d);
    }
    syncContainers();
  }

  function applyLanding(p) {
    if (flag && p.x === flag.x && p.y === flag.y) {
      p.hasFlag = true;
      flag = null;
      logLine(p.name + ' нашёл флаг!');
      setStatus(p.name + ' нашёл флаг! Неси его к выходу.', true);
      return;
    }
  }

  function shopModeActive() { return !!(mods.shops && shops.size > 0); }

  function generateShops(spawnKeys) {
    shops = new Set();
    if (!mods.shops) return;
    const cells = [];
    for (let y = 0; y < settings.rows; y++) {
      for (let x = 0; x < settings.cols; x++) {
        const k = key(x, y);
        if (spawnKeys && spawnKeys.has(k)) continue;
        if (k === key(exit.x, exit.y)) continue;
        if (flag && k === key(flag.x, flag.y)) continue;
        cells.push({ x, y });
      }
    }
    shuffle(cells);
    const n = Math.min(8, Math.max(2, Math.floor((settings.cols * settings.rows) / 100)));
    for (let i = 0; i < n && i < cells.length; i++) shops.add(key(cells[i].x, cells[i].y));
  }

  function generateTraps(spawnKeys) {
    slowTraps = new Set();
    teleportTraps = new Set();
    const cells = [];
    for (let y = 0; y < settings.rows; y++) {
      for (let x = 0; x < settings.cols; x++) {
        const k = key(x, y);
        if (spawnKeys && spawnKeys.has(k)) continue;
        if (k === key(exit.x, exit.y)) continue;
        if (flag && k === key(flag.x, flag.y)) continue;
        if (shops.has(k)) continue;
        cells.push({ x, y });
      }
    }
    shuffle(cells);
    const count = Math.min(8, Math.max(1, Math.floor((settings.cols * settings.rows) / 100)));
    let at = 0;
    if (mods.slow) {
      for (let i = 0; i < count && at < cells.length; i++, at++) {
        slowTraps.add(key(cells[at].x, cells[at].y));
      }
    }
    if (mods.teleport) {
      for (let i = 0; i < count && at < cells.length; i++, at++) {
        teleportTraps.add(key(cells[at].x, cells[at].y));
      }
    }
  }

  function randomSafeCell(p) {
    const candidates = [];
    for (let y = 0; y < settings.rows; y++) {
      for (let x = 0; x < settings.cols; x++) {
        const k = key(x, y);
        if (k === key(exit.x, exit.y)) continue;
        if (k === key(p.x, p.y)) continue;
        if (teleportTraps.has(k) || slowTraps.has(k)) continue;
        candidates.push({ x, y });
      }
    }
    return candidates.length ? candidates[Math.floor(rng() * candidates.length)] : { x: p.x, y: p.y };
  }

  function openWall(x, y, dx, dy) {
    if (dx === 1) vWalls[y][Math.min(x, settings.cols - 2)] = false;
    else if (dx === -1) vWalls[y][Math.max(0, x - 1)] = false;
    else if (dy === 1) hWalls[Math.min(y, settings.rows - 2)][x] = false;
    else hWalls[Math.max(0, y - 1)][x] = false;
  }

  function closeWall(x, y, dx, dy) {
    if (dx === 1) vWalls[y][Math.min(x, settings.cols - 2)] = true;
    else if (dx === -1) vWalls[y][Math.max(0, x - 1)] = true;
    else if (dy === 1) hWalls[Math.min(y, settings.rows - 2)][x] = true;
    else hWalls[Math.max(0, y - 1)][x] = true;
  }

  function enterCell(p, awardCoins) {
    const k = key(p.x, p.y);
    if (!p.visited) p.visited = new Set();
    if (awardCoins !== false && !p.visited.has(k)) {
      p.visited.add(k);
      p.coins = (p.coins || 0) + COIN_PER_CELL;
    }
    p.explored.add(k);
    applyLanding(p);
    resolveEncounters(p);
    resolveTrap(p);
    if (p === players[current] && shopModeActive() && shops.has(k)) {
      setStatus(p.name + ': вы в магазине — откройте инвентарь.', true);
    }
    renderInventory();
  }

  function resolveTrap(p) {
    const k = key(p.x, p.y);
    if (slowTraps.has(k)) {
      slowTraps.delete(k);
      p.slowTurns = 1;
      logLine(p.name + ' попал в замедляющую ловушку.');
      setStatus(p.name + ': следующий ход пропущен.', true);
    }
    if (teleportTraps.has(k)) {
      teleportTraps.delete(k);
      const target = randomSafeCell(p);
      p.x = target.x;
      p.y = target.y;
      p.explored.add(key(p.x, p.y));
      if (p.visited) p.visited.add(key(p.x, p.y));
      logLine(p.name + ' попал в телепортирующую ловушку.');
      setStatus(p.name + ' телепортирован!', true);
    }
  }

  function resolveEncounters(p) {
    for (const op of players) {
      if (op === p) continue;
      if (op.x === p.x && op.y === p.y && op.hasFlag) {
        if (op.items && op.items.crown > 0) {
          op.items.crown--;
          logLine(op.name + ': корона защитила флаг от ' + p.name);
          setStatus(op.name + ': корона защитила флаг!', true);
        } else {
          op.hasFlag = false;
          p.hasFlag = true;
          logLine(p.name + ' украл флаг у ' + op.name + '!');
          setStatus(p.name + ' украл флаг у ' + op.name + '!', true);
          teleportRandom(op);
        }
        break;
      }
    }
  }

  function teleportRandom(op) {
    let x = op.x;
    let y = op.y;
    for (let i = 0; i < 50; i++) {
      x = Math.floor(rng() * settings.cols);
      y = Math.floor(rng() * settings.rows);
      if (!(x === op.x && y === op.y)) break;
    }
    op.x = x;
    op.y = y;
    op.route.push({ x: x, y: y });
    op.explored.add(key(x, y));
    if (op.visited) op.visited.add(key(x, y));
    logLine(op.name + ' телепортирован на ' + (x + 1) + ',' + (y + 1));
  }

  function useKey(dx, dy) {
    const p = players[current];
    if (!running || !p || p.isBot) return;
    if (settings.mode === MODE_ONLINE && !net.host) {
      if (current === net.myIndex) netSend({ type: 'item', item: 'key', dx, dy });
      return;
    }
    if (!p.items || p.items.key <= 0) return;
    const nx = p.x + dx;
    const ny = p.y + dy;
    if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) { setStatus('За границей лабиринта.', true); return; }
    if (!wallAt(p.x, p.y, dx, dy)) { setStatus('В этом направлении нет стены — ключ не нужен.', true); return; }
    openWall(p.x, p.y, dx, dy);
    p.items.key--;
    addPenalty(p, 8);
    p.x += dx;
    p.y += dy;
    if (p.runDir && p.runDir.dx === dx && p.runDir.dy === dy) p.runLength++;
    else { p.runDir = { dx, dy }; p.runLength = 1; }
    p.route.push({ x: p.x, y: p.y });
    enterCell(p, true);
    recordGameEvent('key', p);
    logLine(p.name + ' пробил проход ключом: ' + (p.x + 1) + ',' + (p.y + 1));
    if (p.hasFlag && p.x === exit.x && p.y === exit.y) { win(p); return; }
    if (settings.mode === MODE_BOT || settings.mode === MODE_ONLINE) current = (current + 1) % players.length;
    render();
    scheduleBot();
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
  }

  function useRadar() {
    const p = players[current];
    if (!running || !p || p.isBot) return;
    if (settings.mode === MODE_ONLINE && !net.host) {
      if (current === net.myIndex) netSend({ type: 'item', item: 'radar' });
      return;
    }
    if (!p.items || p.items.radar <= 0) return;
    p.items.radar--;
    addPenalty(p, 2);
    const parts = [];
    for (const [dx, dy, ch] of DIR_PICK) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) parts.push(ch + ' край');
      else parts.push(ch + ' ' + (wallAt(p.x, p.y, dx, dy) ? 'стена' : 'проход'));
    }
    setStatus('Радар: ' + parts.join(' \u00B7 '), true);
    logLine(p.name + ': радар — ' + parts.join(', '));
    render();
  }

  function useHorus() {
    const p = players[current];
    if (!running || !p || p.isBot || !p.items || p.items.horus <= 0) return;
    if (settings.mode === MODE_ONLINE && !net.host) {
      if (current === net.myIndex) netSend({ type: 'item', item: 'horus' });
      return;
    }
    p.items.horus--;
    addPenalty(p, 10);
    p.x = Math.floor(rng() * settings.cols);
    p.y = Math.floor(rng() * settings.rows);
    p.route.push({ x: p.x, y: p.y });
    enterCell(p, true);
    recordGameEvent('horus', p);
    logLine(p.name + ' использовал Хорус.');
    if (p.hasFlag && p.x === exit.x && p.y === exit.y) { win(p); return; }
    if (settings.mode === MODE_BOT || settings.mode === MODE_ONLINE) current = (current + 1) % players.length;
    render();
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
  }

  function useAntiKey(dx, dy) {
    const p = players[current];
    if (!running || !p || p.isBot || !p.items || p.items.antiKey <= 0) return;
    if (settings.mode === MODE_ONLINE && !net.host) {
      if (current === net.myIndex) netSend({ type: 'item', item: 'antiKey', dx, dy });
      return;
    }
    const nx = p.x + dx;
    const ny = p.y + dy;
    if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) {
      setStatus('За границей лабиринта.', true);
      return;
    }
    if (wallAt(p.x, p.y, dx, dy)) {
      setStatus('Там уже есть стена.', true);
      return;
    }
    closeWall(p.x, p.y, dx, dy);
    p.items.antiKey--;
    addPenalty(p, 5);
    recordGameEvent('antiKey', p);
    logLine(p.name + ' создал стену антиключом.');
    if (settings.mode === MODE_BOT || settings.mode === MODE_ONLINE) current = (current + 1) % players.length;
    render();
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
  }

  function showModal() { modalEl.classList.add('show'); }
  function closeModal() { modalEl.classList.remove('show'); modalCard.innerHTML = ''; }

  function openDirModal(title, cb) {
    modalCard.innerHTML = '';
    const h = document.createElement('h2');
    h.textContent = title;
    modalCard.appendChild(h);
    const grid = document.createElement('div');
    grid.className = 'dirs';
    for (const [dx, dy, ch] of DIR_PICK) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = ch;
      b.addEventListener('click', () => { closeModal(); cb(dx, dy); });
      grid.appendChild(b);
    }
    modalCard.appendChild(grid);
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = 'Отмена';
    close.addEventListener('click', closeModal);
    modalCard.appendChild(close);
    showModal();
  }

  function openShop() {
    const p = viewerPlayer();
    if (!running || !p || p.isBot) return;
    if (!shopModeActive() || !shops.has(key(p.x, p.y))) { setStatus('Магазин здесь недоступен.', true); return; }
    buildShopModal(p);
  }

  function buildShopModal(p) {
    modalCard.innerHTML = '';
    const h = document.createElement('h2');
    h.textContent = '\uD83C\uDFEA Магазин';
    modalCard.appendChild(h);
    const coins = document.createElement('div');
    coins.className = 'coins-line';
    coins.textContent = 'Монеты: ' + (p.coins || 0);
    modalCard.appendChild(coins);
    for (const it of ['key', 'radar', 'crown', 'horus', 'antiKey']) {
      const row = document.createElement('div');
      row.className = 'shop-item';
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.innerHTML = '<b>' + ITEM_ICON[it] + ' ' + ITEM_LABEL[it] + '</b> (' + (p.items[it] || 0) + ')<small>' + ITEM_DESC[it] + '</small>';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = ITEM_PRICE[it] + ' \uD83E\uDE99';
      if (it === 'crown' && (p.items.crown || 0) >= 1) {
        btn.textContent = 'Есть';
        btn.disabled = true;
      } else {
        btn.disabled = (p.coins || 0) < ITEM_PRICE[it];
      }
      btn.addEventListener('click', () => buyItem(p, it));
      row.appendChild(nm);
      row.appendChild(btn);
      modalCard.appendChild(row);
    }
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = 'Закрыть';
    close.addEventListener('click', closeModal);
    modalCard.appendChild(close);
    showModal();
  }

  function buyItem(p, it) {
    if (it === 'crown' && (p.items.crown || 0) >= 1) {
      setStatus(p.name + ': можно иметь только одну корону.', true);
      return;
    }
    if ((p.coins || 0) < ITEM_PRICE[it]) return;
    p.coins -= ITEM_PRICE[it];
    p.items[it] = (p.items[it] || 0) + 1;
    logLine(p.name + ' купил ' + ITEM_LABEL[it] + ' за ' + ITEM_PRICE[it]);
    renderInventory();
    updatePanel();
    buildShopModal(p);
  }

  function viewerPlayer() {
    if (settings.mode === MODE_BOT) return players[0] || null;
    return players[current] || null;
  }

  function renderInventory() {
    if (!running) { inventoryEl.style.display = 'none'; return; }
    const p = viewerPlayer();
    if (!p || p.isBot) { inventoryEl.style.display = 'none'; return; }
    inventoryEl.style.display = 'block';
    inventoryEl.innerHTML = '';
    const myTurn = settings.mode !== MODE_BOT || current === 0;
    const row = document.createElement('div');
    row.className = 'inv-row';
    const coins = document.createElement('span');
    coins.className = 'coins';
    coins.textContent = '\uD83E\uDE99 ' + (p.coins || 0);
    row.appendChild(coins);
    for (const it of ['key', 'radar', 'crown', 'horus', 'antiKey']) {
      const s = document.createElement('span');
      s.textContent = ITEM_ICON[it] + ' ' + (p.items[it] || 0);
      row.appendChild(s);
    }
    inventoryEl.appendChild(row);

    const btns = document.createElement('div');
    btns.className = 'inv-btns';
    const keyB = document.createElement('button');
    keyB.type = 'button';
    keyB.textContent = ITEM_ICON.key + ' Ключ';
    keyB.disabled = !(p.items.key > 0) || !myTurn;
    keyB.addEventListener('click', () => openDirModal('Куда пробить стену?', useKey));
    btns.appendChild(keyB);
    const radarB = document.createElement('button');
    radarB.type = 'button';
    radarB.textContent = ITEM_ICON.radar + ' Радар';
    radarB.disabled = !(p.items.radar > 0) || !myTurn;
    radarB.addEventListener('click', () => useRadar());
    btns.appendChild(radarB);
    const horusB = document.createElement('button');
    horusB.type = 'button';
    horusB.textContent = ITEM_ICON.horus + ' Хорус';
    horusB.disabled = !(p.items.horus > 0) || !myTurn;
    horusB.addEventListener('click', useHorus);
    btns.appendChild(horusB);
    const antiB = document.createElement('button');
    antiB.type = 'button';
    antiB.textContent = ITEM_ICON.antiKey + ' Антиключ';
    antiB.disabled = !(p.items.antiKey > 0) || !myTurn;
    antiB.addEventListener('click', () => openDirModal('Куда поставить стену?', useAntiKey));
    btns.appendChild(antiB);
    if (shopModeActive() && shops.has(key(p.x, p.y))) {
      const shopB = document.createElement('button');
      shopB.type = 'button';
      shopB.className = 'shop-btn';
      shopB.textContent = '\uD83C\uDFEA Магазин';
      shopB.addEventListener('click', openShop);
      btns.appendChild(shopB);
    }
    inventoryEl.appendChild(btns);
  }

  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function recordGameEvent(action, actor) {
    if (!players.length) return;
    gameEvents.push({
      action: action || 'move',
      actor: players.indexOf(actor),
      positions: players.map((p) => ({ x: p.x, y: p.y, hasFlag: !!p.hasFlag })),
    });
  }

  function win(p) {
    winnerReplay = {
      player: p,
      route: p.route ? p.route.slice() : [{ x: p.x, y: p.y }],
    };
    if (replayOptionsEl) {
      replayOptionsEl.innerHTML = '';
      players.forEach((player, index) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Реплей: ' + player.name;
        b.addEventListener('click', () => startGameReplay(index));
        replayOptionsEl.appendChild(b);
      });
      const all = document.createElement('button');
      all.type = 'button';
      all.textContent = 'Реплей всей игры';
      all.addEventListener('click', () => startGameReplay(null));
      replayOptionsEl.appendChild(all);
      replayOptionsEl.classList.remove('hidden');
    }
    ovTitle.textContent = 'Победитель: ' + p.name;
    if (settings.mode === MODE_BLIND) {
      ovText.textContent = 'Очки: ' + scoreFor(p) + ' • Ходы: ' + blindSteps + ' • Упоров в стену: ' + blindWalls + ' • Время: ' + fmtTime(Date.now() - blindStart);
    } else {
      ovText.innerHTML = '<span style="color:' + p.color + '">' + p.name + '</span> победил! Очки: <b>' + scoreFor(p) + '</b>';
    }
    overlay.style.display = 'flex';
    if (btnReplay) btnReplay.classList.remove('hidden');
    replaying = true;
    document.body.classList.add('replay-active');
    running = false;
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
    render();
  }

  function replayWinner() {
    if (!winnerReplay) return;
    startGameReplay(players.indexOf(winnerReplay.player));
  }

  function applyReplayEvent(event) {
    if (!event || !event.positions) return;
    event.positions.forEach((pos, i) => {
      if (!players[i]) return;
      players[i].x = pos.x;
      players[i].y = pos.y;
      players[i].hasFlag = !!pos.hasFlag;
    });
    if (event.actor >= 0) current = event.actor;
  }

  function finishReplay() {
    if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    if (replayState) replayState.playing = false;
    replaying = false;
    document.body.classList.remove('replay-active');
    replayControlsEl.classList.remove('show');
    running = false;
    ovTitle.textContent = 'Реплей завершён';
    ovText.textContent = 'Событий: ' + gameEvents.length;
    overlay.style.display = 'flex';
  }

  function replayStep(direction) {
    if (!replayState || !gameEvents.length) return;
    replayState.index = Math.max(0, Math.min(gameEvents.length, replayState.index + direction));
    gameStartPositions.forEach((pos, i) => {
      if (!players[i]) return;
      players[i].x = pos.x;
      players[i].y = pos.y;
      players[i].hasFlag = !!pos.hasFlag;
    });
    for (let i = 0; i < replayState.index; i++) applyReplayEvent(gameEvents[i]);
    render();
    if (replayState.index >= gameEvents.length) finishReplay();
  }

  function startGameReplay(selected) {
    if (!gameEvents.length) return;
    if (replayTimer) clearInterval(replayTimer);
    replayState = { selected, index: 0, playing: true, speed: 1 };
    replaying = true;
    document.body.classList.add('replay-active');
    overlay.style.display = 'none';
    running = true;
    replayControlsEl.classList.add('show');
    replayPlayEl.textContent = 'Пауза';
    replayStep(0);
    replayTimer = setInterval(() => replayStep(1), 500);
  }

  function tryMove(p, dx, dy) {
    if (p.slowed > 0) {
      p.slowed--;
      setStatus(p.name + ': ход пропущен из-за ловушки.', true);
      if (settings.mode === MODE_BOT) current = (current + 1) % players.length;
      render();
      scheduleBot();
      return true;
    }
    if (wallAt(p.x, p.y, dx, dy)) return false;
    p.x += dx;
    p.y += dy;
    if (p.runDir && p.runDir.dx === dx && p.runDir.dy === dy) p.runLength++;
    else { p.runDir = { dx, dy }; p.runLength = 1; }
    p.route.push({ x: p.x, y: p.y });
    enterCell(p, true);
    recordGameEvent('move', p);

    if (settings.mode === MODE_BLIND) {
      blindSteps++;
      blindMoved = true;
      blindState = 'passed';
      if (statusTimer) clearTimeout(statusTimer);
      toastActive = false;
      statusEl.classList.remove('toast');
      statusEl.textContent = 'Прошёл.';
      flashMoveStatus();
    } else if (settings.mode === MODE_HOST) {
      logLine(p.name + ' — ход: ' + (p.x + 1) + ',' + (p.y + 1));
    }

    if (p.hasFlag && p.x === exit.x && p.y === exit.y) {
      win(p);
      return true;
    }

    if (settings.mode === MODE_BOT || settings.mode === MODE_ONLINE) {
      current = (current + 1) % players.length;
    }
    render();
    scheduleBot();
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
    return true;
  }

  function teleportSelected(x, y) {
    if (!running && !replaying) return;
    if (x < 0 || y < 0 || x >= settings.cols || y >= settings.rows) return;
    const p = players[current];
    if (!p) return;
    p.x = x;
    p.y = y;
    logLine(p.name + ' → перемещён на ' + (x + 1) + ',' + (y + 1));
    enterCell(p, false);
    if (p.hasFlag && p.x === exit.x && p.y === exit.y) {
      win(p);
      return;
    }
    render();
  }

  function knownOpenNeighbors(x, y) {
    const res = [];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) continue;
      if (wallAt(x, y, dx, dy)) continue;
      res.push({ x: nx, y: ny });
    }
    return res;
  }

  function bfsStep(p, tx, ty) {
    const srcK = key(p.x, p.y);
    const seen = new Set([srcK]);
    const prev = new Map();
    const q = [{ x: p.x, y: p.y }];
    while (q.length) {
      const c = q.shift();
      for (const [dx, dy] of DIRS) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) continue;
        if (wallAt(c.x, c.y, dx, dy)) continue;
        const k2 = key(nx, ny);
        if (seen.has(k2) || !p.explored.has(k2)) continue;
        seen.add(k2);
        prev.set(k2, c);
        if (nx === tx && ny === ty) {
          let cur = { x: nx, y: ny };
          while (prev.get(key(cur.x, cur.y)).x !== p.x || prev.get(key(cur.x, cur.y)).y !== p.y) {
            cur = prev.get(key(cur.x, cur.y));
          }
          return { dx: cur.x - p.x, dy: cur.y - p.y };
        }
        q.push({ x: nx, y: ny });
      }
    }
    return null;
  }

  function exploreStep(p) {
    const dist = new Map();
    dist.set(key(p.x, p.y), 0);
    const q = [{ x: p.x, y: p.y }];
    while (q.length) {
      const c = q.shift();
      const d = dist.get(key(c.x, c.y));
      for (const [dx, dy] of DIRS) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) continue;
        if (wallAt(c.x, c.y, dx, dy)) continue;
        const k2 = key(nx, ny);
        if (dist.has(k2) || !p.explored.has(k2)) continue;
        dist.set(k2, d + 1);
        q.push({ x: nx, y: ny });
      }
    }
    let best = null;
    for (const [k2, d] of dist) {
      const [x, y] = k2.split(',').map(Number);
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= settings.cols || ny >= settings.rows) continue;
        if (wallAt(x, y, dx, dy)) continue;
        if (p.explored.has(key(nx, ny))) continue;
        if (!best || d < best.d) best = { d: d, x: x, y: y };
        break;
      }
    }
    if (best) return bfsStep(p, best.x, best.y);
    return null;
  }

  function botAct(p) {
    if (!running || !p.isBot || players[current] !== p) return;
    visibleCells(p);
    let step = null;
    if (!p.hasFlag && flag && p.explored.has(key(flag.x, flag.y))) step = bfsStep(p, flag.x, flag.y);
    else if (p.hasFlag) step = bfsStep(p, exit.x, exit.y);
    if (!step) step = exploreStep(p);
    if (!step) {
      const knn = knownOpenNeighbors(p.x, p.y);
      if (knn.length) step = { dx: knn[0].x - p.x, dy: knn[0].y - p.y };
    }
    const knn = knownOpenNeighbors(p.x, p.y);
    if (step && knn.length && Math.random() < 0.25) {
      const r = knn[Math.floor(Math.random() * knn.length)];
      step = { dx: r.x - p.x, dy: r.y - p.y };
    }
    if (step) tryMove(p, step.dx, step.dy);
  }

  function scheduleBot() {
    if (!running || settings.mode !== MODE_BOT) return;
    const p = players[current];
    if (p && p.isBot) setTimeout(() => botAct(p), 450);
  }

  function resolveCode() {
    const raw = sSeed.value.trim();
    const m = /^(\d+)x(\d+)-S(\d+)-([A-Za-z0-9]+)$/.exec(raw) || /^(\d+)x(\d+)-([A-Za-z0-9]+)$/.exec(raw);
    if (m) {
      const hasStyle = m.length === 5;
      settings.cols = clampSize(parseInt(m[1], 10), 61, 6);
      settings.rows = clampSize(parseInt(m[2], 10), 61, 6);
      settings.style = clampSize(hasStyle ? parseInt(m[3], 10) : 3, 7, 1);
      genSeed = hasStyle ? m[4] : m[3];
      code = settings.cols + 'x' + settings.rows + '-S' + settings.style + '-' + genSeed;
      sWidth.value = settings.cols;
      sRows.value = settings.rows;
      sStyle.value = settings.style;
      sSeed.value = code;
      return;
    }
    if (raw) setStatus('Код не распознан — создан новый', true);
    settings.cols = clampSize(parseInt(sWidth.value, 10), 61, 6);
    settings.rows = clampSize(parseInt(sRows.value, 10), 61, 6);
    settings.style = clampSize(parseInt(sStyle.value, 10), 7, 1);
    genSeed = randomSeed(6);
    code = settings.cols + 'x' + settings.rows + '-S' + settings.style + '-' + genSeed;
    sSeed.value = code;
    shareCode.textContent = 'Код лабиринта: ' + code;
  }

  function updateShare() {
    shareCode.classList.remove('hidden');
    shareCode.textContent = 'Код лабиринта: ' + code;
  }

  function randomRoomCode() {
    let s = '';
    for (let i = 0; i < 6; i++) s += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
    return s;
  }

  function netConfig() {
    return {
      seed: sSeed.value.trim(),
      width: parseInt(sWidth.value, 10),
      rows: parseInt(sRows.value, 10),
      style: parseInt(sStyle.value, 10),
      shops: !!(modShopsEl && modShopsEl.checked),
      open: !!(modOpenEl && modOpenEl.checked),
      slow: !!(modSlowEl && modSlowEl.checked),
      teleport: !!(modTeleportEl && modTeleportEl.checked),
    };
  }

  function netConfigKey(c) {
    return JSON.stringify(c || {});
  }

  function netStatus(text) {
    if (networkStatusEl) networkStatusEl.textContent = text;
  }

  async function initLocalNetwork() {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNetwork;
    if (!plugin || !plugin.addListener) return;
    await plugin.addListener('networkMessage', (event) => {
      try { onNetworkMessage(JSON.parse(event.data)); } catch (e) { netStatus('Получено повреждённое сообщение.'); }
    });
    await plugin.addListener('networkStatus', (event) => {
      if (event.type === 'connected') {
        net.connected = true;
        btnReady.classList.remove('hidden');
        netStatus('Телефон подключён. Проверьте настройки и нажмите «Готов».');
      } else if (event.type === 'disconnected') {
        net.connected = false;
        netStatus('Связь потеряна. Можно переподключиться.');
        if (running) { running = false; setStatus('Пауза: связь потеряна.', true); render(); }
      } else if (event.message) {
        netStatus(event.message);
      }
    });
  }

  function peerErrorText(err, creating) {
    const type = err && err.type ? err.type : '';
    if (type === 'unavailable-id') return 'Этот код уже занят. Введите другой код комнаты.';
    if (type === 'network' || type === 'socket-error' || type === 'server-error') {
      return 'Нет связи с signaling-сервером. Проверьте интернет.';
    }
    if (type === 'peer-unavailable') return 'Комната не найдена. Проверьте код.';
    return (creating ? 'Не удалось создать комнату' : 'Не удалось подключиться') +
      (type ? ' (' + type + ')' : '. Проверьте интернет и код.');
  }

  function peerOptions() {
    return {
      host: '0.peerjs.com',
      port: 443,
      path: '/',
      secure: true,
      key: 'peerjs',
      debug: 2,
    };
  }

  function netSend(message) {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNetwork;
    if (plugin && plugin.send) {
      plugin.send({ data: JSON.stringify(message) }).catch(() => netStatus('Нет соединения с телефоном.'));
    } else if (net.conn && net.conn.open) {
      net.conn.send(message);
    }
  }

  function closeNetwork() {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNetwork;
    if (plugin && plugin.stop) plugin.stop().catch(() => {});
    try { if (net.conn) net.conn.close(); } catch (e) { /* noop */ }
    net.peer = null;
    net.conn = null;
    net.connected = false;
    net.ready = false;
    net.remoteReady = false;
    net.remoteConfig = null;
  }

  function setupNetworkConnection(conn, host) {
    net.conn = conn;
    net.host = host;
    net.myIndex = host ? 0 : 1;
    net.connected = true;
    netStatus(host ? 'Комната создана. Ожидание второго игрока…' : 'Подключено к комнате.');
    conn.on('open', () => {
      net.connected = true;
      netStatus(host ? 'Ожидание второго игрока…' : 'Подключено. Проверьте настройки и нажмите «Готов».');
      if (host) netSend({ type: 'config', config: netConfig() });
      btnReady.classList.remove('hidden');
    });
    conn.on('data', onNetworkMessage);
    conn.on('close', () => {
      net.connected = false;
      netStatus('Связь потеряна. Можно переподключиться.');
      if (running) {
        running = false;
        setStatus('Пауза: связь потеряна.', true);
        render();
      }
    });
    conn.on('error', () => netStatus('Ошибка соединения.'));
  }

  function createRoom() {
    closeNetwork();
    const code = (roomCodeEl.value.trim().toUpperCase() || randomRoomCode()).replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6) { netStatus('Код должен содержать 6 символов.'); return; }
    roomCodeEl.value = code;
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNetwork;
    if (!plugin || !plugin.startHost) { netStatus('Локальная сеть доступна только в Android APK.'); return; }
    net.host = true;
    netStatus('Создание локальной комнаты…');
    plugin.startHost({ code }).catch((e) => netStatus('Не удалось создать комнату: ' + (e.message || e)));
  }

  function joinRoom() {
    closeNetwork();
    const code = roomCodeEl.value.trim().toUpperCase();
    if (code.length !== 6) { netStatus('Введите 6-значный код комнаты.'); return; }
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNetwork;
    if (!plugin || !plugin.joinHost) { netStatus('Локальная сеть доступна только в Android APK.'); return; }
    net.host = false;
    netStatus('Поиск комнаты в Wi-Fi сети…');
    plugin.joinHost({ code }).catch((e) => netStatus('Не удалось подключиться: ' + (e.message || e)));
  }

  function serializeState() {
    return {
      type: 'state',
      code,
      settings: { cols: settings.cols, rows: settings.rows, style: settings.style, mode: MODE_ONLINE },
      hWalls, vWalls, flag, exit, current, running,
      shops: Array.from(shops), slowTraps: Array.from(slowTraps), teleportTraps: Array.from(teleportTraps),
      players: players.map((p) => ({
        x: p.x, y: p.y, color: p.color, name: p.name, hasFlag: p.hasFlag, isBot: false,
        explored: Array.from(p.explored), visited: Array.from(p.visited), coins: p.coins,
        items: p.items, slowed: p.slowed, route: p.route,
        wallHits: p.wallHits, runDir: p.runDir, runLength: p.runLength,
        scorePenalty: p.scorePenalty,
      })),
    };
  }

  function broadcastState() {
    if (net.host && net.conn && net.conn.open) netSend(serializeState());
  }

  function applyNetworkState(s) {
    settings.mode = MODE_ONLINE;
    settings.cols = s.settings.cols;
    settings.rows = s.settings.rows;
    settings.style = s.settings.style;
    hWalls = s.hWalls;
    vWalls = s.vWalls;
    flag = s.flag;
    exit = s.exit;
    current = s.current;
    shops = new Set(s.shops || []);
    slowTraps = new Set(s.slowTraps || []);
    teleportTraps = new Set(s.teleportTraps || []);
    players = (s.players || []).map((p) => ({
      ...p,
      explored: new Set(p.explored || []),
      visited: new Set(p.visited || []),
      items: p.items || { key: 0, radar: 0, crown: 0 },
      route: p.route || [{ x: p.x, y: p.y }],
      wallHits: p.wallHits || {},
      runDir: p.runDir || null,
      runLength: p.runLength || 0,
      scorePenalty: p.scorePenalty || 0,
    }));
    running = !!s.running;
    document.body.classList.remove('pre-game');
    render();
  }

  function onNetworkMessage(message) {
    if (!message) return;
    if (message.type === 'config') {
      net.remoteConfig = message.config;
      netStatus('Настройки комнаты получены. Проверьте свои настройки и нажмите «Готов».');
      return;
    }
    if (message.type === 'ready') {
      net.remoteReady = true;
      if (net.host && net.ready && netConfigKey(netConfig()) === netConfigKey(message.config)) {
        setupGame();
        broadcastState();
      } else if (net.host) {
        netStatus('Настройки игроков не совпадают.');
      }
      return;
    }
    if (message.type === 'state' && !net.host) {
      applyNetworkState(message);
      return;
    }
    if (message.type === 'move' && net.host && running && current === 1) {
      handleMove(message.dx, message.dy);
      broadcastState();
      return;
    }
    if (message.type === 'item' && net.host && running && current === 1) {
      if (message.item === 'radar') useRadar();
      if (message.item === 'key') useKey(message.dx, message.dy);
      if (message.item === 'horus') useHorus();
      if (message.item === 'antiKey') useAntiKey(message.dx, message.dy);
      broadcastState();
    }
  }

  function setNetworkReady() {
    if (!net.connected) { netStatus('Сначала создайте или подключитесь к комнате.'); return; }
    const config = netConfig();
    net.ready = true;
    btnReady.textContent = 'Готово';
    netSend({ type: 'ready', config });
    if (net.host) {
      netSend({ type: 'config', config });
      if (net.remoteReady && netConfigKey(config) === netConfigKey(net.remoteConfig)) {
        setupGame();
        broadcastState();
      } else {
        netStatus('Вы готовы. Ожидание подтверждения второго игрока…');
      }
    } else {
      netStatus('Вы готовы. Ожидание старта хоста…');
    }
  }

  function setupGame() {
    rng = Math.random;
    mods.shops = modShopsEl ? !!modShopsEl.checked : true;
    mods.open = modOpenEl ? !!modOpenEl.checked : false;
    mods.slow = modSlowEl ? !!modSlowEl.checked : false;
    mods.teleport = modTeleportEl ? !!modTeleportEl.checked : false;
    settings.players = settings.mode === MODE_BLIND ? 1 : (settings.mode === MODE_ONLINE ? 2 : clampSize(parseInt(sPlayers.value, 10), 4, 2));
    resolveCode();
    rng = mulberry32(hashStr(genSeed));
    generateRooms();
    if (mods.open) removeLoops(0.4, settings.cols, settings.rows);

    const spawnCells = [];
    for (let y = 0; y < settings.rows; y++) {
      for (let x = 0; x < settings.cols; x++) {
        spawnCells.push({ x, y });
      }
    }
    shuffle(spawnCells);
    const spawnKeys = new Set(spawnCells.slice(0, settings.players).map((c) => key(c.x, c.y)));

    const allDead = [];
    for (let y = 0; y < settings.rows; y++) {
      for (let x = 0; x < settings.cols; x++) {
        if (spawnKeys.has(key(x, y))) continue;
        if (openNeighbors(x, y) === 1) allDead.push({ x, y });
      }
    }

    const spareCell = () => {
      for (let i = settings.players; i < spawnCells.length; i++) {
        if (key(spawnCells[i].x, spawnCells[i].y) !== key(exit.x, exit.y)) return spawnCells[i];
      }
      return { x: Math.floor(settings.cols / 2), y: Math.floor(settings.rows / 2) };
    };

    exit = allDead.length > 0 ? allDead[Math.floor(rng() * allDead.length)] : spareCell();
    const dead = allDead.filter((c) => key(c.x, c.y) !== key(exit.x, exit.y));
    flag = dead.length > 0 ? dead[Math.floor(rng() * dead.length)] : spareCell();

    generateShops(spawnKeys);
    generateTraps(spawnKeys);

    players = [];
    for (let i = 0; i < settings.players; i++) {
      const isBot = settings.mode === MODE_BOT && i > 0;
      let name;
      if (settings.mode === MODE_BLIND) name = 'Игрок';
      else if (settings.mode === MODE_ONLINE) name = 'Игрок ' + (i + 1);
      else if (settings.mode === MODE_BOT) name = i === 0 ? 'Вы' : 'Бот ' + i;
      else name = 'Игрок ' + (i + 1);
      const sp = spawnCells[i];
      players.push({
        x: sp.x,
        y: sp.y,
        color: PLAYER_COLORS[i % PLAYER_COLORS.length],
        name: name,
        hasFlag: false,
        isBot: isBot,
        explored: new Set([key(sp.x, sp.y)]),
        visited: new Set([key(sp.x, sp.y)]),
        coins: 0,
        items: { key: 0, radar: 0, crown: 0, horus: 0, antiKey: 0 },
        slowed: 0,
        route: [{ x: sp.x, y: sp.y }],
        wallHits: {},
        runDir: null,
        runLength: 0,
        scorePenalty: 0,
      });
    }

    current = 0;
    running = true;
    gameEvents = [];
    gameStartPositions = players.map((p) => ({ x: p.x, y: p.y, hasFlag: false }));
    document.body.classList.remove('pre-game');
    if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    replaying = false;
    document.body.classList.remove('replay-active');
    winnerReplay = null;
    if (btnReplay) btnReplay.classList.add('hidden');
    hostLog = [];
    updateLog();
    blindSteps = 0;
    blindWalls = 0;
    blindMoved = false;
    blindState = 'ready';
    blindStart = settings.mode === MODE_BLIND ? Date.now() : 0;
    if (blindClock) clearInterval(blindClock);
    if (settings.mode === MODE_BLIND) blindClock = setInterval(() => { if (running) updateBlindUI(); }, 500);

    overlay.style.display = 'none';
    closeModal();
    playersEl.innerHTML = '';
    updateShare();
    render();
    if (settings.mode === MODE_ONLINE && net.host) broadcastState();
  }

  function applyModeUI() {
    document.body.className = '';
    document.body.classList.add('mode-' + settings.mode);
    document.body.classList.toggle('pre-game', !running);
    const blind = settings.mode === MODE_BLIND;
    const online = settings.mode === MODE_ONLINE;
    const seedMode = settings.mode === MODE_HOST || blind;
    rowPlayers.classList.toggle('hidden', blind || online);
    rowSeed.classList.toggle('hidden', !seedMode && !online);
    sPlayersLbl.textContent = settings.mode === MODE_BOT ? 'Ботов' : 'Игроков';
    playersEl.style.display = blind ? 'none' : '';
    networkPanel.classList.toggle('hidden', !online);
    btnPlay.classList.toggle('hidden', online);

    if (settings.mode === MODE_HOST) {
      modeHint.textContent = '';
      helpEl.textContent = 'Ведущий следит за игроками по памяти и передвигает их фишки на этой карте. Одинаковый лабиринт у всех через код.';
    } else if (blind) {
      modeHint.textContent = '';
      helpEl.textContent = 'Введи код лабиринта, чтобы у всех игроков была одинаковая карта. Кто первым донесёт флаг до выхода — победил.';
    } else if (settings.mode === MODE_BOT) {
      modeHint.textContent = '';
      helpEl.textContent = 'Ты «Вы», боты ходят сами. Захвати флаг и доберись до выхода раньше ботов.';
    } else if (online) {
      modeHint.textContent = '';
      helpEl.textContent = 'Создайте комнату или подключитесь к игроку. Оба должны подтвердить одинаковые настройки.';
    }
    btnPeek.style.display = blind ? '' : 'none';
    if (!peeking) btnPeek.textContent = 'Подсмотреть карту';
    syncContainers();
  }

  function updateBlindUI() {
    if (peeking) {
      const left = Math.ceil((peekUntil - Date.now()) / 1000);
      btnPeek.textContent = 'Карта: ' + left + ' с — скрыть';
      if (Date.now() >= peekUntil) {
        endPeek();
        return;
      }
    }
    countersEl.textContent = 'Ходы: ' + blindSteps + ' • Упоров в стену: ' + blindWalls + ' • Время: ' + fmtTime(Date.now() - blindStart);
    if (!toastActive && running) {
      if (!blindMoved) statusEl.textContent = 'Вы в лабиринте. Нажимайте направление.';
      else if (blindState === 'deadend') statusEl.textContent = 'Тупик.';
      else statusEl.textContent = 'Прошёл.';
    }
    syncContainers();
  }

  function render() {
    if (!running) return;
    if (settings.mode === MODE_BLIND && !peeking && !replaying) {
      updateBlindUI();
      updatePanel();
      return;
    }

    const cols = settings.cols;
    const rows = settings.rows;
    const phoneLimit = window.innerWidth <= 860
      ? Math.max(240, Math.min(window.innerWidth - 24, 420)) / cols
      : Infinity;
    const cell = Math.floor(Math.min(760 / cols, 540 / rows, phoneLimit));
    const wth = Math.max(2, Math.round(cell * 0.13));
    fitCanvas(cell, cols, rows);

    ctx.fillStyle = '#0d0a08';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#f4ecd9';
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++)
        ctx.fillRect(x * cell, y * cell, cell, cell);

    ctx.fillStyle = '#2f211a';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const x0 = x * cell;
        const y0 = y * cell;
        if (y === 0 || hWalls[y - 1][x]) ctx.fillRect(x0, y0, cell, wth);
        if (x === 0 || vWalls[y][x - 1]) ctx.fillRect(x0, y0, wth, cell);
        if (x === cols - 1) ctx.fillRect(x0 + cell - wth, y0, wth, cell);
        else if (vWalls[y][Math.min(x, cols - 2)]) ctx.fillRect(x0 + cell - wth, y0, wth, cell);
        if (y === rows - 1 || hWalls[Math.min(y, rows - 2)][x]) ctx.fillRect(x0, y0 + cell - wth, cell, wth);
      }
    }

    if (shopModeActive()) {
      for (const k of shops) {
        const parts = k.split(',');
        const sx = Number(parts[0]);
        const sy = Number(parts[1]);
        const scx = sx * cell + cell / 2;
        const scy = sy * cell + cell / 2;
        ctx.fillStyle = '#ffb300';
        ctx.beginPath();
        ctx.arc(scx, scy, cell * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a2016';
        ctx.font = 'bold ' + Math.max(8, Math.round(cell * 0.34)) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', scx, scy + 1);
      }
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }

    if (settings.mode !== MODE_BLIND || peeking) {
      for (const [trapSet, color, label] of [[slowTraps, '#42a5f5', 'S'], [teleportTraps, '#ab47bc', 'T']]) {
        for (const k of trapSet) {
          const parts = k.split(',');
          const tx = Number(parts[0]) * cell + cell / 2;
          const ty = Number(parts[1]) * cell + cell / 2;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(tx, ty, cell * 0.18, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold ' + Math.max(7, Math.round(cell * 0.25)) + 'px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, tx, ty);
        }
      }
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }

    if (settings.mode !== MODE_BLIND || peeking) {
      const exCx = exit.x * cell + cell / 2;
      const exCy = exit.y * cell + cell / 2;
      ctx.strokeStyle = '#9c27b0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(exCx, exCy, cell * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#9c27b0';
      ctx.beginPath();
      ctx.arc(exCx, exCy, cell * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e1bee7';
      ctx.beginPath();
      ctx.arc(exCx, exCy, cell * 0.12, 0, Math.PI * 2);
      ctx.fill();

      if (flag) {
        const cx = flag.x * cell + cell / 2;
        const cy = flag.y * cell + cell / 2;
        ctx.strokeStyle = '#cfd8dc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - cell * 0.36);
        ctx.lineTo(cx, cy + cell * 0.36);
        ctx.stroke();
        ctx.fillStyle = '#e53935';
        ctx.beginPath();
        ctx.moveTo(cx, cy - cell * 0.3);
        ctx.lineTo(cx + cell * 0.42, cy - cell * 0.18);
        ctx.lineTo(cx, cy - cell * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(cx - cell * 0.05, cy + cell * 0.32, cell * 0.1, cell * 0.05);
      }
    }

    const groups = new Map();
    for (const op of players) {
      const gk = key(op.x, op.y);
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(op);
    }
    for (const group of groups.values()) {
      const n = group.length;
      group.forEach((op, gi) => {
        const isCur = op === players[current];
        const ang = n > 1 ? (Math.PI * 2 * gi) / n - Math.PI / 2 : 0;
        const rad = n > 1 ? cell * 0.16 : 0;
        const cx = op.x * cell + cell / 2 + Math.cos(ang) * rad;
        const cy = op.y * cell + cell / 2 + Math.sin(ang) * rad;
        if (isCur) {
          ctx.strokeStyle = '#f6c244';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, n > 1 ? cell * 0.28 : cell * 0.4, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = op.color;
        ctx.beginPath();
        ctx.arc(cx, cy, n > 1 ? cell * 0.19 : cell * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (op.hasFlag) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1, cell * 0.035);
          ctx.beginPath();
          ctx.moveTo(cx + cell * 0.12, cy - cell * 0.22);
          ctx.lineTo(cx + cell * 0.12, cy - cell * 0.62);
          ctx.stroke();
          ctx.fillStyle = '#e53935';
          ctx.beginPath();
          ctx.moveTo(cx + cell * 0.12, cy - cell * 0.6);
          ctx.lineTo(cx + cell * 0.43, cy - cell * 0.5);
          ctx.lineTo(cx + cell * 0.12, cy - cell * 0.4);
          ctx.closePath();
          ctx.fill();
        }
      });
    }

    updatePanel();
  }

  function updatePanel() {
    if (settings.mode === MODE_BLIND) {
      playersEl.style.display = 'none';
      renderInventory();
      syncContainers();
      return;
    }
    playersEl.style.display = '';
    playersEl.innerHTML = '';
    players.forEach((p, i) => {
      const el = document.createElement('div');
      el.className = 'player-card' + (i === current ? ' active' : '');
      if (settings.mode === MODE_HOST) el.classList.add('select');
      const go = p.hasFlag ? '<span class="go">флаг!</span>' : '';
      const inv = '\uD83E\uDE99 ' + (p.coins || 0) + (p.items ? '  ' + ['key', 'radar', 'crown', 'horus', 'antiKey'].filter((it) => p.items[it] > 0).map((it) => ITEM_ICON[it] + p.items[it]).join(' ') : '');
      el.innerHTML =
        '<span class="dot" style="background:' + p.color + '"></span>' +
        '<span class="pname">' + p.name + '</span>' +
        '<span class="pitems">' + (p.hasFlag ? 'несёт флаг · ' : '') + inv + '</span>' +
        go;
      if (settings.mode === MODE_HOST) {
        el.addEventListener('click', () => {
          if (running) { current = i; render(); }
        });
      }
      playersEl.appendChild(el);
    });
    if (!toastActive && running) statusEl.textContent = 'Ход: ' + players[current].name;
    renderInventory();
    syncContainers();
  }

  function handleMove(dx, dy) {
    if (!running) return;
    if (settings.mode === MODE_ONLINE && !net.host) {
      if (current !== net.myIndex) return;
      netSend({ type: 'move', dx, dy });
      return;
    }
    if (settings.mode === MODE_ONLINE && net.host && current !== net.myIndex) return;
    const p = players[current];
    if (!p || p.isBot) return;
    if (wallAt(p.x, p.y, dx, dy)) {
      wallPenalty(p, dx, dy);
      if (settings.mode === MODE_BLIND) {
        blindWalls++;
        blindState = 'deadend';
        setStatus('Тупик.', true);
        flashMoveStatus();
        updateBlindUI();
      } else if (settings.mode === MODE_HOST) {
        setStatus('Стена! Туда нельзя.', true);
      }
      return;
    }
    tryMove(p, dx, dy);
  }

  canvas.addEventListener('click', (e) => {
    if (!running || settings.mode === MODE_BLIND) return;
    const rect = canvas.getBoundingClientRect();
    const mx = Math.floor((e.clientX - rect.left) / (rect.width / settings.cols));
    const my = Math.floor((e.clientY - rect.top) / (rect.height / settings.rows));
    if (mx < 0 || my < 0 || mx >= settings.cols || my >= settings.rows) return;

    if (settings.mode === MODE_HOST) {
      let found = false;
      for (let i = 0; i < players.length; i++) {
        if (players[i].x === mx && players[i].y === my) {
          current = i;
          found = true;
          break;
        }
      }
      if (!found) {
        teleportSelected(mx, my);
        setStatus('Перемещено: ' + (mx + 1) + ',' + (my + 1), true);
      } else {
        render();
      }
      return;
    }

    const p = players[current];
    if (!p || p.isBot) return;
    for (const [dx, dy] of DIRS)
      if (p.x + dx === mx && p.y + dy === my) { handleMove(dx, dy); return; }
  });

  document.querySelectorAll('.mv').forEach((b) => {
    b.addEventListener('click', () => handleMove(parseInt(b.dataset.dx, 10), parseInt(b.dataset.dy, 10)));
  });

  function newMaze() {
    const cols = clampSize(parseInt(sWidth.value, 10), 61, 6);
    const rows = clampSize(parseInt(sRows.value, 10), 61, 6);
    const style = clampSize(parseInt(sStyle.value, 10), 7, 1);
    sSeed.value = cols + 'x' + rows + '-S' + style + '-' + randomSeed(6);
    setupGame();
  }

  function fitCanvas(cell, cols, rows) {
    const w = cols * cell;
    const h = rows * cell;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const maxW = (canvas.parentElement ? canvas.parentElement.clientWidth : window.innerWidth) || w;
    const scale = Math.max(0.25, Math.min(1, (maxW - 8) / w));
    canvas.style.width = Math.floor(w * scale) + 'px';
    canvas.style.height = Math.floor(h * scale) + 'px';
  }

  document.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
      e.preventDefault();
      newMaze();
      return;
    }
    if (/^[1-4]$/.test(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      if (running && players.length > 1 && idx < players.length) {
        current = idx;
        render();
      }
      return;
    }
    if (!running) return;
    const p = players[current];
    if (!p || p.isBot) return;
    switch (e.key) {
      case 'ArrowUp': case 'w': case 'W': case 'ц': case 'Ц': e.preventDefault(); handleMove(0, -1); break;
      case 'ArrowDown': case 's': case 'S': case 'ы': case 'Ы': e.preventDefault(); handleMove(0, 1); break;
      case 'ArrowLeft': case 'a': case 'A': case 'ф': case 'Ф': e.preventDefault(); handleMove(-1, 0); break;
      case 'ArrowRight': case 'd': case 'D': case 'в': case 'В': e.preventDefault(); handleMove(1, 0); break;
    }
  });

  function syncModeUI() {
    settings.mode = sMode.value;
    applyModeUI();
  }

  sMode.addEventListener('change', syncModeUI);
  btnCreateRoom.addEventListener('click', createRoom);
  btnJoinRoom.addEventListener('click', joinRoom);
  btnReady.addEventListener('click', setNetworkReady);

  btnSeed.addEventListener('click', () => {
    const cols = clampSize(parseInt(sWidth.value, 10), 61, 6);
    const rows = clampSize(parseInt(sRows.value, 10), 61, 6);
    const style = clampSize(parseInt(sStyle.value, 10), 7, 1);
    sSeed.value = cols + 'x' + rows + '-S' + style + '-' + randomSeed(6);
  });

  shareCode.addEventListener('click', () => {
  const text = code;
  const done = () => {
    shareCode.textContent = 'Скопировано!';
    setTimeout(() => updateShare(), 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => {});
  } else {
    shareCode.textContent = 'Код: ' + text;
  }
});

  btnPlay.addEventListener('click', () => {
    settings.mode = sMode.value;
    if (settings.mode === MODE_ONLINE) return;
    applyModeUI();
    setupGame();
  });

  btnAgain.addEventListener('click', () => setupGame());
  if (btnReplay) btnReplay.addEventListener('click', replayWinner);
  replayPrevEl.addEventListener('click', () => replayStep(-1));
  replayNextEl.addEventListener('click', () => replayStep(1));
  replayPlayEl.addEventListener('click', () => {
    if (!replayState) return;
    replayState.playing = !replayState.playing;
    if (replayState.playing) {
      replayPlayEl.textContent = 'Пауза';
      replayTimer = setInterval(() => replayStep(1), 500 / replayState.speed);
    } else {
      replayPlayEl.textContent = 'Играть';
      if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    }
  });
  replaySpeedEl.addEventListener('click', () => {
    if (!replayState) return;
    replayState.speed = replayState.speed === 1 ? 2 : replayState.speed === 2 ? 4 : .5;
    replaySpeedEl.textContent = replayState.speed + 'x';
    if (replayState.playing) {
      if (replayTimer) clearInterval(replayTimer);
      replayTimer = setInterval(() => replayStep(1), 500 / replayState.speed);
    }
  });
  btnClose.addEventListener('click', () => {
    overlay.style.display = 'none';
    if (!running) { running = true; render(); scheduleBot(); }
  });

  const btnRestart = document.getElementById('btnRestart');
  btnRestart.addEventListener('click', () => newMaze());
  const btnPeek = document.getElementById('btnPeek');
  function startPeek() {
    if (!running || settings.mode !== MODE_BLIND) return;
    peeking = true;
    peekUntil = Date.now() + 3000;
    canvas.classList.add('peek');
    btnPeek.textContent = 'Скрыть карту';
    render();
  }
  function endPeek() {
    peeking = false;
    canvas.classList.remove('peek');
    btnPeek.textContent = 'Подсмотреть карту';
    if (running) render();
  }
  btnPeek.addEventListener('click', () => {
    if (peeking) endPeek();
    else startPeek();
  });
  const onViewportChange = () => { if (running && settings.mode !== MODE_BLIND) render(); };
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);

  // tabs
  document.querySelectorAll('.tabs .tab').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('.tabs .tab').forEach((x) => x.classList.toggle('active', x === b));
      const toMain = b.dataset.tab === 'main';
      const mainPane = document.getElementById('tabMain');
      const modsPane = document.getElementById('tabMods');
      if (mainPane) mainPane.classList.toggle('hidden', !toMain);
      if (modsPane) modsPane.classList.toggle('hidden', toMain);
    });
  });
  if (modalEl) modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeModal(); });

  applyModeUI();
  initLocalNetwork();
})();
