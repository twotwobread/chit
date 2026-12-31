import assert from 'node:assert/strict';
import test from 'node:test';
import { albumLayout } from '../home-ui/album-layout';
for (const viewport of [320, 375, 430, 820])
  test(`album pages share a center at ${viewport}px`, () => {
    const gap = 8;
    const { inset, width, stride } = albumLayout(viewport, gap);
    for (const count of [1, 2, 3, 7]) {
      const maxScroll = inset * 2 + width * count + gap * (count - 1) - viewport;
      assert.ok(Math.abs(maxScroll - (count - 1) * stride) < 1e-8);
      for (let i = 0; i < count; i++) {
        const start = inset + i * stride - i * stride;
        assert.ok(Math.abs(start + width / 2 - viewport / 2) < 1e-8);
      }
      assert.ok(inset - gap > 0);
    }
  });
