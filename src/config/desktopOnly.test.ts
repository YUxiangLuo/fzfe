/// <reference types="bun-types" />

import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const PROJECT_ROOT = resolve(import.meta.dir, '../..');
const APP_ROOTS = ['src', 'public'];
const APP_EXTENSIONS = new Set(['.ts', '.tsx', '.css', '.html']);
const ENTRY_HTML = ['index.html', 'login.html', 'exp.html', 'teacher.html', 'admin.html'];
const ENTRY_CSS = [
  'src/views/login/login.css',
  'src/views/shiyan/shiyan.css',
  'src/views/teacher-new/teacher.css',
  'src/views/admin-new/admin.css',
];
const OPERATION_MANUALS = [
  'public/operation-manuals/admin.html',
  'public/operation-manuals/assistant.html',
  'public/operation-manuals/teacher.html',
];

const walk = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

const applicationFiles = APP_ROOTS
  .flatMap((directory) => walk(join(PROJECT_ROOT, directory)))
  .filter((path) => APP_EXTENSIONS.has(extname(path)))
  .filter((path) => !path.endsWith('.test.ts') && !path.endsWith('.test.tsx'));

const findFilesMatching = (pattern: RegExp): string[] => applicationFiles
  .filter((path) => pattern.test(readFileSync(path, 'utf8')))
  .map((path) => relative(PROJECT_ROOT, path));

describe('desktop-only frontend contract', () => {
  it('contains no viewport breakpoints or device-specific layout branches', () => {
    const forbiddenPatterns = [
      /\b(?:sm|md|lg|xl|2xl|max-sm|max-md|max-lg|max-xl):(?=\S)/,
      /\b(?:xs|sm|md|lg|xl|xxl)=\{/,
      /Grid\.useBreakpoint\(/,
      /@media\s*\([^)]*(?:min|max)-width/i,
      /\b(?:isMobile|isTablet|mobileMenuOpen|mobileNavPanel)\b/,
      /Android\|webOS\|iPhone\|iPad\|iPod\|BlackBerry\|IEMobile/,
    ];

    for (const pattern of forbiddenPatterns) {
      expect(findFilesMatching(pattern), `forbidden desktop-layout pattern: ${pattern}`).toEqual([]);
    }
  });

  it('does not publish mobile viewport metadata', () => {
    for (const file of ENTRY_HTML) {
      expect(readFileSync(join(PROJECT_ROOT, file), 'utf8')).not.toContain('name="viewport"');
    }
    expect(findFilesMatching(/<meta\s+name=["']viewport["']/i)).toEqual([]);
  });

  it('pins every application entry to the 1280px desktop canvas', () => {
    for (const file of ENTRY_CSS) {
      const css = readFileSync(join(PROJECT_ROOT, file), 'utf8');
      expect(css, file).toContain('min-width: 1280px');
      expect(css, file).toContain('--breakpoint-*: initial;');
    }
    for (const file of OPERATION_MANUALS) {
      expect(readFileSync(join(PROJECT_ROOT, file), 'utf8'), file)
        .toContain('min-width: 1280px');
    }

    const header = readFileSync(
      join(PROJECT_ROOT, 'src/views/shiyan/components/Header.tsx'),
      'utf8',
    );
    const particleBackground = readFileSync(
      join(PROJECT_ROOT, 'src/views/login/components/ParticleBackground.tsx'),
      'utf8',
    );
    expect(header).toContain('fixed inset-x-0 top-0');
    expect(header).toContain('min-[1280px]:not-sr-only');
    expect(header).toContain('min-[1280px]:flex-none');
    expect(particleBackground).toContain('Math.max(window.innerWidth, DESKTOP_MIN_WIDTH)');
    expect(particleBackground).toContain('Math.max(window.innerHeight, DESKTOP_MIN_HEIGHT)');
  });

  it('documents the unsupported devices and minimum desktop viewport', () => {
    const readme = readFileSync(join(PROJECT_ROOT, 'README.md'), 'utf8');
    expect(readme).toContain('仅支持桌面浏览器');
    expect(readme).toContain('1280 × 720');
    expect(readme).toContain('不支持手机、Pad');
  });
});
