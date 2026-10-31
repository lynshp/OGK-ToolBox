const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function loadRenderer(name, context = {}, mocks = {}, cache = new Map()) {
  if (cache.has(name)) return cache.get(name);
  const file = path.join(__dirname, '../../src', name);
  const extra = name === 'controller-page.tsx' ? '\nexport { InputMonitor, ControllerAccordionsV2, InformationPanel, lightingFromDeviceConfig, sameLighting };' : '';
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8') + extra, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX
  }, reportDiagnostics: true });
  const errors = code.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error);
  if (errors?.length) throw new Error(ts.formatDiagnostics(errors, { getCanonicalFileName: n => n, getCurrentDirectory: () => __dirname, getNewLine: () => '\n' }));
  const exports = {}; cache.set(name, exports);
  vm.runInNewContext(code.outputText, { exports, console, ...context, require(id) {
    if (id in mocks) return mocks[id];
    if (id.endsWith('.css') || id === './pencil-icons') return new Proxy({}, { get: () => () => null });
    if (id.startsWith('./')) {
      const local = id.slice(2);
      return loadRenderer(`${local}${fs.existsSync(path.join(__dirname, '../../src', `${local}.tsx`)) ? '.tsx' : '.ts'}`, context, mocks, cache);
    }
    return require(id);
  } }, { filename: file });
  return exports;
}
module.exports = { loadRenderer };
