import type { Doc } from '@convex/_generated/dataModel';
import type { SuggestedPlace } from '@convex/googlePlaces';
import type { PlaceInfo } from './components/place-card';
import { isOpen, openStatus, type OpenStatus } from './open-status';
import { passesFilters } from './place-filters';
import { sortPlaces, type PlaceSort } from './place-ranking';
import type { useDistanceTo } from './use-distance';
import type { useMorePlaces } from './use-more-places';
import { useWalkingDistances } from './use-walking-distance';

// One card: what to show, plus the saved row and/or the Google suggestion behind it, whether
// it's open now, and, when sorting closest first, how far it is from the phone (metres)
export type Row = {
  key: string;
  info: PlaceInfo;
  saved?: Doc<'places'>;
  suggestion?: SuggestedPlace;
  category?: string;
  status: OpenStatus | null;
  isOpen: boolean;
  distance?: number;
};

type PlaceLists = {
  saved: Doc<'places'>[];
  // The first 30 suggestions (and the saved places Google found with them)
  suggestions: SuggestedPlace[];
  // The further lots "Show more" added
  more: ReturnType<typeof useMorePlaces>;
  filters: Parameters<typeof passesFilters>[1];
  pickedSort: PlaceSort;
  distanceTo: ReturnType<typeof useDistanceTo>;
  now: number;
};

// The places tab's two lists: every card (for counting the chips), and what's shown once filtered
// and sorted. Each lot of 30 suggestions is sorted on its own and follows the one before.
export function usePlaceLists({
  saved,
  suggestions,
  more,
  filters,
  pickedSort,
  distanceTo,
  now,
}: PlaceLists) {
  // Closest needs the distances: after leaving the city, top rated until it's back
  const sort = pickedSort === 'distance' && distanceTo === null ? 'rating' : pickedSort;
  const { savedRows, suggestedLots } = toRows(
    saved,
    [suggestions, ...more.lots],
    [...suggestions, ...more.found],
    now,
  );
  const suggestedRows = suggestedLots.flat();
  // Sorting closest first needs every walk at once. Otherwise each card asks for its own as it
  // comes near the screen, like its photo.
  const toMeasure = sort === 'distance' ? [...savedRows, ...suggestedRows] : [];
  const walks = useWalkingDistances(toMeasure.map((row) => row.info));
  const walkByKey = new Map(toMeasure.map((row, i) => [row.key, walks[i]]));

  // The filtered places in the picked order. Closest goes by the walk; until it's known, by the
  // straight line.
  const inOrder = (rows: Row[]) => {
    const shown = rows.filter((row) => passesFilters(row, filters));
    const measured =
      distanceTo === null || sort !== 'distance'
        ? shown
        : shown.map((row) => ({
            ...row,
            distance: walkByKey.get(row.key)?.meters ?? distanceTo(row.info.coordinates),
          }));
    return sortPlaces(measured, sort);
  };

  return {
    sort,
    savedRows,
    suggestedRows,
    savedShown: inOrder(savedRows),
    suggestedShown: suggestedLots.flatMap(inOrder),
  };
}

// The list's cards: the saved places (with Google's fresh details when a search `found` them),
// then each lot of suggestions that aren't saved yet, each card with whether it's open at `now`
function toRows(
  saved: Doc<'places'>[],
  lots: SuggestedPlace[][],
  found: SuggestedPlace[],
  now: number,
) {
  const suggestionById = new Map(found.map((place) => [place.providerPlaceId, place]));
  const savedIds = new Set(saved.map((place) => place.providerPlaceId));
  const toRow = (row: Pick<Row, 'key' | 'info' | 'saved' | 'suggestion'>): Row => {
    const status = openStatus(row.info.hours, now);
    return { ...row, category: row.info.category, status, isOpen: isOpen(status) };
  };
  return {
    savedRows: saved.map((place) => {
      const suggestion = place.providerPlaceId
        ? suggestionById.get(place.providerPlaceId)
        : undefined;
      // Prefer the fresh Google details (rating, description, hours) when the place is nearby
      return toRow({ key: place._id, info: suggestion ?? place, saved: place, suggestion });
    }),
    suggestedLots: lots.map((lot) =>
      lot
        .filter((place) => !savedIds.has(place.providerPlaceId))
        .map((place) => toRow({ key: place.providerPlaceId, info: place, suggestion: place })),
    ),
  };
}
