// A very small scene layer: canvas 2D display objects, hit testing and tweens.
// It implements the slice of the Phaser API this game uses, so the board keeps
// its look without shipping an engine.

const EASES = {
  linear: (t) => t,
  'Sine.easeInOut': (t) => 0.5 - 0.5 * Math.cos(Math.PI * t),
  'Cubic.easeOut': (t) => 1 - (1 - t) ** 3
};

class DisplayObject {
  constructor(scene) {
    this.scene = scene;
    this.x = 0;
    this.y = 0;
    this.alpha = 1;
    this.scaleX = 1;
    this.scaleY = 1;
    this.originX = 0;
    this.originY = 0;
    this.visible = true;
    this.interactive = false;
    this.handlers = {};
    this._w = 0;
    this._h = 0;
    this._wx = 0;
    this._wy = 0;
    this._scale = 1;
  }

  setOrigin(x = 0.5, y = x) { this.originX = x; this.originY = y; return this; }
  setPosition(x, y) { this.x = x; this.y = y; this.scene.dirty = true; return this; }
  setScale(x, y = x) { this.scaleX = x; this.scaleY = y; this.scene.dirty = true; return this; }
  setAlpha(a) { this.alpha = a; this.scene.dirty = true; return this; }
  setVisible(v) { this.visible = v; this.scene.dirty = true; return this; }
  setDepth() { return this; }
  setSize(w, h) { this._w = w; this._h = h; return this; }
  setFillStyle() { return this; }
  setInteractive() { this.interactive = true; return this; }
  setLetterSpacing(px) { this.letterSpacing = px; this.scene.dirty = true; return this; }
  setWordWrapWidth(w) { this.wrapWidth = w; this.scene.dirty = true; return this; }
  setText(value) { this.text = String(value); this.scene.dirty = true; return this; }
  setColor(color) { this.color = color; this.scene.dirty = true; return this; }
  on(event, handler) { (this.handlers[event] ||= []).push(handler); return this; }
  off(event, handler) {
    if (!handler) delete this.handlers[event];
    else this.handlers[event] = (this.handlers[event] || []).filter((h) => h !== handler);
    return this;
  }
  emit(event, payload) { for (const handler of this.handlers[event] || []) handler(payload); }
  destroy() { this.destroyed = true; }
}

class Graphics extends DisplayObject {
  constructor(scene) { super(scene); this.ops = []; }
  clear() { this.ops = []; this.scene.dirty = true; return this; }
  _op(fn) { this.ops.push(fn); this.scene.dirty = true; return this; }
  fillStyle(color, alpha = 1) {
    return this._op((ctx) => { ctx._grad = null; ctx._fill = { color, alpha }; ctx.fillStyle = rgba(color, alpha); });
  }
  fillGradientStyle(c1, c2, c3, c4, a1 = 1, a2 = 1, a3 = 1, a4 = 1) {
    return this._op((ctx) => { ctx._grad = { top: c1, bottom: c3, a1, a3 }; ctx._fill = null; });
  }
  lineStyle(width, color, alpha = 1) {
    return this._op((ctx) => { ctx.lineWidth = width; ctx.strokeStyle = rgba(color, alpha); });
  }
  _paint(ctx, y, h) {
    if (ctx._grad) {
      const g = ctx.createLinearGradient(0, y, 0, y + Math.max(1, h));
      g.addColorStop(0, rgba(ctx._grad.top, ctx._grad.a1));
      g.addColorStop(1, rgba(ctx._grad.bottom, ctx._grad.a3));
      return g;
    }
    const f = ctx._fill || { color: 0xffffff, alpha: 1 };
    return rgba(f.color, f.alpha);
  }
  fillRect(x, y, w, h) { return this._op((ctx) => { ctx.fillStyle = this._paint(ctx, y, h); ctx.fillRect(x, y, w, h); }); }
  fillRoundedRect(x, y, w, h, r) {
    return this._op((ctx) => { ctx.fillStyle = this._paint(ctx, y, h); roundRect(ctx, x, y, w, h, r); ctx.fill(); });
  }
  strokeRoundedRect(x, y, w, h, r) {
    return this._op((ctx) => { roundRect(ctx, x, y, w, h, r); ctx.stroke(); });
  }
  fillCircle(x, y, r) {
    return this._op((ctx) => { ctx.fillStyle = this._paint(ctx, y - r, r * 2); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
  }
  strokeCircle(x, y, r) {
    return this._op((ctx) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); });
  }
  fillEllipse(x, y, w, h) {
    return this._op((ctx) => { ctx.fillStyle = this._paint(ctx, y - h / 2, h); ctx.beginPath(); ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill(); });
  }
  fillTriangle(x1, y1, x2, y2, x3, y3) {
    return this._op((ctx) => {
      ctx.fillStyle = this._paint(ctx, Math.min(y1, y2, y3), Math.abs(y3 - y1) || 1);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
    });
  }
  lineBetween(x1, y1, x2, y2) {
    return this._op((ctx) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); });
  }
  draw(ctx) {
    if (!this.ops.length) return;
    ctx.save();
    applyTransform(ctx, this);
    for (const op of this.ops) op(ctx);
    recordHit(this, ctx);
    ctx.restore();
  }
}

// A pre-rendered bitmap (an offscreen canvas) blitted as one object. Used for
// scenery that would be wasteful to redraw on every frame.
class ImageObject extends DisplayObject {
  constructor(scene, canvas, x, y, w, h) {
    super(scene);
    this.canvas = canvas;
    this.x = x; this.y = y;
    this._w = w; this._h = h;
    this.originX = 0; this.originY = 0;
  }
  draw(ctx) {
    if (!this.canvas) return;
    ctx.save();
    applyTransform(ctx, this);
    ctx.globalAlpha = this.alpha;
    ctx.drawImage(this.canvas, 0, 0, this._w, this._h);
    ctx.restore();
  }
}

class Rect extends DisplayObject {
  constructor(scene, x, y, w, h, color = 0xffffff, alpha = 1) {
    super(scene);
    this.x = x; this.y = y; this.width = w; this.height = h;
    this.color = color; this.fillAlpha = alpha;
    this.originX = 0.5; this.originY = 0.5;
    this._w = w; this._h = h;
  }
  draw(ctx) {
    ctx.save();
    applyTransform(ctx, this);
    ctx.fillStyle = rgba(this.color, this.fillAlpha * this.alpha);
    ctx.fillRect(-this.width * this.originX, -this.height * this.originY, this.width, this.height);
    recordHit(this, ctx);
    ctx.restore();
  }
}

class Text extends DisplayObject {
  constructor(scene, x, y, text, style = {}) {
    super(scene);
    this.x = x; this.y = y; this.text = String(text);
    this.size = parseInt(style.fontSize || '14px', 10);
    this.color = style.color || '#ffffff';
    this.weight = style.fontStyle === 'bold' ? '700' : '400';
    this.align = style.align || 'center';
    this.wrapWidth = style.wordWrap?.width || 0;
    this.lineSpacing = style.lineSpacing || 3;
    this.letterSpacing = 0;
  }
  draw(ctx) {
    ctx.save();
    applyTransform(ctx, this);
    ctx.font = `${this.weight} ${this.size}px Inter, Arial, sans-serif`;
    ctx.fillStyle = this.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${this.letterSpacing || 0}px`;
    const lines = wrapText(ctx, this.text, this.wrapWidth);
    const lineH = this.size + this.lineSpacing;
    const totalH = lines.length * lineH - this.lineSpacing;
    let y = -totalH * this.originY + lineH / 2;
    for (const line of lines) {
      const w = ctx.measureText(line).width;
      const x = -w * this.originX;
      ctx.fillText(line, x, y);
      y += lineH;
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    recordHit(this, ctx);
    ctx.restore();
  }
}

class Container extends DisplayObject {
  constructor(scene, x = 0, y = 0) { super(scene); this.x = x; this.y = y; this.children = []; }
  add(child) {
    const list = this.scene.game?.children?.list;
    if (list) {
      const index = list.indexOf(child);
      if (index >= 0) list.splice(index, 1);
    }
    this.children.push(child);
    this.scene.dirty = true;
    return this;
  }
  removeAll() { this.children = []; this.scene.dirty = true; return this; }
  draw(ctx) {
    ctx.save();
    applyTransform(ctx, this);
    ctx.globalAlpha *= this.alpha;
    for (const child of this.children) child.draw(ctx);
    recordHit(this, ctx);
    ctx.restore();
  }
}

function rgba(color, alpha = 1) {
  return `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  if (!maxWidth) return [text];
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function applyTransform(ctx, obj) {
  ctx.globalAlpha *= obj.alpha;
  if (obj.scaleX !== 1 || obj.scaleY !== 1) ctx.scale(obj.scaleX, obj.scaleY);
  ctx.translate(obj.x, obj.y);
}

function recordHit(obj, ctx) {
  if (!obj.interactive) return;
  const m = ctx.getTransform();
  const dpr = ctx._dpr || 1;
  obj._wx = m.e / dpr;
  obj._wy = m.f / dpr;
  obj._scale = (Math.hypot(m.a, m.b) || 1) / dpr;
}

class TweenManager {
  constructor(game) { this.game = game; this.items = []; }

  add(config) {
    const targets = Array.isArray(config.targets) ? config.targets : [config.targets];
    const tracks = [];
    for (const key of ['x', 'y', 'alpha', 'scaleX', 'scaleY']) {
      const spec = config[key];
      if (spec === undefined) continue;
      if (spec && typeof spec === 'object') {
        tracks.push({ key, from: targets.map(() => spec.from ?? 0), to: targets.map(() => spec.to ?? 0) });
      } else {
        tracks.push({ key, from: targets.map((t) => Number(t[key]) || 0), to: targets.map(() => spec) });
      }
    }
    const tween = {
      targets,
      tracks,
      path: config.path || null,
      duration: config.duration ?? 300,
      delay: config.delay ?? 0,
      ease: config.ease || 'linear',
      yoyo: Boolean(config.yoyo),
      repeat: config.repeat ?? 0,
      elapsed: 0,
      done: 0,
      finished: false
    };
    this.items.push(tween);
    return tween;
  }

  update(dt) {
    if (!this.items.length) return false;
    for (const tween of this.items) {
      if (tween.delay > 0) { tween.delay -= dt; this.game.dirty = true; continue; }
      tween.elapsed += dt;
      const raw = Math.min(1, tween.elapsed / tween.duration);
      const eased = (EASES[tween.ease] || EASES.linear)(tween.yoyo && tween.elapsed > tween.duration ? 1 - raw : raw);
      tween.targets.forEach((target, index) => {
        if (tween.path && tween.path.length) {
          const segments = tween.path.length - 1;
          const pos = eased * segments;
          const i = Math.min(segments - 1, Math.floor(pos));
          const local = segments === 0 ? 0 : pos - i;
          const a = tween.path[i];
          const b = tween.path[i + 1] || a;
          target.x = a.x + (b.x - a.x) * local;
          target.y = a.y + (b.y - a.y) * local;
        }
        for (const track of tween.tracks) {
          const from = track.from[index] ?? 0;
          const to = track.to[index] ?? 0;
          target[track.key] = from + (to - from) * eased;
        }
      });
      this.game.dirty = true;
      if (tween.elapsed >= tween.duration) {
        tween.done += 1;
        if (tween.repeat === -1 || tween.done <= tween.repeat) {
          tween.elapsed = 0;
          if (tween.yoyo) {
            for (const track of tween.tracks) {
              const from = track.from;
              track.from = track.to;
              track.to = from;
            }
          }
        } else {
          tween.finished = true;
        }
      }
    }
    this.items = this.items.filter((t) => !t.finished);
    return true;
  }
}

export class Scene {
  constructor(key) { this.key = key; }
}

export class Game {
  constructor(config) {
    this.config = config;
    const parent = document.getElementById(config.parent) || document.body;
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'manipulation';
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scale = {
      width: 0,
      height: 0,
      handlers: {},
      on(event, handler) { (this.handlers[event] ||= []).push(handler); },
      emit(event, payload) { for (const h of this.handlers[event] || []) h(payload); }
    };
    this.dirty = true;
    this.tweens = null;
    this.children = { list: [], removeAll: () => { this.children.list = []; this.dirty = true; } };
    this.cameras = { main: { backgroundColor: '#080d16', setBackgroundColor: (c) => { this.cameras.main.backgroundColor = typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : c; } } };
    this.input = { keyboard: { on: () => {} } };
    this.scene = {
      getScene: () => this.sceneInstance
    };
    this.events = { on: () => {}, once: () => {}, emit: () => {} };
    this.add = {
      graphics: () => this.track(new Graphics(this.sceneInstance)),
      text: (x, y, text, style) => this.track(new Text(this.sceneInstance, x, y, text, style)),
      rectangle: (x, y, w, h, color, alpha) => this.track(new Rect(this.sceneInstance, x, y, w, h, color, alpha)),
      container: (x, y) => this.track(new Container(this.sceneInstance, x, y)),
      image: (canvas, x, y, w, h) => this.track(new ImageObject(this.sceneInstance, canvas, x, y, w, h))
    };
    this.resize();
    window.addEventListener('resize', () => { this.resize(); this.scale.emit('resize'); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.resize(); this.scale.emit('resize'); }, 120));
    this.bindPointer();

    const SceneClass = config.scene[0];
    const instance = new SceneClass();
    this.sceneInstance = instance;
    instance.game = this;
    instance.add = this.add;
    instance.scale = this.scale;
    instance.children = this.children;
    instance.cameras = this.cameras;
    instance.input = this.input;
    instance.events = this.events;
    Object.defineProperty(instance, 'dirty', { get: () => this.dirty, set: (v) => { this.dirty = v; } });
    instance.tweens = new TweenManager(this);
    instance.sys = { game: this };
    instance.create();

    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(64, now - last);
      last = now;
      const tweening = instance.tweens.update(dt);
      if (this.dirty || tweening) this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  track(object) { this.children.list.push(object); return object; }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.scale.width = w;
    this.scale.height = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.dirty = true;
  }

  draw() {
    const ctx = this.ctx;
    this.dirty = false;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx._dpr = this.dpr;
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.cameras.main.backgroundColor;
    ctx.fillRect(0, 0, this.scale.width, this.scale.height);
    for (const child of this.children.list) {
      if (child.destroyed || child.visible === false) continue;
      child.draw(ctx);
    }
  }

  bindPointer() {
    const handle = (event) => {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const rect = this.canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      if (px < 0 || py < 0 || px > rect.width || py > rect.height) return;
      const hit = this.hitTest(px, py);
      if (hit) hit.emit('pointerdown', { x: px, y: py });
    };
    document.addEventListener('pointerdown', handle, { passive: true });
  }

  hitTest(px, py) {
    for (let i = this.children.list.length - 1; i >= 0; i -= 1) {
      const obj = this.children.list[i];
      if (!obj.interactive || obj.destroyed) continue;
      const w = (obj._w || obj.width || 0) * obj._scale;
      const h = (obj._h || obj.height || 0) * obj._scale;
      if (!w || !h) continue;
      if (Math.abs(px - obj._wx) <= w / 2 && Math.abs(py - obj._wy) <= h / 2) return obj;
    }
    return null;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.remove();
  }
}

export const Geom = {
  Rectangle: class Rectangle {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
    static Contains() { return true; }
  }
};
