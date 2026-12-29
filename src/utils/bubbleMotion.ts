/**
 * Pure helpers for subtle chat bubble spring entry choreography and haptic feedback timing.
 */

export const BUBBLE_SPRING_STAGGER_COUNT = 6;
export const BUBBLE_REBOUND_MS = 300;
export const BUBBLE_ENTRY_DELAY_STEP_MS = 28;

export type BubbleEntryDelayClass =
  | 'msg-enter-delay-0'
  | 'msg-enter-delay-1'
  | 'msg-enter-delay-2'
  | 'msg-enter-delay-3'
  | 'msg-enter-delay-4'
  | 'msg-enter-delay-5';

export interface EntryDelayMessageLike {
  id: number;
  clientTempId?: string | null;
  pending?: boolean;
}

/**
 * Computes a short, top-to-bottom stagger step (0..5) for the most recent visible
 * messages on initial room load. Pending/optimistic messages and older history
 * always get step 0 so live sends feel instantaneous and scrolling never lags.
 */
export function getBubbleEntryDelayStep(
  index: number,
  total: number,
  isPending?: boolean,
): number {
  if (isPending || total <= 0 || index < 0 || index >= total) return 0;
  const distanceFromLatest = total - 1 - index;
  if (distanceFromLatest >= BUBBLE_SPRING_STAGGER_COUNT) return 0;
  const windowSize = Math.min(total, BUBBLE_SPRING_STAGGER_COUNT);
  return Math.max(0, windowSize - 1 - distanceFromLatest);
}

/**
 * Converts a stagger step into a CSS utility class name (no inline styles needed).
 */
export function getBubbleEntryDelayClass(step: number): BubbleEntryDelayClass {
  const clamped = Math.min(Math.max(Math.trunc(step), 0), BUBBLE_SPRING_STAGGER_COUNT - 1);
  return `msg-enter-delay-${clamped}` as BubbleEntryDelayClass;
}

/**
 * Builds a lookup map from message key (`clientTempId || String(id)`) to delay class
 * so grouped/clustered message rendering stays O(1) per bubble.
 */
export function buildBubbleEntryDelayMap(
  messages: EntryDelayMessageLike[],
): Map<string, BubbleEntryDelayClass> {
  const map = new Map<string, BubbleEntryDelayClass>();
  const total = messages.length;
  for (let i = 0; i < total; i++) {
    const msg = messages[i];
    const key = msg.clientTempId || String(msg.id);
    const step = getBubbleEntryDelayStep(i, total, msg.pending);
    if (step > 0) {
      map.set(key, getBubbleEntryDelayClass(step));
    }
  }
  return map;
}
