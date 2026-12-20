import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Рендерит OG-обложки из SVG в PNG 1200×630.
const targets = [
  ['og-default', '../public/og-default.svg', '../public/og-default.png'],
  ['og-pastila3d', '../public/og-pastila3d.svg', '../public/og-pastila3d.png'],
];

for (const [name, src, dst] of targets) {
  const source = fileURLToPath(new URL(src, import.meta.url));
  const target = fileURLToPath(new URL(dst, import.meta.url));
  const svg = await readFile(source);
  const png = await sharp(svg, { density: 144 })
    .resize(1200, 630)
    .png({ compressionLevel: 9 })
    .toBuffer();
  await sharp(png).toFile(target);
  const { width, height } = await sharp(target).metadata();
  console.log(`OG image ${name}: ${target} (${width}×${height})`);
}
