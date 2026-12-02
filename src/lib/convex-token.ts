import { useAuth } from '@clerk/expo';

// A function that returns the signed-in user's Convex token, for requests the Convex client
// doesn't make itself (a file download through a convex.site route). The same choice as Convex's
// own ConvexProviderWithClerk: Clerk's session token when it's already addressed to Convex,
// otherwise the "convex" JWT template. null when signed out.
export function useConvexToken(): () => Promise<string | null> {
  const { getToken, sessionClaims } = useAuth();
  return () => (sessionClaims?.aud === 'convex' ? getToken() : getToken({ template: 'convex' }));
}
