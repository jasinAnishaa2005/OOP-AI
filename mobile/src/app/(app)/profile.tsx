import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Badge, Button, Card, Dialog, ListRow, Page } from '@/components';
import { useAuthStore } from '@/store/auth';
import { colors, spacing } from '@/theme';

export default function ProfileScreen() {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const [confirm, setConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  if (!user) return null;
  const initials = user.full_name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Page back title="Profile">
      <Card stitched>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <AppText variant="h1" color={colors.textOnDark}>
              {initials}
            </AppText>
          </View>
          <AppText variant="h2" align="center">
            {user.full_name}
          </AppText>
          <Badge label={user.role === 'admin' ? 'Administrator' : 'Student'} tone={user.role === 'admin' ? 'dark' : 'neutral'} icon={user.role === 'admin' ? 'shield' : 'user'} />
        </View>
      </Card>
      <Card>
        <ListRow icon="mail" title="Email" subtitle={user.email} />
        {user.student_id ? <ListRow icon="id" title="Student ID" subtitle={user.student_id} /> : null}
      </Card>
      <Button variant="secondary" title="Sign out" icon="logout" onPress={() => setConfirm(true)} />
      <Dialog
        visible={confirm}
        title="Sign out?"
        message="You will need your email or student ID and password to sign in again."
        onClose={() => setConfirm(false)}
        actions={
          <>
            <Button
              title="Sign out"
              loading={signingOut}
              onPress={async () => {
                setSigningOut(true);
                await signOut();
              }}
            />
            <Button variant="secondary" title="Cancel" onPress={() => setConfirm(false)} />
          </>
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  identity: { alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
