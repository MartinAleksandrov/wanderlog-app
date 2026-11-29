import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Separator } from '@/components/ui/separator';
import { Text } from '@/components/ui/text';
import { SignOutButton } from '@/features/auth';
import { TravelSection, useStillWhileScrolling } from '@/features/journal';
import { APP_LOCALE } from '@/lib/locale';
import { useUser } from '@clerk/expo';
import { api } from '@convex/_generated/api';
import { useQuery } from 'convex/react';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { LayoutDashboardIcon } from 'lucide-react-native';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// The fifth tab: who is signed in, where they've been (the globe and their past trips' journals,
// see the journal feature), and sign out. Name, email, photo and join date come from Clerk (the
// account's owner); the app role and trip count come from our backend.
export function AccountScreen() {
  const { user } = useUser();
  const me = useQuery(api.users.me);
  const router = useRouter();
  const globe = useStillWhileScrolling();

  const email = user?.primaryEmailAddress?.emailAddress;
  const name = user?.fullName || email?.split('@')[0] || 'Traveller';

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView
          contentContainerClassName="gap-6 p-4"
          onScroll={globe.onScroll}
          // About 10 times a second: often enough to keep the globe still until the scroll ends
          scrollEventThrottle={100}
        >
          <Text variant="h3">Account</Text>

          <View className="items-center gap-3">
            {user?.imageUrl ? (
              <Image
                source={{ uri: user.imageUrl }}
                style={{ width: 88, height: 88, borderRadius: 44 }}
                accessibilityLabel="Profile photo"
              />
            ) : null}
            <View className="items-center gap-1">
              <Text variant="large">{name}</Text>
              {email ? <Text variant="muted">{email}</Text> : null}
            </View>
          </View>

          {/* Its own view, to know where on the page the travel part (and its globe) is */}
          <View onLayout={globe.onLayout}>
            <TravelSection stillUntil={globe.stillUntil} />
          </View>

          <Card className="gap-0 py-0">
            <InfoRow
              label="Role"
              value={me ? (me.role === 'admin' ? 'Admin' : 'Traveller') : '…'}
            />
            <Separator />
            <InfoRow label="Trips" value={me ? String(me.tripCount) : '…'} />
            <Separator />
            <InfoRow
              label="Member since"
              value={
                user?.createdAt
                  ? user.createdAt.toLocaleDateString(APP_LOCALE, {
                      month: 'long',
                      year: 'numeric',
                    })
                  : '…'
              }
            />
          </Card>

          {/* Admins only: the role comes from our backend, which also refuses the dashboard's
            data to anyone else */}
          {me?.role === 'admin' ? (
            <Button variant="outline" onPress={() => router.push('/admin')}>
              <Icon as={LayoutDashboardIcon} />
              <Text>Admin dashboard</Text>
            </Button>
          ) : null}

          <SignOutButton />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between px-4 py-3">
      <Text variant="muted">{label}</Text>
      <Text className="font-medium">{value}</Text>
    </View>
  );
}
