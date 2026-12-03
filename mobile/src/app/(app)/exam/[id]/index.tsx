import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { examsApi } from '@/api/oopai';
import type { Exam } from '@/api/types';
import {
  AppText,
  Badge,
  Button,
  Card,
  Dialog,
  ErrorState,
  FormMessage,
  LoadingState,
  MixBar,
  Page,
  SectionHeader,
  StatGrid,
  StatTile,
} from '@/components';
import { StatusBadge } from '@/components/exam';
import { errorMessage, useApi } from '@/hooks/useApi';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, examTypeLabel, minutes, plural, relativeTime } from '@/lib/format';
import { colors, spacing } from '@/theme';

const busy = (e: Exam) => e.status === 'pending' || e.status === 'generating';

function Generating({ exam }: { exam: Exam }) {
  return (
    <Card tone="dark" stitched>
      <View style={styles.generating}>
        <ActivityIndicator color={colors.textOnDark} />
        <AppText variant="h2" color={colors.textOnDark} align="center">
          {exam.status === 'pending' ? 'Queued for writing' : 'Writing your questions'}
        </AppText>
        <AppText variant="body" color={colors.textOnDark} align="center">
          The AI is preparing {plural(exam.question_count, 'question')} with answer keys. This page updates by itself, and you can leave
          it and come back.
        </AppText>
      </View>
    </Card>
  );
}

export default function ExamOverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: exam, error, loading, refreshing, reload, setData } = useApi(
    useCallback(() => examsApi.get(id), [id]),
    [id],
    { pollMs: 3000, poll: busy },
  );
  const [action, setAction] = useState<'retry' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Once started or submitted, this exam lives on its own screens.
  useEffect(() => {
    if (exam?.sitting_status === 'submitted') router.replace(`/exam/${exam.id}/result`);
    else if (exam?.sitting_status === 'in_progress') router.replace(`/exam/${exam.id}/take`);
  }, [exam?.id, exam?.sitting_status]);

  const categories = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const t of exam?.topics ?? []) map.set(t.category.name, [...(map.get(t.category.name) ?? []), t.topic.name]);
    return [...map.entries()];
  }, [exam?.topics]);

  const retry = async () => {
    setAction('retry');
    setActionError(null);
    try {
      setData(await examsApi.retry(id));
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setAction(null);
    }
  };
  const remove = async () => {
    setAction('delete');
    setActionError(null);
    try {
      await examsApi.remove(id);
      setConfirmDelete(false);
      router.replace('/exams');
    } catch (e) {
      setConfirmDelete(false);
      setActionError(errorMessage(e));
    } finally {
      setAction(null);
    }
  };

  if (loading) return <Page back title="Exam"><LoadingState label="Loading exam…" /></Page>;
  if (!exam) return <Page back title="Exam"><ErrorState message={error ?? 'Exam not found.'} onRetry={reload} /></Page>;

  const ready = exam.status === 'ready' && !exam.sitting_status;
  return (
    <Page
      back
      eyebrow={examTypeLabel(exam.exam_type)}
      title={exam.title}
      refreshing={refreshing}
      onRefresh={reload}
      footer={
        ready ? (
          <Button title="Continue to instructions" icon="arrowRight" onPress={() => router.push(`/exam/${exam.id}/instructions`)} />
        ) : exam.status === 'failed' ? (
          <Button title="Try generating again" icon="refresh" loading={action === 'retry'} onPress={retry} />
        ) : undefined
      }>
      <View style={styles.badges}>
        <StatusBadge exam={exam} />
        <Badge label={DIFFICULTY_LABEL[exam.difficulty]} />
        <AppText variant="caption" color={colors.textMuted}>
          Created {relativeTime(exam.created_at)}
        </AppText>
      </View>

      {busy(exam) ? <Generating exam={exam} /> : null}
      {exam.status === 'failed' ? (
        <FormMessage tone="error" message={exam.failure_reason ?? 'The questions could not be written. You can try again.'} />
      ) : null}
      {actionError ? <FormMessage tone="error" message={actionError} /> : null}

      <StatGrid>
        <StatTile icon="file" label="Questions" value={String(exam.question_count)} />
        <StatTile icon="check" label="Marks" value={String(exam.total_marks)} />
        <StatTile icon="clock" label="Time" value={minutes(exam.duration_minutes)} />
        <StatTile icon="layers" label="Topics" value={String(exam.topic_count)} />
      </StatGrid>

      <SectionHeader title="Paper format" />
      <Card>
        {exam.sections.map((s) => (
          <View key={s.question_type} style={styles.row}>
            <AppText variant="body" style={styles.flex}>
              {QUESTION_TYPE_LABEL[s.question_type]}
            </AppText>
            <AppText variant="bodyBold">
              {s.count} × {plural(s.marks_each, 'mark')}
            </AppText>
          </View>
        ))}
        {exam.difficulty === 'mixed' ? (
          <View style={styles.mix}>
            <MixBar {...exam.difficulty_mix} />
          </View>
        ) : null}
      </Card>

      <SectionHeader title="Topics covered" />
      <Card>
        {categories.map(([category, topics]) => (
          <View key={category} style={styles.topicGroup}>
            <AppText variant="bodyBold">{category}</AppText>
            <AppText variant="caption" color={colors.textMuted}>
              {topics.join(' · ')}
            </AppText>
          </View>
        ))}
      </Card>

      {ready ? (
        <AppText variant="caption" color={colors.textMuted} align="center">
          The questions stay hidden until you start, so the timer is fair.
        </AppText>
      ) : null}
      {!busy(exam) ? (
        <Button variant="link" title="Delete this exam" onPress={() => setConfirmDelete(true)} />
      ) : null}

      <Dialog
        visible={confirmDelete}
        title="Delete exam?"
        message="This removes the exam and its questions. It can't be undone."
        onClose={() => setConfirmDelete(false)}
        actions={
          <>
            <Button title="Delete" loading={action === 'delete'} onPress={remove} />
            <Button variant="secondary" title="Keep it" onPress={() => setConfirmDelete(false)} />
          </>
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  generating: { alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  row: { flexDirection: 'row', paddingVertical: spacing.xs, gap: spacing.sm },
  mix: { marginTop: spacing.md },
  topicGroup: { paddingVertical: spacing.xs, gap: 2 },
});
