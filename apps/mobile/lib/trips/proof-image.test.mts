import assert from 'node:assert/strict';
import test from 'node:test';
import jpeg from 'jpeg-js';
import { decode } from 'fast-png';
import { proofPng, readProof } from './proof-image';

test('masked proof contains only flattened opaque pixels and required PNG chunks', () => {
  const width = 48,
    height = 120;
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 10; y < 20; y++) for (let x = 0; x < width; x += 2) data[(y * width + x) * 4] = 0;
  const marker = 'SYNTHETIC-BOOKING-500';
  const original = jpeg.encode({ width, height, data, comments: [marker], exifBuffer: Buffer.from(marker) }, 100).data;
  assert.ok(original.includes(marker));
  const pixels = readProof(original.toString('base64'));
  const file = Buffer.from(proofPng(pixels, [1]), 'base64');
  assert.equal(file.includes(marker), false);
  const result = decode(file);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      assert.deepEqual(
        [...result.data.slice(p, p + 4)],
        y >= 10 && y < 20 ? [0, 0, 0, 255] : [...pixels.data.slice(p, p + 4)],
      );
    }
  }
  const chunks = [];
  let end = 8;
  while (end < file.length) {
    chunks.push(file.toString('ascii', end + 4, end + 8));
    end += 12 + file.readUInt32BE(end);
  }
  assert.equal(end, file.length);
  assert.deepEqual(chunks, ['IHDR', 'IDAT', 'IEND']);
});
