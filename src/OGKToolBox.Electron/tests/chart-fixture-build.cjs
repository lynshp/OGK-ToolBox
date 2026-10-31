const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

// Match Vite's separate module-worker output in isolated component fixtures.
exports.buildChartFixture = async options => {
  const directory = path.dirname(options.outfile);
  await esbuild.build({ entryPoints: [path.join(__dirname, '../src/chart-effect-textures.worker.ts')], outfile: path.join(directory, 'chart-effect-textures.worker.js'), bundle: true, platform: 'browser', format: 'esm', logLevel: 'silent' });
  return esbuild.build({ ...options, format: 'esm', plugins: [...(options.plugins || []), {
    name: 'chart-fixture-worker-url',
    setup(build) {
      build.onLoad({ filter: /chart-effect-textures\.ts$/ }, args => ({
        contents: fs.readFileSync(args.path, 'utf8').replace('./chart-effect-textures.worker.ts', './chart-effect-textures.worker.js'),
        loader: 'ts', resolveDir: path.dirname(args.path)
      }));
    }
  }] });
};
