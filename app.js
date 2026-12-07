import { createPuzzleGeometry } from './geometry.js';
import { DEFAULT_IMAGES, loadPuzzleImage } from './images.js';
import { createTable, createSpriteAtlas, makePieceSprite } from './table.js';

const $ = id => document.getElementById(id);
const canvas = $('table');
const table = createTable(canvas);
const hitContext = document.createElement('canvas').getContext('2d');
const turn = Math.PI / 2;
const fullTurn = 2 * Math.PI;
const counts = { 250: [25, 10], 360: [24, 15], 500: [25, 20], 750: [30, 25] };
const defaults = { hints: true, delay: 0, sound: false, loupe: true };
let prefs = defaults;
try { prefs = { ...defaults, ...JSON.parse(localStorage.getItem('piecework-settings')) }; } catch {}
let hoverPoint;
let game, drag, selected, chosen = DEFAULT_IMAGES[0], upload, hint, audio;
let edges = false, guide = false, space = false, panMode = false, building = false;
let lastAction = Date.now(), autoUsed = false, frame = 0, toastTimer, saveTimer;
let database;

function openSave() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('piecework', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('table');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function accessSave(value) {
  try {
    const db = await openSave();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('table', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('table');
      const request = value ? store.put(value, 'current') : store.get('current');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } catch {
    if (value) notify('This browser could not save the puzzle.');
  }
}

function snapshot() {
  if (!game) return;
  const { source, title, count, randomAngles, seed, groups, pieces } = game;
  void accessSave({
    source, title, count, randomAngles, seed, elapsed: elapsed(),
    positions: pieces.map(p => [p.x, p.y, p.angle, p.group, p.locked]),
    order: game.order.map(p => p.id),
    nextGroup: Math.max(...groups.keys()) + 1
  });
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(snapshot, 200);
}

function elapsed() {
  if (!game) return 0;
  return game.elapsed + (game.completed ? 0 : Date.now() - game.started);
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}

function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 2900);
}

function refresh() {
  if (!game) return;
  const { count, placed } = game;
  $('count').textContent = placed + ' / ' + count;
  $('percent').textContent = Math.floor(100 * placed / count) + '%';
  $('progress').max = count;
  $('progress').value = placed;
  $('clock').textContent = formatTime(elapsed());
  $('hint').disabled = !prefs.hints || game.completed;
  $('loupe').setAttribute('aria-pressed', String(prefs.loupe));
  $('hint-delay').disabled = !prefs.hints;
  $('sort-color').disabled = game.completed;
  $('rotate').disabled = !selected || selected.locked;
}

function render() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const hovered = game && prefs.loupe && hoverPoint && !drag && !panMode && !document.querySelector('dialog[open]')
      ? pick(table.screenToWorld(hoverPoint.x, hoverPoint.y), true)
      : null;
    table.draw(game ? {
      loupe: hovered ? { point: hoverPoint, piece: hovered } : null,
      board: game.board, image: game.image, showImage: guide || game.completed,
      pieces: game.order.filter(visible),
      active: drag?.pieces, hints: hint ? [hint.source, hint.target] : []
    } : {});
  });
}

function visible(p) {
  return !edges || p.edge || p.locked || game.groups.get(p.group).some(member => member.edge);
}

function fit() {
  if (!game) return;
  table.fit(game.completed ? game.board : game.layout, 42);
  render();
}

function scatter(pieces, board, cellWidth, cellHeight, randomAngles, seed) {
  const gap = Math.min(cellWidth, cellHeight);
  const spacing = Math.hypot(cellWidth, cellHeight) * 1.58;
  const tracks = Math.max(3, Math.ceil(Math.sqrt(pieces.length * .29)));
  const lines = Math.ceil(pieces.length / (tracks * 2));
  const sideWidth = tracks * spacing;
  const tall = Math.max(board.height, lines * spacing);
  const top = (board.height - tall) / 2;
  let state = seed >>> 0;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const shuffled = [...pieces];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const sides = [[], []];
  const margin = spacing * .42;
  shuffled.forEach((p, index) => {
    const side = index % 2;
    const start = side === 0 ? -sideWidth - gap : board.width + gap;
    const placed = sides[side];
    const desiredClearance = spacing * (.58 + random() * .4);
    let best;
    let bestDistance = -1;
    for (let attempt = 0; attempt < 28; attempt++) {
      const x = start + margin + random() * (sideWidth - 2 * margin);
      const y = top + margin + random() * (tall - 2 * margin);
      let nearest = Infinity;
      for (const other of placed) {
        const dx = x - other.x, dy = y - other.y;
        nearest = Math.min(nearest, dx * dx + dy * dy);
      }
      if (nearest > bestDistance) {
        best = { x, y };
        bestDistance = nearest;
      }
      if (nearest >= desiredClearance ** 2) break;
    }
    placed.push(best);
    p.x = best.x - cellWidth / 2;
    p.y = best.y - cellHeight / 2;
    p.angle = randomAngles ? turn * Math.floor(random() * 4) : 0;
  });
  return { x: -sideWidth - gap, y: top, width: board.width + 2 * (sideWidth + gap), height: tall };
}

async function start(source, title, count, randomAngles, saved) {
  if (building) return;
  building = true;
  $('start').disabled = true;
  $('loading').hidden = false;
  try {
    const image = await loadPuzzleImage(source);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const scale = 800 / Math.max(image.width, image.height);
    const board = { x: 0, y: 0, width: image.width * scale, height: image.height * scale };
    const dims = counts[count];
    const [cols, rows] = (board.width < board.height ? [dims[1], dims[0]] : dims);
    const seed = saved?.seed ?? crypto.getRandomValues(new Uint32Array(1))[0];
    const { pieces, cellWidth, cellHeight } = createPuzzleGeometry({ cols, rows, width: board.width, height: board.height, seed });
    const groups = new Map();
    const allocate = createSpriteAtlas();
    for (const p of pieces) {
      p.homeX = p.x;
      p.homeY = p.y;
      p.sprite = makePieceSprite(p, image, board.width, board.height, cellWidth, cellHeight, allocate);
      p.group = p.id;
      p.locked = false;
    }
    const layout = scatter(pieces, board, cellWidth, cellHeight, randomAngles, seed);
    for (const p of pieces) {
      if (saved) [p.x, p.y, p.angle, p.group, p.locked] = saved.positions[p.id];
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push(p);
    }
    const placed = pieces.filter(p => p.locked).length;
    const order = saved?.order ? saved.order.map(id => pieces[id]) : [...pieces];
    game = { source, title, count, randomAngles, seed, image, board, layout, pieces, order, groups, cols, rows, cellWidth, cellHeight, placed,
      completed: placed === count, started: Date.now(), elapsed: saved?.elapsed ?? 0 };
    drag = selected = hint = null;
    edges = guide = false;
    $('edges').setAttribute('aria-pressed', 'false');
    $('guide').setAttribute('aria-pressed', 'false');
    $('completion').hidden = true;
    $('title').textContent = title;
    $('subtitle').textContent = count + ' pieces · ' + (randomAngles ? 'Rotations on' : 'Classic cut');
    const preview = document.createElement('canvas');
    const previewScale = Math.min(1, 1440 / Math.max(image.width, image.height));
    preview.width = Math.max(1, Math.round(image.width * previewScale));
    preview.height = Math.max(1, Math.round(image.height * previewScale));
    const previewCtx = preview.getContext('2d');
    previewCtx.imageSmoothingQuality = 'high';
    previewCtx.drawImage(image, 0, 0, preview.width, preview.height);
    $('reference-img').src = preview.toDataURL('image/jpeg', .84);
    $('preview-img').src = $('reference-img').src;
    $('preview-title').textContent = title;
    if ($('setup').open) $('setup').close();
    activity();
    refresh();
    fit();
    save();
  } finally {
    building = false;
    $('loading').hidden = true;
    $('start').disabled = false;
  }
}

function activity() {
  lastAction = Date.now();
  autoUsed = false;
  hint = null;
}

function rotation(dx, dy, angle) {
  return { x: dx * Math.cos(angle) - dy * Math.sin(angle), y: dx * Math.sin(angle) + dy * Math.cos(angle) };
}

function pick(point, includePlaced = false) {
  if (!game) return null;
  for (let i = game.order.length - 1; i >= 0; i--) {
    const p = game.order[i];
    if ((!includePlaced && p.locked) || !visible(p)) continue;
    const cx = game.cellWidth / 2, cy = game.cellHeight / 2;
    const delta = rotation(point.x - p.x - cx, point.y - p.y - cy, -p.angle);
    if (hitContext.isPointInPath(p.path, delta.x + cx, delta.y + cy)) return p;
  }
  return null;
}

function front(pieces) {
  const set = new Set(pieces);
  game.order = [...game.order.filter(p => !set.has(p)), ...pieces];
}

function move(pieces, dx, dy) {
  for (const p of pieces) { p.x += dx; p.y += dy; }
}

function lock(group) {
  for (const p of group) {
    p.x = p.homeX;
    p.y = p.homeY;
    p.angle = 0;
    p.locked = true;
  }
  game.placed += group.length;
  if (game.placed === game.count) {
    game.elapsed = elapsed();
    game.completed = true;
    $('complete-summary').textContent = game.count + ' pieces placed in ' + formatTime(game.elapsed) + '.';
    $('completion').hidden = false;
    fit();
  }
}

function connect(p) {
  const group = game.groups.get(p.group);
  const tolerance = Math.min(game.cellWidth, game.cellHeight) * .24;
  if (!p.angle && group.some(member => Math.hypot(member.x - member.homeX, member.y - member.homeY) < tolerance)) {
    lock(group);
    return true;
  }
  let best;
  for (const member of group) for (const neighborId of member.neighbors) {
    const other = game.pieces[neighborId];
    if (other.group === p.group || other.angle !== p.angle) continue;
    const offset = rotation(member.homeX - other.homeX, member.homeY - other.homeY, p.angle);
    const dx = other.x + offset.x - member.x, dy = other.y + offset.y - member.y;
    const distance = Math.hypot(dx, dy);
    if (distance < tolerance && (!best || distance < best.distance)) best = { other, dx, dy, distance };
  }
  if (!best) return false;
  const { other, dx, dy } = best;
  if (other.locked) {
    lock(group);
  } else {
    const destination = game.groups.get(other.group);
    move(group, dx, dy);
    game.groups.delete(p.group);
    for (const member of group) member.group = other.group;
    destination.push(...group);
    front(destination);
  }
  return true;
}

function tickSound() {
  if (!prefs.sound) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const oscillator = audio.createOscillator(), volume = audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(440, audio.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(190, audio.currentTime + .044);
    volume.gain.setValueAtTime(.12, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .075);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + .08);
  } catch {}
}

function settle(p) {
  if (connect(p)) tickSound();
  refresh();
  render();
  save();
}

function rotate(p) {
  if (!p || p.locked) return;
  activity();
  selected = p;
  const group = game.groups.get(p.group);
  const x = p.x, y = p.y;
  for (const member of group) {
    const delta = rotation(member.x - x, member.y - y, turn);
    member.x = x + delta.x;
    member.y = y + delta.y;
    member.angle = (member.angle + turn) % fullTurn;
  }
  front(group);
  if (!drag) settle(p);
  else render();
}

canvas.addEventListener('pointerdown', event => {
  if (!game || drag || ![0, 1].includes(event.button)) return;
  hoverPoint = null;
  canvas.focus();
  activity();
  const point = table.point(event);
  const world = table.screenToWorld(point.x, point.y);
  const p = !space && !panMode && event.button === 0 && pick(world);
  if (p) {
    selected = p;
    const pieces = game.groups.get(p.group);
    front(pieces);
    drag = { id: event.pointerId, world, p, pieces, moved: false };
  } else {
    drag = { id: event.pointerId, point };
  }
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add('dragging');
  refresh();
  render();
});

canvas.addEventListener('pointermove', event => {
  const point = table.point(event);
  if (!drag) {
    if (prefs.loupe && event.pointerType !== 'touch') {
      hoverPoint = point;
      render();
    }
    return;
  }
  if (drag.id !== event.pointerId) return;
  if (drag.p) {
    const world = table.screenToWorld(point.x, point.y);
    const dx = world.x - drag.world.x, dy = world.y - drag.world.y;
    move(drag.pieces, dx, dy);
    drag.moved ||= Boolean(dx || dy);
    drag.world = world;
  } else {
    table.panBy(point.x - drag.point.x, point.y - drag.point.y);
    drag.point = point;
  }
  render();
});

function release(event) {
  if (!drag || drag.id !== event.pointerId) return;
  const { p, moved } = drag;
  drag = null;
  canvas.classList.remove('dragging');
  activity();
  if (p && moved) settle(p);
  else render();
}
canvas.addEventListener('pointerleave', () => {
  hoverPoint = null;
  render();
});
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);
canvas.addEventListener('contextmenu', event => {
  event.preventDefault();
  const { x, y } = table.point(event);
  rotate(pick(table.screenToWorld(x, y)));
});
canvas.addEventListener('wheel', event => {
  if (!game || drag) return;
  event.preventDefault();
  const { x, y } = table.point(event);
  if (prefs.loupe) hoverPoint = { x, y };
  table.zoomAt(x, y, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * .004));
  render();
}, { passive: false });

window.addEventListener('keydown', event => {
  if (!game || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
  if (event.code === 'Space' && event.target === canvas) { event.preventDefault(); space = true; }
  if (event.key.toLowerCase() === 'r' && !event.repeat && !['INPUT', 'SELECT'].includes(event.target.tagName)) rotate(selected);
});
window.addEventListener('keyup', event => { if (event.code === 'Space') space = false; });
window.addEventListener('blur', () => space = false);

function showHint(manual) {
  if (!game || !prefs.hints || game.completed || drag) return;
  const { pieces, cellWidth: width, cellHeight: height } = game;
  const candidates = pieces.filter(p => !p.locked && visible(p));
  if (!candidates.length) {
    if (manual) notify('Show all pieces to get another hint.');
    return;
  }
  const piece = candidates.find(p => p === selected) ?? candidates[Math.floor(Math.random() * candidates.length)];
  hint = { source: { x: piece.x, y: piece.y, width, height }, target: { x: piece.homeX, y: piece.homeY, width, height } };
  const current = hint;
  setTimeout(() => { if (hint === current) { hint = null; render(); } }, 6500);
  if (manual) {
    const pad = Math.max(width, height) * 1.4;
    table.fit({ x: Math.min(piece.x, piece.homeX) - pad, y: Math.min(piece.y, piece.homeY) - pad,
      width: Math.abs(piece.x - piece.homeX) + width + 2 * pad,
      height: Math.abs(piece.y - piece.homeY) + height + 2 * pad }, 38);
  }
  notify('Highlighted a piece and its spot on the board.');
  render();
}

function pieceColor(data, stride, piece) {
  let red = 0, green = 0, blue = 0;
  // Sample the center of the artwork inside the cut, clear of tabs and sockets.
  for (let y = 1; y <= 2; y++) {
    for (let x = 1; x <= 2; x++) {
      const index = ((piece.row * 4 + y) * stride + piece.col * 4 + x) * 4;
      red += data[index] / 4;
      green += data[index + 1] / 4;
      blue += data[index + 2] / 4;
    }
  }
  const high = Math.max(red, green, blue), low = Math.min(red, green, blue);
  const delta = high - low;
  const light = (high + low) / 2;
  if (high < 38) return light;
  if (delta < 22 || delta < high * .15) return 256 + light;
  const hue = high === red ? (green - blue) / delta
    : high === green ? 2 + (blue - red) / delta : 4 + (red - green) / delta;
  const band = Math.floor((((hue + 6.25) % 6) * 2));
  return (band + 2) * 256 + light;
}

function sortByColor() {
  if (!game || game.completed || drag) return;
  const {pieces, groups, board, cellWidth, cellHeight, cols, rows, image} = game;
  const loose = pieces.filter(p => !p.locked && groups.get(p.group).length === 1 && visible(p) &&
    (p.x + cellWidth < board.x || p.x > board.x + board.width ||
      p.y + cellHeight < board.y || p.y > board.y + board.height));
  if (loose.length < 2) {
    notify('Move loose pieces off the board to sort them.');
    return;
  }

  const sample = document.createElement('canvas');
  sample.width = cols * 4;
  sample.height = rows * 4;
  const ctx = sample.getContext('2d', {willReadFrequently: true});
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, sample.width, sample.height);
  const {data} = ctx.getImageData(0, 0, sample.width, sample.height);
  const strip = cellWidth * 2;
  const slots = loose.map(({x, y}) => ({x, y})).sort((a, b) =>
    Math.floor(a.x / strip) - Math.floor(b.x / strip) || a.y - b.y || a.x - b.x);
  const ranked = loose.map(piece => ({piece, color: pieceColor(data, sample.width, piece)}));
  ranked.sort((a, b) => a.color - b.color || a.piece.id - b.piece.id);
  ranked.forEach(({piece}, index) => Object.assign(piece, slots[index]));
  activity();
  render();
  save();
  notify('Sorted ' + loose.length + ' pieces by color.');
}

function toggle(button, value) { $(button).setAttribute('aria-pressed', String(value)); }

$('minus').onclick = () => { table.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, .78); render(); };
$('plus').onclick = () => { table.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.28); render(); };
$('fit').onclick = fit;
$('tilt').onclick = () => { table.camera.tilt = table.camera.tilt ? 0 : .30; toggle('tilt', Boolean(table.camera.tilt)); render(); };
$('pan').onclick = () => {
  toggle('pan', panMode = !panMode);
  render();
};
$('loupe').onclick = () => {
  prefs.loupe = !prefs.loupe;
  try { localStorage.setItem('piecework-settings', JSON.stringify(prefs)); } catch {}
  refresh();
  render();
};
$('sort-color').onclick = sortByColor;
$('edges').onclick = () => { toggle('edges', edges = !edges); activity(); render(); };
$('guide').onclick = () => { toggle('guide', guide = !guide); render(); };
$('rotate').onclick = () => rotate(selected);
$('hint').onclick = () => { lastAction = Date.now(); autoUsed = false; showHint(true); };
$('settings').onclick = () => $('preferences').showModal();
$('reference').onclick = () => { if (game) $('preview').showModal(); };
$('continue').onclick = () => $('completion').hidden = true;
$('new').onclick = () => $('setup').showModal();

function rail(open) {
  document.querySelector('.rail').classList.toggle('open', open);
  $('open-rail').setAttribute('aria-expanded', String(open));
}
$('open-rail').onclick = () => rail(true);
$('close-rail').onclick = () => rail(false);
document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => button.closest('dialog').close());

function updateGallery() {
  for (const button of $('gallery').children) toggleGallery(button);
}

function toggleGallery(button) {
  button.setAttribute('aria-pressed', String(!upload && button.dataset.image === chosen.id));
}

for (const item of DEFAULT_IMAGES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.image = item.id;
  const image = document.createElement('img');
  image.src = item.src;
  image.alt = '';
  const caption = document.createElement('strong');
  caption.textContent = item.title;
  button.append(image, caption);
  button.onclick = () => {
    chosen = item;
    upload = null;
    $('upload').value = '';
    $('filename').textContent = 'Choose a local image';
    updateGallery();
  };
  $('gallery').append(button);
}
updateGallery();

$('upload').onchange = () => {
  upload = $('upload').files[0];
  $('filename').textContent = upload?.name ?? 'Choose a local image';
  updateGallery();
};

$('setup-form').onsubmit = async event => {
  event.preventDefault();
  $('setup-error').hidden = true;
  try {
    await start(upload ?? chosen.src, upload ? upload.name.replace(/\.[^.]+$/, '') : chosen.title, Number($('size').value), $('rotation').checked);
  } catch (error) {
    $('setup-error').textContent = error.message || 'This image could not be opened.';
    $('setup-error').hidden = false;
  }
};

$('hints-enabled').checked = prefs.hints;
$('hint-delay').value = String(prefs.delay);
$('sound').checked = prefs.sound;
for (const id of ['hints-enabled', 'hint-delay', 'sound']) $(id).onchange = () => {
  prefs = { ...prefs, hints: $('hints-enabled').checked, delay: Number($('hint-delay').value), sound: $('sound').checked };
  try { localStorage.setItem('piecework-settings', JSON.stringify(prefs)); } catch {}
  activity();
  refresh();
  render();
};

new ResizeObserver(() => { table.resize(); render(); }).observe(canvas);
setInterval(() => {
  if (!game || game.completed) return;
  $('clock').textContent = formatTime(elapsed());
  if (prefs.hints && prefs.delay && !autoUsed && !drag && !document.hidden && !document.querySelector('dialog[open]') &&
      Date.now() - lastAction >= prefs.delay * 1000) {
    autoUsed = true;
    showHint(false);
  }
}, 1000);
setInterval(() => { if (game && !game.completed && !drag) snapshot(); }, 15000);
document.addEventListener('visibilitychange', () => { if (document.hidden && game && !drag) snapshot(); });

const stored = await accessSave();
try {
  if (stored && counts[stored.count]) await start(stored.source, stored.title, stored.count, stored.randomAngles, stored);
  else await start(chosen.src, chosen.title, 250, false);
} catch {
  try { await start(chosen.src, chosen.title, 250, false); }
  catch { notify('The puzzle could not load. Try starting a new puzzle.'); }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => {
    console.warn('Piecework offline cache could not be enabled.', error);
  });
}
