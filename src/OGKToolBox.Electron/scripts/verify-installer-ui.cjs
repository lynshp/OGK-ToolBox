const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
function verifyInstallerUi(directory = path.resolve(__dirname, '../build/installer-ui')) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  for (const [name, key] of [['ogk-installer-ui.c', 'sourceSha256'], ['OGKInstallerUi.dll', 'binarySha256']]) {
    const data = fs.readFileSync(path.join(directory, name));
    if (createHash('sha256').update(data).digest('hex') !== manifest[key]) {
      throw new Error(`Installer UI ${name} is stale. Rebuild it with scripts/build-installer-ui.cjs.`);
    }
    if (name.endsWith('.dll') && (data.toString('ascii', 0, 2) !== 'MZ' ||
        data.readUInt16LE(data.readUInt32LE(0x3c) + 4) !== 0x14c)) {
      throw new Error('Installer UI must be an x86 Windows DLL.');
    }
  }
}
// electron-builder passes a context object; keep direct directory input for checks.
module.exports = context => verifyInstallerUi(typeof context === 'string' ? context : undefined);
if (require.main === module) { verifyInstallerUi(); console.log('Verified installer UI source and x86 binary.'); }
