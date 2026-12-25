// Presentation layer for THE GETAWAY. Everything here draws scenery, characters
// and effects; it never touches game state or rules.

export const PAL = {
  skyTop: 0x03060b,
  skyMid: 0x061019,
  skyLow: 0x0a1a26,
  far: 0x0a1622,
  mid: 0x07111a,
  near: 0x040a11,
  winWarm: 0xf2b64c,
  winCool: 0x6fd6e6,
  asphalt: 0x080e15,
  asphaltAlt: 0x0d1620,
  sidewalk: 0x3c4e60,
  building: 0x2a4356,
  buildingAlt: 0x335065,
  buildingEdge: 0x77a7c0,
  shadow: 0x04070c,
  cyan: 0x48d7e8,
  amber: 0xf2b64c,
  red: 0xff6b72,
  green: 0x72d8a0
};

const noise = (x, y, seed = 0) => {
  let h = (x * 374761393 + y * 668265263 + seed * 1013904223) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
};

function skyline(g, w, horizon, layer, seed) {
  const tones = [
    { body: 0x0c1723, rim: 0x3d6c82, minH: 60, maxH: 150, win: 0.40, cols: 9, rows: 11 },
    { body: 0x132635, rim: 0x548fa8, minH: 100, maxH: 240, win: 0.52, cols: 10, rows: 12 },
    { body: 0x1c3449, rim: 0x79b3c9, minH: 160, maxH: 350, win: 0.62, cols: 11, rows: 13 }
  ][layer];
  let x = -40;
  let i = 0;
  while (x < w + 40) {
    const width = 32 + Math.floor(noise(i, layer, seed) * 54);
    const height = tones.minH + Math.floor(noise(i + 7, layer + 3, seed) * (tones.maxH - tones.minH));
    const top = horizon - height;
    g.fillStyle(tones.body, 1);
    g.fillRect(x, top, width, height + 90);
    // Rim light along the roof, catching the city glow.
    g.fillStyle(tones.rim, layer === 2 ? 0.95 : 0.6);
    g.fillRect(x, top, width, layer === 2 ? 2.2 : 1.5);
    // Roof kit.
    if (noise(i, 11, seed) > 0.55) {
      const ax = x + width * (0.25 + noise(i, 13, seed) * 0.5);
      g.fillStyle(tones.body, 1);
      g.fillRect(ax, top - 14, 2.4, 14);
      g.fillStyle(0xff9a6a, 0.55);
      g.fillCircle(ax + 1.2, top - 15, 1.3);
    }
    // Windows: dense, warm-biased.
    const cols = Math.max(2, Math.floor((width - 6) / tones.cols));
    const rows = Math.max(2, Math.floor((height - 8) / tones.rows));
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const n = noise(i * 17 + c, r * 5 + layer, seed + 5);
        if (n < tones.win) continue;
        const warm = noise(c + 7, r + 2, seed + 1) > 0.28;
        g.fillStyle(warm ? PAL.winWarm : PAL.winCool, warm ? 0.5 + n * 0.5 : 0.18 + n * 0.28);
        g.fillRect(x + 4 + c * tones.cols, top + 6 + r * tones.rows, 3.6, 5);
      }
    }
    x += width + 2 + Math.floor(noise(i, 17, seed) * 5);
    i += 1;
  }
}

/**
 * Full-bleed night city plate for the menu, lobby and result screens.
 */
export function nightScene(scene, w, h, { horizon = Math.round(h * 0.62), seed = 7 } = {}) {
  const g = scene.add.graphics();
  // Sky.
  g.fillGradientStyle(0x02040a, 0x02040a, 0x061320, 0x061320, 1);
  g.fillRect(0, 0, w, horizon + 2);
  // Warm city glow on the horizon (gold, like the mockups).
  for (let i = 0; i < 6; i += 1) {
    g.fillStyle(0xd08a3a, 0.012 + i * 0.004);
    g.fillRect(0, horizon - 30 - i * 22, w, 34 + i * 22);
  }
  g.fillStyle(0xffd08a, 0.05);
  g.fillRect(0, horizon - 26, w, 24);

  // Moon.
  const mx = w * 0.79;
  const my = horizon * 0.24;
  for (let i = 6; i >= 1; i -= 1) {
    g.fillStyle(0x8fd0e0, 0.016);
    g.fillCircle(mx, my, 10 + i * 11);
  }
  g.fillStyle(0xe6f4f8, 0.7);
  g.fillCircle(mx, my, 12);
  g.fillStyle(0x08131d, 0.55);
  g.fillCircle(mx + 4.5, my - 3, 10.5);

  // Stars.
  for (let i = 0; i < 40; i += 1) {
    const sx = (i * 137.5) % w;
    const sy = (i * 53.7) % (horizon * 0.55);
    g.fillStyle(0xdfefff, 0.04 + noise(i, 2, seed) * 0.16);
    g.fillCircle(sx, sy, 0.7 + noise(i, 5, seed) * 0.6);
  }

  skyline(g, w, horizon - 20, 0, seed);
  skyline(g, w, horizon + 8, 1, seed + 3);
  skyline(g, w, horizon + 44, 2, seed + 6);

  // Haze between the layers.
  g.fillStyle(0x2b5b70, 0.06);
  g.fillRect(0, horizon - 40, w, 46);
  g.fillStyle(0x2b5b70, 0.05);
  g.fillRect(0, horizon + 10, w, 40);

  // Street level.
  g.fillGradientStyle(0x0a141d, 0x0a141d, 0x010204, 0x010204, 1);
  g.fillRect(0, horizon + 48, w, h - horizon - 48);
  for (let i = 0; i < 18; i += 1) {
    const rx = ((i * 61) % w) + 6;
    const rh = 50 + noise(i, 3, seed) * 150;
    const warm = i % 3 === 0;
    g.fillStyle(warm ? 0xf2b64c : 0x6fd6e6, 0.05 + noise(i, 8, seed) * 0.09);
    g.fillRect(rx, horizon + 52, 2 + noise(i, 9, seed) * 3, rh);
  }
  // Lane paint.
  g.fillStyle(0xc9d6e0, 0.1);
  for (let x = 8; x < w; x += 44) g.fillRect(x, horizon + 110, 24, 2);

  // Street furniture: lamps, cones, wet reflections, a parked car.
  for (let i = 0; i < 4; i += 1) {
    const lx = w * (0.12 + i * 0.26);
    const ly = horizon + 96;
    g.fillStyle(0x02060a, 1);
    g.fillRect(lx, ly - 62, 2.6, 64);
    g.fillStyle(0xfff2d0, 0.95);
    g.fillCircle(lx + 1.3, ly - 64, 3);
    for (let k = 5; k >= 1; k -= 1) {
      g.fillStyle(0xffcf7a, 0.022);
      g.fillCircle(lx + 1.3, ly - 64, 12 * k);
    }
    g.fillStyle(0xffd98a, 0.07);
    g.fillTriangle(lx + 1.3, ly - 60, lx - 34, ly + 58, lx + 36, ly + 58);
    g.fillStyle(0xffe6b0, 0.1);
    g.fillEllipse(lx + 1.3, ly + 56, 82, 22);
    g.fillStyle(0xffd98a, 0.07);
    g.fillRect(lx - 16, ly + 56, 34, h - ly - 56);
  }
  // Parked car silhouette with its lights on.
  const carX = w * 0.62;
  const carY = horizon + 132;
  g.fillStyle(0x04080c, 1);
  g.fillRoundedRect(carX, carY, 74, 26, 7);
  g.fillRoundedRect(carX + 12, carY - 10, 44, 16, 6);
  g.fillStyle(0x9fd8e6, 0.25);
  g.fillRect(carX + 15, carY - 7, 38, 8);
  g.fillStyle(0xff6b72, 0.5);
  g.fillRect(carX - 2, carY + 8, 4, 5);
  g.fillStyle(0xffe6b0, 0.4);
  g.fillRect(carX + 72, carY + 8, 5, 5);
  // Wet road sheen.
  g.fillStyle(0x6fd6e6, 0.035);
  g.fillRect(0, horizon + 118, w, 2);

  // Foreground roof edge, framing the bottom of the screen.
  g.fillStyle(0x02050a, 0.96);
  g.fillRect(0, h - Math.max(18, h * 0.03), w, Math.max(18, h * 0.03));
  g.fillStyle(0x6a9cb0, 0.55);
  g.fillRect(0, h - Math.max(18, h * 0.03), w, 1.4);

  // Rain.
  for (let i = 0; i < 150; i += 1) {
    const rx = noise(i, 21, seed) * (w + 60) - 30;
    const ry = noise(i, 22, seed) * h;
    const len = 7 + noise(i, 23, seed) * 16;
    g.lineStyle(1, 0xbfe8f2, 0.035 + noise(i, 24, seed) * 0.05);
    g.lineBetween(rx, ry, rx - len * 0.32, ry + len);
  }

  vignette(g, w, h);
  grain(g, w, h, seed);
  return g;
}

export function vignette(g, w, h) {
  const steps = 6;
  for (let i = 0; i < steps; i += 1) {
    const a = 0.05 - i * 0.007;
    g.fillStyle(0x000000, Math.max(0, a));
    g.fillRect(0, 0, w, 6 + i * 7);
    g.fillRect(0, h - 6 - i * 7, w, 6 + i * 7);
    g.fillRect(0, 0, 5 + i * 6, h);
    g.fillRect(w - 5 - i * 6, 0, 5 + i * 6, h);
  }
}

function grain(g, w, h, seed) {
  for (let i = 0; i < 130; i += 1) {
    const x = noise(i, 1, seed) * w;
    const y = noise(i, 2, seed + 4) * h;
    g.fillStyle(0xffffff, 0.02 + noise(i, 3, seed) * 0.03);
    g.fillRect(x, y, 1, 1);
  }
}

/**
 * The city board: asphalt, sidewalks, lane paint, light pools, textured blocks.
 */
const plateCache = new Map();

function makePlateCanvas(w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { canvas, ctx };
}

function clipRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
  }
  ctx.closePath();
}

/** Every non-street cell, grouped into the block it belongs to. */
function blockGroups(grid, nx, ny) {
  const seen = Array.from({ length: ny }, () => new Array(nx).fill(false));
  const groups = [];
  for (let gy = 0; gy < ny; gy += 1) {
    for (let gx = 0; gx < nx; gx += 1) {
      if (grid[gy][gx] === 1 || seen[gy][gx]) continue;
      const stack = [[gx, gy]];
      seen[gy][gx] = true;
      const cells = [];
      while (stack.length) {
        const [cx, cy] = stack.pop();
        cells.push([cx, cy]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = cx + dx; const ay = cy + dy;
          if (ax < 0 || ay < 0 || ax >= nx || ay >= ny) continue;
          if (seen[ay][ax] || grid[ay][ax] === 1) continue;
          seen[ay][ax] = true;
          stack.push([ax, ay]);
        }
      }
      groups.push(cells);
    }
  }
  return groups;
}

function lighten(hex, amount) {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((num >> 16) & 255) * (1 + amount)));
  const g = Math.min(255, Math.round(((num >> 8) & 255) * (1 + amount)));
  const b = Math.min(255, Math.round((num & 255) * (1 + amount)));
  return `rgb(${r},${g},${b})`;
}

function roofTone(n) {
  // Slate, tar and a rare warm brick, all cold enough to sit under the moon.
  const tones = ['#1b303c', '#142530', '#22394a', '#101e27', '#1d3441', '#28455a', '#182a34', '#20333f'];
  return tones[Math.floor(n * tones.length) % tones.length];
}

function massPath(ctx, x, y, w, h, seed) {
  const j = (n) => (noise(n, 7, seed) - 0.5) * 1.7;
  ctx.beginPath();
  ctx.moveTo(x + j(1), y + j(2));
  ctx.lineTo(x + w * 0.5 + j(3), y + j(4));
  ctx.lineTo(x + w + j(5), y + j(6));
  ctx.lineTo(x + w + j(7), y + h * 0.5 + j(8));
  ctx.lineTo(x + w + j(9), y + h + j(10));
  ctx.lineTo(x + w * 0.5 + j(11), y + h + j(12));
  ctx.lineTo(x + j(13), y + h + j(14));
  ctx.lineTo(x + j(15), y + h * 0.5 + j(16));
  ctx.closePath();
}

function roofKit(ctx, x, y, w, h, n, seed) {
  if (w < 9 || h < 9) return;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  if (n > 0.74 && w > 12) {
    // Water tank on a steel frame: the city's signature rooftop shape.
    const r = Math.min(w, h) * 0.15;
    const tx = cx + (noise(3, 9, seed) - 0.5) * w * 0.3;
    const ty = cy + (noise(9, 3, seed) - 0.5) * h * 0.3;
    ctx.strokeStyle = 'rgba(6,12,18,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(tx + 0.7, ty + 0.8, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(52,76,92,1)';
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(196,232,244,0.34)';
    ctx.fillRect(tx - r * 0.55, ty - r * 0.72, r * 1.1, 0.8);
    ctx.fillStyle = 'rgba(255,180,120,0.35)';
    ctx.fillRect(tx - r * 0.2, ty + r * 0.1, r * 0.4, r * 0.4);
  } else if (n > 0.46) {
    // HVAC cluster.
    const bw = w * 0.3;
    const bh = h * 0.22;
    ctx.fillStyle = 'rgba(34,52,64,1)';
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
    ctx.fillStyle = 'rgba(150,192,210,0.3)';
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, 0.8);
    ctx.fillStyle = 'rgba(2,7,11,0.7)';
    ctx.fillRect(cx - bw * 0.3, cy - bh * 0.1, bw * 0.6, 1);
  } else if (n > 0.24) {
    // Stairwell head with a dark door.
    ctx.fillStyle = 'rgba(40,60,74,1)';
    ctx.fillRect(cx - w * 0.14, cy - h * 0.14, w * 0.28, h * 0.28);
    ctx.fillStyle = 'rgba(4,9,13,0.85)';
    ctx.fillRect(cx - w * 0.09, cy - h * 0.08, w * 0.18, h * 0.16);
  }
  if (noise(Math.round(x), Math.round(h * 5), seed + 59) > 0.66) {
    ctx.strokeStyle = 'rgba(150,190,208,0.4)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.72, y + h * 0.3);
    ctx.lineTo(x + w * 0.72, y + h * 0.3 - 4.2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,110,110,0.9)';
    ctx.fillRect(x + w * 0.72 - 0.8, y + h * 0.3 - 5, 1.6, 1.6);
  }
  if (noise(Math.round(y), Math.round(x), seed + 71) > 0.55) {
    ctx.fillStyle = 'rgba(242,182,76,0.42)';
    ctx.fillRect(x + w * 0.2, y + h * 0.66, 2.4, 1.6);
  }
}

function wallBand(ctx, x, y, w, side, seed, warm) {
  const h = side === 'south' ? 2.6 : 1.8;
  if (w < 6) return;
  ctx.fillStyle = '#0a1620';
  if (side === 'south') ctx.fillRect(x + 0.6, y - h, w - 1.2, h);
  else ctx.fillRect(x - h, y + 0.6, h, w - 1.2);
  const count = Math.max(2, Math.floor(w / 5));
  for (let i = 0; i < count; i += 1) {
    const k = noise(i + Math.round(x), Math.round(y), seed + 31);
    if (k < 0.5) continue;
    ctx.fillStyle = k > 0.78 ? 'rgba(255,196,104,0.9)' : 'rgba(126,214,232,0.55)';
    if (side === 'south') ctx.fillRect(x + 1.4 + i * (w - 2) / count, y - h + 0.7, 1.5, 1.1);
    else ctx.fillRect(x - h + 0.7, y + 1.4 + i * (w - 2) / count, 1.1, 1.5);
  }
  if (warm && w > 14) {
    // A lit shop sign on the wall.
    const sx = side === 'south' ? x + w * 0.2 : x - h;
    const sy = side === 'south' ? y - h : y + w * 0.3;
    const glow = ctx.createRadialGradient(sx + 3, sy, 0, sx + 3, sy, 9);
    glow.addColorStop(0, 'rgba(255,186,96,0.22)');
    glow.addColorStop(1, 'rgba(255,186,96,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 6, sy - 6, 18, 14);
    ctx.fillStyle = 'rgba(255,214,150,0.95)';
    if (side === 'south') ctx.fillRect(sx, sy + 0.4, 4.5, 1.6);
    else ctx.fillRect(sx + 0.4, sy, 1.6, 4.5);
  }
}

function paintMass(ctx, x, y, w, h, n, seed, faces) {
  if (w < 4 || h < 4) return;
  const tone = roofTone(n);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 2.6 + n * 2;
  ctx.shadowOffsetX = 3.2;
  ctx.shadowOffsetY = 4;
  massPath(ctx, x, y, w, h, seed);
  const roof = ctx.createLinearGradient(x + w, y, x, y + h);
  roof.addColorStop(0, lighten(tone, 0.34));
  roof.addColorStop(0.42, tone);
  roof.addColorStop(1, '#0a151e');
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.restore();

  // Depth: the side away from the moon falls into shadow inside the parapet.
  ctx.save();
  massPath(ctx, x, y, w, h, seed);
  ctx.clip();
  const inner = ctx.createLinearGradient(x + w * 0.75, y, x + w * 0.1, y + h);
  inner.addColorStop(0, 'rgba(0,0,0,0)');
  inner.addColorStop(0.55, 'rgba(2,7,11,0.18)');
  inner.addColorStop(1, 'rgba(2,6,10,0.55)');
  ctx.fillStyle = inner;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // Material: gravel patches, tar seams, roof ridge.
  massPath(ctx, x, y, w, h, seed);
  ctx.save();
  ctx.clip();
  for (let k = 0; k < 5; k += 1) {
    const gn = noise(Math.round(x) + k * 3, Math.round(y) + k, seed + 17);
    const gx2 = x + gn * w;
    const gy2 = y + noise(Math.round(y) + k, Math.round(x), seed + 23) * h;
    ctx.fillStyle = gn > 0.5 ? 'rgba(146,184,202,0.06)' : 'rgba(2,7,11,0.3)';
    ctx.fillRect(gx2, gy2, Math.max(2, w * 0.16), Math.max(1.6, h * 0.1));
  }
  ctx.strokeStyle = 'rgba(6,12,18,0.42)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x, y + h * (0.3 + n * 0.3));
  ctx.lineTo(x + w, y + h * (0.3 + n * 0.3));
  ctx.stroke();
  ctx.restore();

  // Parapet: a bright lip on the moon side only.
  massPath(ctx, x, y, w, h, seed);
  ctx.strokeStyle = 'rgba(6,12,18,0.75)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(206,240,250,0.22)';
  ctx.fillRect(x + 1.5, y + 0.7, Math.max(3, w * 0.42), 0.9);
  ctx.fillStyle = 'rgba(206,240,250,0.13)';
  ctx.fillRect(x + w * 0.66, y + 0.7, Math.max(3, w * 0.26), 0.8);
  ctx.fillStyle = 'rgba(160,206,224,0.14)';
  ctx.fillRect(x + w - 1.4, y + 1, 0.9, h - 2);

  // Roof sections: seams between the structures sharing the plate, an access
  // hatch, and an inset parapet line.
  ctx.save();
  massPath(ctx, x, y, w, h, seed);
  ctx.clip();
  ctx.strokeStyle = 'rgba(4,10,15,0.5)';
  ctx.lineWidth = 0.8;
  const seams = w > 16 ? 2 : 1;
  for (let i = 1; i <= seams; i += 1) {
    const sx = x + (w * i) / (seams + 1) + (noise(i, 3, seed) - 0.5) * 4;
    ctx.beginPath();
    ctx.moveTo(sx, y + 1);
    ctx.lineTo(sx, y + h - 1);
    ctx.stroke();
  }
  if (h > 14 && noise(Math.round(x), 5, seed) > 0.5) {
    ctx.beginPath();
    ctx.moveTo(x + 1, y + h * 0.55);
    ctx.lineTo(x + w - 1, y + h * 0.55);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(190,226,240,0.10)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(x + 2.2, y + 2.2, w - 4.4, h - 4.4);
  ctx.restore();

  roofKit(ctx, x, y, w, h, n, seed);
  if (faces.south) wallBand(ctx, x + 0.5, y + h - 0.4, w - 1, 'south', seed, n > 0.6);
  if (faces.east) wallBand(ctx, x + w - 0.4, y + 0.5, h - 1, 'east', seed, false);
}

/** The city plate: streets, blocks, roofs, light and rain. Painted once, cached. */
function paintPlate(m, view) {
  const { tile, boardW: W, boardH: H } = m;
  const grid = view.city.grid;
  const nx = view.city.width;
  const ny = view.city.height;
  const seed = view.city.seed || 3;
  const { canvas, ctx } = makePlateCanvas(W, H);

  ctx.save();
  clipRound(ctx, 0, 0, W, H, 9);
  ctx.clip();

  // Asphalt ground with the moon washing in from the top right.
  const base = ctx.createLinearGradient(0, 0, W * 0.3, H);
  base.addColorStop(0, '#0a141d');
  base.addColorStop(0.5, '#070e16');
  base.addColorStop(1, '#04090e');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  const moon = ctx.createRadialGradient(W * 0.9, -H * 0.15, 0, W * 0.9, -H * 0.15, H * 1.25);
  moon.addColorStop(0, 'rgba(126,196,220,0.18)');
  moon.addColorStop(0.45, 'rgba(70,132,164,0.06)');
  moon.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = moon;
  ctx.fillRect(0, 0, W, H);

  // Streets.
  for (let gy = 0; gy < ny; gy += 1) {
    for (let gx = 0; gx < nx; gx += 1) {
      if (grid[gy][gx] !== 1) continue;
      const px = gx * tile;
      const py = gy * tile;
      const mainRow = gy % 4 === 0;
      const mainCol = gx % 4 === 0;
      ctx.fillStyle = mainRow || mainCol ? '#111f2b' : '#0c1720';
      ctx.fillRect(px, py, tile, tile);

      // Grain.
      for (let s = 0; s < 3; s += 1) {
        const n1 = noise(gx * 5 + s, gy * 7 + s, seed);
        const n2 = noise(gx * 3 + s, gy * 11 + s, seed + 5);
        ctx.fillStyle = n1 > 0.55 ? 'rgba(62,94,112,0.11)' : 'rgba(0,0,0,0.22)';
        ctx.fillRect(px + n1 * (tile - 1.4), py + n2 * (tile - 1.4), 1.2, 1.2);
      }

      // Kerb where the street meets a block.
      const up = gy > 0 && grid[gy - 1][gx] !== 1;
      const down = gy < ny - 1 && grid[gy + 1][gx] !== 1;
      const left = gx > 0 && grid[gy][gx - 1] !== 1;
      const right = gx < nx - 1 && grid[gy][gx + 1] !== 1;
      const kerb = Math.max(1.4, tile * 0.09);
      ctx.fillStyle = 'rgba(120,158,178,0.42)';
      if (up) ctx.fillRect(px, py, tile, kerb);
      if (down) ctx.fillRect(px, py + tile - kerb, tile, kerb);
      if (left) ctx.fillRect(px, py, kerb, tile);
      if (right) ctx.fillRect(px + tile - kerb, py, kerb, tile);

      // Lane paint on the avenues.
      if (mainRow && !mainCol) {
        ctx.fillStyle = 'rgba(216,232,240,0.2)';
        ctx.fillRect(px + tile * 0.1, py + tile * 0.47, tile * 0.34, Math.max(1, tile * 0.05));
      }
      if (mainCol && !mainRow) {
        ctx.fillStyle = 'rgba(216,232,240,0.2)';
        ctx.fillRect(px + tile * 0.47, py + tile * 0.1, Math.max(1, tile * 0.05), tile * 0.34);
      }

      // Intersection: crossing bars and a lamp pooling warm light.
      if (mainRow && mainCol) {
        ctx.fillStyle = 'rgba(206,224,232,0.15)';
        for (let k = 0; k < 3; k += 1) {
          ctx.fillRect(px + tile * 0.16 + k * tile * 0.26, py + tile * 0.04, tile * 0.12, tile * 0.16);
          ctx.fillRect(px + tile * 0.16 + k * tile * 0.26, py + tile * 0.8, tile * 0.12, tile * 0.16);
        }
        if (noise(gx, gy, seed + 41) > 0.45) {
          const lamp = ctx.createRadialGradient(px + tile / 2, py + tile / 2, 0, px + tile / 2, py + tile / 2, tile * 1.15);
          lamp.addColorStop(0, 'rgba(255,196,112,0.13)');
          lamp.addColorStop(0.55, 'rgba(255,186,96,0.04)');
          lamp.addColorStop(1, 'rgba(255,186,96,0)');
          ctx.fillStyle = lamp;
          ctx.fillRect(px - tile * 1.2, py - tile * 1.2, tile * 3.4, tile * 3.4);
          ctx.fillStyle = 'rgba(255,226,176,0.8)';
          ctx.fillRect(px + tile / 2 - 1, py + tile / 2 - 1, 2, 2);
        }
      }

      // Puddles catch the cold sky.
      if (noise(gx * 2, gy * 3, seed + 21) > 0.84) {
        const cx = px + tile * (0.3 + noise(gx, gy, seed + 3) * 0.4);
        const cy = py + tile * (0.35 + noise(gx, gy, seed + 7) * 0.4);
        ctx.fillStyle = 'rgba(96,164,190,0.16)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, tile * 0.34, tile * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(190,232,244,0.22)';
        ctx.fillRect(cx - tile * 0.2, cy - 0.5, tile * 0.3, 0.9);
      }
    }
  }

  // Blocks: one pavement plate per block, then roof masses with height and kit.
  const groups = blockGroups(grid, nx, ny);
  groups.forEach((cells, ci) => {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const [cx, cy] of cells) {
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
    }
    const px = x0 * tile;
    const py = y0 * tile;
    const pw = (x1 - x0 + 1) * tile;
    const ph = (y1 - y0 + 1) * tile;
    // Sidewalk ring, then the block plate on top of it.
    ctx.fillStyle = '#1a2b38';
    ctx.fillRect(px - 0.2, py - 0.2, pw + 0.4, ph + 0.4);
    ctx.fillStyle = 'rgba(120,160,180,0.16)';
    ctx.fillRect(px - 0.2, py - 0.2, pw + 0.4, 1);
    ctx.fillStyle = '#0f1c26';
    ctx.fillRect(px + 2.4, py + 2.4, pw - 4.8, ph - 4.8);
    ctx.strokeStyle = 'rgba(88,124,146,0.13)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(px + 0.8, py + 0.8, pw - 1.6, ph - 1.6);
    ctx.fillStyle = 'rgba(6,12,18,0.5)';
    for (let jx = px + tile * 0.5; jx < px + pw - 1; jx += tile * 0.5) ctx.fillRect(jx, py + 1, 0.7, ph - 2);
    for (let jy = py + tile * 0.5; jy < py + ph - 1; jy += tile * 0.5) ctx.fillRect(px + 1, jy, pw - 2, 0.7);

    const faces = {
      south: grid[Math.min(ny - 1, y1 + 1)]?.[x0] === 1,
      east: grid[y0]?.[Math.min(nx - 1, x1 + 1)] === 1
    };
    const n = noise(ci * 7, ci * 3, seed + 5);
    const split = noise(ci * 11, ci, seed + 9);
    const pad = 4.2;
    const bx = px + pad;
    const by = py + pad;
    const bw = pw - pad * 2;
    const bh = ph - pad * 2;
    if (split > 0.62 && bw > 20) {
      // Two roofs with an alley between them.
      const gap = 2.4 + split * 2;
      if (split > 0.8) {
        paintMass(ctx, bx, by, bw, (bh - gap) * 0.55, n, seed + ci, { south: false, east: faces.east });
        paintMass(ctx, bx, by + (bh - gap) * 0.55 + gap, bw, bh - (bh - gap) * 0.55 - gap, n + 0.31, seed + ci + 3, faces);
      } else {
        paintMass(ctx, bx, by, (bw - gap) * 0.52, bh, n, seed + ci, { south: faces.south, east: false });
        paintMass(ctx, bx + (bw - gap) * 0.52 + gap, by, bw - (bw - gap) * 0.52 - gap, bh, n + 0.27, seed + ci + 5, faces);
      }
    } else {
      paintMass(ctx, bx, by, bw, bh, n, seed + ci, faces);
    }
  });

  // Street lamps on the avenues, each with its own wet reflection.
  for (let gy = 0; gy < ny; gy += 1) {
    for (let gx = 0; gx < nx; gx += 1) {
      if (grid[gy][gx] !== 1) continue;
      const onAvenue = gy % 4 === 0 || gx % 4 === 0;
      if (!onAvenue) continue;
      if ((gx + gy) % 3 !== 0) continue;
      if (noise(gx * 3, gy * 5, seed + 61) < 0.35) continue;
      const px = gx * tile + tile * 0.5;
      const py = gy * tile + tile * 0.5;
      const glow = ctx.createRadialGradient(px, py, 0, px, py, tile * 1.5);
      glow.addColorStop(0, 'rgba(255,198,116,0.26)');
      glow.addColorStop(0.45, 'rgba(255,186,96,0.08)');
      glow.addColorStop(1, 'rgba(255,186,96,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(px - tile * 1.5, py - tile * 1.5, tile * 3, tile * 3);
      ctx.fillStyle = 'rgba(255,238,206,0.9)';
      ctx.fillRect(px - 1, py - 1, 2, 2);
      const refl = ctx.createLinearGradient(0, py, 0, py + tile * 0.9);
      refl.addColorStop(0, 'rgba(255,206,140,0.16)');
      refl.addColorStop(1, 'rgba(255,206,140,0)');
      ctx.fillStyle = refl;
      ctx.fillRect(px - tile * 0.1, py, tile * 0.2, tile * 0.9);
    }
  }

  // Parked cars along the kerbs: scale, and a little life on the street.
  for (let gy = 0; gy < ny; gy += 1) {
    for (let gx = 0; gx < nx; gx += 1) {
      if (grid[gy][gx] !== 1) continue;
      if (noise(gx * 7, gy * 11, seed + 33) < 0.78) continue;
      const below = gy < ny - 1 && grid[gy + 1][gx] !== 1;
      const above = gy > 0 && grid[gy - 1][gx] !== 1;
      const right = gx < nx - 1 && grid[gy][gx + 1] !== 1;
      const px = gx * tile;
      const py = gy * tile;
      const horizontal = below || above;
      const cw = horizontal ? tile * 0.42 : tile * 0.2;
      const ch = horizontal ? tile * 0.2 : tile * 0.42;
      const cx = px + (below ? tile * 0.34 : above ? tile * 0.66 : right ? tile * 0.3 : tile * 0.7);
      const cy = py + tile * 0.5;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(cx - cw / 2 + 0.8, cy - ch / 2 + 1, cw, ch);
      ctx.fillStyle = 'rgba(30,46,58,0.95)';
      ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);
      ctx.fillStyle = 'rgba(150,196,214,0.3)';
      ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, 0.7);
      ctx.fillStyle = 'rgba(255,196,104,0.75)';
      if (horizontal) ctx.fillRect(cx + cw / 2 - 1.4, cy - ch / 2 + 0.4, 1.2, ch - 0.8);
      else ctx.fillRect(cx - cw / 2 + 0.4, cy + ch / 2 - 1.4, cw - 0.8, 1.2);
    }
  }

  // Rain on the glass: fine diagonal streaks, brighter where the lamp hits.
  for (let i = 0; i < 130; i += 1) {
    const rx = noise(i, 3, seed + 91) * W;
    const ry = noise(i, 9, seed + 93) * H;
    const len = 3 + noise(i, 5, seed + 95) * 7;
    const bright = noise(i, 7, seed + 97);
    ctx.strokeStyle = bright > 0.82 ? 'rgba(206,238,248,0.26)' : 'rgba(178,214,230,0.12)';
    ctx.lineWidth = bright > 0.82 ? 1 : 0.7;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - len * 0.22, ry + len);
    ctx.stroke();
  }

  // Wet sheen across the plate.
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(120,186,210,0.05)');
  sheen.addColorStop(0.45, 'rgba(120,186,210,0)');
  sheen.addColorStop(1, 'rgba(60,120,150,0.05)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Vignette so the panel below stays the brightest thing on screen.
  const vig = ctx.createRadialGradient(W * 0.5, H * 0.42, Math.min(W, H) * 0.2, W * 0.5, H * 0.42, Math.max(W, H) * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.62, 'rgba(2,6,10,0.18)');
  vig.addColorStop(1, 'rgba(2,5,9,0.62)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
  return canvas;
}

function plateFor(m, view) {
  const grid = view.city.grid;
  const key = `${view.city.seed || 3}:${Math.round(m.boardW)}x${Math.round(m.boardH)}:${grid.length}x${grid[0].length}:${m.tile.toFixed(1)}`;
  const hit = plateCache.get(key);
  if (hit) return hit;
  const plate = paintPlate(m, view);
  if (plateCache.size > 6) plateCache.clear();
  plateCache.set(key, plate);
  return plate;
}

export function drawBoard(scene, m, view) {
  const { x, y, boardW, boardH } = m;
  const g = scene.add.graphics();

  // Machined bezel with a cold rim of light.
  g.fillStyle(0x02050a, 0.95);
  g.fillRoundedRect(x - 12, y - 12, boardW + 24, boardH + 24, 16);
  g.fillStyle(0x0b141d, 1);
  g.fillRoundedRect(x - 7, y - 7, boardW + 14, boardH + 14, 12);
  g.lineStyle(1, 0x33586d, 0.9);
  g.strokeRoundedRect(x - 7, y - 7, boardW + 14, boardH + 14, 12);
  g.lineStyle(1, PAL.cyan, 0.12);
  g.strokeRoundedRect(x - 9.5, y - 9.5, boardW + 19, boardH + 19, 14);

  const plate = plateFor(m, view);
  const image = scene.add.image(plate, x, y, boardW, boardH);
  image.setOrigin(0, 0);
  return g;
}

/**
 * Runner and hunter as characters: a figure that faces the way it walks, with
 * a cast shadow, a rim light and feet that step. Returns the outer container;
 * its `body` child is what to bob while walking.
 */
export function drawToken(scene, px, py, tile, role, { own = false, ghosted = false, facing = 'down' } = {}) {
  const c = scene.add.container(px, py);
  const body = scene.add.container(0, 0);
  const g = scene.add.graphics();
  const color = role === 'runner' ? PAL.cyan : 0xff8a63;
  const rim = role === 'runner' ? 0xbdf6ff : 0xffd2b8;
  const bodyH = tile * 0.9;
  const bodyW = role === 'runner' ? tile * 0.52 : tile * 0.62;
  const dir = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[facing] || [0, 1];
  const [dx, dy] = dir;
  const side = dx !== 0 ? 1 : 0; // 1 when the figure is seen from the side

  // A pool of the figure's own light so it reads against the asphalt.
  for (let i = 3; i >= 1; i -= 1) {
    g.fillStyle(color, ghosted ? 0.02 : 0.035);
    g.fillEllipse(0, tile * 0.3, tile * 0.42 * i, tile * 0.2 * i);
  }

  // Shadow falls away from the light, which sits up and to the right.
  g.fillStyle(0x000000, 0.5);
  g.fillEllipse(-tile * 0.06, tile * 0.42, tile * (side ? 0.8 : 0.72), tile * 0.26);

  // Where the figure is looking: a chevron on the ground, ahead of the feet.
  g.fillStyle(color, ghosted ? 0.16 : 0.4);
  const tip = tile * 0.5;
  const wide = tile * 0.15;
  const cxA = dx * tip; const cyA = dy * tip;
  const pxA = -dy * wide; const pyA = dx * wide;
  g.fillTriangle(cxA, cyA, cxA - dx * wide - pxA, cyA - dy * wide - pyA, cxA - dx * wide + pxA, cyA - dy * wide + pyA);

  // Aura.
  for (let i = 4; i >= 1; i -= 1) {
    g.fillStyle(color, ghosted ? 0.016 : 0.028);
    g.fillCircle(0, -tile * 0.06, tile * 0.15 * i);
  }

  const lean = tile * 0.05;
  const bx = dx * lean;
  const by = dy * lean * 0.6;
  const shoulderW = bodyW * 1.16;
  const waistW = bodyW * 0.78;
  const torsoTop = by - tile * 0.1;
  const torsoH = bodyH * 0.78;
  const headR = tile * (role === 'runner' ? 0.15 : 0.16);
  const headY = torsoTop - headR * 0.85;
  const headX = bx + dx * headR * 0.55;

  // Legs: two dark posts that show under the coat, one set forward.
  g.fillStyle(0x02060a, 0.95);
  const legTop = torsoTop + torsoH - 1;
  const legH = tile * 0.2;
  g.fillRect(bx + dx * tile * 0.1 - tile * 0.1, legTop, tile * 0.08, legH);
  g.fillRect(bx - dx * tile * 0.08 + tile * 0.02, legTop, tile * 0.08, legH);

  // Coat: a trapezoid, wide at the shoulders, tapering to the hem.
  const coat = (grow) => {
    g.fillTriangle(bx - shoulderW / 2 - grow, torsoTop - grow, bx + shoulderW / 2 + grow, torsoTop - grow, bx + waistW / 2 + grow, torsoTop + torsoH + grow);
    g.fillTriangle(bx - shoulderW / 2 - grow, torsoTop - grow, bx - waistW / 2 - grow, torsoTop + torsoH + grow, bx + waistW / 2 + grow, torsoTop + torsoH + grow);
  };
  g.fillStyle(0x02060a, 0.92);
  coat(1.2);
  g.fillStyle(role === 'runner' ? 0x11323d : 0x35241e, 1);
  coat(0);
  // Shoulder line catching the moon.
  g.fillStyle(role === 'runner' ? 0x1c4c58 : 0x4d2f25, 1);
  g.fillTriangle(bx - shoulderW / 2, torsoTop, bx + shoulderW / 2, torsoTop, bx, torsoTop + tile * 0.1);

  // Head and neck.
  g.fillStyle(0x02060a, 0.9);
  g.fillCircle(headX, headY + 0.6, headR + 0.9);
  g.fillStyle(role === 'runner' ? 0xd9c3a5 : 0xe4c6a4, 1);
  g.fillCircle(headX, headY, headR);
  g.fillStyle(0xf7e6cd, ghosted ? 0.3 : 0.85);
  g.fillCircle(headX + dx * headR * 0.4, headY + dy * headR * 0.35, headR * 0.62);

  if (role === 'hunter') {
    // Brimmed hat, brim pushed toward the facing.
    g.fillStyle(0x14161d, 1);
    g.fillRoundedRect(headX - headR * 1.75 + dx * headR * 0.6, headY - headR * 0.35, headR * 3.5, headR * 0.55, headR * 0.2);
    g.fillRoundedRect(headX - headR * 0.95 + dx * headR * 0.25, headY - headR * 1.5, headR * 1.9, headR * 1.05, headR * 0.3);
  } else {
    // Scarf, trailing behind the direction of travel.
    g.fillStyle(color, ghosted ? 0.35 : 0.9);
    g.fillTriangle(
      bx - dx * shoulderW * 0.4, torsoTop + tile * 0.02,
      bx + dx * shoulderW * 0.4, torsoTop + tile * 0.02,
      bx - dx * (shoulderW * 0.9 + tile * 0.16), torsoTop + tile * 0.16
    );
  }

  // Rim light along the leading edge only.
  g.lineStyle(Math.max(1, tile * 0.045), rim, ghosted ? 0.22 : 0.6);
  g.lineBetween(bx + dx * shoulderW * 0.48, torsoTop + tile * 0.02, bx + dx * waistW * 0.46, torsoTop + torsoH * 0.8);
  // Beacon above the head so the piece is findable at a glance.
  g.fillStyle(color, ghosted ? 0.2 : 0.95);
  g.fillCircle(bx + dx * headR * 0.3, headY - headR * 2.1, Math.max(1, tile * 0.045));

  body.add(g);
  c.add(body);
  c.body = body;

  if (own) {
    const ring = scene.add.graphics();
    ring.lineStyle(Math.max(1, tile * 0.04), color, 0.45);
    ring.strokeCircle(0, 0, tile * 0.36);
    c.add(ring);
    scene.tweens.add({
      targets: ring,
      alpha: { from: 0.5, to: 0.08 },
      scaleX: { from: 0.9, to: 1.22 },
      scaleY: { from: 0.9, to: 1.22 },
      duration: 1400,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }
  return c;
}

export function pulse(scene, x, y, color, radius = 90) {
  const ring = scene.add.graphics();
  ring.lineStyle(2, color, 0.85);
  ring.strokeCircle(x, y, 8);
  ring.setDepth(50);
  scene.tweens.add({
    targets: ring,
    scaleX: radius / 8,
    scaleY: radius / 8,
    alpha: { from: 0.85, to: 0 },
    duration: 620,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy()
  });
}

export function flash(scene, w, h, color, alpha = 0.28) {
  const rect = scene.add.rectangle(w / 2, h / 2, w, h, color, alpha);
  rect.setDepth(60);
  scene.tweens.add({
    targets: rect,
    alpha: 0,
    duration: 420,
    ease: 'Quad.easeOut',
    onComplete: () => rect.destroy()
  });
}

/**
 * Street-level strip that fills the band between the board readout and the
 * ability row, so the middle of the screen carries the scene instead of empty space.
 */
export function streetStrip(scene, w, yTop, yBottom, seed = 3) {
  const g = scene.add.graphics();
  const h = Math.max(0, yBottom - yTop);
  if (h < 8) return g;
  g.fillGradientStyle(0x0c1a24, 0x0c1a24, 0x050b11, 0x050b11, 1);
  g.fillRect(0, yTop, w, h);
  // City glow along the top of the strip.
  g.fillStyle(0x2f6f80, 0.09);
  g.fillRect(0, yTop, w, 3);
  g.fillStyle(0x9fd8e6, 0.05);
  g.fillRect(0, yTop + 3, w, h * 0.16);
  // Distant block silhouettes.
  for (let i = 0; i < 7; i += 1) {
    const bx = (i * w) / 6.2;
    const bw = w * (0.1 + noise(i, 1, seed) * 0.12);
    const bh = h * (0.25 + noise(i, 2, seed) * 0.45);
    g.fillStyle(0x0b1824, 0.9);
    g.fillRect(bx, yTop + 4, bw, bh);
    for (let k = 0; k < 3; k += 1) {
      if (noise(i * 3 + k, 5, seed) < 0.5) continue;
      g.fillStyle(PAL.winWarm, 0.22);
      g.fillRect(bx + 3 + k * 7, yTop + 10 + (k % 2) * 8, 2, 3);
    }
  }
  // Street lamps with pools of light.
  for (let i = 0; i < 3; i += 1) {
    const lx = w * (0.2 + i * 0.3);
    g.fillStyle(0x050a10, 1);
    g.fillRect(lx, yTop + h * 0.3, 2.4, h * 0.46);
    g.fillStyle(0xdff2f8, 0.85);
    g.fillCircle(lx + 1.2, yTop + h * 0.29, 2.6);
    for (let k = 5; k >= 1; k -= 1) {
      g.fillStyle(0x9fd8e6, 0.02);
      g.fillCircle(lx + 1.2, yTop + h * 0.29, h * 0.1 * k);
    }
  }
  // Headlights sweeping the far street.
  for (let i = 0; i < 3; i += 1) {
    const hy = yTop + h * (0.52 + i * 0.05);
    g.fillStyle(i % 2 === 0 ? PAL.amber : 0xe8f4f8, 0.12);
    g.fillRect(w * (0.1 + i * 0.28), hy, w * 0.16, 1.4);
  }
  // Wet road reflections at the bottom of the strip.
  g.fillStyle(0x0a141d, 1);
  g.fillRect(0, yTop + h * 0.72, w, h * 0.28);
  for (let i = 0; i < 10; i += 1) {
    const rx = noise(i, 9, seed) * w;
    g.fillStyle(i % 3 === 0 ? PAL.amber : PAL.cyan, 0.05);
    g.fillRect(rx, yTop + h * 0.74, 2, h * 0.24);
  }
  return g;
}


/**
 * Hero plate: a framed slab of city that the menu title sits on, the way the
 * reference home screen puts its art behind the wordmark.
 */
export function heroPlate(scene, x, y, w, h, seed = 11) {
  const g = scene.add.graphics();
  const radius = 16;
  g.fillStyle(0x000000, 0.45);
  g.fillRoundedRect(x, y + 6, w, h, radius);
  g.fillGradientStyle(0x0b1a26, 0x0b1a26, 0x04080d, 0x04080d, 1);
  g.fillRoundedRect(x, y, w, h, radius);

  const horizon = y + h * 0.74;
  // Warm city glow.
  for (let i = 0; i < 5; i += 1) {
    g.fillStyle(0xd08a3a, 0.02 + i * 0.006);
    g.fillRect(x + 2, horizon - 18 - i * 14, w - 4, 20 + i * 14);
  }
  // Moon.
  const mx = x + w * 0.78;
  const my = y + h * 0.24;
  for (let i = 4; i >= 1; i -= 1) {
    g.fillStyle(0x8fd0e0, 0.02);
    g.fillCircle(mx, my, 6 + i * 8);
  }
  g.fillStyle(0xe6f4f8, 0.6);
  g.fillCircle(mx, my, 9);
  g.fillStyle(0x08131d, 0.5);
  g.fillCircle(mx + 3.4, my - 2, 8);

  // Buildings inside the plate.
  let bx = x + 4;
  let i = 0;
  while (bx < x + w - 4) {
    const bw = 22 + Math.floor(noise(i, 3, seed) * 34);
    const bh = h * (0.22 + noise(i, 4, seed) * 0.5);
    const top = horizon - bh;
    const tone = i % 3 === 0 ? 0x0a141d : i % 3 === 1 ? 0x0d1a24 : 0x112230;
    g.fillStyle(tone, 1);
    g.fillRect(bx, top, bw, y + h - top - 4);
    g.fillStyle(0x8ac6d8, 0.5);
    g.fillRect(bx, top, bw, 1.4);
    for (let r = 0; r < Math.floor(bh / 12); r += 1) {
      for (let c = 0; c < Math.floor(bw / 9); c += 1) {
        const n = noise(i * 13 + c, r * 7, seed + 2);
        if (n < 0.38) continue;
        const warm = noise(c + 5, r + 3, seed) > 0.22;
        g.fillStyle(warm ? PAL.winWarm : PAL.winCool, warm ? 0.7 + n * 0.3 : 0.3 + n * 0.3);
        g.fillRect(bx + 3 + c * 9, top + 5 + r * 12, 3.6, 5);
      }
    }
    bx += bw + 2 + Math.floor(noise(i, 8, seed) * 4);
    i += 1;
  }
  // Street glow at the base.
  g.fillStyle(0x0a141d, 1);
  g.fillRect(x + 2, horizon + 2, w - 4, y + h - horizon - 6);
  for (let k = 0; k < 12; k += 1) {
    const rx = x + 8 + noise(k, 9, seed) * (w - 16);
    g.fillStyle(k % 3 === 0 ? PAL.amber : PAL.cyan, 0.06);
    g.fillRect(rx, horizon + 4, 2, (y + h - horizon) * 0.7);
  }
  // Rain inside the plate.
  for (let k = 0; k < 70; k += 1) {
    const rx = x + 4 + noise(k, 31, seed) * (w - 8);
    const ry = y + 4 + noise(k, 32, seed) * (h - 8);
    const len = 6 + noise(k, 33, seed) * 12;
    g.lineStyle(1, 0xbfe8f2, 0.05);
    g.lineBetween(rx, ry, rx - len * 0.3, ry + len);
  }
  // Foreground roof line inside the plate for depth.
  g.fillStyle(0x02050a, 0.95);
  g.fillRect(x + 2, y + h - h * 0.14, w - 4, h * 0.14);
  g.fillStyle(0x6a9cb0, 0.4);
  g.fillRect(x + 2, y + h - h * 0.14, w - 4, 1.2);
  // Scrim so the type reads without flattening the art.
  g.fillStyle(0x03070c, 0.3);
  g.fillRect(x + 2, y + h * 0.3, w - 4, h * 0.42);
  // Frame.
  g.lineStyle(1, 0x3f5261, 0.95);
  g.strokeRoundedRect(x, y, w, h, radius);
  g.fillStyle(0xffffff, 0.05);
  g.fillRoundedRect(x + 4, y + 1.5, w - 8, 1.6, 1);
  return g;
}
