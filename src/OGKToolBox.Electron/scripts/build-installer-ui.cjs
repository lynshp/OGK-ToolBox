const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const directory = path.resolve(__dirname, '../build/installer-ui');
const source = path.join(directory, 'ogk-installer-ui.c');
const binary = path.join(directory, 'OGKInstallerUi.dll');
const compilerIndex = process.argv.indexOf('--compiler');
const compiler = compilerIndex >= 0 ? process.argv[compilerIndex + 1] : process.env.OGK_NSIS_C_COMPILER;
if (!compiler) throw new Error('Pass --compiler <x86 tcc.exe> or set OGK_NSIS_C_COMPILER. See build/installer-ui/README.md.');
execFileSync(compiler, ['-shared', '-o', binary, source, '-luser32', '-lgdi32'], { stdio: 'inherit' });
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const data = fs.readFileSync(binary);
if (data.readUInt16LE(data.readUInt32LE(0x3c) + 4) !== 0x14c) throw new Error('NSIS requires an x86 DLL.');
fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
  sourceSha256: hash(source), binarySha256: hash(binary), compiler: 'TinyCC 0.9.27 x86',
}, null, 2) + '\n');
console.log('Built x86 Unicode installer UI plug-in and recorded source/binary hashes.');
