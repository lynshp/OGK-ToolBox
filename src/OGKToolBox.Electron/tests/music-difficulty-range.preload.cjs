require('./character-selection.preload.cjs');
const root = 'C:\\anonymous-music-range';
const chart = (id, difficulty, levelConstant) => ({ filePath: `fixture-${id}-${difficulty}.ogkr`, difficulty, difficultyName: ['BASIC','ADVANCED','EXPERT','MASTER'][difficulty], levelConstant, exists: true });
const item = (id, title, genre, basic, master) => ({ id, title, artist: 'Anonymous', genre, origin: { packageId: 'A001' }, charts: [chart(id, 0, basic), chart(id, 3, master)] });
const items = [item(1, 'Alpha', 'Genre A', 4, Math.fround(13.7)), item(2, 'Bravo', 'Genre B', 13, 15.4), item(3, 'Charlie', 'Genre A', 5, 14), item(4, 'Delta', 'Genre B', 6, 14.5), item(5, 'Echo', 'Genre A', 2, 8), item(6, 'Foxtrot', 'Genre A', 'unknown', 'unknown'), ...Array.from({ length: 30 }, (_, index) => item(100 + index, `Filler ${index}`, 'Genre C', 1, 1))];
const summary = { gameRoot: root, musicCount: items.length, cardCount: 0, characterCount: 0, resourceCount: 0, diagnosticCount: 0, gameVersion: '1.50.0', lastScanAt: '2026-01-01T00:00:00Z' };
const snapshot = () => ({ summary, music: items, cards: [], characters: [], resources: [], diagnostics: [] });
localStorage.setItem('ogk-toolbox.game-root.v1', root);
localStorage.setItem(`ogk-player-selection:${root.toLowerCase()}`, JSON.stringify({ card: 'anonymous-card', saves: { 'anonymous-server:anonymous-card': 'anonymous-save' } }));
window.ogk.cachedScan = async () => snapshot();
window.ogk.scan = async () => snapshot();
window.ogk.librarySummary = async () => summary;
window.ogk.librarySection = async (_root, kind) => kind === 'music' ? items : [];
window.ogk.playerSaves = async () => ({
  saves: [{ id: 'anonymous-save', source: 'json', updatedAt: '2026-01-01T00:00:00Z', playerName: 'Anonymous', scope: { serverId: 'anonymous-server', cardId: 'anonymous-card' }, scores: [1,2,3].map(musicId => ({ musicId, difficulty: 3, techScore: 1003000 - musicId * 1000, fullCombo: false, fullBell: false, allBreak: false })), collections: [], inventory: { version: 1, items: [], itemsRecorded: false }, warnings: [] }],
  profiles: { cards: [{ id: 'anonymous-card', accessCode: '00000000000000000000' }], defaultCardId: 'anonymous-card', server: { id: 'anonymous-server', label: 'Anonymous' }, configurationError: '' },
  capture: { enabled: false, installed: false, status: 'anonymous', sessions: 0, canRefresh: false }
});
const start = document.startViewTransition?.bind(document);
if (start) document.startViewTransition = (...args) => { const transition = start(...args); window.__musicRangeTransition = transition.finished.catch(() => {}); return transition; };
window.__musicRangeTest = { root, count: items.length };
