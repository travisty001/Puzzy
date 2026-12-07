const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

function woodTexture() {
  const wood = surface(768, 512);
  const ctx = wood.getContext('2d');
  let seed = 15984663;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = '#4b3025';
  ctx.fillRect(0, 0, 768, 512);

  for (let row = 0; row < 4; row++) {
    const y = row * 128;
    const shade = ctx.createLinearGradient(0, y, 0, y + 128);
    shade.addColorStop(0, 'rgba(0,0,0,.3)');
    shade.addColorStop(.16, 'rgba(171,103,65,.10)');
    shade.addColorStop(.66, 'rgba(165,111,70,.025)');
    shade.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, 768, 128);
    ctx.fillStyle = 'rgba(9,4,2,.42)';
    ctx.fillRect(0, y, 768, 1.2);
    ctx.fillStyle = 'rgba(212,139,86,.09)';
    ctx.fillRect(0, y + 1.2, 768, .8);
  }

  for (let i = 0; i < 1200; i++) {
    const y = random() * 512;
    const phase = random() * 7;
    const amplitude = .2 + random() * 2.7;
    const start = random() * 768;
    const finish = Math.min(768, start + 60 + random() * 430);
    ctx.beginPath();
    ctx.moveTo(start, y);
    for (let x = start + 12; x <= finish; x += 12) {
      ctx.lineTo(x, y + Math.sin(phase + x * .015) * amplitude + Math.sin(x * .042 + phase) * .35);
    }
    ctx.strokeStyle = random() < .52 ? 'rgba(11,5,3,.12)' : 'rgba(184,115,77,.095)';
    ctx.lineWidth = .22 + random() * .7;
    ctx.stroke();
  }

  return wood;
}

function paintPieceFace(ctx, path, {image, source, destination}) {
  ctx.save();
  ctx.clip(path);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, ...source, ...destination);
  ctx.restore();
  ctx.lineWidth = .45;
  ctx.strokeStyle = 'rgba(15,10,7,.32)';
  ctx.stroke(path);
}

// Share backing surfaces across pieces instead of allocating three canvases per piece.
export function createSpriteAtlas() {
  const size = 1024;
  let canvas, ctx, x = 0, y = 0, rowHeight = 0;
  return (width, height, draw) => {
    if (x + width + 2 > size) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    if (!canvas || y + height + 2 > size) {
      canvas = surface(size, size);
      ctx = canvas.getContext('2d');
      x = y = rowHeight = 0;
    }
    const region = {canvas, x: x + 1, y: y + 1, width, height};
    ctx.save();
    ctx.beginPath();
    ctx.rect(region.x, region.y, width, height);
    ctx.clip();
    ctx.translate(region.x, region.y);
    draw(ctx);
    ctx.restore();
    x += width + 2;
    rowHeight = Math.max(rowHeight, height + 2);
    return region;
  };
}

export function makePieceSprite(piece, image, boardWidth, boardHeight, cellWidth, cellHeight, allocate) {
  const bounds = piece.bounds;
  const minX = bounds.minX ?? bounds.x;
  const minY = bounds.minY ?? bounds.y;
  const maxX = bounds.maxX ?? minX + bounds.width;
  const maxY = bounds.maxY ?? minY + bounds.height;
  const margin = 6;
  const x = minX - margin;
  const y = minY - margin;
  const width = maxX - minX + margin * 2;
  const height = maxY - minY + margin * 2;
  const cache = (resolution, draw) => {
    const pixelWidth = Math.ceil(width * resolution);
    const pixelHeight = Math.ceil(height * resolution);
    return allocate(pixelWidth, pixelHeight, ctx => {
      ctx.scale(pixelWidth / width, pixelHeight / height);
      ctx.translate(-x, -y);
      draw(ctx);
    });
  };

  const left = Math.max(0, piece.x + minX - 1);
  const top = Math.max(0, piece.y + minY - 1);
  const cropWidth = Math.min(boardWidth, piece.x + maxX + 1) - left;
  const cropHeight = Math.min(boardHeight, piece.y + maxY + 1) - top;
  const scaleX = image.width / boardWidth, scaleY = image.height / boardHeight;
  const artwork = {
    image,
    source: [left * scaleX, top * scaleY, cropWidth * scaleX, cropHeight * scaleY],
    destination: [left - piece.x, top - piece.y, cropWidth, cropHeight]
  };
  const face = cache(clamp(130 / Math.max(width, height), 1.25, 2), ctx => {
    paintPieceFace(ctx, piece.path, artwork);
  });
  const side = cache(1, ctx => {
    ctx.fillStyle = '#5d3e2d';
    ctx.fill(piece.path);
    ctx.strokeStyle = '#35241c';
    ctx.lineWidth = .6;
    ctx.stroke(piece.path);
  });
  const shadow = cache(1, ctx => {
    ctx.shadowColor = 'rgba(9,4,2,.7)';
    ctx.shadowBlur = 3;
    ctx.fillStyle = 'rgba(12,6,4,.59)';
    ctx.fill(piece.path);
  });

  return {face, side, shadow, artwork, x, y, width, height, centerX: cellWidth / 2, centerY: cellHeight / 2};
}

export function createTable(canvas) {
  const ctx = canvas.getContext('2d', {alpha: false});
  const texture = woodTexture();
  const camera = {x: 0, y: 0, zoom: 1, tilt: .30};
  let width = 1;
  let height = 1;
  let ratio = 1;
  let background;
  let referenceImage;
  let referenceTexture;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextWidth = Math.max(1, rect.width);
    const nextHeight = Math.max(1, rect.height);
    const nextRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (background && nextWidth === width && nextHeight === height && nextRatio === ratio) return;
    width = nextWidth;
    height = nextHeight;
    ratio = nextRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);

    background = surface(canvas.width, canvas.height);
    const paint = background.getContext('2d');
    paint.scale(ratio, ratio);
    paint.fillStyle = paint.createPattern(texture, 'repeat');
    paint.fillRect(0, 0, width, height);
    const light = paint.createRadialGradient(width * .35, height * .31, height * .04,
      width * .45, height * .43, Math.max(width, height) * .78);
    light.addColorStop(0, 'rgba(208,153,111,.18)');
    light.addColorStop(.44, 'rgba(171,105,76,.025)');
    light.addColorStop(1, 'rgba(8,4,3,.72)');
    paint.fillStyle = light;
    paint.fillRect(0, 0, width, height);
  }

  function verticalScale() {
    return 1 - clamp(camera.tilt, 0, 1) * .34;
  }

  function perspective() {
    return clamp(camera.tilt, 0, 1) * .36 / height;
  }

  function worldToScreen(x, y) {
    const uy = (y - camera.y) * camera.zoom;
    const depth = Math.max(.35, 1 - uy * perspective());
    return {
      x: width / 2 + (x - camera.x) * camera.zoom / depth,
      y: height / 2 + uy * verticalScale() / depth,
    };
  }

  function screenToWorld(x, y) {
    const sy = y - height / 2;
    const uy = sy / Math.max(.15, verticalScale() + sy * perspective());
    const depth = Math.max(.35, 1 - uy * perspective());
    return {
      x: camera.x + (x - width / 2) * depth / camera.zoom,
      y: camera.y + uy / camera.zoom,
    };
  }

  function fit(rect, padding = 40) {
    resize();
    camera.x = rect.x + rect.width / 2;
    camera.y = rect.y + rect.height / 2;
    const margin = Math.min(padding, width * .23, height * .23);
    camera.zoom = Math.max(.025, Math.min((width - margin * 2) / rect.width,
      (height - margin * 2) / rect.height) * (1 - clamp(camera.tilt, 0, 1) * .15));
  }

  function zoomAt(x, y, factor) {
    const before = screenToWorld(x, y);
    camera.zoom = clamp(camera.zoom * factor, .025, 18);
    const after = screenToWorld(x, y);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
  }

  function panBy(dx, dy) {
    const before = screenToWorld(width / 2 - dx, height / 2 - dy);
    camera.x = before.x;
    camera.y = before.y;
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {x: event.clientX - rect.left, y: event.clientY - rect.top};
  }

  function quadrilateral(rect) {
    const {x, y, width: w, height: h} = rect;
    return [worldToScreen(x, y), worldToScreen(x + w, y), worldToScreen(x + w, y + h), worldToScreen(x, y + h)];
  }

  function polygon(corners) {
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (const p of corners.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }

  function drawReference(board, image) {
    if (image !== referenceImage) {
      const iw = image.naturalWidth || image.width;
      const ih = image.naturalHeight || image.height;
      const scale = Math.min(1, 850 / Math.max(iw, ih));
      referenceTexture = surface(iw * scale, ih * scale);
      const paint = referenceTexture.getContext('2d');
      paint.imageSmoothingQuality = 'high';
      paint.drawImage(image, 0, 0, referenceTexture.width, referenceTexture.height);
      referenceImage = image;
    }
    const n = camera.tilt ? 32 : 1;
    const {width: iw, height: ih} = referenceTexture;
    ctx.globalAlpha = .22;
    for (let i = 0; i < n; i++) {
      const top = board.y + board.height * i / n;
      const bottom = board.y + board.height * (i + 1) / n;
      const leftTop = worldToScreen(board.x, top);
      const rightTop = worldToScreen(board.x + board.width, top);
      const leftBottom = worldToScreen(board.x, bottom);
      ctx.save();
      ctx.transform((rightTop.x - leftTop.x) / iw, 0, (leftBottom.x - leftTop.x) / (ih / n),
        (leftBottom.y - leftTop.y) / (ih / n), leftTop.x, leftTop.y);
      ctx.drawImage(referenceTexture, 0, i * ih / n, iw, ih / n, 0, 0, iw, ih / n);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawBoard(board, image, showImage) {
    const corners = quadrilateral(board);
    polygon(corners);
    ctx.save();
    ctx.shadowColor = 'rgba(9,4,2,.68)';
    ctx.shadowBlur = 18 * ratio;
    ctx.shadowOffsetY = 6 * ratio;
    const fill = ctx.createLinearGradient(0, corners[0].y, 0, Math.max(corners[0].y + 1, corners[2].y));
    fill.addColorStop(0, '#303230');
    fill.addColorStop(1, '#212320');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    if (image && showImage) drawReference(board, image);
    polygon(corners);
    ctx.strokeStyle = '#a18159';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(221,174,100,.7)';
    ctx.lineWidth = 2;
    for (let i = 0; i < corners.length; i++) {
      const at = corners[i];
      const previous = corners[(i + 3) % 4];
      const next = corners[(i + 1) % 4];
      const offset = (toward) => {
        const length = Math.hypot(toward.x - at.x, toward.y - at.y);
        const scale = Math.min(.25, 12 / Math.max(1, length));
        return {x: at.x + (toward.x - at.x) * scale, y: at.y + (toward.y - at.y) * scale};
      };
      const start = offset(previous);
      const end = offset(next);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(at.x, at.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
  }

  function projectPiece(piece) {
    const x = piece.x + piece.sprite.centerX;
    const y = piece.y + piece.sprite.centerY;
    const center = worldToScreen(x, y);
    const alongX = worldToScreen(x + 1, y);
    const alongY = worldToScreen(x, y + 1);
    return {center, scaleX: alongX.x - center.x, skew: alongY.x - center.x, scaleY: alongY.y - center.y};
  }

  function drawPiece(piece, lifted) {
    const {sprite} = piece;
    if (!sprite) return;
    const {center, scaleX, skew, scaleY} = projectPiece(piece);
    const extent = Math.max(scaleX, scaleY) * Math.max(sprite.width, sprite.height);
    if (center.x < -extent || center.x > width + extent || center.y < -extent || center.y > height + extent) return;

    const depth = lifted ? 7 : piece.locked ? .5 : 2.1;
    const transformPiece = (offsetX, offsetY) => {
      ctx.setTransform(scaleX * ratio, 0, skew * ratio,
        scaleY * ratio, (center.x + offsetX) * ratio, (center.y + offsetY) * ratio);
      ctx.rotate(piece.angle || 0);
    };
    const drawAt = (asset, offsetX, offsetY) => {
      transformPiece(offsetX, offsetY);
      ctx.drawImage(asset.canvas, asset.x, asset.y, asset.width, asset.height, sprite.x - sprite.centerX, sprite.y - sprite.centerY, sprite.width, sprite.height);
    };
    if (!piece.locked || lifted) {
      drawAt(sprite.shadow, lifted ? 3 : 1.5, lifted ? 4 : 2);
      drawAt(sprite.side, 0, lifted ? -depth + 2.3 : .75);
    }
    const faceOffset = lifted ? -depth : -depth * .4;
    if (ratio * Math.max(scaleX, scaleY) * sprite.width > sprite.face.width) {
      transformPiece(0, faceOffset);
      ctx.translate(-sprite.centerX, -sprite.centerY);
      paintPieceFace(ctx, piece.path, sprite.artwork);
    } else {
      drawAt(sprite.face, 0, faceOffset);
    }
  }

  function drawLoupe({point, piece}) {
    if (Math.min(width, height) < 40) return;
    const {sprite, bounds} = piece;
    const {center, scaleX, scaleY, skew} = projectPiece(piece);
    const angle = piece.angle || 0;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let pieceRadius = 0;
    for (const x of [bounds.minX - sprite.centerX, bounds.maxX - sprite.centerX]) {
      for (const y of [bounds.minY - sprite.centerY, bounds.maxY - sprite.centerY]) {
        const rotatedX = x * cos - y * sin;
        const rotatedY = x * sin + y * cos;
        pieceRadius = Math.max(pieceRadius, Math.hypot(scaleX * rotatedX + skew * rotatedY, scaleY * rotatedY));
      }
    }
    const baseRadius = Math.min(92, width / 5, height / 5);
    const maxRadius = Math.max(baseRadius, Math.min(width, height) / 2 - 5);
    const radius = Math.min(maxRadius, Math.max(baseRadius, pieceRadius * 1.35 + 8));
    const magnification = Math.max(1.25, (radius - 8) / pieceRadius);
    const crop = pieceRadius * magnification > radius - 8;
    const offset = radius + 22;
    const right = point.x + offset + radius < width || point.x < width / 2;
    const x = clamp(point.x + (right ? offset : -offset), radius + 5, width - radius - 5);
    const y = clamp(point.y - 24, radius + 5, height - radius - 5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#15221c';
    ctx.shadowColor = '#000a';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#e8bd78';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();
    ctx.translate(x, y);
    ctx.scale(magnification, magnification);
    // When the piece cannot fit at this scale, inspect the area under the pointer.
    if (crop) ctx.translate(center.x - point.x, center.y - point.y);
    ctx.transform(scaleX, 0, skew, scaleY, 0, 0);
    ctx.rotate(angle);
    ctx.translate(-sprite.centerX, -sprite.centerY);
    ctx.save();
    ctx.translate(.55, 1.05);
    ctx.fillStyle = '#5d3e2d';
    ctx.fill(piece.path);
    ctx.restore();
    paintPieceFace(ctx, piece.path, sprite.artwork);
    ctx.restore();
  }

  function draw({board, pieces = [], active = [], hints = [], showImage = false, image, loupe} = {}) {
    resize();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.drawImage(background, 0, 0, width, height);
    if (board) drawBoard(board, image, showImage);
    const lifted = new Set(Array.isArray(active) ? active : active ? [active] : []);
    for (const piece of pieces) {
      if (!lifted.has(piece)) drawPiece(piece, false);
    }
    for (const piece of lifted) drawPiece(piece, true);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const hint of hints) {
      polygon(quadrilateral(hint));
      ctx.fillStyle = 'rgba(255,205,113,.14)';
      ctx.fill();
      ctx.strokeStyle = '#ffd384';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (loupe) drawLoupe(loupe);
  }

  resize();
  return {camera, resize, fit, worldToScreen, screenToWorld, point, zoomAt, panBy, draw};
}
