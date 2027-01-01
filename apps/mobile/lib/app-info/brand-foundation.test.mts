import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import appConfig from '../../app.json' with { type: 'json' };
import { theme } from '../design/theme';

test('maps semantic mobile tokens to the approved Ledger Memory Chit palette', () => {
  const { color } = theme;

  assert.equal(color.chit.coral, '#FF6258');
  assert.equal(color.chit.actionCoral, '#C9433B');
  // v3 approved canvas (#fff8ee in reference/v3.css).
  assert.equal(color.chit.receiptCream, '#FFF8EE');
  assert.equal(color.chit.paperWhite, '#FFFFFF');
  assert.equal(color.chit.ledgerInk, '#22242A');
  assert.equal(color.chit.softGray, '#F2F3F5');
  assert.equal(color.chit.clearGreen, '#168A5B');
  assert.equal(color.chit.alertRed, '#D83A45');
  assert.equal(color.chit.infoBlue, '#3478D4');
  assert.equal(color.chit.ticketYellow, '#FFC845');

  assert.equal(color.primary, color.chit.coral);
  assert.equal(color.onPrimary, color.chit.paperWhite);
  assert.equal(color.brandAccent, color.chit.coral);
  assert.equal(color.actionPrimary, color.chit.actionCoral);
  assert.equal(color.onActionPrimary, color.chit.paperWhite);
  assert.equal(color.uiAccent, color.chit.coral);
  assert.equal(color.uiAccentSoft, color.chit.coralSoft);
  assert.equal(color.bg, color.chit.receiptCream);
  assert.equal(color.surface, color.chit.paperWhite);
  assert.equal(color.surfaceSunken, color.chit.softGray);
  assert.equal(color.memorySurface, color.chit.receiptCream);
  assert.equal(color.ledgerSurface, color.chit.paperWhite);
  assert.equal(color.shellHighest, color.chit.ledgerInk);
  assert.equal(color.textStrong, color.chit.ledgerInk);
  assert.equal(color.textLink, color.chit.infoBlue);
  assert.equal(color.info, color.chit.infoBlue);
  assert.equal(color.success, color.chit.clearGreen);
  assert.equal(color.danger, color.chit.alertRed);
  // Small monetary text uses darker semantic shades; brand/state fills remain unchanged.
  assert.equal(color.credit, color.green[600]);
  assert.equal(color.debit, color.red[600]);
  assert.notEqual(color.brandAccent, color.success, 'Coral should not double as completion state');
  assert.notEqual(color.brandAccent, color.danger, 'Coral should not double as alert/unpaid state');
});

test('uses Chit icon metadata while keeping existing infrastructure identifiers stable', () => {
  assert.equal(appConfig.expo.name, '칫 Chit');
  assert.equal(appConfig.expo.slug, 'i-um');
  assert.equal(appConfig.expo.scheme, 'ium');
  assert.equal(appConfig.expo.ios?.bundleIdentifier, 'com.twotwobread.ium.staging');
  assert.equal(appConfig.expo.android?.package, 'com.twotwobread.ium');
});

test('login entry screen uses the formal Chit brand name', () => {
  const source = readMobileSourceText('app/login.tsx');

  assert.match(source, />칫 Chit<\/Text>/);
  assert.doesNotMatch(source, />이음<\/Text>/);
});

test('brand SVG sources use the clean Ledger Memory wordmark direction', () => {
  const brandSvgs = ['logo-mark.svg', 'logo-wordmark.svg', 'logo-wordmark-dark.svg'];

  for (const assetName of brandSvgs) {
    const source = readMobileAssetText(`assets/brand/${assetName}`);
    assert.doesNotMatch(source, /이음|i-um|linked-ring/i, `${assetName} should not contain old brand copy`);
    assert.doesNotMatch(
      source,
      /#098563|#0e9c72|#7CE0BE|#C8FF00/i,
      `${assetName} should not contain retired green/lime colors`,
    );
    assert.match(source, /chit|칫/i, `${assetName} should include the Chit mark`);
    assert.match(source, /#FF6258/i, `${assetName} should use Chit Coral`);
    assert.match(
      source,
      /#22242A|#FFFFFF|#FFF8EE/i,
      `${assetName} should use Ledger Ink, Paper White, or Receipt Cream`,
    );
    assert.doesNotMatch(
      source,
      /rotate\(|stroke-dasharray|stamp/i,
      `${assetName} should not use a stamp-lockup treatment`,
    );
  }
});

test('exports square production launcher assets and preserves the archived concept', () => {
  assert.deepEqual(readPngDimensions('assets/brand/chit-app-icon-imagegen-soft-3d.png'), {
    width: 1254,
    height: 1254,
  });
  assert.deepEqual(readPngDimensions('assets/icon.png'), { width: 1024, height: 1024 });
  assert.deepEqual(readPngDimensions('assets/adaptive-icon.png'), { width: 1024, height: 1024 });
});

function readMobileAssetText(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

function readMobileSourceText(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

function readPngDimensions(relativePath: string): { width: number; height: number } {
  const bytes = readFileSync(new URL(`../../${relativePath}`, import.meta.url));
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${relativePath} should be a PNG file`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('launcher and splash share the stacked route with two coral stops', () => {
  const ink = theme.color.chit.ledgerInk;
  const cream = theme.color.chit.receiptCream;
  assert.equal(appConfig.expo.android.adaptiveIcon.backgroundColor, ink);
  const launcher = readMobileAssetText('assets/brand/chit-app-icon.svg');
  const splash = readMobileAssetText('assets/brand/logo-mark.svg');
  assert.ok(launcher.includes(ink) && launcher.includes(cream));
  assert.ok(splash.includes(ink) && !splash.includes('<rect'));
  for (const svg of [
    launcher,
    splash,
    readMobileAssetText('assets/brand/logo-wordmark.svg'),
    readMobileAssetText('assets/brand/logo-wordmark-dark.svg'),
  ]) {
    assert.equal(svg.match(/<circle /g)?.length, 2);
    assert.equal(svg.split(theme.color.chit.coral).length, 3);
  }
  assert.equal(launcher.match(/<path [^>]*d="([^"]+)"/)?.[1], splash.match(/<path [^>]*d="([^"]+)"/)?.[1]);
  assert.deepEqual(readPngDimensions('assets/brand/splash.png'), { width: 1024, height: 1024 });
  assert.match(readMobileSourceText('app.config.ts'), /expo-splash-screen[\s\S]*splash.png[\s\S]*#FFF8EE/);
});

test('shared wordmark follows the brand artwork and decorative uses stay hidden', () => {
  const component = readMobileSourceText('lib/design/components/brand.tsx');
  const card = readMobileSourceText('lib/design/components/card.tsx');
  for (const name of ['logo-wordmark.svg', 'logo-wordmark-dark.svg']) {
    const path = readMobileAssetText('assets/brand/' + name).match(/<path [^>]*d="([^"]+)"/)?.[1];
    assert.ok(path && component.includes(path));
  }
  assert.match(card, /accessibilityLabel=\{decorative \? undefined : accessibilityLabel\}/);
  assert.match(card, /importantForAccessibility=\{decorative \? 'no-hide-descendants' : 'auto'\}/);
});
