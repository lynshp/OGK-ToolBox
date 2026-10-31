export type Point = { x: number; y: number };
export type CounterProfile = {
  position: Point & { sx: number; sy: number }; pivot: Point; rect: Point;
  image: string; color: { r: number; g: number; b: number; a: number }; align: number;
  size: Point; sign: Point; spacing: number; commaY: number; commaPadding: number;
  decimalScale: Point; decimalY: number; dotY: number; dotPadding: number; decimalSpacing: number;
  flags: number; offsets: Point[]; rightOffset: number;
};

// Preserve the source counter's whole grid cells. Cropping punctuation changes
// its advance and baseline, even when the visible dot itself is very small.
export function gameCounterLayout(profile: CounterProfile, value: string) {
  const f = profile, figures = Array.from(value).map(c => c === "+" ? 10 : c === "," ? 11 : c === "-" ? 12 : c === "." ? 13 : Number(c));
  let size = f.size, spacing = f.spacing, width = 0;
  const height = Math.max(f.size.y, f.sign.y);
  figures.forEach((figure, index) => {
    if (figure === 10 || figure === 12) width += f.sign.x + spacing;
    else if (figure === 13) {
      width += f.sign.x + 2 * f.dotPadding;
      size = { x: f.size.x * f.decimalScale.x, y: f.size.y * f.decimalScale.y };
      if (!(f.flags & 32)) spacing = f.decimalSpacing;
      width += spacing;
    } else if (figure === 11) width += f.sign.x + 2 * f.commaPadding + spacing;
    else { width += size.x; if (index < figures.length - 1) width += spacing; }
  });
  const alignX = f.align === 0 ? .5 : f.align === 1 ? 0 : 1;
  const vectorX = (f.pivot.x - .5) * f.rect.x + alignX * width;
  const vectorY = (f.pivot.y - .5) * f.rect.y + .5 * height;
  let cursor = -vectorX;
  const difference = f.size.y - f.sign.y;
  const digitBottom = difference >= 0 ? -vectorY : -vectorY - .5 * difference;
  const signBottom = difference >= 0 ? -vectorY + .5 * difference : -vectorY;
  size = f.size; spacing = f.spacing;
  let decimalOffset = 0;
  const quads: { cell: number; x0: number; x1: number; top: number; bottom: number }[] = [];
  for (const figure of figures) {
    let padding = 0, x0: number, x1: number, top: number, bottom: number, end: number;
    if (figure === 10 || figure === 12) {
      x0 = cursor; x1 = end = cursor + f.sign.x; top = f.sign.y + signBottom; bottom = signBottom;
    } else if (figure === 13) {
      cursor += f.dotPadding; x0 = cursor; padding = f.dotPadding; x1 = end = cursor + f.sign.x;
      top = f.sign.y + signBottom; bottom = signBottom + f.dotY;
      size = { x: f.size.x * f.decimalScale.x, y: f.size.y * f.decimalScale.y };
      decimalOffset = f.decimalY;
      if (!(f.flags & 32)) spacing = f.decimalSpacing;
    } else if (figure === 11) {
      cursor += f.commaPadding; padding = f.commaPadding; x0 = cursor; x1 = end = cursor + f.sign.x;
      top = f.sign.y + signBottom + f.commaY; bottom = signBottom + f.commaY;
    } else {
      const offset = f.offsets[figure] ?? { x: 0, y: 0 };
      end = cursor + size.x; x0 = cursor + offset.x * size.x; x1 = end + offset.x * size.x;
      top = size.y + digitBottom + decimalOffset + offset.y * size.y;
      bottom = digitBottom + decimalOffset + offset.y * size.y;
    }
    quads.push({ cell: figure === 11 ? 13 : figure === 13 ? 12 : figure === 12 ? 11 : figure, x0, x1, top, bottom });
    cursor = end + spacing + padding;
  }
  return { width, height, vectorX, quads };
}
