// Exactly the finite stamp/groundStamp variants in chart-player.tsx. Shader-driven
// FX_hy_00_103 and FX_hy_01_190 are deliberately not prepared.
export const chartEffectTextureVariants: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["FX_hy_00_119", ["#ffffff", "#9a82ff", "#ff83da", "#9ff4ff"]],
  ["FX_hy_00_202", ["#ffffff", "#d8fbff", "#eaffff"]],
  ["FX_hy_01_101", ["#ffffff", "#79efff", "#d8fbff"]],
  ["FX_hy_00_246", ["#ffffff", "#79efff"]],
  ["FX_hy_00_243", ["#ffffff", "#79efff"]],
  ["FX_hy_00_144", ["#ffffff", "#79efff"]],
  ["FX_hy_00_102", ["#ffffff", "#b9f8ff"]],
  ["FX_hy_00_114", ["#ffd94f"]],
  ["FX_hy_00_917", ["#fff4a6"]],
  ["FX_hy_01_103", ["#fff4a6"]],
  ["FX_hy_13_401", ["#ffd94f"]],
];

// Mutates RGBA in place. Exhaust synchronously in the worker; yield to the event
// loop between next() calls in the main-thread fallback (both pixel passes).
export function* tintChartEffectPixels(data: Uint8ClampedArray, name: string, color: string, batchPixels = 16384): Generator<void> {
  const values = new Float32Array(data.length / 4);
  let min = 1, max = 0;
  for (let start = 0; start < values.length; start += batchPixels) {
    const end = Math.min(values.length, start + batchPixels);
    for (let j = start; j < end; j++) {
      const i = j * 4;
      const value = Math.max(data[i], data[i + 1], data[i + 2]) / 255 * (data[i + 3] / 255);
      values[j] = value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    yield;
  }
  const hex = color.startsWith("#") ? color.slice(1) : "ffffff";
  // Preserve the original zero-channel/invalid-hex behavior, not CSS parsing.
  const red = parseInt(hex.slice(0, 2), 16) || 255;
  const green = parseInt(hex.slice(2, 4), 16) || 255;
  const blue = parseInt(hex.slice(4, 6), 16) || 255;
  const floor = name === "FX_hy_01_190" ? .32 : min, range = Math.max(.001, max - floor);
  for (let start = 0; start < values.length; start += batchPixels) {
    const end = Math.min(values.length, start + batchPixels);
    for (let j = start; j < end; j++) {
      const i = j * 4;
      const alpha = Math.pow(Math.max(0, (values[j] - floor) / range), 1.18);
      data[i] = red;
      data[i + 1] = green;
      data[i + 2] = blue;
      data[i + 3] = Math.round(alpha * 255);
    }
    yield;
  }
}
