import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { Readiness, SystemStats } from '@/api/types';
import { Badge, Card, ErrorState, ListRow, LoadingState, Page, SectionHeader, StatGrid, StatTile } from '@/components';
import { useApi } from '@/hooks/useApi';
import { spacing } from '@/theme';

async function loadAdmin(): Promise<{ stats: SystemStats; ready: Readiness | null }> {
  const [stats, ready] = await Promise.all([adminApi.stats(), adminApi.ready().catch(() => null)]);
  return { stats, ready };
}

const n = (r: Record<string, number>, k: string) => String(r[k] ?? 0);

export default function AdminScreen() {
  const { data, error, loading, refreshing, reload } = useApi(loadAdmin, [], { pollMs: 15000 });
  const s = data?.stats;
  const healthy = data?.ready?.status === 'ok';
  const failedCalls = s ? Object.entries(s.ai_calls_last_24h).filter(([k]) => k !== 'success' && k !== 'pending').reduce((t, [, v]) => t + v, 0) : 0;

  return (
    <Page eyebrow="Administration" title="Admin" refreshing={refreshing} onRefresh={reload}>
      {loading ? (
        <LoadingState label="Loading system overview…" />
      ) : !s ? (
        <ErrorState message={error ?? 'Could not load the overview.'} onRetry={reload} />
      ) : (
        <>
          <Card tone={healthy ? 'muted' : 'outline'} onPress={() => router.push('/admin/monitoring')} accessibilityLabel="System status">
            <View style={styles.status}>
              <Badge label={healthy ? 'All systems ready' : 'Attention needed'} tone={healthy ? 'success' : 'danger'} icon={healthy ? 'check' : 'alert'} />
              <Badge label={`Sandbox: ${s.sandbox_mode}`} tone={s.sandbox_mode === 'disabled' ? 'warning' : 'neutral'} />
              <Badge label={`Generation: ${s.generation_execution}`} />
            </View>
          </Card>
          <SectionHeader title="Users" action="Manage" onAction={() => router.push('/admin/users')} />
          <StatGrid>
            <StatTile icon="users" label="Total" value={n(s.users, 'total')} />
            <StatTile icon="user" label="Students" value={n(s.users, 'student')} />
            <StatTile icon="shield" label="Admins" value={n(s.users, 'admin')} />
            <StatTile icon="lock" label="Blocked" value={n(s.users, 'inactive')} />
          </StatGrid>
          <SectionHeader title="Exams" action="Browse" onAction={() => router.push('/admin/exams')} />
          <StatGrid>
            <StatTile icon="check" label="Ready" value={n(s.exams, 'ready')} />
            <StatTile icon="clock" label="Writing" value={String((s.exams.pending ?? 0) + (s.exams.generating ?? 0))} />
            <StatTile icon="alert" label="Failed" value={n(s.exams, 'failed')} />
            <StatTile icon="file" label="Submitted" value={n(s.sittings, 'submitted')} />
          </StatGrid>
          <SectionHeader title="Marking and AI" />
          <StatGrid>
            <StatTile icon="check" label="Marked" value={n(s.marking, 'marked')} />
            <StatTile icon="clock" label="In marking" value={String((s.marking.pending ?? 0) + (s.marking.marking ?? 0))} />
            <StatTile icon="server" label="AI calls 24 h" value={String(Object.values(s.ai_calls_last_24h).reduce((a, b) => a + b, 0))} />
            <StatTile icon="alert" label="AI failures 24 h" value={String(failedCalls)} />
          </StatGrid>
          <SectionHeader title="Manage" />
          <Card>
            <ListRow icon="users" title="Users" subtitle="Search, change roles, block or unblock" onPress={() => router.push('/admin/users')} />
            <ListRow icon="book" title="Exams" subtitle="Inspect generated exams, answer keys and AI attempts" onPress={() => router.push('/admin/exams')} />
            <ListRow icon="layers" title="Presets" subtitle="Create and edit exam templates" onPress={() => router.push('/admin/templates')} />
            <ListRow icon="grid" title="Topic library" subtitle="12 categories, 43 chapters, 179 topics" onPress={() => router.push('/admin/topics')} />
            <ListRow icon="server" title="Monitoring" subtitle="Health, readiness and job queues" onPress={() => router.push('/admin/monitoring')} />
          </Card>
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
