import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { examsApi, meApi } from '@/api/oopai';
import {
  AppText,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  ListRow,
  LoadingState,
  Page,
  SectionHeader,
  StatGrid,
  StatTile,
} from '@/components';
import { useApi } from '@/hooks/useApi';
import { EXAM_STATUS_LABEL, minutes, pct, plural, relativeTime } from '@/lib/format';
import { examRoute } from '@/lib/routes';
import { examHeadline } from '@/lib/topics';
import { useAuthStore } from '@/store/auth';
import { colors, radii, spacing } from '@/theme';

async function loadDashboard() {
  const [exams, analytics, results] = await Promise.all([examsApi.list(20), meApi.analytics(), meApi.results(5)]);
  return { exams, analytics, results };
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function HomeScreen() {
  const user = useAuthStore((s) => s.user);
  const { data, error, loading, refreshing, reload } = useApi(loadDashboard, [], {
    pollMs: 5000,
    poll: (d) => d.exams.items.some((e) => e.status === 'pending' || e.status === 'generating'),
  });

  const active = data?.exams.items.filter((e) => e.sitting_status === 'in_progress') ?? [];
  const upcoming =
    data?.exams.items.filter((e) => !e.sitting_status && e.status !== 'failed').slice(0, 3) ?? [];
  const a = data?.analytics;

  return (
    <Page
      eyebrow={greeting()}
      title={user?.full_name.split(' ')[0] ?? 'Welcome'}
      refreshing={refreshing}
      onRefresh={reload}
      right={
        <IconButton icon="user" label="Profile and settings" onPress={() => router.push('/profile')} />
      }>
      <Card tone="dark" stitched onPress={() => router.push('/exam/new')} accessibilityLabel="Create a new exam">
        <View style={styles.hero}>
          <View style={styles.flex}>
            <AppText variant="h2" color={colors.textOnDark}>
              Start a new exam
            </AppText>
            <AppText variant="body" color={colors.secondaryButton}>
              Pick topics from 12 syllabus categories, choose a preset or build your own format.
            </AppText>
          </View>
          <View style={styles.heroIcon}>
            <Icon name="plus" size={28} color={colors.textPrimary} strokeWidth={2.4} />
          </View>
        </View>
      </Card>

      {loading ? (
        <LoadingState label="Loading your dashboard…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : data && a ? (
        <>
          {active.map((e) => (
            <Card key={e.id} tone="paper" onPress={() => router.push(examRoute(e))} accessibilityLabel={`Resume ${examHeadline(e)}, ${e.title}`}>
              <View style={styles.row}>
                <Icon name="clock" size={22} color={colors.warning} />
                <View style={styles.flex}>
                  <AppText variant="bodyBold">Exam in progress</AppText>
                  <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                    {examHeadline(e)} · {e.title}
                  </AppText>
                </View>
                <Badge label="Resume" tone="warning" />
              </View>
            </Card>
          ))}

          <SectionHeader title="Your progress" action={a.exams_marked ? 'Analytics' : undefined} onAction={() => router.push('/progress')} />
          <StatGrid>
            <StatTile icon="chart" label="Average score" value={pct(a.average_percentage)} hint={plural(a.exams_marked, 'marked exam')} />
            <StatTile icon="check" label="Best score" value={pct(a.best_percentage)} hint={plural(a.exams_submitted, 'submission')} />
          </StatGrid>

          {a.weakest_topics.length ? (
            <Card tone="muted">
              <AppText variant="label" color={colors.textSecondary}>
                Focus next on
              </AppText>
              {a.weakest_topics.slice(0, 3).map((t) => (
                <View key={t.key} style={styles.weak}>
                  <AppText variant="body" style={styles.flex} numberOfLines={1}>
                    {t.label}
                  </AppText>
                  <AppText variant="bodyBold" color={colors.error}>
                    {pct(t.percentage)}
                  </AppText>
                </View>
              ))}
              <Button variant="link" title="Review mistakes" onPress={() => router.push('/mistakes')} />
            </Card>
          ) : null}

          <SectionHeader title="Ready to take" action="All exams" onAction={() => router.push('/exams')} />
          {upcoming.length ? (
            <Card>
              {upcoming.map((e) => (
                <ListRow
                  key={e.id}
                  icon="file"
                  title={examHeadline(e)}
                  subtitle={`${e.title} · ${plural(e.question_count, 'question')} · ${minutes(e.duration_minutes)} · ${relativeTime(e.created_at)}`}
                  right={<Badge label={EXAM_STATUS_LABEL[e.status]} tone={e.status === 'ready' ? 'success' : 'info'} />}
                  onPress={() => router.push(examRoute(e))}
                />
              ))}
            </Card>
          ) : (
            <EmptyState
              icon="book"
              title="No exams waiting"
              message="Create an exam and it will appear here while the questions are prepared."
              actionTitle="Create exam"
              onAction={() => router.push('/exam/new')}
            />
          )}

          {data.results.items.length ? (
            <>
              <SectionHeader title="Recent results" />
              <Card>
                {data.results.items.map((r) => (
                  <ListRow
                    key={r.exam_id}
                    icon="chart"
                    title={examHeadline(r)}
                    subtitle={`${r.title} · ${relativeTime(r.submitted_at)}`}
                    right={
                      r.percentage !== null ? (
                        <AppText variant="bodyBold">{pct(r.percentage)}</AppText>
                      ) : (
                        <Badge label={r.marking_status === 'failed' ? 'Failed' : 'Marking'} tone={r.marking_status === 'failed' ? 'danger' : 'info'} />
                      )
                    }
                    onPress={() => router.push(`/exam/${r.exam_id}/result`)}
                  />
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  heroIcon: {
    width: 52,
    height: 52,
    borderRadius: radii.pill,
    backgroundColor: colors.secondaryButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  weak: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
});
