import { ConvexError, v } from 'convex/values';
import { action } from './_generated/server';
import { fetchGoogle, startRequests } from './googlePlaces';
import { coordinates, type Coordinates } from './schema';

// Google Routes API, for "450 m away" on places: the same walking route Google Maps shows when
// Directions opens. It uses the same server key as the Places API, with "Routes API" enabled in
// the Google Cloud project and allowed on that key.

const ROUTE_MATRIX_URL = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix';

// Google takes at most 50 places named by ID in one request, the start included. The app sends no
// more than this at once (see src/features/places/use-walking-distance.ts).
const MAX_DESTINATIONS = 25;

const destination = v.object({ coordinates, providerPlaceId: v.optional(v.string()) });

type MatrixElement = {
  destinationIndex?: number;
  distanceMeters?: number;
  condition?: string;
};

function atPoint({ latitude, longitude }: Coordinates) {
  return { waypoint: { location: { latLng: { latitude, longitude } } } };
}

// The walking distance in metres from `origin` to each destination, in the same order; null where
// there's none to give: no walking route (across the sea), or Google couldn't be asked. A place
// with a Google place ID is routed to by that ID, as the Directions link does, so
// the route ends at its entrance.
//
// Billed per destination ("Compute Route Matrix Essentials", 10,000 free a month), so each one is
// counted as a request.
export const walkingDistances = action({
  args: { origin: coordinates, destinations: v.array(destination) },
  handler: async (ctx, { origin, destinations }): Promise<(number | null)[]> => {
    if (destinations.length === 0) return [];
    if (destinations.length > MAX_DESTINATIONS) {
      throw new ConvexError('Too many places to measure at once.');
    }
    const key = await startRequests(ctx, 'route', destinations.length);

    // When Google can't be asked (the API not enabled, a timeout), every distance is null and the
    // app shows its own estimate. Not an error for the app: the details go to the logs.
    const meters: (number | null)[] = destinations.map(() => null);
    let response: Response;
    try {
      response = await fetchGoogle(ROUTE_MATRIX_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': 'destinationIndex,distanceMeters,condition',
        },
        body: JSON.stringify({
          origins: [atPoint(origin)],
          destinations: destinations.map((place) =>
            place.providerPlaceId
              ? { waypoint: { placeId: place.providerPlaceId } }
              : atPoint(place.coordinates),
          ),
          travelMode: 'WALK',
        }),
      });
    } catch (error) {
      console.error('Google Routes did not answer:', error);
      return meters;
    }
    if (!response.ok) {
      console.error(`Google Routes failed (${response.status}):`, await response.text());
      return meters;
    }

    // The answers come in any order, each saying which destination it's for (0 may be left out).
    // A route of no length has no distance in the answer.
    const elements = (await response.json()) as MatrixElement[];
    for (const element of elements) {
      if (element.condition !== 'ROUTE_EXISTS') continue;
      meters[element.destinationIndex ?? 0] = element.distanceMeters ?? 0;
    }
    return meters;
  },
});
