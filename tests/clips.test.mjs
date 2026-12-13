import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CLIP_PART, splitParts } from '../docs/js/model.js';

test('a highlight video is cut into parts of a minute or less that cover all of it', () => {
  for (const duration of [1, 29, 30, 31, 41, 42, 95, 200, 612.7]) {
    const parts = splitParts(duration);
    assert.equal(parts[0].start, 0);
    assert.equal(parts.at(-1).end, Math.floor(duration));
    parts.forEach((p, i) => {
      assert.ok(p.end - p.start <= 60, `${duration}s: part ${i + 1} is ${p.end - p.start}s`);
      if (i) assert.equal(p.start, parts[i - 1].end, 'no gaps, no overlaps');
    });
  }
  assert.deepEqual(splitParts(200).map((p) => p.end - p.start), [30, 30, 30, 30, 30, 30, 20]);
  assert.deepEqual(splitParts(65).map((p) => p.end - p.start), [30, 35], 'a 5-second tail joins the part before it');
  assert.equal(CLIP_PART, 30);
});

test('a video of unknown length starts as one open part', () => {
  assert.deepEqual(splitParts(0), [{ start: 0, end: null }]);
});
