import type { SuggestedPlace } from '@convex/googlePlaces';
import type { PlaceKind } from '@convex/schema';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { MAX_SUGGESTIONS } from './place-ranking';
import { useNearbyRequest, type SearchArea } from './trip-places';

// The further searches there are: the same number as MORE_PAGES in convex/googlePlaces.ts
const MORE_PAGES = 4;

// What's been asked for in one search: how many lots of 30 to show, and how many further pages
// have been fetched to fill them
type Asked = { lots: number; pages: number };
const FIRST: Asked = { lots: 1, pages: 0 };

// "Show more" under the places list: another 30 places each time, found with the same rules
// (the backend's rating rules included).
//
// The first search usually found more than the 30 shown, and those spares come first, for free.
// When they run short, the backend searches the next page (four smaller areas, four paid
// requests); places already found are left out. After MORE_PAGES pages there's nothing further to
// search. Everything is cached like the first search, and kept per area and side.
//
// Returns the lots after the first (which useTripPlaces already gives), each in the backend's
// order, plus `found`: every place fetched, for fresh details of saved ones.
export function useMorePlaces(
  area: SearchArea | null,
  scope: string | undefined,
  kind: PlaceKind,
  savedIds: ReadonlySet<string>,
  // False while the list isn't shown: no requests then (see useNearbyPlaces)
  enabled: boolean,
) {
  const request = useNearbyRequest();
  const [askedBySearch, setAsked] = useState<Record<string, Asked>>({});
  const searchId = JSON.stringify(request(area, scope, kind).queryKey);
  const asked = askedBySearch[searchId] ?? FIRST;

  // The first search's whole answer: the same request as useNearbyPlaces', so it's shared, not
  // sent twice
  const first = useQuery({ ...request(area, scope, kind), enabled });
  const pages = useQueries({
    queries: Array.from({ length: area ? asked.pages : 0 }, (_, i) => ({
      ...request(area, scope, kind, i + 1),
      enabled,
    })),
  });

  const found = uniquePlaces([first.data ?? [], ...pages.map((page) => page.data ?? [])]);
  const isUnsaved = (place: SuggestedPlace) => !savedIds.has(place.providerPlaceId);
  // The first lot is useTripPlaces': up to 30 from the first search. The rest are what's left.
  const inFirstLot = Math.min((first.data ?? []).filter(isUnsaved).length, MAX_SUGGESTIONS);
  const rest = found.filter(isUnsaved).slice(inFirstLot);
  const isLoading = pages.some((page) => page.isFetching);
  const failed = pages.find((page) => page.isError);
  const wanted = (asked.lots - 1) * MAX_SUGGESTIONS;
  // Fetch the next page when the places in hand don't fill what was asked for. Updated while
  // rendering: React's pattern for state that follows other values.
  const needsPage =
    enabled &&
    rest.length < wanted &&
    first.data !== undefined &&
    !isLoading &&
    !failed &&
    asked.pages < MORE_PAGES;
  if (needsPage) {
    setAsked({ ...askedBySearch, [searchId]: { ...asked, pages: asked.pages + 1 } });
  }
  // A lot appears once it's full (or nothing more is coming), so its cards don't reshuffle while
  // pages arrive
  const shownLots = isLoading || needsPage ? asked.lots - 2 : asked.lots - 1;
  const lots = Array.from({ length: Math.max(0, shownLots) }, (_, i) =>
    rest.slice(i * MAX_SUGGESTIONS, (i + 1) * MAX_SUGGESTIONS),
  ).filter((lot) => lot.length > 0);

  return {
    lots,
    found,
    isLoading: isLoading || needsPage,
    error: failed?.error ?? null,
    retry: () => {
      pages.forEach((page) => {
        if (page.isError) void page.refetch();
      });
    },
    hasMore: rest.length > wanted || asked.pages < MORE_PAGES,
    // Whether "Show more" has been used on this search
    isExpanded: asked.lots > 1,
    showMore: () => setAsked({ ...askedBySearch, [searchId]: { ...asked, lots: asked.lots + 1 } }),
  };
}

// Every place once, where it first appears (neighbouring searches find some of the same ones)
function uniquePlaces(lists: SuggestedPlace[][]): SuggestedPlace[] {
  const unique = new Map<string, SuggestedPlace>();
  for (const place of lists.flat()) {
    if (!unique.has(place.providerPlaceId)) unique.set(place.providerPlaceId, place);
  }
  return [...unique.values()];
}
