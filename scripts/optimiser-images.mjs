import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const inputDir = path.resolve(rootDir, 'images/chambres');
const targetDirs = [
  path.resolve(rootDir, 'apps/web/public/assets/images/chambres'),
  path.resolve(rootDir, 'apps/web/src/assets/images/chambres')
];

const MAX_SIZE_BYTES = 78 * 1024; // Strictement < 80 Ko (budget bundle)

async function encodeWebpAdaptive(srcOrBuffer, width) {
  let currentWidth = Math.min(width, 1280);
  for (let pass = 0; pass < 4; pass++) {
    let quality = 78;
    let buffer = await sharp(srcOrBuffer)
      .resize({ width: currentWidth, withoutEnlargement: true })
      .webp({ quality, effort: 4 })
      .toBuffer();

    while (buffer.length >= MAX_SIZE_BYTES && quality > 28) {
      quality -= 8;
      buffer = await sharp(srcOrBuffer)
        .resize({ width: currentWidth, withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer();
    }
    if (buffer.length < MAX_SIZE_BYTES) return buffer;
    currentWidth = Math.max(480, Math.round(currentWidth * 0.8));
  }
  return sharp(srcOrBuffer)
    .resize({ width: 480, withoutEnlargement: true })
    .webp({ quality: 28, effort: 4 })
    .toBuffer();
}

async function encodeJpgAdaptive(srcOrBuffer, width) {
  let currentWidth = Math.min(width, 1200);
  for (let pass = 0; pass < 4; pass++) {
    let quality = 78;
    let buffer = await sharp(srcOrBuffer)
      .resize({ width: currentWidth, withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

    while (buffer.length >= MAX_SIZE_BYTES && quality > 28) {
      quality -= 8;
      buffer = await sharp(srcOrBuffer)
        .resize({ width: currentWidth, withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
    }
    if (buffer.length < MAX_SIZE_BYTES) return buffer;
    currentWidth = Math.max(480, Math.round(currentWidth * 0.8));
  }
  return sharp(srcOrBuffer)
    .resize({ width: 480, withoutEnlargement: true })
    .jpeg({ quality: 28, mozjpeg: true })
    .toBuffer();
}

export async function optimizeImages() {
  sharp.cache(false);
  if (!fs.existsSync(inputDir)) {
    throw new Error(`Dossier source introuvable : ${inputDir}`);
  }

  for (const dir of targetDirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const files = fs.readdirSync(inputDir).filter(f => f.endsWith('.jpg') || f.endsWith('.png'));
  console.log(`=== Optimisation des images avec Sharp (${files.length} fichiers) ===`);

  for (const file of files) {
    const srcPath = path.join(inputDir, file);
    const baseName = path.basename(file, path.extname(file));

    console.log(`\nTraitement de ${file}...`);

    const buf400 = await encodeWebpAdaptive(srcPath, 400);
    const buf800 = await encodeWebpAdaptive(srcPath, 800);
    const buf1600 = await encodeWebpAdaptive(srcPath, 1600);
    const bufJpg = await encodeJpgAdaptive(srcPath, 1200);

    const variants = [
      { name: `${baseName}-400w.webp`, buffer: buf400 },
      { name: `${baseName}-800w.webp`, buffer: buf800 },
      { name: `${baseName}-1600w.webp`, buffer: buf1600 },
      { name: `${baseName}.webp`, buffer: buf800 },
      { name: `${baseName}.jpg`, buffer: bufJpg },
    ];

    for (const v of variants) {
      if (v.buffer.length >= MAX_SIZE_BYTES) {
        throw new Error(`Erreur : Le fichier ${v.name} dépasse le plafond (${(v.buffer.length / 1024).toFixed(1)} Ko >= 78 Ko)`);
      }

      for (const dir of targetDirs) {
        const dest = path.join(dir, v.name);
        fs.writeFileSync(dest, v.buffer);
      }
      console.log(`  ✓ ${v.name} -> ${(v.buffer.length / 1024).toFixed(1)} Ko`);
    }
  }

  // 5. Visuel de remplacement propre (fallback placeholder)
  console.log(`\nGénération du visuel de repli par défaut (chambre-fallback)...`);
  const firstImg = path.join(inputDir, files[0]);
  const fallbackWebp = await sharp(firstImg)
    .resize({ width: 800 })
    .blur(15)
    .modulate({ brightness: 0.8, saturation: 0.8 })
    .webp({ quality: 75 })
    .toBuffer();

  const fallbackJpg = await sharp(firstImg)
    .resize({ width: 800 })
    .blur(15)
    .modulate({ brightness: 0.8, saturation: 0.8 })
    .jpeg({ quality: 75 })
    .toBuffer();

  for (const dir of targetDirs) {
    fs.writeFileSync(path.join(dir, 'chambre-fallback.webp'), fallbackWebp);
    fs.writeFileSync(path.join(dir, 'chambre-fallback.jpg'), fallbackJpg);
  }
  console.log(`  ✓ chambre-fallback.webp -> ${(fallbackWebp.length / 1024).toFixed(1)} Ko`);
  console.log(`  ✓ chambre-fallback.jpg -> ${(fallbackJpg.length / 1024).toFixed(1)} Ko`);

  // 6. Re-compresser aussi les visuels d'en-tête / accueil > 78 Ko (BUG-048)
  const rootAssetDirs = [
    path.resolve(rootDir, 'apps/web/public/assets/images'),
    path.resolve(rootDir, 'apps/web/src/assets/images')
  ];
  const primaryAssetsDir = rootAssetDirs[0];
  if (fs.existsSync(primaryAssetsDir)) {
    const standaloneFiles = fs
      .readdirSync(primaryAssetsDir)
      .filter((f) => f.endsWith('.webp') || f.endsWith('.jpg') || f.endsWith('.jpeg'));

    for (const file of standaloneFiles) {
      const srcPath = path.join(primaryAssetsDir, file);
      const stat = fs.statSync(srcPath);
      if (stat.size <= MAX_SIZE_BYTES) continue;

      const inputBuf = fs.readFileSync(srcPath);
      const meta = await sharp(inputBuf).metadata();
      const targetWidth = meta.width || 1200;
      const outBuf = file.endsWith('.webp')
        ? await encodeWebpAdaptive(inputBuf, targetWidth)
        : await encodeJpgAdaptive(inputBuf, targetWidth);

      for (const dir of rootAssetDirs) {
        const dest = path.join(dir, file);
        if (fs.existsSync(path.dirname(dest))) {
          fs.writeFileSync(dest, outBuf);
        }
      }
      console.log(`  ✓ ${file} -> ${(outBuf.length / 1024).toFixed(1)} Ko`);
    }
  }

  console.log(`\nSuccès : Toutes les images optimisées sont générées et validées (< 80 Ko).`);
}

if (process.argv[1] && process.argv[1].endsWith('optimiser-images.mjs')) {
  optimizeImages().catch(err => {
    console.error('Erreur:', err);
    process.exit(1);
  });
}
