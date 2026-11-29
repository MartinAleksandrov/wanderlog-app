import { env } from '@/lib/env';

// One width for every photo in the app (in pixels, about 3x the width of a full-width photo on
// screen), thumbnails included. Each width is its own download, and each download a paid Google
// request: with one, a photo seen anywhere is already on the phone everywhere else.
const PHOTO_WIDTH = 900;

// A cached photo is reused for up to this long, then downloaded again
const KEEP_PHOTOS_MS = 30 * 24 * 60 * 60_000;
const PHOTO_PERIOD = Math.floor(Date.now() / KEEP_PHOTOS_MS);

// "places/<place ID>/photos/<reference>"
const PHOTO_NAME = /^places\/([\w-]+)\/photos\//;

// Where to get a Google place photo, for expo-image. The URL is our backend's photo route
// (convex/http.ts), which adds the API key on the server.
//
// The cache key matters as much: Google gives a photo a new name in almost every search, so
// caching by URL downloaded (and paid for) the same photo again after each restart. The key is the
// place and the photo's position among its photos (0 = the main one) instead.
export function placePhotoSource(photoName: string, index: number) {
  const placeId = PHOTO_NAME.exec(photoName)?.[1];
  return {
    uri: `${env.convexSiteUrl}/place-photo?name=${encodeURIComponent(photoName)}&width=${PHOTO_WIDTH}`,
    cacheKey: placeId && `place-photo:${PHOTO_PERIOD}:${placeId}:${index}`,
  };
}
