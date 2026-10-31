import type { App } from "electron";

/** Use Chromium's supported-GPU selection and driver fallback by default. */
export function configureRendering(app: Pick<App, "disableHardwareAcceleration">, args: readonly string[] = process.argv): void {
  // Keep Chromium's native command-line escape hatch for incompatible drivers.
  if (args.includes("--disable-gpu")) app.disableHardwareAcceleration();
}
