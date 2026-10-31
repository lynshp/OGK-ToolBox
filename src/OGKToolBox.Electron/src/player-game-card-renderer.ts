import layout from "./player-game-card-layout.json";
import { gameCounterLayout, type CounterProfile } from "./player-game-card-counter";
import type { GameCardData } from "./player-game-card-data";

type Glyph = [number, number, number, number, number, number, number, number, number, number];
type BitmapFont = { image: HTMLCanvasElement; size: number; glyphs: Map<number, Glyph> };
export type GameCardAssets = { images: Map<string, HTMLImageElement>; fonts: BitmapFont[]; tinted: Map<string, HTMLCanvasElement>; constants: Map<string, HTMLCanvasElement> };
const counters = layout as Record<keyof typeof layout, CounterProfile>;
const baseNames = ["Basic", "Advanced", "Expert", "Master", "Lunatic"];
const gradeNames = ["D", "C", "B", "BB", "BBB", "A", "AA", "AAA", "S", "SS", "SSS", "SSSplus"];
const badge = (name: string) => `UI_SLC_MusicSelect_HornorBadge_${name}`;
export const gameCardAssetUrl = (name: string) => new URL(`./score-card/${name}.png`, document.baseURI).href;
let pendingAssets: Promise<GameCardAssets> | undefined;
const newCanvas = (width: number, height: number) => Object.assign(document.createElement("canvas"), { width, height });

export function loadGameCardAssets() {
  if (pendingAssets) return pendingAssets;
  pendingAssets = (async () => {
    const { default: tables } = await import("./player-game-card-fonts.json");
    const names = [...new Set([
      ...baseNames.map(name => `UI_SLC_MusicSelect_DF_${name}`), ...Object.values(counters).map(p => p.image),
      ...gradeNames.map(badge), ...["Usually", "Good", "Great", "Excellent", "Unbelievable", "FB", "FC", "AB"].map(badge),
      "UI_NUM_24pt_00_per", "UI_SLC_MusicSelect_pscore_base_00", ...Array.from({ length: 7 }, (_, i) => `UI_CMN_Platinum_Star_${i}`),
      ...tables.map(f => f.image)
    ])];
    const images = new Map<string, HTMLImageElement>();
    await Promise.all(names.map(async name => {
      const image = new Image(); image.src = gameCardAssetUrl(name); await image.decode(); images.set(name, image);
    }));
    const fonts: BitmapFont[] = [];
    for (const table of tables) {
      const image = images.get(table.image)!, canvas = newCanvas(image.width, image.height), ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height), words = new Uint32Array(pixels.data.buffer);
      for (let i = 0; i < words.length; i++) words[i] = ((words[i] & 255) << 24) | 0x00ffffff;
      ctx.putImageData(pixels, 0, 0);
      fonts.push({ image: canvas, size: table.size, glyphs: new Map(table.glyphs.map(g => [g[0], g as Glyph])) });
      images.delete(table.image);
      // Let input/paint run between the two atlas conversions.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    return { images, fonts, tinted: new Map(), constants: new Map() };
  })().catch(error => { pendingAssets = undefined; throw error; });
  return pendingAssets;
}

function tintedImage(assets: GameCardAssets, name: string, color: string) {
  const key = `${name}:${color}`, existing = assets.tinted.get(key);
  if (existing) return existing;
  const source = assets.images.get(name)!, canvas = newCanvas(source.width, source.height), ctx = canvas.getContext("2d")!;
  ctx.drawImage(source, 0, 0); ctx.globalCompositeOperation = "source-in"; ctx.fillStyle = color; ctx.fillRect(0, 0, canvas.width, canvas.height);
  assets.tinted.set(key, canvas); return canvas;
}
function fontImage(assets: GameCardAssets, index: number, color: string) {
  const font = assets.fonts[index];
  if (color === "#fff") return font.image;
  const key = `font:${index}:${color}`, existing = assets.tinted.get(key);
  if (existing) return existing;
  const canvas = newCanvas(font.image.width, font.image.height), ctx = canvas.getContext("2d")!;
  ctx.drawImage(font.image, 0, 0); ctx.globalCompositeOperation = "source-in"; ctx.fillStyle = color; ctx.fillRect(0, 0, canvas.width, canvas.height);
  assets.tinted.set(key, canvas); return canvas;
}
function text(ctx: CanvasRenderingContext2D, assets: GameCardAssets, value: string, index: number, size: number, x: number, y: number, color: string, max = 260, minimum = 0, left = false) {
  const font = assets.fonts[index]; let characters = Array.from(value);
  if (characters.some(ch => !font.glyphs.has(ch.codePointAt(0)!))) {
    ctx.save(); ctx.fillStyle = color; ctx.font = `${size}px "Yu Gothic UI", "Microsoft YaHei UI", sans-serif`;
    ctx.textAlign = left ? "left" : "center"; ctx.textBaseline = "top";
    if (minimum && ctx.measureText(value).width > max) {
      const fitted = Math.max(minimum, size * max / ctx.measureText(value).width); ctx.font = `${fitted}px "Yu Gothic UI", "Microsoft YaHei UI", sans-serif`;
      while (characters.length && ctx.measureText(characters.join("") + "…").width > max) characters.pop();
      value = characters.join("") + "…";
    }
    ctx.fillText(value, x, y + size * .12, max); ctx.restore(); return;
  }
  const width = (chars: string[]) => chars.reduce((sum, ch) => sum + font.glyphs.get(ch.codePointAt(0)!)![9], 0);
  if (minimum && width(characters) * minimum / font.size > max && font.glyphs.has(8230)) {
    while (characters.length && width([...characters, "…"]) * minimum / font.size > max) characters.pop();
    characters.push("…");
  }
  const advance = width(characters);
  const scale = Math.min(size / font.size, max / Math.max(1, advance)), image = fontImage(assets, index, color);
  let cursor = left ? x : x - advance * scale / 2;
  for (const ch of characters) {
    const [, sx, sy, sw, sh, vx, vy, vw, vh, width] = font.glyphs.get(ch.codePointAt(0)!)!;
    if (vw > 0 && vh < 0) ctx.drawImage(image, sx, sy, sw, sh, cursor + vx * scale, y - vy * scale, vw * scale, -vh * scale);
    cursor += width * scale;
  }
}
function counter(ctx: CanvasRenderingContext2D, assets: GameCardAssets, key: keyof typeof counters, value?: string) {
  const p = counters[key], c = p.color;
  const image = tintedImage(assets, p.image, `rgba(${[c.r, c.g, c.b].map(v => Math.round(v * 255)).join(",")},${c.a})`);
  const mesh = gameCounterLayout(p, value ?? "-"), cw = image.width / 4, ch = image.height / 4;
  for (const q of mesh.quads) ctx.drawImage(image, q.cell % 4 * cw, Math.floor(q.cell / 4) * ch, cw, ch,
    p.position.x + q.x0 * p.position.sx, p.position.y - q.top * p.position.sy,
    (q.x1 - q.x0) * p.position.sx, (q.top - q.bottom) * p.position.sy);
  return mesh;
}
function visibleBounds(canvas: HTMLCanvasElement) {
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let left = canvas.width, top = canvas.height, right = 0, bottom = 0;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (pixels[(y * canvas.width + x) * 4 + 3] > 30) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return { x: left / 2, y: top / 2, w: (right - left + 1) / 2, h: (bottom - top + 1) / 2 };
}
function constantImage(assets: GameCardAssets, value: string) {
  const existing = assets.constants.get(value); if (existing) return existing;
  const [integer, fraction] = value.split("."), profile = counters.level, source = tintedImage(assets, profile.image, "#2d2d2d");
  const make = (digits: string, scale: number) => {
    const canvas = newCanvas(400, 300), ctx = canvas.getContext("2d")!; ctx.scale(2, 2);
    const mesh = gameCounterLayout(profile, digits), cw = source.width / 4, ch = source.height / 4;
    for (const q of mesh.quads) ctx.drawImage(source, q.cell % 4 * cw, Math.floor(q.cell / 4) * ch, cw, ch,
      80 + q.x0 * scale, 80 - q.top * scale, (q.x1 - q.x0) * scale, (q.top - q.bottom) * scale);
    return { canvas, b: visibleBounds(canvas) };
  };
  const big = make(integer, 1), small = make(fraction, .55), dotCanvas = newCanvas(400, 300), dotContext = dotCanvas.getContext("2d")!;
  dotContext.scale(2, 2); dotContext.drawImage(source, 0, source.height * .75, source.width / 4, source.height / 4, 60, 60, 28.6, 30.8);
  const dot = { canvas: dotCanvas, b: visibleBounds(dotCanvas) }, gap = 1.5;
  const total = big.b.w + dot.b.w + small.b.w + 2 * gap, fit = Math.min(1, 70 / total);
  const canvas = newCanvas(168, 156), ctx = canvas.getContext("2d")!; ctx.scale(2, 2);
  let x = 43.2 - total * fit / 2;
  const baseline = profile.position.y + big.b.y - 80 + big.b.h;
  for (const part of [big, dot, small]) {
    ctx.drawImage(part.canvas, part.b.x * 2, part.b.y * 2, part.b.w * 2, part.b.h * 2, x, baseline - part.b.h * fit, part.b.w * fit, part.b.h * fit);
    x += (part.b.w + gap) * fit;
  }
  assets.constants.set(value, canvas); return canvas;
}

export function paintGameCard(canvas: HTMLCanvasElement, assets: GameCardAssets, data: GameCardData) {
  canvas.width = 568; canvas.height = 942;
  const ctx = canvas.getContext("2d")!; ctx.scale(2, 2); ctx.translate(0, 13);
  const constant = constantImage(assets, data.constant);
  ctx.drawImage(constant, 0, 0, constant.width / 2, constant.height / 2);
  text(ctx, assets, data.title, 0, 24, 139, 85.8, "#fff", 260, 16);
  text(ctx, assets, data.artist, 1, 12, 139, 113.9, "#fff");
  counter(ctx, assets, "battle", data.battle); counter(ctx, assets, "technical", data.technical);
  const od = counter(ctx, assets, "overDamage", data.overDamage);
  if (data.overDamage !== undefined) {
    const image = tintedImage(assets, "UI_NUM_24pt_00_per", "#2d2d2d");
    const x = counters.overDamage.position.x + 9 + od.width - od.vectorX + counters.overDamage.rightOffset;
    ctx.drawImage(image, x - 9, 424.3 - 9.5, 18, 19);
  }
  const stamp = (suffix: string, x: number, size = 60) => ctx.drawImage(assets.images.get(badge(suffix))!, x - size / 2, 417 - size / 2, size, size);
  if (data.battleImage) stamp(data.battleImage, 114.4);
  else text(ctx, assets, data.battleRank, 1, 17, 114.4, 405, "#2d2d2d", 40);
  if (data.grade !== "—") stamp(data.grade === "SSS+" ? "SSSplus" : data.grade, 166.3);
  else text(ctx, assets, "—", 1, 17, 166.3, 405, "#2d2d2d", 40);
  if (data.fullBell) stamp("FB", 207.5);
  if (data.fullCombo) stamp(data.fullCombo, 250.7, data.fullCombo === "FC" ? 50 : 60);
  if (data.platinum) {
    ctx.drawImage(assets.images.get("UI_SLC_MusicSelect_pscore_base_00")!, 155.5, 310.9, 122, 52);
    counter(ctx, assets, "platinum", data.platinum.score); counter(ctx, assets, "platinumMax", data.platinum.maximum);
    ctx.save(); ctx.translate(221.5, 334); ctx.rotate(25 * Math.PI / 180); ctx.fillStyle = "#9c9686"; ctx.fillRect(-.75, -5, 1.5, 10); ctx.restore();
    if (data.platinum.starPattern !== undefined) {
      const image = assets.images.get(`UI_CMN_Platinum_Star_${data.platinum.starPattern}`)!;
      ctx.drawImage(image, 216.5 - image.width * .3, 347 - image.height * .3, image.width * .6, image.height * .6);
    } else text(ctx, assets, "—", 1, 12, 216.5, 339, "#2d2d2d");
  }
  counter(ctx, assets, "bpm", data.bpm);
  text(ctx, assets, data.designer, 2, 10, 92, 441, "#fff", 126, 10, true);
  ctx.translate(0, -13); ctx.fillStyle = "#ffae00";
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(56.55, 0); ctx.lineTo(65, 26); ctx.lineTo(0, 26); ctx.fill();
  ctx.beginPath(); ctx.moveTo(174.76, 0); ctx.lineTo(278, 0); ctx.lineTo(278, 26); ctx.lineTo(162, 26); ctx.fill();
  text(ctx, assets, `#${data.rank}`, 1, 15, 32.5, 4.5, "#202024", 52);
  text(ctx, assets, data.contribution, 1, 12, 220, 7, "#202024", 102);
}
