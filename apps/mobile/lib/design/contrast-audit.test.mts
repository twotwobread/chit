import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { auditedContrastPairs, contrastRatio, runContrastAudit, type ContrastAuditPair } from './contrast-audit';

import { theme } from './theme';

describe('mobile contrast audit', () => {
  it('Given small navigation and financial text, When displayed on its actual surface, Then meets 4.5:1', () => {
    for (const [foreground, background] of [
      [theme.color.textMuted, theme.color.surface],
      [theme.color.textMuted, theme.color.shell],
      [theme.color.textMuted, theme.color.surfaceSunken],
      [theme.color.credit, theme.color.surface],
      [theme.color.credit, theme.color.surfaceSunken],
    ]) {
      assert.ok(contrastRatio(foreground, background) >= 4.5, `${foreground} on ${background}`);
    }
    const secondaryPairs = auditedContrastPairs.filter((pair) => pair.name.startsWith('secondary text'));
    assert.ok(secondaryPairs.every((pair) => pair.minimumRatio === 4.5));
  });
  it('keeps the active directions sheet order legible on its white section', () => {
    const sheet = readFileSync(new URL('../trip-ui/TodayDirectionsJumpSheet.tsx', import.meta.url), 'utf8');
    assert.match(sheet, /order:\s*\{[^}]*color: theme\.color\.v3\.accent\b/);
    assert.match(sheet, /pressed \? styles\.rowPressed : null/);
    assert.match(sheet, /rowPressed:\s*\{\s*backgroundColor: theme\.color\.v3\.coral\.bg\s*\}/);
    for (const background of [theme.color.v3.section, theme.color.v3.coral.bg]) {
      assert.ok(contrastRatio(theme.color.v3.accent, background) >= 4.5);
    }
  });

  it('checks v3 small text against the actual receipt, section, poster and action backgrounds', () => {
    const { v3 } = theme.color;
    for (const [foreground, background] of [
      [v3.muted, v3.canvas],
      [v3.muted, v3.section],
      [v3.accent, v3.canvas],
      [v3.button.onPrimary, v3.button.primary],
      [v3.poster.caption, v3.poster.bg],
      [v3.ledgerSettlement.slipTotal, v3.ledgerSettlement.slip],
      [v3.ledgerSettlement.emptyText, v3.canvas],
    ]) {
      assert.ok(
        auditedContrastPairs.some(
          (p) => p.foreground === foreground && p.background === background && p.minimumRatio >= 4.5,
        ),
        foreground,
      );
    }
  });

  it('computes WCAG contrast ratios for hex and alpha-over-background colors', () => {
    assert.equal(Number(contrastRatio('#22242A', '#FFFFFF').toFixed(2)), 15.51);
    assert.equal(Number(contrastRatio('rgba(34,36,42,0.72)', '#FFF8ED').toFixed(2)), 6.02);
  });

  it('keeps audited mobile text/action token pairs above their required thresholds', () => {
    const result = runContrastAudit(auditedContrastPairs);

    assert.deepEqual(result.failures, []);
    assert.ok(result.passes.length >= 6);
    assert.ok(result.passes.every((entry) => entry.ratio >= entry.minimumRatio));
  });

  it('reports failing pairs with the pair name and measured ratio', () => {
    const failingPairs: ContrastAuditPair[] = [
      { foreground: '#A7A8AD', background: '#FFFFFF', minimumRatio: 4.5, name: 'faint text on surface' },
    ];

    const result = runContrastAudit(failingPairs);

    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0]?.name, 'faint text on surface');
    assert.ok(result.failures[0]?.ratio && result.failures[0].ratio < 4.5);
  });
});
