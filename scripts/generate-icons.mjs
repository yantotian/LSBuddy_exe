import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = {
  publicIcons: path.join(ROOT, 'public', 'icons'),
};
fs.mkdirSync(OUT.publicIcons, { recursive: true });

async function makeIcon(size, maskable) {
  const base = sharp(path.join(ROOT, 'front.png')).resize(size, size, { fit: 'contain', background: '#8B1E1E' });
  if (maskable) {
    base.extend({ top: 0, bottom: 0, left: 0, right: 0, background: { r: 139, g: 30, b: 30, alpha: 1 } });
  }
  const buf = await base.png().toBuffer();
  return buf;
}

async function main() {
  const apple180 = await makeIcon(180, false);
  const mask192 = await makeIcon(192, true);
  const mask512 = await makeIcon(512, true);
  const pub512 = await makeIcon(512, false);
  const pub192 = await makeIcon(192, false);
  await sharp(apple180).png().toFile(OUT.publicIcons + '/apple-touch-icon.png');
  await sharp(mask192).png().toFile(OUT.publicIcons + '/maskable-192.png');
  await sharp(mask512).png().toFile(OUT.publicIcons + '/maskable-512.png');
  await sharp(pub512).png().toFile(OUT.publicIcons + '/icon-512.png');
  await sharp(pub192).png().toFile(OUT.publicIcons + '/icon-192.png');
  console.log('icons generated');
}

main();
