import { tintChartEffectPixels } from "./chart-effect-texture-pixels";

// A narrow worker scope keeps this module typecheckable with the project's DOM
// lib, without mixing the incompatible DOM and WebWorker global declarations.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ name: string; colors: string[]; image: ImageBitmap }>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};
scope.onmessage = ({ data: { name, colors, image } }) => {
  let output: ImageBitmap | undefined;
  try {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Effect texture worker has no 2D context");
    context.drawImage(image, 0, 0);
    const original = context.getImageData(0, 0, canvas.width, canvas.height);
    for (const color of colors) {
      const pixels = new ImageData(new Uint8ClampedArray(original.data), canvas.width, canvas.height);
      for (const _ of tintChartEffectPixels(pixels.data, name, color)) { /* worker runs both passes */ }
      context.putImageData(pixels, 0, 0);
      output = canvas.transferToImageBitmap();
      scope.postMessage({ key: name + color, image: output }, [output]);
      output = undefined;
    }
    scope.postMessage({ done: true });
  } catch (error) {
    output?.close();
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  } finally {
    image.close();
  }
};
scope.postMessage({ ready: true });
