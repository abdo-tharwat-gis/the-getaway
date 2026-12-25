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
  asphalt: 0x111b26,
  asphaltAlt: 0x16222e,
  sidewalk: 0x3c4e60,
  building: 0x21374a,
  buildingAlt: 0x274053,
  buildingEdge: 0x466b85,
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
  const silhouette = layer === 0 ? 0x0b1a26 : layer === 1 ? 0x07121b : 0x03080e;
  const rim = layer === 0 ? 0x1d3d4f : layer === 1 ? 0x2a5468 : 0x3d7085;
  const minH = 70 + layer * 55;
  const maxH = 150 + layer * 95;
  let x = -30;
  let i = 0;
  while (x < w + 30) {
    const width = 30 + Math.floor(noise(i, layer, seed) * 46);
    const height = minH + Math.floor(noise(i + 7, layer + 3, seed) * (maxH - minH));
    const top = horizon - height;
    g.fillStyle(silhouette, 1);
    g.fillRect(x, top, width, height + 60);
    // Rim light along the roof, from the city glow.
    g.fillStyle(rim, layer === 2 ? 0.9 : 0.55);
    g.fillRect(x, top, width, layer === 2 ? 2 : 1.4);
    // Antenna / water tank.
    if (noise(i, 11, seed) > 0.6) {
      const ax = x + width * (0.3 + noise(i, 13, seed) * 0.4);
      g.fillStyle(silhouette, 1);
      g.fillRect(ax, top - 12, 2, 12);
      g.fillStyle(0xff8a63, 0.5);
      g.fillCircle(ax + 1, top - 13, 1.2);
    }
    // Window grid.
    if (layer > 0) {
      const cols = Math.max(2, Math.floor((width - 6) / 9));
      const rows = Math.max(2, Math.floor((height - 8) / 11));
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const n = noise(i * 17 + c, r * 5 + layer, seed + 5);
          if (n < 0.42) continue;
          const warm = noise(c + 7, r + 2, seed + 1) > 0.32;
          g.fillStyle(warm ? PAL.winWarm : PAL.winCool, warm ? 0.45 + n * 0.5 : 0.2 + n * 0.3);
          g.fillRect(x + 4 + c * 9, top + 6 + r * 11, 3.4, 4.6);
        }
      }
    }
    x += width + 2 + Math.floor(noise(i, 17, seed) * 6);
    i += 1;
  }
}

/**
 * Night city backdrop for the menu, lobby and result screens.
 */
export function nightScene(scene, w, h, { horizon = Math.round(h * 0.58), seed = 7 } = {}) {
  const g = scene.add.graphics();
  g.fillGradientStyle(PAL.skyTop, PAL.skyTop, PAL.skyMid, PAL.skyMid, 1);
  g.fillRect(0, 0, w, horizon * 0.7);
  g.fillGradientStyle(PAL.skyMid, PAL.skyMid, 0x16303f, 0x16303f, 1);
  g.fillRect(0, horizon * 0.7 - 1, w, horizon * 0.3 + 2);

  // City glow on the horizon, the thing that makes a night skyline read.
  for (let i = 0; i < 4; i += 1) {
    g.fillStyle(0x3f8ea1, 0.035 + i * 0.012);
    g.fillRect(0, horizon - 18 - i * 16, w, 20 + i * 16);
  }

  // Moon and its haze.
  const mx = w * 0.8;
  const my = horizon * 0.2;
  for (let i = 5; i >= 1; i -= 1) {
    g.fillStyle(0x8fd0e0, 0.02);
    g.fillCircle(mx, my, 12 + i * 10);
  }
  g.fillStyle(0xd8eef5, 0.75);
  g.fillCircle(mx, my, 13);
  g.fillStyle(0x0a1822, 0.5);
  g.fillCircle(mx + 5, my - 3, 11);

  // Soft halo behind the title area.
  for (let i = 6; i >= 1; i -= 1) {
    g.fillStyle(0x2f7f92, 0.012);
    g.fillCircle(w * 0.5, h * 0.34, 26 * i);
  }

  // Stars.
  for (let i = 0; i < 46; i += 1) {
    const sx = (i * 137.5) % w;
    const sy = (i * 53.7) % (horizon * 0.6);
    g.fillStyle(0xdfefff, 0.05 + noise(i, 2, seed) * 0.2);
    g.fillCircle(sx, sy, 0.8 + noise(i, 5, seed) * 0.7);
  }

  skyline(g, w, horizon + 6, 0, seed);
  skyline(g, w, horizon + 26, 1, seed + 3);
  skyline(g, w, horizon + 46, 2, seed + 6);

  // Street level: wet asphalt with light dragging down it.
  g.fillGradientStyle(0x081119, 0x081119, 0x010306, 0x010306, 1);
  g.fillRect(0, horizon + 44, w, h - horizon - 44);
  for (let i = 0; i < 16; i += 1) {
    const rx = ((i * 61) % w) + 6;
    const rh = 40 + noise(i, 3, seed) * 120;
    const warm = i % 3 === 0;
    g.fillStyle(warm ? PAL.amber : PAL.cyan, 0.05 + noise(i, 8, seed) * 0.09);
    g.fillRect(rx, horizon + 48, 2 + noise(i, 9, seed) * 3, rh);
  }
  // Lane paint on the near street.
  g.fillStyle(0xb9c9d6, 0.09);
  for (let x = 10; x < w; x += 46) g.fillRect(x, horizon + 96, 26, 2);

  // Lamps along the street.
  for (let i = 0; i < 3; i += 1) {
    const lx = w * (0.18 + i * 0.31);
    const ly = horizon + 92;
    g.fillStyle(0x050a10, 1);
    g.fillRect(lx, ly - 52, 2.4, 54);
    g.fillStyle(0xdff2f8, 0.8);
    g.fillCircle(lx + 1.2, ly - 54, 2.6);
    for (let k = 5; k >= 1; k -= 1) {
      g.fillStyle(0x9fd8e6, 0.018);
      g.fillCircle(lx + 1.2, ly - 54, 12 * k);
    }
    // Cone of light falling to the street.
    g.fillStyle(0x9fd8e6, 0.03);
    g.fillTriangle(lx + 1.2, ly - 52, lx - 26, ly + 44, lx + 28, ly + 44);
    g.fillStyle(0xbfe8f2, 0.05);
    g.fillEllipse(lx + 1.2, ly + 42, 62, 16);
  }

  // Fog across the horizon.
  g.fillStyle(0x2a4b5e, 0.06);
  g.fillRect(0, horizon + 34, w, 30);
  g.fillStyle(0x2a4b5e, 0.04);
  g.fillRect(0, horizon + 60, w, 18);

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
        g.fillStyle(PAL.sidewalk, 0.45);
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
  const pad = Math.max(1, tile * 0.07);
  const inner = tile - pad * 2;
  // Cast shadow.
  g.fillStyle(PAL.shadow, 0.75);
  g.fillRoundedRect(px + pad + 1.5, py + pad + 2.5, inner, inner, 3);
  // Body.
  const alt = noise(gx, gy, seed) > 0.5;
  const top = alt ? PAL.buildingAlt : PAL.building;
  g.fillGradientStyle(top, top, 0x0b1621, 0x0b1621, 1);
  g.fillRoundedRect(px + pad, py + pad, inner, inner, 3);
  // Roof edge.
  g.fillStyle(PAL.buildingEdge, 0.55);
  g.fillRect(px + pad + 1, py + pad + 1, inner - 2, Math.max(1.2, tile * 0.07));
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
