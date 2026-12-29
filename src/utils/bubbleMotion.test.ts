import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUBBLE_SPRING_STAGGER_COUNT,
  buildBubbleEntryDelayMap,
  getBubbleEntryDelayClass,
  getBubbleEntryDelayStep,
} from './bubbleMotion';

test('getBubbleEntryDelayStep cascades only the latest window and keeps pending at 0', () => {
  assert.equal(getBubbleEntryDelayStep(0, 0), 0);
  assert.equal(getBubbleEntryDelayStep(-1, 5), 0);
  assert.equal(getBubbleEntryDelayStep(5, 5), 0);

  // Small thread of 3 messages: steps 0, 1, 2 from top to bottom
  assert.deepEqual(
    [0, 1, 2].map((i) => getBubbleEntryDelayStep(i, 3)),
    [0, 1, 2],
  );

  // Pending optimistic message always enters immediately
  assert.equal(getBubbleEntryDelayStep(9, 10, true), 0);

  // Older messages outside the latest 6 window get step 0
  assert.equal(getBubbleEntryDelayStep(0, 20), 0);
  assert.equal(getBubbleEntryDelayStep(13, 20), 0);

  // Last 6 messages cascade smoothly 0..5
  const tail = [14, 15, 16, 17, 18, 19].map((i) => getBubbleEntryDelayStep(i, 20));
  assert.deepEqual(tail, [0, 1, 2, 3, 4, BUBBLE_SPRING_STAGGER_COUNT - 1]);
});

test('getBubbleEntryDelayClass clamps out-of-range values cleanly', () => {
  assert.equal(getBubbleEntryDelayClass(-4), 'msg-enter-delay-0');
  assert.equal(getBubbleEntryDelayClass(2.9), 'msg-enter-delay-2');
  assert.equal(getBubbleEntryDelayClass(99), 'msg-enter-delay-5');
});

test('buildBubbleEntryDelayMap keys by clientTempId or id and skips zero-delay entries', () => {
  const list = [
    { id: 1 },
    { id: 2 },
    { id: 3 },
    { id: 4, clientTempId: 'temp-4', pending: true },
  ];
  const map = buildBubbleEntryDelayMap(list);
  assert.equal(map.has('1'), false);
  assert.equal(map.get('2'), 'msg-enter-delay-1');
  assert.equal(map.get('3'), 'msg-enter-delay-2');
  assert.equal(map.has('temp-4'), false);
});
