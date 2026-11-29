import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { NoTripState } from '@/features/trips';
import { errorMessage } from '@/lib/error-message';
import { useMyLocation } from '@/lib/my-location';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import type { PlaceKind } from '@convex/schema';
import { useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { ChevronDownIcon, ExpandIcon } from 'lucide-react-native';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SectionList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { FadeInLeft, FadeInRight, LayoutAnimationConfig } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackToTopButton } from './components/back-to-top-button';
import { CrawlCard } from './components/crawl-card';
import { FilterChips } from './components/filter-chips';
import type { CrawlSpot } from './crawl';
import { LocationPrompt } from './components/location-prompt';
import { ModeSwitch } from './components/mode-switch';
import { PlaceCard } from './components/place-card';
import { SortChips, SortNote } from './components/sort-chips';
import { placeDetailsHref } from './place-details-href';
import { usePlaceMode } from './place-mode-context';
import type { PlaceMode } from './place-modes';
import type { PlaceSort } from './place-ranking';
import { FEW_PLACES, widerSearchArea } from './map-area';
import { sideAfterSwipe, stepBetween } from './side-swipe';
import { useTripPlaces } from './trip-places';
import { useDistanceTo } from './use-distance';
import { useMorePlaces } from './use-more-places';
import { usePlaceActions } from './use-place-actions';
import { usePlaceLists, type Row } from './use-place-lists';

// "Back to top" shows once the list is scrolled this far down (in dp): past the banner, the chips
// and a card or two
const BACK_TO_TOP_AFTER = 600;

// The third tab: the same places as the map, as a list with photos and details, for the side
// switched on at the top (sights, sweet spots or restaurants) and the filters picked (kind and
// "Open now", shared with the map). Saved ones first, then the 30 suggestions that aren't saved
// yet, and "Show more" under them adds another 30 each time. Both lists go top rated first (the
// one more people rated breaks a tie), or most reviewed first, or (in the city) closest first,
// picked with the sort chips; the pick stays when
// switching sides. Each lot of 30 is sorted on its own and added below the ones before, so new
// places show up where the button was. In the city, each card says how far the walk to it is.
// Swiping left or right on the list switches to the next or previous side, like pages; the switch
// stays above the list. Once scrolled down, a button at the bottom right goes back to the top.
export function PlacesScreen() {
  const router = useRouter();
  const { mode, setKind, filter, setFilterId, openNow, setOpenNow } = usePlaceMode();
  const { trip, area, saved, suggestions, searchArea } = useTripPlaces();
  const savedIds = new Set(saved?.flatMap((place) => place.providerPlaceId ?? []));
  const isFocused = useIsFocused();
  const more = useMorePlaces(area, trip?._id, mode.kind, savedIds, isFocused);
  const { add, confirmRemove } = usePlaceActions(trip?._id, mode.kind);
  const location = useMyLocation();
  const distanceTo = useDistanceTo(area);
  const now = useNow();
  const swipe = useSideSwipe(mode.kind, setKind);
  const slideStep = useSlideStep(mode.kind);
  const listRef = useRef<SectionList<Row>>(null);
  const backToTop = useBackToTop(mode.kind);
  const [pickedSort, setSort] = useState<PlaceSort>('rating');
  const filters = { filter, openNow };
  const lists = usePlaceLists({
    saved: saved ?? [],
    suggestions: suggestions.data ?? [],
    more,
    filters,
    pickedSort,
    distanceTo,
    now,
  });

  // The pop-up with more details. Name and photo go along so its top shows at once, and the
  // side, so its button saves to the same list.
  function openDetails(row: Row) {
    const placeId = row.suggestion?.providerPlaceId ?? row.saved?.providerPlaceId;
    if (placeId === undefined) return;
    router.push(
      placeDetailsHref({
        placeId,
        name: row.info.name,
        photoName: row.info.photoName,
        kind: mode.kind,
      }),
    );
  }

  if (trip === undefined) {
    return <ActivityIndicator className="flex-1 bg-background" />;
  }
  if (trip === null) {
    return (
      <View className="flex-1 justify-center bg-background p-6">
        <NoTripState message="Pick a city to see its museums, landmarks, cafes and restaurants here." />
      </View>
    );
  }

  const { sort, savedRows, suggestedRows, savedShown } = lists;
  const isInCity = distanceTo !== null;
  const sections = [
    { title: mode.savedTitle, data: savedShown },
    { title: mode.suggestedTitle, data: lists.suggestedShown },
  ].filter((section) => section.data.length > 0);
  const widerArea = area ? widerSearchArea(area) : null;

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ModeSwitch kind={mode.kind} onChange={setKind} className="mt-4 mb-1" />
        {/* The swipe works anywhere on the list. Scrolling it up or down, or scrolling the chips
            sideways, takes over the touch first, so those keep working as before. */}
        <GestureDetector gesture={swipe}>
          <View className="flex-1 overflow-hidden">
            {/* A new view for each side (the key), so the list starts at the top and fades in
                from the side it came from: from the right when moving on, from the left when
                going back. Not when the tab first opens (skipEntering). */}
            <LayoutAnimationConfig skipEntering>
              <Animated.View
                key={mode.kind}
                entering={(slideStep === 1 ? FadeInRight : FadeInLeft).duration(200)}
                className="flex-1"
              >
                <SectionList
                  ref={listRef}
                  sections={sections}
                  onScroll={backToTop.onScroll}
                  // Where the list is, about 10 times a second: plenty for showing the button
                  scrollEventThrottle={100}
                  keyExtractor={(row) => row.key}
                  stickySectionHeadersEnabled={false}
                  // Every card on the list asks for its photo, and each one is a paid Google
                  // request, so only the cards near the screen are on it: what's shown plus 2
                  // screens' worth above and below (windowSize 5, counted in screens; the
                  // default 21 put every card of a 30-place search on the list as soon as the tab
                  // opened). Those 2 screens ahead (about 5 cards) are why photos are already
                  // there when someone scrolls at a reading pace: each card starts loading well
                  // before it scrolls into view. The first render covers the first screen (the
                  // section title counts as an item).
                  initialNumToRender={4}
                  windowSize={5}
                  contentContainerClassName="gap-3 px-4 pb-10"
                  ListHeaderComponent={
                    <View className="gap-3 pt-3">
                      <ModeBanner mode={mode} destination={trip.destination} />
                      {location.access === 'ask' ? (
                        <LocationPrompt onPress={() => void location.enable()} />
                      ) : null}
                      <FilterChips
                        mode={mode}
                        places={[...savedRows, ...suggestedRows]}
                        filters={filters}
                        onSelect={setFilterId}
                        onOpenNowChange={setOpenNow}
                        // Full width, so the chips scroll from edge to edge
                        className="-mx-4"
                        contentClassName="px-4 py-1"
                      />
                      {savedRows.length + suggestedRows.length > 0 ? (
                        <SortChips
                          mode={mode}
                          sort={sort}
                          isInCity={isInCity}
                          onChange={setSort}
                          className="-mx-4"
                          contentClassName="px-4 py-1"
                        />
                      ) : null}
                      <CrawlCard
                        mode={mode}
                        spots={crawlSpots(savedShown, isInCity)}
                        start={isInCity ? location.coords : null}
                      />
                    </View>
                  }
                  renderSectionHeader={({ section }) => (
                    <View className="flex-row items-center justify-between gap-2 pt-3">
                      <Text className="text-sm font-semibold text-muted-foreground uppercase">
                        {section.title}
                      </Text>
                      <SortNote sort={sort} />
                    </View>
                  )}
                  renderItem={({ item }) => (
                    <PlaceCard
                      place={item.info}
                      mode={mode}
                      isSaved={item.saved !== undefined}
                      showDistance={isInCity}
                      openStatus={item.status}
                      onToggle={() => {
                        if (item.saved) confirmRemove(item.saved);
                        else if (item.suggestion) void add(item.suggestion);
                      }}
                      onPress={() => openDetails(item)}
                    />
                  )}
                  ListFooterComponent={
                    <ListFooter
                      mode={mode}
                      suggestions={suggestions}
                      more={more}
                      onSearchWider={widerArea ? () => searchArea(widerArea) : undefined}
                      widerKm={widerArea ? Math.round(widerArea.widthMeters / 1000) : 0}
                    />
                  }
                />
              </Animated.View>
            </LayoutAnimationConfig>
            {backToTop.isShown ? (
              <BackToTopButton
                onPress={() =>
                  listRef.current?.getScrollResponder()?.scrollTo({ y: 0, animated: true })
                }
              />
            ) : null}
          </View>
        </GestureDetector>
      </SafeAreaView>
    </View>
  );
}

// The sideways swipe on the list. It starts only once the finger has moved 24 dp sideways, and
// gives up when it moves 16 dp up or down first, so scrolling the list isn't taken for a swipe.
// When the finger lifts, sideAfterSwipe decides whether it was far or fast enough to switch.
// runOnJS: the callback changes React state, so it runs on the JS thread instead of the UI
// thread (where Gesture Handler runs callbacks by default, for animations).
function useSideSwipe(kind: PlaceKind, setKind: (kind: PlaceKind) => void) {
  return usePanGesture({
    activeOffsetX: [-24, 24],
    failOffsetY: [-16, 16],
    runOnJS: true,
    onDeactivate: (event) => {
      // Canceled: something else took the touch (the list or the chips started scrolling)
      if (event.canceled) return;
      const next = sideAfterSwipe(kind, event.translationX, event.velocityX);
      if (next !== kind) setKind(next);
    },
  });
}

// Which way the side shown now came from (1: a later side, -1: an earlier one), so its list fades
// in from that side. The side shown before is state, updated during render when the side changes
// (React's pattern for "adjust state when a prop changes"): React renders again right away, before
// anything reaches the screen, so the new list mounts with the right direction.
function useSlideStep(kind: PlaceKind): 1 | -1 {
  const [slide, setSlide] = useState<{ kind: PlaceKind; step: 1 | -1 }>({ kind, step: 1 });
  if (slide.kind !== kind) {
    const next = { kind, step: stepBetween(slide.kind, kind) };
    setSlide(next);
    return next.step;
  }
  return slide.step;
}

// Whether to show "Back to top": while the list is scrolled more than BACK_TO_TOP_AFTER down, so
// it goes away by itself on the way back up. Each side has its own list, which opens at the top,
// so switching sides hides it. That's adjusted during render, like useSlideStep above.
function useBackToTop(kind: PlaceKind) {
  const [state, setState] = useState({ kind, isShown: false });
  if (state.kind !== kind) {
    setState({ kind, isShown: false });
  }
  return {
    isShown: state.kind === kind && state.isShown,
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const isShown = event.nativeEvent.contentOffset.y > BACK_TO_TOP_AFTER;
      // Only when it changes, not on every scroll event
      if (isShown !== state.isShown) setState({ kind, isShown });
    },
  };
}

// The crawl picks from the saved places the list shows (so the chips narrow it too: a dessert
// crawl, a museum walk). In the city the crawl is for now, so places known to be closed are left
// out.
function crawlSpots(rows: Row[], isInCity: boolean): CrawlSpot[] {
  return rows
    .filter((row) => !isInCity || row.status?.tone !== 'closed')
    .map((row) => ({
      key: row.key,
      name: row.info.name,
      coordinates: row.info.coordinates,
      providerPlaceId: row.info.providerPlaceId,
      rating: row.info.rating,
    }));
}

// Under the list: a spinner while searching; the error with "Tap to try again" when the search
// failed; when a small town has few places, the offer to search twice as far around; otherwise
// "Show more", while there's more to find
function ListFooter({
  mode,
  suggestions,
  more,
  onSearchWider,
  widerKm,
}: {
  mode: PlaceMode;
  suggestions: ReturnType<typeof useTripPlaces>['suggestions'];
  more: ReturnType<typeof useMorePlaces>;
  onSearchWider?: () => void;
  widerKm: number;
}) {
  const count = suggestions.data?.length ?? 0;
  if (suggestions.isFetching || more.isLoading) return <ActivityIndicator className="py-6" />;
  if (suggestions.error) {
    return <SearchError error={suggestions.error} onRetry={() => void suggestions.refetch()} />;
  }
  if (more.error) return <SearchError error={more.error} onRetry={more.retry} />;
  if (count >= FEW_PLACES) {
    if (more.hasMore) {
      return (
        <Button variant="outline" onPress={more.showMore}>
          <Icon as={ChevronDownIcon} className="size-4" />
          <Text>Show more</Text>
        </Button>
      );
    }
    return more.isExpanded ? (
      <Text variant="muted" className="py-4 text-center">
        That&apos;s all there is around here.
      </Text>
    ) : null;
  }
  if (onSearchWider === undefined) return null;
  return (
    <View className="items-center gap-3 rounded-2xl border border-dashed border-border p-5">
      <Text variant="muted" className="text-center">
        Only {mode.count(count)} around here.
      </Text>
      <Button variant="outline" onPress={onSearchWider}>
        <Icon as={ExpandIcon} className="size-4" />
        <Text>Search {widerKm} km wide</Text>
      </Button>
    </View>
  );
}

// A search that failed. Tap to search again (e.g. after the connection is back).
function SearchError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <Pressable onPress={onRetry} className="items-center gap-1 py-6">
      <Text className="text-center text-sm text-destructive">{errorMessage(error)}</Text>
      <Text className="text-sm font-semibold">Tap to try again</Text>
    </Pressable>
  );
}

// The list's header: the side's icon in its colour, its title, the trip's city and what the
// side shows ("Bakeries, cafes, brunch and desserts rated above 4.0 by 50+ people")
function ModeBanner({ mode, destination }: { mode: PlaceMode; destination: string }) {
  return (
    <View className={cn('flex-row items-center gap-3 rounded-3xl p-4', mode.banner)}>
      <View className={cn('size-12 items-center justify-center rounded-2xl', mode.bannerIcon)}>
        <Icon as={mode.icon} className="size-6 text-white" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="h4">{mode.title}</Text>
        <Text className="font-medium">{destination}</Text>
        <Text variant="muted" className="text-xs">
          {mode.tagline}
        </Text>
      </View>
    </View>
  );
}
