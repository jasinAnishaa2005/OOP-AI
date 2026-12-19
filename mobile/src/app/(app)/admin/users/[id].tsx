import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { Role } from '@/api/types';
import { AppText, Badge, Button, Card, Dialog, ErrorState, FormMessage, LoadingState, Page, SectionHeader, StatGrid, StatTile } from '@/components';
import { errorMessage, useApi } from '@/hooks/useApi';
import { dateTime, pct } from '@/lib/format';
import { useAuthStore } from '@/store/auth';
import { colors, spacing } from '@/theme';

type Change = { role?: Role; is_active?: boolean };

export default function AdminUserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useAuthStore((s) => s.user);
  const { data: u, error, loading, refreshing, reload, setData } = useApi(() => adminApi.user(id), [id]);
  const [confirm, setConfirm] = useState<Change | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const apply = async () => {
    if (!confirm) return;
    setSaving(true);
    setSaveError(null);
    try {
      setData(await adminApi.updateUser(id, confirm));
      setConfirm(null);
    } catch (e) {
      setSaveError(errorMessage(e));
      setConfirm(null);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Page back title="User"><LoadingState /></Page>;
  if (!u) return <Page back title="User"><ErrorState message={error ?? 'User not found.'} onRetry={reload} /></Page>;

  const self = me?.id === u.id;
  const describe = (c: Change) =>
    c.is_active === false
      ? { title: `Block ${u.full_name}?`, message: 'They are signed out on every device and cannot sign in until unblocked.', action: 'Block user' }
      : c.is_active === true
        ? { title: `Unblock ${u.full_name}?`, message: 'They can sign in again.', action: 'Unblock user' }
        : c.role === 'admin'
          ? { title: 'Make admin?', message: 'Admins can manage users, presets and see every exam with its answer key.', action: 'Make admin' }
          : { title: 'Remove admin role?', message: 'They become a student and lose access to the admin area.', action: 'Make student' };
  const d = confirm ? describe(confirm) : null;

  return (
    <Page back eyebrow="User" title={u.full_name} subtitle={u.email} refreshing={refreshing} onRefresh={reload}>
      <View style={styles.badges}>
        <Badge label={u.role === 'admin' ? 'Admin' : 'Student'} tone={u.role === 'admin' ? 'dark' : 'neutral'} />
        <Badge label={u.is_active ? 'Active' : 'Blocked'} tone={u.is_active ? 'success' : 'danger'} />
        {self ? <Badge label="You" tone="info" /> : null}
      </View>
      <Card>
        <AppText variant="caption" color={colors.textMuted}>
          Student ID
        </AppText>
        <AppText variant="bodyBold">{u.student_id ?? '—'}</AppText>
        <AppText variant="caption" color={colors.textMuted} style={styles.top}>
          Joined {dateTime(u.created_at)} · updated {dateTime(u.updated_at)}
        </AppText>
      </Card>
      <SectionHeader title="Activity" />
      <StatGrid>
        <StatTile icon="book" label="Exams created" value={String(u.exams_created)} />
        <StatTile icon="file" label="Submitted" value={String(u.exams_submitted)} />
        <StatTile icon="check" label="Marked" value={String(u.exams_marked)} />
        <StatTile icon="chart" label="Average" value={pct(u.average_percentage)} />
      </StatGrid>
      <SectionHeader title="Access" />
      {saveError ? <FormMessage tone="error" message={saveError} /> : null}
      {self ? (
        <AppText variant="caption" color={colors.textMuted}>
          You can&apos;t change your own role or block yourself.
        </AppText>
      ) : (
        <View style={styles.actions}>
          <Button
            variant="secondary"
            title={u.role === 'admin' ? 'Make student' : 'Make admin'}
            icon="shield"
            onPress={() => setConfirm({ role: u.role === 'admin' ? 'student' : 'admin' })}
          />
          <Button
            variant={u.is_active ? 'primary' : 'secondary'}
            title={u.is_active ? 'Block user' : 'Unblock user'}
            icon={u.is_active ? 'lock' : 'key'}
            onPress={() => setConfirm({ is_active: !u.is_active })}
          />
        </View>
      )}
      <Dialog
        visible={!!d}
        title={d?.title ?? ''}
        message={d?.message}
        onClose={() => setConfirm(null)}
        actions={
          <>
            <Button title={d?.action ?? 'Confirm'} loading={saving} onPress={apply} />
            <Button variant="secondary" title="Cancel" onPress={() => setConfirm(null)} />
          </>
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  top: { marginTop: spacing.sm },
  actions: { gap: spacing.sm },
});
