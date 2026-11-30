import { env } from '@/lib/env';

// One width for every photo in the app (in pixels, about 3x the width of a full-width photo on
// screen), thumbnails included. Each width is its own download, and each download a paid Google
// request: with one, screens showing the same photo name share the download.
const PHOTO_WIDTH = 900;

// URL of a Google place photo through our backend's photo route (convex/http.ts), which adds
// the API key on the server.
//
// `photoToken` (from users.me) tells the route who is asking.
//
// expo-image caches by this URL, so a photo is reused only while Google's name for it (and the
// signed-in user) is the same. Don't cache it by anything more lasting (a `cacheKey` of the
// place ID, say): Google's terms don't allow keeping photos beyond their names, and breaking
// them risks the API key.
export function placePhotoUrl(photoName: string, photoToken: string): string {
  const query = `name=${encodeURIComponent(photoName)}&width=${PHOTO_WIDTH}`;
  return `${env.convexSiteUrl}/place-photo?${query}&token=${encodeURIComponent(photoToken)}`;
}
