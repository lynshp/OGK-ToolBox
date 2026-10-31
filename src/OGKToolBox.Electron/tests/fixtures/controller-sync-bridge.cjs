// SYNTHETIC DATA ONLY. No ControllerHost, HID, SDK, game filesystem or network access.
const defaults = [4, 0x16, 7, 0xf0, 0x18, 0xd, 0xe, 0xf, 0xf1, 0x12, 0x28];
function createSnapshot() {
  return {
    source: { backendId: 'synthetic', connectionId: 'demo-1' }, sequence: 1, sampledAt: new Date().toISOString(), state: 'Ready', error: null,
    identity: { kind: 'Pico', displayName: 'LUXIS · 演示数据', vendorId: 0, productId: 0, firmware: 'DEMO', hardwareVersion: 1, protocolVersion: 1 },
    capabilities: { inputMonitor: true, virtualKeys: true, mode: true, basicLighting: true, picoLighting: true, hallConfiguration: true, hallCalibration: true, leverConfiguration: true, leverCalibration: true, cardReader: true, bootloader: true, keyMapping: true, reactiveLighting: true },
    inputModes: { current: 'km', options: [{ id: 'mu3', label: 'MU3IO' }, { id: 'km', label: '模拟键鼠' }] },
    input: { leftA: false, leftB: false, leftC: false, leftSide: false, leftMenu: false, rightA: false, rightB: false, rightC: false, rightSide: false, rightMenu: false, test: false, service: false, lever: 0, rawLever: 512, mappedLever: 512 },
    card: { present: false, cardType: 0, type: 'DEMO', identifier: '', readerStatusValid: true, readerState: 2, readerError: 0 },
    power: { valid: true, cableConnected: true },
    keyMapping: { valid: true, values: [...defaults], draft: [...defaults], phase: 'Idle', capturePhase: 'Inactive', slot: -1, revision: 0, sessionId: '', error: null },
    hall: { configurationValid: true, abcTravel: 20, abcRtTrigger: 0, abcRtRelease: 0, abcDead: 6, sideTravel: 20, sideRtTrigger: 0, sideRtRelease: 0, sideDead: 6, rtEnabledAbc: 0, rtEnabledSide: 0, delta: Array(8).fill(0), maxDelta: Array(8).fill(700), baseline: Array(8).fill(0), calibrationState: 0, calibrationSamples: 0 },
    lever: { calibrationMin: 100, calibrationMax: 900, inverted: false, sensitivity: 0, outputDeadband: 0, calibrationState: 0, pendingCalibrationMin: 0, pendingCalibrationMax: 0, leftNoise: 0, rightNoise: 0 },
    deviceConfig: { valid: true, brightness: 173, groundColor: [255, 122, 69], sideColor: [109, 93, 251], cabPreset: 1, cabGameMapping: true, cabReactive: true, inputMode: 0, isKmMode: true, capabilities: 255, protocolSupported: true },
    operation: null, canWrite: true, readbackComplete: true, deviceConfigRevision: 1, hallConfigRevision: 1
  };
}
function createDemoBridge(onSnapshot = () => {}, onStatus = () => {}) {
  let snapshot = createSnapshot(), serial = 0, restore = false, auto = true;
  const writes = [], renewals = [], timers = new Set();
  const clone = value => JSON.parse(JSON.stringify(value));
  const later = (fn, ms = 240) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
  const status = () => ({ state: 'ready', selectedBackendId: 'synthetic', backends: [{ id: 'synthetic', label: 'LUXIS · 演示数据', kind: snapshot.identity.kind, connected: snapshot.identity.kind !== 'Unknown', selected: true, state: 'ready' }] });
  const emit = () => { snapshot.sequence++; snapshot.sampledAt = new Date().toISOString(); onSnapshot(clone(snapshot)); };
  const result = (name, state = 'Accepted', message = '演示会话：非真实硬件确认') => ({ commandId: `demo-${serial}`, status: state, message, snapshot: clone(snapshot) });
  const log = (name, args) => writes.push({ name, args: clone(args) });
  const km = () => snapshot.keyMapping;
  const idle = (message, error = null) => {
    Object.assign(km(), { phase: 'Idle', capturePhase: 'Inactive', slot: -1, sessionId: '', error });
    snapshot.canWrite = true;
    snapshot.operation = { id: `demo-${serial}`, name: snapshot.operation?.name ?? 'mapping-start', status: error ? 'Failed' : 'Verified', message, startedAt: new Date().toISOString() }; emit();
  };
  const end = () => { km().phase = 'Ending'; km().capturePhase = 'Inactive'; emit(); if (auto) later(() => idle('演示：映射回读已确认')); };
  const save = () => { snapshot.operation = { id: `demo-${serial}`, name: restore ? 'mapping-defaults' : 'mapping-finish', status: 'Accepted', message: '演示：等待回读', startedAt: new Date().toISOString() }; km().phase = 'Saving'; km().capturePhase = 'Inactive'; emit(); if (auto) later(() => { km().values = [...km().draft]; km().revision++; end(); }); };
  const valid = id => km() && id === km().sessionId && !!id;
  const summary = { gameRoot: 'SYNTHETIC-DEMO', gameVersion: 'DEMO', title: '演示数据', musicCount: 0, cardCount: 0, characterCount: 0, resourceCount: 0, diagnosticCount: 0, lastScanAt: new Date().toISOString(), packages: [] };
  const scan = { summary, music: [], cards: [], characters: [], resources: [], diagnostics: [] };
  let keyboard = false;
  const config = () => ({ diagnostics: [], mods: [], files: [{ kind: 'SegaTools', exists: true, path: 'DEMO/segatools.ini', contentHash: 'demo', entries: [
    { section: 'io4', key: 'keyboard', value: keyboard ? '1' : '0' }, { section: 'io4', key: 'mouse', value: keyboard ? '1' : '0' }, { section: 'mu3io', key: 'path', value: keyboard ? '' : 'NYAGEKI_IO.dll' }
  ] }] });
  const bridge = {
    controllerSnapshot: async () => clone(snapshot), controllerStatus: async () => status(),
    controllerMappingStart: async (restoreDefaults = false) => {
      log('mapping-start', [restoreDefaults]); serial++; restore = restoreDefaults;
      Object.assign(km(), { phase: 'Starting', sessionId: `demo-session-${serial}`, capturePhase: 'Inactive', slot: -1, draft: [...km().values], revision: 0, error: null });
      snapshot.operation = { id: `demo-${serial}`, name: 'mapping-start', status: 'Accepted', message: '演示：等待暂停', startedAt: new Date().toISOString() }; snapshot.canWrite = false; emit();
      if (auto) later(() => {
        if (km().phase !== 'Starting') return;
        if (restore) { km().draft = [...defaults]; save(); }
        else { km().phase = 'Editing'; km().capturePhase = 'Controller'; emit(); }
      });
      return result('mapping-start');
    },
    controllerMappingTarget: async (id, usage, pressed) => {
      log('mapping-target', [id, usage, pressed]);
      if (!valid(id) || km().phase !== 'Editing') return result('mapping-target', 'Rejected');
      if (pressed && km().capturePhase === 'Target') { km().draft[km().slot] = usage; km().revision++; km().capturePhase = 'WaitingForRelease'; }
      if (!pressed && km().capturePhase === 'WaitingForRelease') { km().capturePhase = 'Controller'; km().slot = -1; }
      emit(); return result('mapping-target');
    },
    controllerMappingFinish: async id => { log('mapping-finish', [id]); if (!valid(id)) return result('', 'Rejected'); save(); return result('mapping-finish'); },
    controllerMappingCancel: async id => { log('mapping-cancel', [id]); if (!valid(id)) return result('', 'Rejected'); km().draft = [...km().values]; km().phase = 'Ending'; km().capturePhase = 'Inactive'; emit(); if (auto) later(() => idle('演示：已取消草稿')); return result('mapping-cancel'); },
    controllerMappingRenew: async id => { renewals.push(id); return result('mapping-renew', valid(id) ? 'Accepted' : 'Rejected'); },
    controllerReleaseAll: async () => result('release-all'),
    controllerSetPicoLighting: async request => {
      log('lighting', [request]); Object.assign(snapshot.deviceConfig, { brightness: request.brightness, groundColor: [request.groundR, request.groundG, request.groundB], sideColor: [request.sideR, request.sideG, request.sideB], cabPreset: request.cabPreset, cabGameMapping: request.cabGameMapping });
      if (request.cabReactive !== undefined) snapshot.deviceConfig.cabReactive = request.cabReactive;
      snapshot.deviceConfigRevision++; emit(); return result('lighting', 'Verified');
    },
    controllerSetBrightness: async value => { log('brightness', [value]); snapshot.deviceConfig.brightness = value; snapshot.deviceConfigRevision++; emit(); return result('brightness', 'Verified'); },
    controllerSetInputMode: async value => { log('mode', [value]); snapshot.inputModes.current = value; snapshot.deviceConfig.isKmMode = value === 'km'; emit(); return result('mode', 'Verified'); },
    controllerVirtualKey: async (...args) => { log('virtual-key', args); return result('virtual-key'); },
    controllerRescan: async () => { log('rescan', []); return result('rescan'); },
    controllerBootloader: async () => { log('bootloader', []); return result('bootloader'); },
    gameRunningProcesses: async () => [], inspectConfiguration: async () => config(),
    scan: async () => scan, cachedScan: async () => scan, librarySummary: async () => summary, librarySection: async () => [],
    prepareGameLauncher: async () => ({ fileName: 'DEMO — no file written' }),
    setUiScale: async n => n, getVersion: async () => '1.1.10', isWindowMaximized: async () => false,
    machineProfiles: async () => ({ machines: [], activeMachineId: '', cards: [], virtualCard: { path: '', cardId: '', accessCode: '' }, configurationError: '' }),
    playerSaves: async () => ({ saves: [], profiles: { cards: [], defaultCardId: '', configurationError: '' }, capture: { enabled: false, installed: false, status: '', sessions: 0, canRefresh: false } }),
    getUpdateStatus: async () => ({ state: 'idle', currentVersion: '1.1.10' }),
    packageManifest: async () => ({ schemaVersion: 1, optionPackages: [], mods: [], checkedAt: new Date().toISOString() }),
    optionPackages: async () => ({ exists: false, packages: [] })
  };
  const api = {
    writes, renewals, bridge, snapshot: () => clone(snapshot), status,
    setAuto(value) { auto = value; },
    patch(changes) { for (const [key, value] of Object.entries(changes)) snapshot[key] = value && typeof value === 'object' && !Array.isArray(value) ? { ...snapshot[key], ...clone(value) } : value; emit(); onStatus(status()); },
    physical(slot) { if (km()?.phase === 'Editing' && km().capturePhase === 'Controller') { km().slot = slot; km().capturePhase = 'Target'; emit(); } },
    stage(phase, capturePhase = 'Inactive') { Object.assign(km(), { phase, capturePhase }); emit(); },
    setKeyboard(value) { keyboard = value; },
    legacy(kind) {
      for (const timer of timers) clearTimeout(timer); timers.clear(); snapshot = createSnapshot();
      snapshot.identity.kind = kind; delete snapshot.keyMapping; delete snapshot.power;
      delete snapshot.capabilities.keyMapping; delete snapshot.capabilities.reactiveLighting; delete snapshot.deviceConfig.cabReactive;
      delete snapshot.card.readerStatusValid; delete snapshot.card.readerState; delete snapshot.card.readerError;
      if (kind !== 'Pico') {
        Object.assign(snapshot.capabilities, { virtualKeys: false, basicLighting: false, picoLighting: false, hallConfiguration: false, hallCalibration: false, leverConfiguration: false, leverCalibration: kind === 'SimGEKI', cardReader: false, bootloader: false });
        snapshot.deviceConfig.isKmMode = false;
      }
      writes.length = 0; renewals.length = 0; emit(); onStatus(status());
    },
    reset() { for (const timer of timers) clearTimeout(timer); timers.clear(); snapshot = createSnapshot(); writes.length = 0; renewals.length = 0; emit(); onStatus(status()); },
    close() { for (const timer of timers) clearTimeout(timer); timers.clear(); }
  };
  return api;
}
module.exports = { createSnapshot, createDemoBridge, defaults };
