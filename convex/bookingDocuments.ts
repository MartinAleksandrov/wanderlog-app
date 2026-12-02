import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import {
  BOOKING_TEXT_MAX_LENGTH,
  DOCUMENT_MAX_BYTES,
  DOCUMENTS_PER_BOOKING_MAX,
  isDocumentType,
} from './lib/limits';
import { getCurrentUser, getTripRole, requireTripRole, requireUser } from './lib/permissions';

// Files on a booking: boarding passes, train tickets, hotel confirmations (see the
// bookingDocuments table in schema.ts). Adding one takes three calls from the app:
//   1. generateUploadUrl: a one-time address in Convex file storage
//   2. the app sends the file's bytes there, and storage answers with the new file's storageId
//   3. add: attaches that stored file to the booking
// Viewers can list and download them; editors and owners add and delete them.

// Step 1. Checks the caller may add a file to this booking before any bytes are sent, so a
// refused upload doesn't leave a stray file in storage.
export const generateUploadUrl = mutation({
  args: { bookingId: v.id('bookings') },
  handler: async (ctx, { bookingId }) => {
    const booking = await requireEditableBooking(ctx, bookingId);
    if ((await documentsOf(ctx, booking._id)).length >= DOCUMENTS_PER_BOOKING_MAX) {
      throw new ConvexError(tooManyMessage());
    }
    return await ctx.storage.generateUploadUrl();
  },
});

// Step 3. Attaches an uploaded file to the booking, after checking what storage actually
// received (the app checks the same before uploading). A file that can't be attached (it fails
// the checks, its booking was deleted while it uploaded, the caller lost edit rights) is deleted
// from storage, since nothing would ever point to it, and the reason returned rather than thrown:
// throwing would roll the delete back along with the rest of the mutation. Still left over: an
// upload whose `add` never arrives (the connection dropped in between, the app was closed).
export const add = mutation({
  args: { bookingId: v.id('bookings'), storageId: v.id('_storage'), name: v.string() },
  handler: async (
    ctx,
    { bookingId, storageId, name },
  ): Promise<{ documentId: Id<'bookingDocuments'> } | { problem: string }> => {
    const user = await requireUser(ctx);

    // A file already attached somewhere is someone's ticket: never attach it twice (deleting
    // one copy would delete the other's file) and never delete it below. Every stored file is a
    // booking document, so one that isn't attached is an upload in progress, whose ID only its
    // uploader has: deleting it for a caller without edit rights harms no one else.
    const attached = await ctx.db
      .query('bookingDocuments')
      .withIndex('by_storage', (q) => q.eq('storageId', storageId))
      .first();
    if (attached !== null) throw new ConvexError('This file is already attached.');

    const stored = await ctx.db.system.get('_storage', storageId);
    if (stored === null) throw new ConvexError('The upload went missing. Please try again.');

    const booking = await ctx.db.get('bookings', bookingId);
    if (booking === null) {
      return await discard(ctx, storageId, 'This booking was deleted while the file uploaded.');
    }
    const problem =
      (await getTripRole(ctx, user._id, booking.tripId, 'editor')) === null
        ? "This trip doesn't exist, or you can't change it."
        : await fileProblem(ctx, booking._id, stored);
    if (problem !== null) return await discard(ctx, storageId, problem);

    const documentId = await ctx.db.insert('bookingDocuments', {
      tripId: booking.tripId,
      bookingId: booking._id,
      addedBy: user._id,
      storageId,
      name: cleanName(name),
      // fileProblem has checked the type is there
      contentType: stored.contentType ?? '',
      size: stored.size,
    });
    return { documentId };
  },
});

export const remove = mutation({
  args: { documentId: v.id('bookingDocuments') },
  handler: async (ctx, { documentId }) => {
    const document = await ctx.db.get('bookingDocuments', documentId);
    // Already deleted, e.g. a double tap: nothing to do
    if (document === null) return;
    const user = await requireUser(ctx);
    await requireTripRole(ctx, user._id, document.tripId, 'editor');
    await deleteDocuments(ctx, [document]);
  },
});

// The trip's files, for the bookings screen and the booking form, which pick out each booking's
// own. Without the storage ID: the app downloads by document ID through /booking-document,
// which checks who is asking. An empty list when the caller can't see the trip.
export const listForTrip = query({
  args: { tripId: v.id('trips') },
  handler: async (ctx, { tripId }) => {
    const user = await getCurrentUser(ctx);
    if (user === null) return [];
    if ((await getTripRole(ctx, user._id, tripId, 'viewer')) === null) return [];

    const documents = await ctx.db
      .query('bookingDocuments')
      .withIndex('by_trip', (q) => q.eq('tripId', tripId))
      .collect();
    return documents.map(({ _id, _creationTime, bookingId, name, contentType, size }) => ({
      _id,
      _creationTime,
      // The app files its copies under the trip
      tripId,
      bookingId,
      name,
      contentType,
      size,
    }));
  },
});

// For the /booking-document route (convex/http.ts): the stored file behind a document, if the
// caller may see its trip, otherwise null. The ID comes from the URL, so it's a plain string
// checked here. The route passes on the caller's sign-in token, so getCurrentUser sees them.
export const forDownload = internalQuery({
  args: { documentId: v.string() },
  handler: async (ctx, args) => {
    const documentId = ctx.db.normalizeId('bookingDocuments', args.documentId);
    if (documentId === null) return null;
    const user = await getCurrentUser(ctx);
    if (user === null) return null;
    const document = await ctx.db.get('bookingDocuments', documentId);
    if (document === null) return null;
    if ((await getTripRole(ctx, user._id, document.tripId, 'viewer')) === null) return null;
    return { storageId: document.storageId, contentType: document.contentType };
  },
});

// Deletes documents and their stored files. Used here, and when their booking (bookings.remove)
// or trip (trips.deleteTripAndContents) is deleted: Convex has no cascading deletes.
export async function deleteDocuments(ctx: MutationCtx, documents: Doc<'bookingDocuments'>[]) {
  await Promise.all(
    documents.flatMap((document) => [
      ctx.storage.delete(document.storageId),
      ctx.db.delete('bookingDocuments', document._id),
    ]),
  );
}

// A booking's documents, oldest first
export async function documentsOf(ctx: QueryCtx, bookingId: Id<'bookings'>) {
  return await ctx.db
    .query('bookingDocuments')
    .withIndex('by_booking', (q) => q.eq('bookingId', bookingId))
    .collect();
}

// A booking the caller may add files to, or an error saying why not
async function requireEditableBooking(ctx: MutationCtx, bookingId: Id<'bookings'>) {
  const user = await requireUser(ctx);
  const booking = await ctx.db.get('bookings', bookingId);
  if (booking === null) throw new ConvexError('This booking no longer exists.');
  await requireTripRole(ctx, user._id, booking.tripId, 'editor');
  return booking;
}

// Deletes an upload that won't be attached, and says why (see add)
async function discard(ctx: MutationCtx, storageId: Id<'_storage'>, problem: string) {
  await ctx.storage.delete(storageId);
  return { problem };
}

// Why a stored file can't be attached, or null when it can. The type is the one the app sent
// with the upload; the size is what storage measured.
async function fileProblem(
  ctx: QueryCtx,
  bookingId: Id<'bookings'>,
  stored: { contentType?: string; size: number },
): Promise<string | null> {
  if (!isDocumentType(stored.contentType)) return 'Only PDFs and images can be attached.';
  if (stored.size > DOCUMENT_MAX_BYTES) {
    return `Files can be up to ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB.`;
  }
  if ((await documentsOf(ctx, bookingId)).length >= DOCUMENTS_PER_BOOKING_MAX) {
    return tooManyMessage();
  }
  return null;
}

function tooManyMessage() {
  return `A booking can have up to ${DOCUMENTS_PER_BOOKING_MAX} files.`;
}

// The picked file's name, trimmed and kept short. Never empty: the list needs something to show.
function cleanName(name: string): string {
  const trimmed = name.trim().slice(0, BOOKING_TEXT_MAX_LENGTH);
  return trimmed === '' ? 'Document' : trimmed;
}
