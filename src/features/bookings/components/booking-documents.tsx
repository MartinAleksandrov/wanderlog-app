import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useConvexToken } from '@/lib/convex-token';
import { showError } from '@/lib/error-message';
import { reportError } from '@/lib/error-reporting';
import { api } from '@convex/_generated/api';
import type { Doc, Id } from '@convex/_generated/dataModel';
import { DOCUMENT_MAX_BYTES } from '@convex/lib/limits';
import { useMutation } from 'convex/react';
import { FileTextIcon, ImageIcon, PaperclipIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import {
  addPickedFile,
  deleteLocalCopy,
  isOnPhone,
  openDocument,
  pickDocuments,
  type BookingDocument,
  type PickedFile,
  type UploadCalls,
} from '../booking-documents';

// The files on a booking card: one button each, which opens it in the phone's viewer. For
// everyone in the trip, viewers too.
export function DocumentButtons({ documents }: { documents: BookingDocument[] }) {
  const { open, openingId } = useOpenDocument();
  if (documents.length === 0) return null;

  return (
    <View className="flex-row flex-wrap gap-2">
      {documents.map((document) => (
        <Button
          key={document._id}
          variant="outline"
          size="sm"
          className="max-w-full"
          disabled={openingId === document._id}
          onPress={() => open(document)}
        >
          {openingId === document._id ? (
            <ActivityIndicator size="small" />
          ) : (
            <Icon as={documentIcon(document)} className="size-4" />
          )}
          <Text numberOfLines={1} className="shrink">
            {document.name}
          </Text>
        </Button>
      ))}
    </View>
  );
}

// "Tickets & documents" in the booking form: the booking's files, each with a remove button,
// and a button to add more. Editors only, like the rest of the form.
export function DocumentsSection({
  booking,
  documents,
}: {
  booking: Doc<'bookings'>;
  documents: BookingDocument[];
}) {
  const { open, openingId } = useOpenDocument();
  const [addingName, setAddingName] = useState<string | null>(null);
  const generateUploadUrl = useMutation(api.bookingDocuments.generateUploadUrl);
  const addDocument = useMutation(api.bookingDocuments.add);
  const removeDocument = useMutation(api.bookingDocuments.remove);

  const calls: UploadCalls = {
    generateUploadUrl: () => generateUploadUrl({ bookingId: booking._id }),
    add: (storageId, name) => addDocument({ bookingId: booking._id, storageId, name }),
  };

  function add() {
    void pickDocuments()
      .then((files) => addOneByOne(files, booking.tripId, calls, setAddingName))
      .catch((error: unknown) => showError("Couldn't open your files", error))
      .finally(() => setAddingName(null));
  }

  function confirmRemove(document: BookingDocument) {
    Alert.alert(`Remove ${document.name}?`, 'It is deleted for everyone in this trip.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void removeDocument({ documentId: document._id })
            .then(() => deleteLocalCopy(document))
            .catch((error: unknown) => showError("Couldn't remove the file", error)),
      },
    ]);
  }

  return (
    <View className="gap-2">
      <Text className="text-sm font-medium">Tickets & documents</Text>
      {documents.map((document) => (
        <View key={document._id} className="flex-row items-center gap-1">
          <Button
            variant="outline"
            className="flex-1 justify-start"
            disabled={openingId === document._id}
            onPress={() => open(document)}
          >
            {openingId === document._id ? (
              <ActivityIndicator size="small" />
            ) : (
              <Icon as={documentIcon(document)} className="size-4" />
            )}
            <Text numberOfLines={1} className="shrink">
              {document.name}
            </Text>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${document.name}`}
            onPress={() => confirmRemove(document)}
          >
            <Icon as={XIcon} className="size-4 text-muted-foreground" />
          </Button>
        </View>
      ))}
      <Button variant="outline" disabled={addingName !== null} onPress={add}>
        {addingName !== null ? <ActivityIndicator size="small" /> : <Icon as={PaperclipIcon} />}
        <Text numberOfLines={1} className="shrink">
          {addingName !== null ? `Adding ${addingName}…` : 'Add a PDF or image'}
        </Text>
      </Button>
      <Text variant="muted" className="text-xs">
        Boarding passes, tickets, hotel confirmations: up to {DOCUMENT_MAX_BYTES / 1024 / 1024} MB
        each. Files you add or open are kept on this phone, so they open without internet.
      </Text>
    </View>
  );
}

// What the form shows before a new booking is saved: files need a booking to belong to
export function DocumentsAfterSave() {
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium">Tickets & documents</Text>
      <Text variant="muted" className="text-sm">
        Save the booking first, then open it again to add its tickets and confirmations.
      </Text>
    </View>
  );
}

// Opening a file, with the one being opened (it may download first) for its spinner
function useOpenDocument() {
  const getToken = useConvexToken();
  const [openingId, setOpeningId] = useState<Id<'bookingDocuments'> | null>(null);

  function open(document: BookingDocument) {
    setOpeningId(document._id);
    void openDocument(document, getToken)
      .catch((error: unknown) => {
        // A failed download leaves no copy behind (see openDocument)
        if (isOnPhone(document)) {
          // The copy is there, so the phone has no app for it (or the file is damaged)
          reportError(error, 'action');
          Alert.alert("Couldn't open the file", 'No app on this phone can open it.');
        } else {
          Alert.alert(
            "Couldn't open the file",
            'Check your internet connection. Once a file has opened, it opens without internet too.',
          );
        }
      })
      .finally(() => setOpeningId(null));
  }

  return { open, openingId };
}

// Uploads the picked files in turn, naming each one on the button while it goes. One file
// failing doesn't stop the others.
async function addOneByOne(
  files: PickedFile[],
  tripId: Id<'trips'>,
  calls: UploadCalls,
  setAddingName: (name: string) => void,
) {
  for (const file of files) {
    setAddingName(file.name);
    const problem = await addPickedFile(file, tripId, calls).catch((error: unknown) => {
      showError(`Couldn't add ${file.name}`, error);
      return null;
    });
    if (problem !== null) Alert.alert(`Couldn't add ${file.name}`, problem);
  }
}

function documentIcon(document: BookingDocument) {
  return document.contentType.startsWith('image/') ? ImageIcon : FileTextIcon;
}
