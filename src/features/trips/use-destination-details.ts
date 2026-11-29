import { api } from '@convex/_generated/api';
import { useQueryClient } from '@tanstack/react-query';
import { useAction } from 'convex/react';

// Where a picked city is, and its photo, from Google. Cached per city: exploring it again, or
// planning a trip to the city just explored on the map, doesn't pay Google twice.
export function useDestinationDetails() {
  const queryClient = useQueryClient();
  const destinationDetails = useAction(api.googlePlaces.destinationDetails);
  return (placeId: string) =>
    queryClient.fetchQuery({
      queryKey: ['destination-details', placeId],
      queryFn: () => destinationDetails({ placeId }),
      staleTime: Infinity,
    });
}
