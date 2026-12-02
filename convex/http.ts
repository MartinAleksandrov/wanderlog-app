import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import { httpAction } from './_generated/server';
import { fetchGoogle, PLACES_API } from './googlePlaces';

// Plain HTTP endpoints, served at https://<deployment>.convex.site/<path>
const http = httpRouter();

// Only Google photo names ("places/<id>/photos/<id>"), so the route can't fetch anything else
const PHOTO_NAME = /^places\/[\w-]+\/photos\/[\w-]+$/;

// GET /place-photo?name=places/…/photos/…&width=400&token=<the user's photo token>
// The app's <Image> needs a URL, and a Google photo URL needs our API key. This route adds the
// key here on the server, asks Google where the image is, and redirects the app there, so the
// key never reaches the phone. Only users who aren't suspended get a photo: each one is a paid
// Google request, and anyone can find this address.
http.route({
  path: '/place-photo',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const params = new URL(request.url).searchParams;
    const name = params.get('name') ?? '';
    const width = Math.min(Math.max(Number(params.get('width')) || 400, 50), 1600);
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key || !PHOTO_NAME.test(name)) return new Response('Not found', { status: 404 });

    const photoToken = params.get('token');
    if (!photoToken || !(await ctx.runQuery(internal.users.mayLoadPhotos, { photoToken }))) {
      return new Response('Not allowed', { status: 403 });
    }

    let response: Response;
    try {
      response = await fetchGoogle(
        `${PLACES_API}/${name}/media?maxWidthPx=${width}&skipHttpRedirect=true&key=${key}`,
      );
    } catch {
      // Google didn't answer in time; the app shows the place's icon instead
      return new Response('Photo service timed out', { status: 504 });
    }
    // Google answered without a photo address: a redirect to "undefined" would break the image
    const { photoUri } = response.ok ? ((await response.json()) as { photoUri?: string }) : {};
    if (!photoUri) return new Response('Photo unavailable', { status: 404 });

    return new Response(null, {
      status: 302,
      headers: { Location: photoUri, 'Cache-Control': 'public, max-age=3600' },
    });
  }),
});

// GET /booking-document?id=<document ID>, with the app's Convex sign-in token in an
// "Authorization: Bearer …" header. Sends a booking's file (a ticket, a hotel confirmation) to a
// member of its trip. Not a plain storage link: whoever holds one of those can download the file,
// and tickets carry names and booking codes. 404 both for missing files and other people's, so
// the route doesn't tell them apart.
http.route({
  path: '/booking-document',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const documentId = new URL(request.url).searchParams.get('id') ?? '';
    const document = await ctx.runQuery(internal.bookingDocuments.forDownload, { documentId });
    const file = document && (await ctx.storage.get(document.storageId));
    if (!document || !file) return new Response('Not found', { status: 404 });

    return new Response(file, {
      headers: { 'Content-Type': document.contentType, 'Cache-Control': 'private, no-store' },
    });
  }),
});

export default http;
