import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { meApi } from '@/api/oopai';
import type { Analytics, Breakdown } from '@/api/types';
import {
  AppText,
  BarList,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScoreRing,
  SectionHeader,
  Segmented,
  StatGrid,
  StatTile,
  TrendChart,
} from '@/components';
import { useApi } from '@/hooks/useApi';
import { grade, marks, pct, plural, shortDate } from '@/lib/format';
import { colors, spacing } from '@/theme';

type Dimension = 'by_category' | 'by_chapter' | 'by_topic' | 'by_question_type' | 'by_difficulty';
const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: 'by_category', label: 'Category' },
  { value: 'by_chapter', label: 'Chapter' },
  { value: 'by_topic', label: 'Topic' },
];
const FORMATS: { value: Dimension; label: string }[] = [
  { value: 'by_question_type', label: 'Question type' },
  { value: 'by_difficulty', label: 'Difficulty' },
];

const bars = (rows: Breakdown[]) =>
  rows.map((b) => ({
    key: b.key,
    label: b.label,
    percentage: b.percentage,
    detail: `${marks(b.awarded)} of ${marks(b.max_marks)} marks · ${plural(b.questions, 'question')}`,
  }));

export default function ProgressScreen() {
  const fetcher = useCallback(() => meApi.analytics(), []);
  const { data, error, loading, refreshing, reload } = useApi<Analytics>(fetcher, []);
  const [dim, setDim] = useState<Dimension>('by_category');
  const [fmt, setFmt] = useState<Dimension>('by_question_type');
  const [showAll, setShowAll] = useState(false);

  const rows = data ? data[dim] : [];
  return (
    <Page eyebrow="Performance" title="Progress" refreshing={refreshing} onRefresh={reload}>
      {loading ? (
        <LoadingState label="Crunching your results…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data || data.exams_marked === 0 ? (
        <EmptyState
          icon="chart"
          title="No marked exams yet"
          message={
            data?.exams_submitted
              ? 'Your submitted exams are being marked. Analytics appear as soon as the first result is ready.'
              : 'Take an exam to see your scores by category, chapter, topic and question type.'
          }
          actionTitle="Create exam"
          onAction={() => router.push('/exam/new')}
        />
      ) : (
        <>
          <Card stitched>
            <View style={styles.summary}>
              <ScoreRing percentage={data.average_percentage ?? 0} label="average" />
              <View style={styles.summaryText}>
                <AppText variant="h2">{grade(data.average_percentage)}</AppText>
                <AppText variant="body" color={colors.textSecondary}>
                  {marks(data.awarded)} of {marks(data.max_marks)} marks across {plural(data.exams_marked, 'marked exam')}.
                </AppText>
              </View>
            </View>
          </Card>
          <StatGrid>
            <StatTile icon="check" label="Best" value={pct(data.best_percentage)} />
            <StatTile icon="book" label="Submitted" value={String(data.exams_submitted)} hint={`${data.exams_marked} marked`} />
          </StatGrid>

          <SectionHeader title="Score trend" />
          <Card>
            <TrendChart points={data.trend.map((t) => ({ label: shortDate(t.marked_at), value: t.percentage }))} />
            <AppText variant="caption" color={colors.textMuted}>
              Your last {plural(data.trend.length, 'marked exam')}, oldest first.
            </AppText>
          </Card>

          {data.weakest_topics.length ? (
            <>
              <SectionHeader title="Weakest topics" action="Review mistakes" onAction={() => router.push('/mistakes')} />
              <Card tone="muted">
                <BarList items={bars(data.weakest_topics)} />
              </Card>
            </>
          ) : null}

          <SectionHeader title="By syllabus" />
          <Segmented value={dim} onChange={(v) => { setDim(v); setShowAll(false); }} options={DIMENSIONS} />
          <Card>
            <BarList items={bars(showAll ? rows : rows.slice(0, 8))} />
            {rows.length > 8 ? (
              <AppText
                variant="label"
                color={colors.textSecondary}
                style={styles.more}
                accessibilityRole="button"
                onPress={() => setShowAll((s) => !s)}>
                {showAll ? 'Show fewer' : `Show all ${rows.length}`}
              </AppText>
            ) : null}
          </Card>

          <SectionHeader title="By format" />
          <Segmented value={fmt} onChange={setFmt} options={FORMATS} />
          <Card>
            <BarList items={bars(data[fmt])} />
          </Card>
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  // A real basis (not flex: 1) lets the text wrap under the ring on narrow screens instead of squeezing.
  summaryText: { flexGrow: 1, flexBasis: 140, minWidth: 0, gap: spacing.xs },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg, flexWrap: 'wrap' },
  more: { textAlign: 'center', marginTop: spacing.md, textDecorationLine: 'underline' },
});
