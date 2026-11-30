# Known issues

Problems found in reviews and left for later on purpose. Each one names where it is, what goes
wrong, and the fix we have in mind. Delete an entry in the PR that fixes it.

From the Google requests audit (`fix/places-api-usage`, November 2026):

## Every app start pays Google for the searches again

- **Where:** `src/features/places/trip-places.tsx`, `src/app/_layout.tsx` (the query cache)
- **What happens:** Google's answers are cached in memory only, so after a restart the first look
  at each side is a new nearby search (4 paid calls; 1,000 free a month, so about 250 searches).
  Its answer names the photos anew, so they're downloaded (and paid for) again too.
- **Fix:** keeping answers on the phone or the backend would save most of them, but Google's terms
  restrict storing Places content (place IDs are exempt). Check the terms before building it. A
  daily quota in Google Cloud caps the spend meanwhile.

From the review of the admin dashboard PR (`feat/admin-dashboard`, November 2026):

## TalkBack can reach the screens under the suspended cover

- **Where:** `src/features/auth/components/suspended-screen.tsx`
- **What happens:** `accessibilityViewIsModal` only works on iOS. On Android a screen reader can
  still move to the tabs and cards behind the cover. (The backend refuses everything anyway.)
- **Fix:** while suspended, give the Stack's wrapper `importantForAccessibility="no-hide-descendants"`.

## Dashboard: active users, last seen and trip counts past 2,000 rows

- **Where:** `convex/admin.ts` (`dashboard`, the `devices` and `tripMembers` reads)
- **What happens:** both tables are read with `.take(ADMIN_COUNT_LIMIT)`, oldest first. Past
  2,000 rows the newest users show "Not seen yet · 0 trips" and are missing from the active
  counts. Only the users and content tiles say "2,000+".
- **Fix:** look up devices and memberships per user (both have indexes that start with the user),
  or keep running counts with the Convex aggregate component once the app has that many users.

## Dashboard: the Users list draws every row at once

- **Where:** `src/features/admin/components/users-section.tsx`
- **What happens:** opening the card mounts a row and an avatar per user (up to 2,000) inside a
  ScrollView, and re-renders them on every live update. Fine for tens of users, slow for
  thousands.
- **Fix:** a `FlatList`, or the first 50 rows with "Show more".
