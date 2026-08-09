import { describe, expect, test } from 'bun:test';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '../..');
const IMAGE_DIR = path.join(ROOT, 'public', 'images');
const imageStems = ['model1', 'model2', 'model3', 'plan1', 'plan2'] as const;

describe('teaching image delivery', () => {
  test('ships valid versioned WebP images at a bounded fraction of the PNG size', async () => {
    for (const stem of imageStems) {
      const pngPath = path.join(IMAGE_DIR, `${stem}.png`);
      const webpPath = path.join(IMAGE_DIR, `${stem}-v2.webp`);
      const [pngStats, webpStats, bytes] = await Promise.all([
        stat(pngPath),
        stat(webpPath),
        readFile(webpPath),
      ]);

      expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP');
      expect(webpStats.size).toBeLessThan(pngStats.size * 0.15);
    }
  });

  test('uses WebP sources, intrinsic dimensions, and lazy decoding in both carousels', async () => {
    const [modelSource, productionSource] = await Promise.all([
      readFile(path.join(ROOT, 'src/views/shiyan/pages/models/ScenarioIntroduction.tsx'), 'utf8'),
      readFile(path.join(ROOT, 'src/views/shiyan/pages/production/ProductionScenarioIntroduction.tsx'), 'utf8'),
    ]);
    const source = `${modelSource}\n${productionSource}`;

    for (const stem of imageStems) {
      expect(source).toContain(`/images/${stem}-v2.webp`);
    }
    expect(source.match(/type="image\/webp"/g)).toHaveLength(2);
    expect(source.match(/loading=\{index === 0 \? 'eager' : 'lazy'\}/g)).toHaveLength(2);
    expect(source.match(/decoding="async"/g)).toHaveLength(2);
    expect(source).toContain('width={image.width}');
    expect(source).toContain('height={image.height}');
  });
});
