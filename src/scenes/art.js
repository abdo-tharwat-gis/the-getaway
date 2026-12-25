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
  asphalt: 0x0b131c,
  asphaltAlt: 0x111c27,
  sidewalk: 0x3c4e60,
  building: 0x2f4a5e,
  buildingAlt: 0x3a5970,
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
export function drawBoard(scene, m, view) {
  const { tile, x, y, boardW, boardH } = m;
  const g = scene.add.graphics();
  const seed = view.city.seed || 3;
  const grid = view.city.grid;

  // Bezel with a cold rim of light.
  g.fillStyle(0x02050a, 0.9);
  g.fillRoundedRect(x - 11, y - 11, boardW + 22, boardH + 22, 15);
  g.fillStyle(0x0a131c, 1);
  g.fillRoundedRect(x - 7, y - 7, boardW + 14, boardH + 14, 12);
  g.lineStyle(1, 0x2b4a5e, 0.85);
  g.strokeRoundedRect(x - 7, y - 7, boardW + 14, boardH + 14, 12);
  g.lineStyle(1, PAL.cyan, 0.1);
  g.strokeRoundedRect(x - 9.5, y - 9.5, boardW + 19, boardH + 19, 14);

  for (let gy = 0; gy < view.city.height; gy += 1) {
    for (let gx = 0; gx < view.city.width; gx += 1) {
      const px = x + gx * tile;
      const py = y + gy * tile;
      const road = grid[gy][gx] === 1;
      if (road) {
        const main = gx % 4 === 0 || gy % 4 === 0;
        g.fillStyle(main ? PAL.asphaltAlt : PAL.asphalt, 1);
        g.fillRect(px, py, tile, tile);
        // Asphalt grain.
        for (let s = 0; s < 2; s += 1) {
          const n1 = noise(gx * 3 + s, gy * 5 + s, seed);
          const n2 = noise(gx * 7 + s, gy * 3 + s, seed + 9);
          g.fillStyle(0x2a3c4d, 0.14);
          g.fillRect(px + n1 * (tile - 2), py + n2 * (tile - 2), 1.4, 1.4);
        }
        // Lane paint on main avenues.
        if (gy % 4 === 0 && gx % 4 !== 0) {
          g.fillStyle(0xb9c9d6, 0.16);
          g.fillRect(px + tile * 0.12, py + tile * 0.47, tile * 0.36, Math.max(1, tile * 0.06));
        }
        if (gx % 4 === 0 && gy % 4 !== 0) {
          g.fillStyle(0xb9c9d6, 0.16);
          g.fillRect(px + tile * 0.47, py + tile * 0.12, Math.max(1, tile * 0.06), tile * 0.36);
        }
        // Intersection light pool.
        if (gx % 4 === 0 && gy % 4 === 0) {
          for (let k = 3; k >= 1; k -= 1) {
            g.fillStyle(0x9fd8e6, 0.02);
            g.fillCircle(px + tile / 2, py + tile / 2, tile * 0.28 * k);
          }
          g.fillStyle(0xcfe6ee, 0.25);
          g.fillCircle(px + tile / 2, py + tile / 2, Math.max(1, tile * 0.05));
        }
        // Kerb where a street meets a block.
        const up = gy > 0 && grid[gy - 1][gx] !== 1;
        const down = gy < grid.length - 1 && grid[gy + 1][gx] !== 1;
        const left = gx > 0 && grid[gy][gx - 1] !== 1;
        const right = gx < grid[0].length - 1 && grid[gy][gx + 1] !== 1;
        g.fillStyle(PAL.sidewalk, 0.55);
        if (up) g.fillRect(px, py, tile, Math.max(1.5, tile * 0.1));
        if (down) g.fillRect(px, py + tile - Math.max(1.5, tile * 0.1), tile, Math.max(1.5, tile * 0.1));
        if (left) g.fillRect(px, py, Math.max(1.5, tile * 0.1), tile);
        if (right) g.fillRect(px + tile - Math.max(1.5, tile * 0.1), py, Math.max(1.5, tile * 0.1), tile);
      } else {
        drawBlock(g, px, py, tile, gx, gy, seed);
      }
    }
  }
  return g;
}

function drawBlock(g, px, py, tile, gx, gy, seed) {
  // Footprints vary per cell, so the blocks do not read as one grid of squares.
  const pad = Math.max(1, tile * (0.03 + noise(gx, gy, seed + 31) * 0.13));
  const inner = tile - pad * 2;
  const wall = Math.max(1.5, tile * 0.09);
  // Cast shadow, always the same light direction.
  g.fillStyle(PAL.shadow, 0.8);
  g.fillRoundedRect(px + pad + wall * 0.6, py + pad + wall, inner, inner, 3);
  // Wall faces under the roof, so a block has height instead of being a slab.
  const alt = noise(gx, gy, seed) > 0.5;
  const top = alt ? PAL.buildingAlt : PAL.building;
  g.fillStyle(0x101d28, 1);
  g.fillRoundedRect(px + pad + wall * 0.5, py + pad + wall * 0.9, inner, inner, 3);
  // Roof.
  g.fillGradientStyle(top, top, 0x0d1a25, 0x0d1a25, 1);
  g.fillRoundedRect(px + pad, py + pad, inner, inner, 3);
  // Roof edge.
  g.fillStyle(PAL.buildingEdge, 0.9);
  g.fillRect(px + pad + 1, py + pad + 1, inner - 2, Math.max(1.4, tile * 0.08));
  if (tile < 15) return;

  // A handful of lit windows rather than a grid, so it reads at 20px.
  const dots = tile > 26 ? 4 : 3;
  for (let i = 0; i < dots; i += 1) {
    const n = noise(gx * 11 + i, gy * 7 + i * 3, seed + 4);
    if (n < 0.42) continue;
    const warm = noise(i + gx, i + gy, seed + 8) > 0.4;
    const wx = px + pad + 2 + noise(gx + i, gy + 1, seed + 2) * (inner - 5);
    const wy = py + pad + 3 + noise(gx + 3, gy + i, seed + 6) * (inner - 7);
    g.fillStyle(warm ? PAL.winWarm : PAL.winCool, warm ? 0.55 + n * 0.35 : 0.3 + n * 0.25);
    g.fillRect(wx, wy, Math.max(1.6, tile * 0.09), Math.max(1.6, tile * 0.1));
  }
  // Rooftop kit.
  if (noise(gx, gy, seed + 12) > 0.7) {
    g.fillStyle(0x2b3f52, 1);
    g.fillRect(px + tile * 0.28, py + tile * 0.16, tile * 0.18, tile * 0.1);
  }
}

/**
 * Runner and hunter as characters: shadow, body, rim light, plus a pulse on the
 * player's own piece. Returns containers so callers can tween them.
 */
export function drawToken(scene, px, py, tile, role, { own = false, ghosted = false } = {}) {
  const c = scene.add.container(px, py);
  const g = scene.add.graphics();
  const color = role === 'runner' ? PAL.cyan : 0xff8a63;
  const rim = role === 'runner' ? 0xbdf6ff : 0xffd2b8;
  const bodyH = tile * 0.86;
  const bodyW = role === 'runner' ? tile * 0.6 : tile * 0.72;

  // Ground shadow.
  g.fillStyle(0x000000, 0.55);
  g.fillEllipse(0, tile * 0.46, tile * 0.86, tile * 0.3);
  // Dark outline so the figure separates from the blocks.
  g.fillStyle(0x02060a, 0.9);
  g.fillRoundedRect(-bodyW * 0.62 - 1.5, -tile * 0.2, bodyW * 1.24 + 3, bodyH + tile * 0.22, tile * 0.2);
  g.fillCircle(0, -tile * 0.34, tile * 0.24);
  // Aura.
  for (let i = 4; i >= 1; i -= 1) {
    g.fillStyle(color, ghosted ? 0.018 : 0.03);
    g.fillCircle(0, -tile * 0.06, tile * 0.18 * i);
  }
  // Coat / body.
  g.fillStyle(role === 'runner' ? 0x0d2f3a : 0x33211c, 1);
  g.fillRoundedRect(-bodyW / 2, -tile * 0.06, bodyW, bodyH, bodyW * 0.3);
  // Shoulders.
  g.fillStyle(role === 'runner' ? 0x14454f : 0x4a2c23, 1);
  g.fillRoundedRect(-bodyW * 0.62, -tile * 0.2, bodyW * 1.24, tile * 0.26, tile * 0.12);
  // Head.
  const headY = -tile * 0.34;
  const headR = tile * (role === 'runner' ? 0.19 : 0.2);
  g.fillStyle(role === 'runner' ? 0xd9c3a5 : 0xe4c6a4, 1);
  g.fillCircle(0, headY, headR);
  if (role === 'hunter') {
    // Brimmed hat.
    g.fillStyle(0x1b1b22, 1);
    g.fillRoundedRect(-headR * 1.7, headY - headR * 0.55, headR * 3.4, headR * 0.7, headR * 0.3);
    g.fillRoundedRect(-headR * 1.05, headY - headR * 1.5, headR * 2.1, headR * 1.1, headR * 0.4);
  } else {
    // Scarf trailing behind.
    g.fillStyle(color, 0.85);
    g.fillRoundedRect(-bodyW * 0.55, headY + headR * 0.5, bodyW * 1.1, tile * 0.08, tile * 0.04);
    g.fillRoundedRect(-bodyW * 0.5 - tile * 0.14, headY + headR * 0.9, tile * 0.18, tile * 0.07, tile * 0.03);
  }
  // Rim light.
  g.lineStyle(Math.max(1.4, tile * 0.06), rim, ghosted ? 0.4 : 1);
  g.strokeRoundedRect(-bodyW / 2, -tile * 0.06, bodyW, bodyH, bodyW * 0.3);
  g.fillStyle(color, ghosted ? 0.2 : 0.95);
  g.fillCircle(0, headY - headR * 1.1, Math.max(1.2, tile * 0.055));
  c.add(g);

  if (own) {
    const ring = scene.add.graphics();
    ring.lineStyle(Math.max(1, tile * 0.045), color, 0.5);
    ring.strokeCircle(0, 0, tile * 0.4);
    c.add(ring);
    scene.tweens.add({
      targets: ring,
      alpha: { from: 0.55, to: 0.08 },
      scaleX: { from: 0.9, to: 1.25 },
      scaleY: { from: 0.9, to: 1.25 },
      duration: 1400,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    const chevron = scene.add.graphics();
    chevron.fillStyle(color, 0.85);
    chevron.fillTriangle(0, -tile * 0.62, -tile * 0.1, -tile * 0.48, tile * 0.1, -tile * 0.48);
    c.add(chevron);
    scene.tweens.add({
      targets: chevron,
      y: { from: 0, to: -tile * 0.08 },
      duration: 900,
      yoyo: true,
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
