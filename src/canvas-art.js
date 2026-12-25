// Draws the home-screen scenery on plain canvases, without the game engine.
// Implements the small slice of the Phaser Graphics API that art.js uses.

const rgba = (color, alpha = 1) => `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`;

function graphicsFor(ctx) {
  let fill = { color: 0xffffff, alpha: 1 };
  let grad = null;
  let line = { width: 1, color: 0xffffff, alpha: 1 };

  const paint = (x, y, h) => {
    if (grad) {
      const g = ctx.createLinearGradient(0, y, 0, y + Math.max(1, h));
      g.addColorStop(0, rgba(grad.top, grad.alphaTop));
      g.addColorStop(1, rgba(grad.bottom, grad.alphaBottom));
      return g;
    }
    return rgba(fill.color, fill.alpha);
  };

  const roundRectPath = (x, y, w, h, r) => {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  };

  return {
    fillStyle(color, alpha = 1) { fill = { color, alpha }; grad = null; },
    fillGradientStyle(c1, c2, c3, c4, a1 = 1, a2 = 1, a3 = 1, a4 = 1) {
      grad = { top: c1, bottom: c3, alphaTop: a1, alphaBottom: a3 };
      fill = null;
    },
    lineStyle(width, color, alpha = 1) { line = { width, color, alpha }; },
    fillRect(x, y, w, h) { ctx.fillStyle = paint(x, y, h); ctx.fillRect(x, y, w, h); },
    fillRoundedRect(x, y, w, h, r) { ctx.fillStyle = paint(x, y, h); roundRectPath(x, y, w, h, r); ctx.fill(); },
    strokeRoundedRect(x, y, w, h, r) {
      ctx.strokeStyle = rgba(line.color, line.alpha);
      ctx.lineWidth = line.width;
      roundRectPath(x, y, w, h, r);
      ctx.stroke();
    },
    fillCircle(x, y, r) { ctx.fillStyle = paint(x, y - r, r * 2); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); },
    fillEllipse(x, y, w, h) { ctx.fillStyle = paint(x, y - h / 2, h); ctx.beginPath(); ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill(); },
    fillTriangle(x1, y1, x2, y2, x3, y3) {
      ctx.fillStyle = paint(x1, Math.min(y1, y2, y3), Math.abs(y3 - y1) || 1);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
    },
    lineBetween(x1, y1, x2, y2) {
      ctx.strokeStyle = rgba(line.color, line.alpha);
      ctx.lineWidth = line.width;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  };
}

const inert = new Proxy(function noop() {}, {
  get: () => inert,
  apply: () => inert
});

function sceneFor(ctx) {
  return {
    add: {
      graphics: () => graphicsFor(ctx),
      container: () => inert,
      rectangle: () => inert,
      text: () => inert
    },
    tweens: { add: () => inert }
  };
}

export async function paintHome({ background, hero }) {
  const art = await import('./scenes/art.js');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const fit = (canvas, cssW, cssH) => {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  };

  if (background) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ctx = fit(background, w, h);
    art.nightScene(sceneFor(ctx), w, h, { horizon: Math.round(h * 0.62), seed: 7 });
  }

  if (hero) {
    const rect = hero.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const ctx = fit(hero, w, h);
    art.heroPlate(sceneFor(ctx), 0, 0, w, h, 11);
  }
}
