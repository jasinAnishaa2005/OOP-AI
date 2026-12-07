import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { examsApi, sittingApi } from '@/api/oopai';
import { AppText, Button, Card, ErrorState, FormMessage, Icon, LoadingState, Page, SectionHeader } from '@/components';
import type { IconName } from '@/components/Icon';
import { TopicHeader } from '@/components/exam';
import { errorMessage, useApi } from '@/hooks/useApi';
import { minutes, plural } from '@/lib/format';
import { colors, spacing } from '@/theme';

const RULES: { icon: IconName; text: string }[] = [
  { icon: 'clock', text: 'The timer starts when you press Start and keeps running if you leave the app or lose connection.' },
  { icon: 'check', text: 'Answers save automatically as you type. You can move between questions freely.' },
  { icon: 'flag', text: 'Flag any question to come back to it before you submit.' },
  { icon: 'code', text: 'For code-writing questions you can compile and run your Java code before submitting.' },
  { icon: 'alert', text: 'When time runs out, your saved answers are submitted automatically.' },
  { icon: 'shield', text: 'You can submit only once. Marking starts straight after.' },
];

export default function InstructionsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: exam, error, loading, reload } = useApi(useCallback(() => examsApi.get(id), [id]), [id]);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      await sittingApi.start(id);
      router.replace(`/exam/${id}/take`);
    } catch (e) {
      setStartError(errorMessage(e));
    } finally {
      setStarting(false);
    }
  };

  if (loading) return <Page back title="Instructions"><LoadingState /></Page>;
  if (!exam) return <Page back title="Instructions"><ErrorState message={error ?? 'Exam not found.'} onRetry={reload} /></Page>;

  return (
    <Page
      back
      eyebrow={`Before you begin · ${exam.title}`}
      title="Instructions"
      footer={
        <View style={styles.footer}>
          {startError ? <FormMessage tone="error" message={startError} /> : null}
          <Button title={`Start exam · ${minutes(exam.duration_minutes)}`} icon="play" loading={starting} onPress={start} />
        </View>
      }>
      <TopicHeader paths={exam.topics} detailed />
      <Card tone="dark" stitched>
        <View style={styles.summary}>
          <AppText variant="h2" color={colors.textOnDark}>
            {plural(exam.question_count, 'question')} · {exam.total_marks} marks
          </AppText>
          <AppText variant="body" color={colors.textOnDark}>
            You have {minutes(exam.duration_minutes)} once you start.
          </AppText>
        </View>
      </Card>
      {exam.instructions.length ? (
        <>
          <SectionHeader title="From your examiner" />
          <Card>
            {exam.instructions.map((line, i) => (
              <AppText key={i} variant="body" style={styles.line}>
                {i + 1}. {line}
              </AppText>
            ))}
          </Card>
        </>
      ) : null}
      <SectionHeader title="How it works" />
      <Card>
        {RULES.map((r) => (
          <View key={r.text} style={styles.rule}>
            <Icon name={r.icon} size={20} color={colors.textSecondary} />
            <AppText variant="body" style={styles.flex}>
              {r.text}
            </AppText>
          </View>
        ))}
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  summary: { padding: spacing.lg, gap: spacing.xs },
  line: { paddingVertical: spacing.xs },
  rule: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.sm, alignItems: 'flex-start' },
  footer: { gap: spacing.sm },
});
