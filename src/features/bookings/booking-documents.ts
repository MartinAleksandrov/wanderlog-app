import { env } from '@/lib/env';
import { reportError } from '@/lib/error-reporting';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { DOCUMENT_MAX_BYTES, DOCUMENT_TYPES, isDocumentType } from '@convex/lib/limits';
import type { FunctionReturnType } from 'convex/server';
import { fetch } from 'expo/fetch';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';

// Booking files on the phone: picking them, uploading them to Convex file storage, and keeping a
// copy to open in the phone's own PDF or image viewer. No React here; the buttons are in
// components/booking-documents.tsx.

export type BookingDocument = FunctionReturnType<typeof api.bookingDocuments.listForTrip>[number];
export type PickedFile = DocumentPicker.DocumentPickerAsset;

// Where the copies live: the app's documents folder, which Android never clears to free space
// (the cache folder it may). A ticket opened once, or added from this phone, opens offline.
// Inside: a folder per trip, and in it a folder per document, both named by ID (see localCopy).
// Grouped by trip so a deleted trip's tickets go with one delete.
const folder = new Directory(Paths.document, 'booking-documents');

// The ID fields that place a document's copy
type DocumentRef = Pick<BookingDocument, '_id' | 'tripId'>;

// The phone's file picker, showing PDFs and images. Several at once: both boarding passes of a
// return flight. Copied into the app's cache, so the upload can read them. [] when cancelled.
export async function pickDocuments(): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: DOCUMENT_TYPES,
    multiple: true,
    copyToCacheDirectory: true,
  });
  return result.canceled ? [] : result.assets;
}

// The backend calls an upload needs, bound to one booking by the caller
export type UploadCalls = {
  generateUploadUrl: () => Promise<string>;
  add: (
    storageId: Id<'_storage'>,
    name: string,
  ) => Promise<{ documentId: Id<'bookingDocuments'> } | { problem: string }>;
};

// Uploads one picked file and attaches it to the booking (the three steps in
// convex/bookingDocuments.ts). Resolves to a reason to show when the file can't be added, or
// null when it was. Network and permission failures reject.
export async function addPickedFile(
  file: PickedFile,
  tripId: Id<'trips'>,
  calls: UploadCalls,
): Promise<string | null> {
  const problem = pickedFileProblem(file);
  if (problem !== null) return problem;

  const uploadUrl = await calls.generateUploadUrl();
  const response = await fetch(uploadUrl, {
    method: 'POST',
    // Storage keeps this as the file's type; the backend checks it before attaching
    headers: { 'Content-Type': mimeTypeOf(file) },
    body: new File(file.uri),
  });
  if (!response.ok) throw new Error(`The upload failed with HTTP ${response.status}`);
  const { storageId } = (await response.json()) as { storageId: Id<'_storage'> };

  const result = await calls.add(storageId, file.name);
  if ('problem' in result) return result.problem;
  keepPickedCopy(file, { _id: result.documentId, tripId });
  return null;
}

// Opens a booking's file in the phone's viewer (Android hands it to whichever app opens PDFs or
// images), downloading it first if this phone has no copy yet
export async function openDocument(
  document: BookingDocument,
  getToken: () => Promise<string | null>,
): Promise<void> {
  const file = localCopy(document) ?? (await downloadOnce(document, getToken));
  await file.preview({ mimeType: document.contentType });
}

// How long a download waits for the sign-in token. Without internet Clerk keeps retrying for a
// fresh token instead of failing, so the spinner would never stop. Only the token: a 10 MB ticket
// on a slow connection may take a minute, and a connection that stops sending fails by itself
// (expo-file-system's downloads use OkHttp's 10-second connect and read timeouts).
const TOKEN_TIMEOUT_MS = 15_000;

// Downloads still running, by document. A token wait that timed out carries on in the
// background (and the download after it, once the internet is back), so a second tap waits for
// it instead of starting another download that would race it for the same file.
const downloads = new Map<Id<'bookingDocuments'>, Promise<File>>();

function downloadOnce(
  document: BookingDocument,
  getToken: () => Promise<string | null>,
): Promise<File> {
  const running = downloads.get(document._id);
  if (running) return running;
  const started = download(document, getToken).finally(() => downloads.delete(document._id));
  downloads.set(document._id, started);
  return started;
}

// The promise, or a rejection once `ms` have passed
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer after ${ms} ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// Whether this phone has the file, so it opens without internet
export function isOnPhone(document: DocumentRef): boolean {
  return localCopy(document) !== null;
}

// After a file is removed from its booking, or its booking deleted
export function deleteLocalCopy(document: DocumentRef) {
  deleteFolder(new Directory(folder, document.tripId, document._id));
}

// After a trip is deleted: all of its tickets
export function deleteTripCopies(tripId: Id<'trips'>) {
  deleteFolder(new Directory(folder, tripId));
}

// Deletes the trip's copies whose document isn't in `documents` (the trip's live list): files
// removed, or bookings deleted, on another phone or by another member. An empty list, when the
// caller can no longer see the trip, deletes them all.
export function pruneTripCopies(tripId: Id<'trips'>, documents: DocumentRef[]) {
  const tripFolder = new Directory(folder, tripId);
  if (!tripFolder.exists) return;
  const listed = new Set<string>(documents.map((document) => document._id));
  for (const entry of tripFolder.list()) {
    if (!listed.has(entry.name)) deleteFolder(entry);
  }
}

// When nobody is signed in: tickets carry names and booking codes, and the next person to sign
// in on this phone mustn't find them
export function deleteAllLocalCopies() {
  deleteFolder(folder);
}

// Deletes a copy's folder (or a stray file). Never throws: a copy that can't be deleted mustn't
// turn a delete that worked on the backend into an error message.
function deleteFolder(entry: Directory | File) {
  try {
    if (entry.exists) entry.delete();
  } catch (error) {
    reportError(error, 'action');
  }
}

// Why a picked file can't be uploaded, checked before sending any bytes. The backend checks the
// same on what it received. The picker only offers PDFs and images, but some apps that provide
// files (cloud drives) ignore that filter.
function pickedFileProblem(file: PickedFile): string | null {
  if (!isDocumentType(mimeTypeOf(file))) return 'Only PDFs and images can be attached.';
  if (file.size !== undefined && file.size > DOCUMENT_MAX_BYTES) {
    return `Files can be up to ${DOCUMENT_MAX_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

// The picker's type, or one guessed from the name when the providing app didn't say
function mimeTypeOf(file: PickedFile): string {
  if (file.mimeType) return file.mimeType;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  return 'application/octet-stream';
}

// The phone's copy of a document, or null when there's none. Each copy sits in a folder named
// by the document's ID, under the file's own name: Android viewers title the file by its name
// on disk, so the boarding pass shows as 'Boarding pass.pdf', not as an ID.
function localCopy(document: DocumentRef): File | null {
  const copyFolder = new Directory(folder, document.tripId, document._id);
  if (!copyFolder.exists) return null;
  return copyFolder.list().find((entry) => entry instanceof File) ?? null;
}

// Where a new copy goes, its folder made if missing
function newCopy(document: DocumentRef, name: string): File {
  const copyFolder = new Directory(folder, document.tripId, document._id);
  copyFolder.create({ idempotent: true, intermediates: true });
  return new File(copyFolder, fileNameFrom(name));
}

// A name the file system accepts: no control characters, path separators or other reserved
// characters
function fileNameFrom(name: string): string {
  const safe = name.replace(/[\u0000-\u001f/\\:*?"<>|]/g, '_').trim();
  return safe === '' || safe === '.' || safe === '..' ? 'Document' : safe.slice(0, 120);
}

// Downloads a document through the backend's /booking-document route (convex/http.ts), which
// checks the sign-in token. Into the cache first, then moved into place: on Android a download
// cut off halfway leaves a partial file, which would otherwise open as a broken ticket next time.
async function download(
  document: BookingDocument,
  getToken: () => Promise<string | null>,
): Promise<File> {
  const token = await withTimeout(getToken(), TOKEN_TIMEOUT_MS);
  if (token === null) throw new Error('Signed out: no token to download the document with');
  const url = `${env.convexSiteUrl}/booking-document?id=${encodeURIComponent(document._id)}`;
  const partial = await File.downloadFileAsync(url, new File(Paths.cache, `${document._id}.part`), {
    headers: { Authorization: `Bearer ${token}` },
    idempotent: true,
  });
  const copy = newCopy(document, document.name);
  partial.move(copy);
  return copy;
}

// Keeps the picked file (already in the app's cache) as the phone's copy, so a ticket added from
// this phone opens offline without downloading it again. Not worth failing the upload over: the
// file downloads on first open instead.
function keepPickedCopy(file: PickedFile, document: DocumentRef) {
  try {
    new File(file.uri).move(newCopy(document, file.name));
  } catch {
    // Left in the cache, which Android clears by itself
  }
}
