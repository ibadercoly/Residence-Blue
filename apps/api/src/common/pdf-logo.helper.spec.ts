import * as fs from 'fs';
import * as path from 'path';
import PDFDocument from 'pdfkit';
import { drawCircularOfficialLogo, resolveOfficialLogoPath } from './pdf-logo.helper';

describe('pdf-logo.helper (unit & security)', () => {
  it('résout le logo circulaire officiel local dans apps/api/assets/images', () => {
    const resolved = resolveOfficialLogoPath();
    expect(resolved).toBeTruthy();
    expect(resolved!.endsWith('logo-residence-blue.png')).toBe(true);
    expect(fs.existsSync(resolved!)).toBe(true);
  });

  it('rejette les chemins personnalisés hors dossiers autorisés (path traversal / LFI)', () => {
    const maliciousPaths = [
      '../../../../etc/passwd',
      'C:\\Windows\\win.ini',
      path.resolve(process.cwd(), '../../package.json'),
      path.resolve(process.cwd(), 'apps/api/assets/images/logo-residence-blue.png\0.txt'),
      path.resolve(process.cwd(), 'apps/api/package.json'),
    ];

    for (const badPath of maliciousPaths) {
      const resolved = resolveOfficialLogoPath(badPath);
      expect(resolved).toBeTruthy();
      expect(resolved).not.toBe(path.resolve(badPath.replace(/\0/g, '')));
      expect(resolved!.endsWith('logo-residence-blue.png')).toBe(true);
    }
  });

  it('dessine le logo officiel découpé en cercle dans un document PDFKit valide', async () => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', compress: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));

    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    const rendered = drawCircularOfficialLogo(doc, 40, 38, 48);
    expect(rendered).toBe(true);
    doc.end();

    const pdf = await done;
    const raw = pdf.toString('latin1');
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(raw.trim().endsWith('%%EOF')).toBe(true);
    // Vérifie la présence d'une opération de clipping vectoriel (W n) et d'une image XObject (/Subtype /Image)
    expect(raw).toContain('/Subtype /Image');
    expect(raw).toMatch(/\bW\s+n\b/);
  });
});
