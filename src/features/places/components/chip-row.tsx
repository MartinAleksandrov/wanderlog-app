import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import Animated, { type AnimatedRef } from 'react-native-reanimated';

type ChipRowProps = {
  children: ReactNode;
  // Where the row is on screen, for the list's side swipe to leave it alone (use-side-swipe.ts)
  rowRef: AnimatedRef<Animated.View>;
  className?: string;
  contentClassName?: string;
};

// One row of chips that scrolls sideways, inside a list that also switches sides on a sideways
// swipe. A drag on the row only ever scrolls the row (or the list, up and down).
export function ChipRow({ children, rowRef, className, contentClassName }: ChipRowProps) {
  return (
    // collapsable: Android would otherwise leave out a view that only wraps, with nothing to
    // measure
    <Animated.View ref={rowRef} collapsable={false}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className={cn('grow-0', className)}
        contentContainerClassName={cn('items-center gap-2', contentClassName)}
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
}
