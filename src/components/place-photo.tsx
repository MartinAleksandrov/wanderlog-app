import { Icon } from '@/components/ui/icon';
import { placeIcon } from '@/lib/place-icon';
import { placePhotoUrl } from '@/lib/place-photo-url';
import { cn } from '@/lib/utils';
import { api } from '@convex/_generated/api';
import { useQuery } from 'convex/react';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

type PlacePhotoProps = {
  photoName?: string;
  // Google's place type, e.g. "Castle": picks the icon shown when there's no photo
  category?: string;
  // Size and shape, e.g. "size-20 rounded-lg"
  className?: string;
  // Size of the fallback icon, e.g. "size-12" for a big cover
  iconClassName?: string;
};

// A place's photo. Without one (Google has none, or it fails to load) it shows an icon for the
// kind of place on a soft orange background instead of an empty box. expo-image caches photos
// on the device by address (see placePhotoUrl), so showing the same photo name again doesn't
// cost another Google request. The cache is in memory as well as on disk ('memory-disk'; the
// default is disk only): a card scrolled back into view, or the pop-up opened from it, shows the
// photo at once instead of reading and decoding the file again.
export function PlacePhoto({ photoName, category, className, iconClassName }: PlacePhotoProps) {
  // The name that failed to load, so a different photo gets a fresh try
  const [failedName, setFailedName] = useState<string | null>(null);
  const showPhoto = photoName !== undefined && photoName !== failedName;
  // The photo route needs it. Every photo asks, but Convex keeps one subscription for them all,
  // and the root layout has it loaded already. Until it's there, the box stays empty.
  const photoToken = useQuery(api.users.me)?.photoToken;

  return (
    <View
      className={cn(
        'items-center justify-center overflow-hidden',
        showPhoto ? 'bg-muted' : 'bg-orange-100 dark:bg-orange-950',
        className,
      )}
    >
      {!showPhoto ? (
        <Icon as={placeIcon(category)} className={cn('size-7 text-orange-500', iconClassName)} />
      ) : photoToken !== undefined ? (
        <Image
          source={{ uri: placePhotoUrl(photoName, photoToken) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          onError={() => setFailedName(photoName)}
        />
      ) : null}
    </View>
  );
}
