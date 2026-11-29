import { distanceMeters, formatDistance, walkFromStraightLine } from '@/lib/geo';
import { useMyLocation } from '@/lib/my-location';
import { api } from '@convex/_generated/api';
import type { Coordinates } from '@convex/schema';
import { queryOptions, skipToken, useQueries, useQuery } from '@tanstack/react-query';
import { useAction } from 'convex/react';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import { useIsFocused } from 'expo-router/react-navigation';
import { useState } from 'react';

// A place to measure the walk to
export type WalkTarget = { coordinates: Coordinates; providerPlaceId?: string };

// How far the walk is. An estimate (the straight line plus a quarter) stands in when Google can't
// say: no walking route, no connection, or the Routes API isn't enabled.
export type WalkDistance = { meters: number; isEstimate: boolean };

// "450 m", or "~450 m" for an estimate
export function walkLabel({ meters, isEstimate }: WalkDistance): string {
  return `${isEstimate ? '~' : ''}${formatDistance(meters)}`;
}

type WalkingDistances = typeof api.googleRoutes.walkingDistances;
type Measure = (
  args: FunctionArgs<WalkingDistances>,
) => Promise<FunctionReturnType<WalkingDistances>>;

// As many as the backend takes at once (MAX_DESTINATIONS in convex/googleRoutes.ts)
const BATCH_SIZE = 25;
// Cards that appear together ask within the same moment: wait this long and send one request
const BATCH_WAIT_MS = 50;
// A distance is kept this long after its card left the screen, so scrolling back doesn't pay again
const KEEP_MS = 60 * 60_000;

type Waiting = {
  target: WalkTarget;
  resolve: (meters: number | null) => void;
  reject: (error: unknown) => void;
};

// The destinations waiting to be sent, by where they're measured from
const waiting = new Map<string, { origin: Coordinates; items: Waiting[] }>();

// One distance, asked for together with the others wanted at the same moment
function measureInBatch(measure: Measure, origin: Coordinates, target: WalkTarget) {
  return new Promise<number | null>((resolve, reject) => {
    const key = `${origin.latitude},${origin.longitude}`;
    let batch = waiting.get(key);
    if (batch === undefined) {
      batch = { origin, items: [] };
      waiting.set(key, batch);
      setTimeout(() => void send(measure, key), BATCH_WAIT_MS);
    }
    batch.items.push({ target, resolve, reject });
  });
}

async function send(measure: Measure, key: string) {
  const batch = waiting.get(key);
  waiting.delete(key);
  if (batch === undefined) return;
  for (let from = 0; from < batch.items.length; from += BATCH_SIZE) {
    const items = batch.items.slice(from, from + BATCH_SIZE);
    measure({
      origin: batch.origin,
      // Only the fields the backend accepts
      destinations: items.map(({ target: { coordinates, providerPlaceId } }) => ({
        coordinates,
        providerPlaceId,
      })),
    }).then(
      (meters) => items.forEach((item, i) => item.resolve(meters[i] ?? null)),
      (error: unknown) => items.forEach((item) => item.reject(error)),
    );
  }
}

function distanceQuery(measure: Measure, origin: Coordinates | null, target: WalkTarget | null) {
  return queryOptions({
    queryKey: [
      'walking-distance',
      origin?.latitude,
      origin?.longitude,
      target?.providerPlaceId ?? target?.coordinates.latitude,
      target?.providerPlaceId ?? target?.coordinates.longitude,
    ],
    queryFn: origin && target ? () => measureInBatch(measure, origin, target) : skipToken,
    staleTime: Infinity,
    gcTime: KEEP_MS,
    // A failed one isn't asked again every time its card comes back: the estimate shows instead
    retry: false,
    retryOnMount: false,
  });
}

// Google's distance, the estimate when it has none or the request failed, nothing while it loads
// (so a number never shows and then changes)
function toDistance(
  origin: Coordinates,
  target: WalkTarget,
  meters: number | null | undefined,
  hasFailed: boolean,
): WalkDistance | undefined {
  if (typeof meters === 'number') return { meters, isEstimate: false };
  if (meters === undefined && !hasFailed) return undefined;
  const { meters: guess } = walkFromStraightLine(distanceMeters(origin, target.coordinates));
  return { meters: guess, isEstimate: true };
}

// Where to measure from: the phone's position while this screen is the one shown. A hidden tab
// keeps the position it last showed (none if it never showed one), so walking around doesn't pay
// for distances nobody sees.
function useShownOrigin(): Coordinates | null {
  const { routeOrigin } = useMyLocation();
  const isFocused = useIsFocused();
  const [lastShown, setLastShown] = useState(isFocused ? routeOrigin : null);
  // Updated while rendering: React's pattern for state that follows other values
  if (isFocused && lastShown !== routeOrigin) setLastShown(routeOrigin);
  return isFocused ? routeOrigin : lastShown;
}

// The walk from the phone to one place, or undefined (no target, no location, still loading). Each
// call asks Google (paid), so pass a target only for places on screen, in the city.
export function useWalkingDistance(target: WalkTarget | null): WalkDistance | undefined {
  const origin = useShownOrigin();
  const measure = useAction(api.googleRoutes.walkingDistances);
  const options = distanceQuery(measure, origin, target);
  const query = useQuery({
    ...options,
    // While walking, the last distance stays until the new one arrives. Only for the same place:
    // the map's pop-up moves from pin to pin.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[3] === options.queryKey[3] &&
      previousQuery?.queryKey[4] === options.queryKey[4]
        ? previous
        : undefined,
  });
  if (origin === null || target === null) return undefined;
  return toDistance(origin, target, query.data, query.isError);
}

// The walks to many places at once, in the same order: for listing them closest first. Shares its
// answers with useWalkingDistance.
export function useWalkingDistances(targets: WalkTarget[]): (WalkDistance | undefined)[] {
  const origin = useShownOrigin();
  const measure = useAction(api.googleRoutes.walkingDistances);
  const queries = useQueries({
    queries: targets.map((target) => distanceQuery(measure, origin, target)),
  });
  return targets.map((target, i) =>
    origin === null
      ? undefined
      : toDistance(origin, target, queries[i]?.data, queries[i]?.isError === true),
  );
}
