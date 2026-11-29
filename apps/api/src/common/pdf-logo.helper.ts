import * as fs from 'fs';
import * as path from 'path';

const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg']);

function getAllowedAssetRoots(): string[] {
  const roots = [
    path.resolve(process.cwd(), 'assets'),
    path.resolve(process.cwd(), 'uploads'),
    path.resolve(process.cwd(), 'apps/api/assets'),
    path.resolve(process.cwd(), 'apps/api/uploads'),
    path.resolve(process.cwd(), 'apps/web/public/assets'),
  ];
  if (typeof __dirname !== 'undefined') {
    roots.unshift(
      path.resolve(__dirname, '../../assets'),
      path.resolve(__dirname, '../../../assets'),
    );
  }
  return roots;
}

function isSafeCustomLogoPath(customPath: string): boolean {
  const trimmed = customPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return false;
  }

  const ext = path.extname(trimmed).toLowerCase();
  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return false;
  }

  const resolved = path.resolve(trimmed);
  const allowedRoots = getAllowedAssetRoots();

  return allowedRoots.some((root) => {
    const rel = path.relative(root, resolved);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

/**
 * Résout le chemin local du logo circulaire officiel de la Résidence Blue
 * aussi bien en développement local, sous Jest qu'à l'intérieur du conteneur Docker.
 * Tout chemin personnalisé est restreint aux dossiers locaux d'assets/uploads autorisés.
 */
export function resolveOfficialLogoPath(customPath?: string | null): string | null {
  const safeCustom =
    customPath && isSafeCustomLogoPath(customPath) ? path.resolve(customPath.trim()) : null;

  const moduleDirCandidates =
    typeof __dirname !== 'undefined'
      ? [
          path.resolve(__dirname, '../../assets/images/logo-residence-blue.png'),
          path.resolve(__dirname, '../../../assets/images/logo-residence-blue.png'),
        ]
      : [];

  const candidates = [
    safeCustom,
    ...moduleDirCandidates,
    path.resolve(process.cwd(), 'assets/images/logo-residence-blue.png'),
    path.resolve(process.cwd(), 'apps/api/assets/images/logo-residence-blue.png'),
    path.resolve(process.cwd(), 'apps/web/public/assets/images/logo-residence-blue.png'),
  ].filter((p): p is string => Boolean(p && p.trim().length > 0));

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Continuer sur le candidat suivant
    }
  }
  return null;
}

/**
 * Dessine le logo officiel dans un document PDFKit en appliquant une découpe
 * strictement circulaire (aucun coin ni marge hors du cercle).
 */
export function drawCircularOfficialLogo(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  size: number,
  customPath?: string | null,
): boolean {
  const logoPath = resolveOfficialLogoPath(customPath);
  if (!logoPath) {
    return false;
  }

  try {
    const radius = size / 2;
    doc.save();
    doc.circle(x + radius, y + radius, radius).clip();
    doc.image(logoPath, x, y, { width: size, height: size });
    doc.restore();
    return true;
  } catch {
    return false;
  }
}
