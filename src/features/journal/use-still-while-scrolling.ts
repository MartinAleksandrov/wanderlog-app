import { useRef } from 'react';
import {
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

// How long after the last scroll event the globe stays still. Longer than the gap between events
// (about 100 ms), so it doesn't move in between.
const SETTLE_MS = 250;
// About how far into the travel part the globe ends, at most: its heading plus the globe itself
const GLOBE_BOTTOM = 400;

// Keeps the account tab's globe still while the page scrolls (redrawing it at the same time made
// the scrolling stutter) and while it's scrolled out of sight at the top (nobody sees it turn).
// The page passes on its scroll events and where the travel part is; the globe reads `stillUntil`
// before each frame. Refs, not state: nothing has to render again when they change.
export function useStillWhileScrolling() {
  const { width } = useWindowDimensions();
  const stillUntil = useRef(0);
  // Where the travel part starts on the page
  const top = useRef(0);
  return {
    stillUntil,
    onLayout: (event: LayoutChangeEvent) => {
      top.current = event.nativeEvent.layout.y;
    },
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const isGone =
        event.nativeEvent.contentOffset.y > top.current + Math.min(width, GLOBE_BOTTOM);
      stillUntil.current = isGone ? Infinity : performance.now() + SETTLE_MS;
    },
  };
}
