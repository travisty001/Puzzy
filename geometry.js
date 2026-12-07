function randomGenerator(seed) {
  let state = 2166136261;
  for (const character of String(seed)) {
    state = Math.imul(state ^ character.codePointAt(0), 16777619);
  }

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// A bulb, narrow neck and two shallow shoulders create a tactile cut.
// All coordinates are along and perpendicular to the underlying edge.
function cut(start, end, scale, random) {
  const inset = random() < 0.5 ? -1 : 1;
  const center = 0.45 + random() * 0.1;
  const width = 0.85 + random() * 0.3;
  const depth = (0.16 + random() * 0.1) * inset;
  const lean = (random() - 0.5) * 0.11;
  const shoulder = (0.012 + random() * 0.026) * inset;
  const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
  const length = Math.hypot(dx, dy);
  const nx = (-dy / length) * scale;
  const ny = (dx / length) * scale;

  function point(along, lift) {
    return [start[0] + dx * along + nx * lift, start[1] + dy * along + ny * lift];
  }

  function feature(offset, elevation) {
    return point(center + offset * width + lean * elevation, depth * elevation);
  }

  const leadingNeck = feature(-0.05, 0.18);
  const trailingNeck = feature(0.045, 0.18);
  const crown = feature(-0.015, 1);

  return [
    [start, point(0.14, shoulder), point(0.24, -shoulder), feature(-0.105, -0.07)],
    [feature(-0.105, -0.07), feature(-0.065, -0.08), feature(-0.035, 0.02), leadingNeck],
    [leadingNeck, feature(-0.076, 0.33), feature(-0.16, 0.38), feature(-0.135, 0.66)],
    [feature(-0.135, 0.66), feature(-0.12, 0.9), feature(-0.075, 1.02), crown],
    [crown, feature(0.055, 0.98), feature(0.122, 0.96), feature(0.139, 0.69)],
    [feature(0.139, 0.69), feature(0.161, 0.39), feature(0.072, 0.33), trailingNeck],
    [trailingNeck, feature(0.024, 0.06), feature(0.073, -0.05), feature(0.115, -0.07)],
    [feature(0.115, -0.07), point(0.76, -shoulder), point(0.89, shoulder), end],
  ];
}

function reverse(segments) {
  return segments.slice().reverse().map((segment) => segment.slice().reverse());
}

function compilePath(segments, x, y) {
  const commands = [];
  const path = typeof Path2D === 'function' ? new Path2D() : null;
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  function command(method, points) {
    const coordinates = [];
    for (const [absoluteX, absoluteY] of points) {
      const localX = absoluteX - x;
      const localY = absoluteY - y;
      bounds.minX = Math.min(bounds.minX, localX);
      bounds.minY = Math.min(bounds.minY, localY);
      bounds.maxX = Math.max(bounds.maxX, localX);
      bounds.maxY = Math.max(bounds.maxY, localY);
      coordinates.push(localX, localY);
    }
    commands.push([method, ...coordinates]);
    path?.[method](...coordinates);
  }

  command('moveTo', [segments[0][0]]);
  for (const segment of segments) {
    command(segment.length === 2 ? 'lineTo' : 'bezierCurveTo', segment.slice(1));
  }
  command('closePath', []);

  bounds.x = bounds.minX;
  bounds.y = bounds.minY;
  bounds.width = bounds.maxX - bounds.minX;
  bounds.height = bounds.maxY - bounds.minY;

  return { path, commands, bounds };
}

export function createPuzzleGeometry({ cols, rows, width, height, seed = 'tabletop' }) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError('Puzzle geometry needs positive dimensions and whole row and column counts.');
  }

  const random = randomGenerator(seed);
  const cellWidth = width / cols;
  const cellHeight = height / rows;
  const scale = Math.min(cellWidth, cellHeight);
  const vertices = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: cols + 1 }, (_, col) => {
      const perimeter = row === 0 || row === rows || col === 0 || col === cols;
      const jitterX = perimeter ? 0 : (random() - 0.5) * 0.09 * scale;
      const jitterY = perimeter ? 0 : (random() - 0.5) * 0.09 * scale;
      return [col * cellWidth + jitterX, row * cellHeight + jitterY];
    }),
  );

  const horizontal = vertices.map((line, row) => line.slice(0, cols).map((start, col) => {
    const end = line[col + 1];
    return row === 0 || row === rows ? [[start, end]] : cut(start, end, scale, random);
  }));

  const vertical = vertices.slice(0, rows).map((line, row) => line.map((start, col) => {
    const end = vertices[row + 1][col];
    return col === 0 || col === cols ? [[start, end]] : cut(start, end, scale, random);
  }));

  const pieces = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = col * cellWidth;
      const y = row * cellHeight;
      const id = row * cols + col;
      const perimeter = [
        ...horizontal[row][col],
        ...vertical[row][col + 1],
        ...reverse(horizontal[row + 1][col]),
        ...reverse(vertical[row][col]),
      ];
      const neighbors = [];
      if (row > 0) neighbors.push(id - cols);
      if (col < cols - 1) neighbors.push(id + 1);
      if (row < rows - 1) neighbors.push(id + cols);
      if (col > 0) neighbors.push(id - 1);

      pieces.push({
        id, row, col, x, y, edge: neighbors.length < 4, neighbors,
        ...compilePath(perimeter, x, y),
      });
    }
  }

  return { pieces, cellWidth, cellHeight };
}
