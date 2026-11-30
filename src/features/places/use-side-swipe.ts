import type { PlaceKind } from '@convex/schema';
import { GestureStateManager, usePanGesture } from 'react-native-gesture-handler';
import Animated, { measure, useAnimatedRef, type AnimatedRef } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { sideAfterSwipe } from './side-swipe';

// The sideways swipe on the places list. It starts only once the finger has moved 24 dp sideways,
// and gives up when it moves 16 dp up or down first, so scrolling the list isn't taken for a
// swipe. When the finger lifts, sideAfterSwipe decides whether it was far or fast enough to
// switch.
//
// A touch that starts on a row of chips is never a side swipe: the gesture fails as the finger
// goes down, so the row (an ordinary ScrollView) and the list handle it as they would without the
// swipe. Give each row one of the two refs returned here.
//
// The callbacks are worklets, on the UI thread (Gesture Handler's default with Reanimated): the
// row has to be measured and the gesture failed before the finger's next movement, which a busy
// JS thread couldn't promise. Switching sides changes React state, so it goes to the JS thread.
export function useSideSwipe(kind: PlaceKind, setKind: (kind: PlaceKind) => void) {
  const filterRowRef = useAnimatedRef<Animated.View>();
  const sortRowRef = useAnimatedRef<Animated.View>();

  function finish(translationX: number, velocityX: number) {
    const next = sideAfterSwipe(kind, translationX, velocityX);
    if (next !== kind) setKind(next);
  }

  const gesture = usePanGesture({
    activeOffsetX: [-24, 24],
    failOffsetY: [-16, 16],
    onTouchesDown: (event) => {
      'worklet';
      const y = event.changedTouches[0]?.absoluteY;
      if (y === undefined) return;
      if (isOnRow(filterRowRef, y) || isOnRow(sortRowRef, y)) {
        GestureStateManager.fail(event.handlerTag);
      }
    },
    onDeactivate: (event) => {
      'worklet';
      // Canceled: something else took the touch (the list started scrolling)
      if (event.canceled) return;
      scheduleOnRN(finish, event.translationX, event.velocityX);
    },
  });

  return { gesture, filterRowRef, sortRowRef };
}

// Whether a point this far down the screen is level with the row. The rows span the screen's
// width, so the height is all that matters. False while the row isn't there (no chips to show).
function isOnRow(rowRef: AnimatedRef<Animated.View>, y: number): boolean {
  'worklet';
  const row = measure(rowRef);
  return row !== null && y >= row.pageY && y <= row.pageY + row.height;
}
