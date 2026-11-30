import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { ClockIcon, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import type Animated from 'react-native-reanimated';
import type { AnimatedRef } from 'react-native-reanimated';
import { chipCounts, type FilterablePlace, type PlaceFilters } from '../place-filters';
import type { PlaceMode } from '../place-modes';
import { ChipRow } from './chip-row';

type FilterChipsProps = {
  mode: PlaceMode;
  // Every place shown before filtering (saved and suggested), to count each chip's places
  places: FilterablePlace[];
  filters: PlaceFilters;
  onSelect: (id: string | null) => void;
  onOpenNowChange: (openNow: boolean) => void;
  // Passed to the row (see chip-row.tsx)
  rowRef: AnimatedRef<Animated.View>;
  className?: string;
  contentClassName?: string;
};

// "Open now 12 | All · Coffee 8 · Bakery 5 · Brunch 2 · Dessert 3", in one row that scrolls
// sideways (the places list). "Open now" can go with any kind. Only kinds with places in the
// area show (see chipCounts). Tapping the picked kind again goes back to All.
export function FilterChips({
  mode,
  places,
  filters,
  onSelect,
  onOpenNowChange,
  rowRef,
  className,
  contentClassName,
}: FilterChipsProps) {
  const counts = chipCounts(mode, places, filters);
  // Nothing to filter
  if (places.length === 0) return null;

  return (
    <ChipRow rowRef={rowRef} className={className} contentClassName={contentClassName}>
      <OpenNowChip
        count={counts.open}
        isOn={filters.openNow}
        onPress={() => onOpenNowChange(!filters.openNow)}
      />
      <View className="h-5 w-px bg-border" />
      <Chip
        mode={mode}
        label="All"
        isSelected={filters.filter === null}
        onPress={() => onSelect(null)}
      />
      {counts.kinds.map(({ filter, count }) => (
        <Chip
          key={filter.id}
          mode={mode}
          icon={filter.icon}
          label={filter.label}
          count={count}
          isSelected={filter.id === filters.filter?.id}
          onPress={() => onSelect(filter.id === filters.filter?.id ? null : filter.id)}
        />
      ))}
    </ChipRow>
  );
}

// A kind of place ("Coffee 8"), filled with the side's colour when picked
export function Chip({
  mode,
  icon,
  label,
  count,
  isSelected,
  onPress,
}: {
  mode: PlaceMode;
  icon?: LucideIcon;
  label: string;
  count?: number;
  isSelected: boolean;
  onPress: () => void;
}) {
  return (
    <ChipShell
      icon={icon}
      label={label}
      count={count}
      isOn={isSelected}
      onClass={mode.switchActive}
      onPress={onPress}
    />
  );
}

// "Open now 12": an on/off switch, green when on (Google Maps' "open" colour)
export function OpenNowChip({
  count,
  isOn,
  onPress,
}: {
  count: number;
  isOn: boolean;
  onPress: () => void;
}) {
  return (
    <ChipShell
      icon={ClockIcon}
      label="Open now"
      count={count}
      isOn={isOn}
      onClass="bg-green-600"
      onPress={onPress}
    />
  );
}

function ChipShell({
  icon,
  label,
  count,
  isOn,
  onClass,
  onPress,
}: {
  icon?: LucideIcon;
  label: string;
  count?: number;
  isOn: boolean;
  // The background while on
  onClass: string;
  onPress: () => void;
}) {
  const textColor = isOn ? 'text-white' : 'text-foreground';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: isOn }}
      className={cn(
        'h-8 flex-row items-center gap-1.5 rounded-full px-3 shadow-sm',
        isOn ? onClass : 'border border-border bg-background active:bg-accent',
      )}
    >
      {icon ? <Icon as={icon} className={cn('size-3.5', textColor)} /> : null}
      <Text className={cn('text-sm font-medium', textColor)}>{label}</Text>
      {count === undefined ? null : (
        <Text className={cn('text-xs', isOn ? 'text-white/80' : 'text-muted-foreground')}>
          {count}
        </Text>
      )}
    </Pressable>
  );
}
