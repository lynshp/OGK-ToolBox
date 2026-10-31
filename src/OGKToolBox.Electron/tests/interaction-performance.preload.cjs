require('./mod-download-state.preload.cjs');
const getManifest = window.ogk.packageManifest;
window.ogk.packageManifest = async () => {
  const manifest = await getManifest();
  manifest.mods.push(...Array.from({ length: 60 }, (_, index) => ({ id: `Fixture${index}`, chineseName: `Fixture${index}`, version: '2.0', kind: 'BepInEx', size: 100, asset: `Fixture${index}.dll` })));
  return manifest;
};
const metrics = { styleReads: 0, longTasks: [], frames: [] };
const readStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = (...args) => { metrics.styleReads++; return readStyle(...args); };
const observer = new PerformanceObserver(list => metrics.longTasks.push(...list.getEntries().map(entry => entry.duration)));
observer.observe({ type: 'longtask', buffered: false });
let sampling = false, previous = 0, frame;
const sample = time => { if (previous) metrics.frames.push(time - previous); previous = time; if (sampling) frame = requestAnimationFrame(sample); };
window.__interactionProbe = {
  start() { metrics.styleReads = 0; metrics.longTasks = []; metrics.frames = []; sampling = true; previous = 0; frame = requestAnimationFrame(sample); },
  stop() { sampling = false; cancelAnimationFrame(frame); return structuredClone(metrics); }
};
