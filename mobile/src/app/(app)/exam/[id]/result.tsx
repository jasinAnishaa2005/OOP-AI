import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { resultsApi } from '@/api/oopai';
import type { Breakdown, Result } from '@/api/types';
import {
  AppText,
  BarList,
  Button,
  Card,
  ErrorState,
  FormMessage,
  LoadingState,
  Page,
  ScoreRing,
  SectionHeader,
  Segmented,
  StatGrid,
  StatTile,
} from '@/components';
import { QuestionReview } from '@/components/exam';
import { errorMessage, useApi } from '@/hooks/useApi';
import { dateTime, grade, marks, pct } from '@/lib/format';
import { topicHeadline, topicSubline } from '@/lib/topics';
import { colors, spacing } from '@/theme';

type Filter = 'all' | 'lost' | 'flagged';
type View_ = 'type' | 'difficulty' | 'topic';

const bars = (items: Breakdown[]) =>
  items.map((b) => ({ key: b.key, label: b.label, percentage: b.percentage, detail: `${marks(b.awarded)}/${marks(b.max_marks)}` }));

const inProgress = (r: Result) => r.marking_status === 'pending' || r.marking_status === 'marking';

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: result, error, loading, refreshing, reload, setData } = useApi(
    useCallback(() => resultsApi.get(id), [id]),
    [id],
    { pollMs: 3000, poll: inProgress },
  );
  const [filter, setFilter] = useState<Filter>('all');
  const [breakdown, setBreakdown] = useState<View_>('type');
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const questions = useMemo(() => {
    const qs = [...(result?.questions ?? [])].sort((a, b) => a.position - b.position);
    return qs
      .map((q, i) => ({ q, n: i + 1 }))
      .filter(({ q }) => filter === 'all' || (filter === 'lost' ? q.awarded < q.max_marks : q.flagged));
  }, [result?.questions, filter]);

  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      setData(await resultsApi.retry(id));
    } catch (e) {
      setRetryError(errorMessage(e));
    } finally {
      setRetrying(false);
    }
  };

  if (loading) return <Page back={() => router.replace('/exams')} title="Result"><LoadingState label="Loading result…" /></Page>;
  if (!result)
    return (
      <Page back={() => router.replace('/exams')} title="Result">
        <ErrorState message={error ?? 'Result not found.'} onRetry={reload} />
      </Page>
    );

  const marked = result.marking_status === 'marked';
  const percentage = result.percentage ?? 0;
  const full = result.questions.filter((q) => q.awarded >= q.max_marks).length;
  const zero = result.questions.filter((q) => q.awarded === 0).length;

  return (
    <Page
      back={() => router.replace('/exams')}
      eyebrow={`Result · ${result.title}`}
      title={topicHeadline(result.topics) ?? result.title}
      subtitle={[
        topicSubline(result.topics),
        `Submitted ${dateTime(result.submitted_at)}${result.submit_reason === 'time_expired' ? ' · time ran out' : ''}`,
      ]
        .filter(Boolean)
        .join(' · ')}
      refreshing={refreshing}
      onRefresh={reload}>
      {inProgress(result) ? (
        <Card tone="dark" stitched>
          <View style={styles.center}>
            <ActivityIndicator color={colors.textOnDark} />
            <AppText variant="h2" color={colors.textOnDark} align="center">
              {result.marking_status === 'pending' ? 'Waiting to be marked' : 'Marking your answers'}
            </AppText>
            <AppText variant="body" color={colors.textOnDark} align="center">
              Multiple-choice questions are marked instantly. Written and code answers are marked against the rubric, which can take a
              minute. This page updates by itself.
            </AppText>
          </View>
        </Card>
      ) : null}

      {result.marking_status === 'failed' ? (
        <Card>
          <View style={styles.center}>
            <AppText variant="h2" align="center">
              Marking didn&apos;t finish
            </AppText>
            <AppText variant="body" color={colors.textSecondary} align="center">
              {result.marking_error ?? 'The marking service had a problem. Your answers are safe.'}
            </AppText>
            {retryError ? <FormMessage tone="error" message={retryError} /> : null}
            <Button title="Try marking again" icon="refresh" loading={retrying} onPress={retry} />
          </View>
        </Card>
      ) : null}

      {marked ? (
        <>
          <Card stitched>
            <View style={styles.score}>
              <ScoreRing percentage={percentage} label={grade(percentage)} />
              <View style={styles.scoreText}>
                <AppText variant="display">{pct(percentage)}</AppText>
                <AppText variant="bodyBold" color={colors.textSecondary}>
                  {marks(result.score ?? 0)} of {marks(result.total_marks)} marks
                </AppText>
              </View>
            </View>
          </Card>
          <StatGrid>
            <StatTile icon="file" label="Questions" value={String(result.questions.length)} />
            <StatTile icon="check" label="Full marks" value={String(full)} />
            <StatTile icon="alert" label="No marks" value={String(zero)} />
            <StatTile icon="flag" label="Flagged" value={String(result.questions.filter((q) => q.flagged).length)} />
          </StatGrid>
          <SectionHeader title="Breakdown" />
          <Segmented<View_>
            value={breakdown}
            onChange={setBreakdown}
            options={[
              { value: 'type', label: 'Type' },
              { value: 'difficulty', label: 'Difficulty' },
              { value: 'topic', label: 'Topic' },
            ]}
          />
          <Card>
            <BarList
              items={bars(
                breakdown === 'type' ? result.by_question_type : breakdown === 'difficulty' ? result.by_difficulty : result.by_topic,
              )}
            />
          </Card>
          <SectionHeader title="Answers and feedback" />
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'lost', label: 'Lost marks' },
              { value: 'flagged', label: 'Flagged' },
            ]}
          />
          {questions.length === 0 ? (
            <AppText variant="body" color={colors.textMuted} align="center">
              {filter === 'lost' ? 'Full marks on every question.' : 'No questions match this filter.'}
            </AppText>
          ) : null}
          {questions.map(({ q, n }) => (
            <QuestionReview
              key={q.id}
              number={n}
              item={{ ...q, question: q }}
              showTrail={result.topics.length > 1}
              initiallyOpen={filter !== 'all'}
            />
          ))}
          <View style={styles.actions}>
            <Button variant="secondary" title="Review all my mistakes" onPress={() => router.push('/mistakes')} />
            <Button title="Create another exam" icon="plus" onPress={() => router.push('/exam/new')} />
          </View>
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  score: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl, padding: spacing.lg, flexWrap: 'wrap' },
  // A real basis (not flex: 1) lets the figures wrap under the ring on narrow screens instead of squeezing.
  scoreText: { flexGrow: 1, flexBasis: 140 },
  actions: { gap: spacing.sm, marginTop: spacing.md },
});
