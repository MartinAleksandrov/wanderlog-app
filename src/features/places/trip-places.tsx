import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import type { SearchArea, SuggestedPlace } from '@convex/googlePlaces';
import type { PlaceKind } from '@convex/schema';
import {
  queryOptions,
  skipToken,
  useQuery as useCachedQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAction, useQuery } from 'convex/react';
import { useIsFocused } from 'expo-router/react-navigation';
import { createContext, use, useState, type ReactNode } from 'react';
import { cityArea } from './map-area';
import { usePlaceMode } from './place-mode-context';
import { placeKindOf } from './place-modes';
import { topSuggestions } from './place-ranking';

// Where to look for places: the rectangle the map showed (centre, width and height in metres),
// remembered per trip
export type { SearchArea };
type TripSearchArea = SearchArea & { tripId: Id<'trips'> };

// A city explored with the map's search bar has no saved places of its own
const NO_SAVED_IDS: ReadonlySet<string> = new Set();

const SearchAreaContext = createContext<{
  area: TripSearchArea | null;
  setArea: (area: TripSearchArea) => void;
} | null>(null);

// Shares the search area between the map and places tabs, so "Search this area" on the map
// changes what both show. Lives in the tabs layout, above both screens.
export function SearchAreaProvider({ children }: { children: ReactNode }) {
  const [area, setArea] = useState<TripSearchArea | null>(null);
  return <SearchAreaContext value={{ area, setArea }}>{children}</SearchAreaContext>;
}

// The cache key of one search: its scope, side and area
function nearbyKey(area: SearchArea | null, scope: string | undefined, kind: PlaceKind) {
  return [
    'nearby-places',
    scope,
    kind,
    area?.center.latitude,
    area?.center.longitude,
    area?.widthMeters,
    area?.heightMeters,
  ];
}

// One request for places and its cache key. Page 0 is the first search; "Show more" asks for the
// further ones (see use-more-places.ts).
//
// The answer depends only on the side, area and page, not on who asks: when another scope already
// has it (planning a trip to a city just explored), it's copied instead of paying Google again.
export function useNearbyRequest() {
  const nearbyPlaces = useAction(api.googlePlaces.nearbyPlaces);
  const queryClient = useQueryClient();
  return (area: SearchArea | null, scope: string | undefined, kind: PlaceKind, page = 0) => {
    const queryKey = [...nearbyKey(area, scope, kind), page];
    return queryOptions({
      queryKey,
      queryFn: area
        ? async () => {
            // Everything in the key after its name and the scope
            const search = JSON.stringify(queryKey.slice(2));
            const elsewhere = queryClient
              .getQueryCache()
              .findAll({ queryKey: ['nearby-places'] })
              .find(
                (query) =>
                  query.state.data !== undefined &&
                  JSON.stringify(query.queryKey.slice(2)) === search,
              );
            if (elsewhere) return elsewhere.state.data as SuggestedPlace[];
            // Only the fields the backend accepts (a remembered area also carries its tripId)
            const { center, widthMeters, heightMeters } = area;
            return nearbyPlaces({ area: { center, widthMeters, heightMeters }, kind, page });
          }
        : skipToken,
      staleTime: Infinity,
    });
  };
}

// Places of one kind (sights, sweet spots or restaurants) around an area, from Google through
// our backend. `scope` keeps separate lists apart (a trip's ID, or 'explore' for a city found
// with the map's search bar).
//
// TanStack Query caches the answer per area and kind: screens showing the same area share one
// request, and going back to an earlier area, or switching sides back and forth, doesn't pay
// Google again while the app is running (until a day after it was last on screen, see
// _layout.tsx).
//
// Each search is four paid Google calls, so `enabled` is false while the caller doesn't show
// these places (a hidden tab, or the map showing something else). What's cached still comes back.
//
// The answer has spares: `select` keeps the saved places in it (`savedIds`, Google place IDs)
// plus the first 30 others (see topSuggestions). It runs on the cached answer, so saving a place
// brings in the next suggestion without asking Google again.
export function useNearbyPlaces(
  area: SearchArea | null,
  scope: string | undefined,
  kind: PlaceKind,
  enabled: boolean,
  savedIds: ReadonlySet<string> = NO_SAVED_IDS,
) {
  const request = useNearbyRequest();

  return useCachedQuery({
    ...request(area, scope, kind),
    enabled,
    select: (places) => topSuggestions(places, savedIds),
    // While a new area loads, keep showing the previous one's places, but only within the same
    // scope and kind, so switching trips or sides never flashes the other list's places
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === scope && previousQuery?.queryKey[2] === kind
        ? previous
        : undefined,
  });
}

// The active trip and where its places are, for the side that's switched on (sights, sweet spots
// or restaurants, see place-modes.ts):
// - trip:     the active trip (undefined while loading, null when the user has none)
// - saved:    that side's places saved to the trip, live from Convex
// - savedIds: their Google place IDs
// - area:     where to look for suggestions
export function useTripArea() {
  const context = use(SearchAreaContext);
  if (context === null) throw new Error('useTripArea needs a SearchAreaProvider above it');
  const { kind } = usePlaceMode();

  const trip = useQuery(api.trips.active);
  const allSaved = useQuery(api.places.listForTrip, trip ? { tripId: trip._id } : 'skip');
  const saved = allSaved?.filter((place) => placeKindOf(place) === kind);
  const savedIds = new Set(saved?.flatMap((place) => place.providerPlaceId ?? []));

  // The area last searched on the map while it belongs to this trip, otherwise the destination
  const area: SearchArea | null =
    trip && context.area?.tripId === trip._id
      ? context.area
      : trip?.destinationCoordinates
        ? cityArea(trip.destinationCoordinates)
        : null;

  function searchArea(next: SearchArea) {
    if (trip) context?.setArea({ ...next, tripId: trip._id });
  }

  return { trip, kind, area, saved, savedIds, searchArea };
}

// The trip's places with that side's suggestions from Google, asked for only while this screen is
// the one shown. For the places tab; the map uses useTripArea and useNearbyPlaces itself, since
// it sometimes shows other places instead.
export function useTripPlaces() {
  const tripArea = useTripArea();
  const { area, trip, kind, savedIds } = tripArea;
  const isFocused = useIsFocused();
  const suggestions = useNearbyPlaces(area, trip?._id, kind, isFocused, savedIds);
  return { ...tripArea, suggestions };
}
