import { chartEffectTextureVariants, tintChartEffectPixels } from "./chart-effect-texture-pixels";

/** Closes owned ImageBitmaps and empties the cache; fallback canvases need no close. */
export function disposeChartEffectTextures(textures: Map<string, CanvasImageSource>): void {
  for (const texture of textures.values()) {
    if ("close" in texture && typeof texture.close === "function") texture.close();
  }
  textures.clear();
}

/** Await before playback. Missing images are omitted. Keys are exactly name+color.
 * On success ownership of the returned ImageBitmaps belongs to the caller.
 * Aborting after success does not dispose them; call disposeChartEffectTextures.
 */
export function prepareChartEffectTextures(images: Record<string, HTMLImageElement>, signal: AbortSignal): Promise<Map<string, CanvasImageSource>> {
  return new Promise((resolve, reject) => {
    const textures = new Map<string, CanvasImageSource>();
    let worker: Worker | undefined, settled = false;
    let workerFailure: Error | undefined;
    let rejectRequest: ((error: unknown) => void) | undefined;
    const abortError = () => signal.reason ?? new DOMException("Effect texture preparation aborted", "AbortError");
    const check = () => { if (signal.aborted) throw abortError(); };
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      worker?.terminate();
      rejectRequest?.(error);
      rejectRequest = undefined;
      if (error !== undefined) { disposeChartEffectTextures(textures); reject(error); }
      else resolve(textures);
    };
    const abort = () => finish(abortError());
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });

    const fallback = async () => {
      for (const [name, colors] of chartEffectTextureVariants) {
        check();
        const image = images[name];
        if (!image) continue;
        for (const color of colors) {
          // Readback is preparation-only; no draw-time tinting or lazy cache fill.
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          check();
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("Effect texture preparation has no 2D context");
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          for (const _ of tintChartEffectPixels(pixels.data, name, color)) {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            check();
          }
          context.putImageData(pixels, 0, 0);
          textures.set(name + color, canvas);
        }
      }
    };
    const run = async () => {
      try {
        worker = new Worker(new URL('./chart-effect-textures.worker.ts', import.meta.url), { type: 'module' });
        await new Promise<void>((done, fail) => {
          rejectRequest = fail;
          worker!.onmessage = () => { rejectRequest = undefined; done(); };
          worker!.onerror = event => {
            event.preventDefault();
            workerFailure = new Error(event.message);
            rejectRequest?.(workerFailure);
          };
          worker!.onmessageerror = () => {
            workerFailure = new Error("Effect texture worker message could not be decoded");
            rejectRequest?.(workerFailure);
          };
        });
        for (const [name, colors] of chartEffectTextureVariants) {
          check();
          if (!images[name]) continue;
          const image = await createImageBitmap(images[name]);
          if (workerFailure) { image.close(); throw workerFailure; }
          if (signal.aborted) { image.close(); check(); }
          await new Promise<void>((done, fail) => {
            rejectRequest = fail;
            worker!.onmessage = ({ data }: MessageEvent<{ key: string; image?: ImageBitmap; done?: boolean; error?: string }>) => {
              if (settled) { data.image?.close(); return; }
              if (data.image) textures.set(data.key, data.image);
              if (data.error) fail(new Error(data.error));
              else if (data.done) { rejectRequest = undefined; done(); }
            };
            try { worker!.postMessage({ name, colors, image }, [image]); }
            catch (error) { image.close(); fail(error); }
          });
        }
      } catch (error) {
        worker?.terminate();
        worker = undefined;
        rejectRequest = undefined;
        if (signal.aborted) throw error;
        disposeChartEffectTextures(textures);
        await fallback();
      }
      check();
    };
    void run().then(() => finish(), error => finish(error));
  });
}
