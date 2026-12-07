import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Answer, Question } from '@/api/types';
import { AppText, Badge, Button, Card, Dialog, ErrorState, FormMessage, Icon, LoadingState, Page, ProgressBar } from '@/components';
import { AnswerArea } from '@/components/exam';
import { useSitting, type SaveState } from '@/hooks/useSitting';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, clock, plural } from '@/lib/format';
import { questionPath, topicHeadline, topicSubline, topicTrail } from '@/lib/topics';
import { colors, radii, spacing } from '@/theme';

const answered = (a: Answer | null | undefined) => a != null;

const SAVE_LABEL: Record<SaveState, string> = {
  saved: 'All answers saved',
  pending: 'Saving soon…',
  saving: 'Saving…',
  offline: 'Offline — your answers will save when you reconnect',
  error: 'Could not save — retrying',
};

function Timer({ seconds }: { seconds: number | null }) {
  const urgent = seconds !== null && seconds <= 60;
  const low = seconds !== null && seconds <= 300;
  return (
    <View
      style={[styles.timer, low && styles.timerLow, urgent && styles.timerUrgent]}
      accessibilityRole="timer"
      accessibilityLabel={seconds === null ? 'Timer' : `${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds left`}>
      <Icon name="clock" size={16} color={low ? colors.textOnDark : colors.textPrimary} />
      <AppText variant="label" color={low ? colors.textOnDark : colors.textPrimary} style={styles.mono}>
        {seconds === null ? '--:--' : clock(seconds)}
      </AppText>
    </View>
  );
}

function Palette({
  questions,
  current,
  isAnswered,
  isFlagged,
  onPick,
}: {
  questions: Question[];
  current: number;
  isAnswered: (q: Question) => boolean;
  isFlagged: (q: Question) => boolean;
  onPick: (i: number) => void;
}) {
  return (
    <View style={styles.grid}>
      {questions.map((q, i) => {
        const done = isAnswered(q);
        const flag = isFlagged(q);
        return (
          <Pressable
            key={q.id}
            onPress={() => onPick(i)}
            accessibilityRole="button"
            accessibilityLabel={`Question ${i + 1}${done ? ', answered' : ', not answered'}${flag ? ', flagged' : ''}${i === current ? ', current' : ''}`}
            style={[styles.cell, done && styles.cellDone, i === current && styles.cellCurrent]}>
            <AppText variant="label" color={done ? colors.textOnDark : colors.textPrimary}>
              {i + 1}
            </AppText>
            {flag ? (
              <View style={styles.cellFlag}>
                <Icon name="flag" size={10} color={colors.textOnDark} strokeWidth={3} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TakeExamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSitting(id);
  const [index, setIndex] = useState(0);
  const [panel, setPanel] = useState<'none' | 'palette' | 'submit' | 'leave'>('none');

  if (!s.sitting) {
    return (
      <Page back title="Exam">
        {s.loadError ? <ErrorState message={s.loadError} onRetry={s.reload} /> : <LoadingState label="Opening your exam…" />}
      </Page>
    );
  }

  const questions = [...s.sitting.questions].sort((a, b) => a.position - b.position);
  const q = questions[Math.min(index, questions.length - 1)];
  const isAnswered = (x: Question) => answered(s.drafts[x.id]?.answer);
  const isFlagged = (x: Question) => !!s.drafts[x.id]?.flagged;
  const answeredCount = questions.filter(isAnswered).length;
  const flaggedCount = questions.filter(isFlagged).length;
  const flagged = isFlagged(q);
  const last = index === questions.length - 1;
  const topics = s.sitting.topics;
  const multiTopic = topics.length > 1;

  const go = (i: number) => {
    void s.flush();
    setIndex(i);
    setPanel('none');
  };

  return (
    <Page
      back={() => setPanel('leave')}
      eyebrow={`Question ${index + 1} of ${questions.length} · ${QUESTION_TYPE_LABEL[q.question_type]}`}
      title={topicHeadline(topics) ?? q.topic.name}
      subtitle={topicSubline(topics) ?? undefined}
      right={<Timer seconds={s.remaining} />}
      footer={
        <View style={styles.footer}>
          <Button variant="secondary" title="Back" disabled={index === 0} onPress={() => go(index - 1)} style={styles.flex} />
          <Pressable accessibilityRole="button" accessibilityLabel="All questions" onPress={() => setPanel('palette')} style={styles.gridButton}>
            <Icon name="grid" size={22} color={colors.textPrimary} />
          </Pressable>
          {last ? (
            <Button title="Finish" icon="check" onPress={() => setPanel('submit')} style={styles.flex} />
          ) : (
            <Button title="Next" icon="arrowRight" onPress={() => go(index + 1)} style={styles.flex} />
          )}
        </View>
      }>
      <View style={styles.status}>
        <View style={styles.flex}>
          <ProgressBar value={(answeredCount / Math.max(1, questions.length)) * 100} />
        </View>
        <AppText variant="caption" color={colors.textMuted}>
          {answeredCount}/{questions.length} answered
        </AppText>
      </View>
      <AppText
        variant="caption"
        color={s.saveState === 'offline' || s.saveState === 'error' ? colors.error : colors.textMuted}
        accessibilityLiveRegion="polite">
        {SAVE_LABEL[s.saveState]}
      </AppText>
      {s.remaining !== null && s.remaining <= 300 && s.remaining > 0 ? (
        <FormMessage tone="error" message={`${Math.ceil(s.remaining / 60)} minute${s.remaining > 60 ? 's' : ''} left. Unsubmitted answers are sent automatically at 0:00.`} />
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {questions.map((x, i) => (
          <Pressable
            key={x.id}
            onPress={() => go(i)}
            accessibilityRole="button"
            accessibilityLabel={`Go to question ${i + 1}`}
            style={[styles.dot, isAnswered(x) && styles.cellDone, i === index && styles.cellCurrent]}>
            <AppText variant="caption" color={isAnswered(x) ? colors.textOnDark : colors.textPrimary}>
              {i + 1}
            </AppText>
            {isFlagged(x) ? <View style={styles.dotFlag} /> : null}
          </Pressable>
        ))}
      </ScrollView>

      <Card tone="dark">
        <View style={styles.qHead}>
          <View style={styles.qNumber}>
            <AppText variant="label" color={colors.textPrimary}>
              {index + 1}
            </AppText>
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyBold" color={colors.questionText} accessibilityLabel={`Topic: ${q.topic.name}`}>
              {q.topic.name}
            </AppText>
            {multiTopic ? (
              <AppText variant="caption" color={colors.questionMuted}>
                {topicTrail(questionPath(q))}
              </AppText>
            ) : null}
          </View>
        </View>
        <View style={styles.qBadges}>
          <Badge label={plural(q.marks, 'mark')} tone="neutral" />
          <Badge label={DIFFICULTY_LABEL[q.difficulty]} tone="neutral" />
        </View>
        <AppText variant="body" color={colors.questionText} style={styles.stem} selectable>
          {q.stem}
        </AppText>
      </Card>

      <AnswerArea key={q.id} examId={id} question={q} answer={s.drafts[q.id]?.answer} onChange={(a) => s.setAnswer(q.id, a)} />

      <Button
        variant={flagged ? 'primary' : 'secondary'}
        title={flagged ? 'Flagged for review' : 'Flag for review'}
        icon="flag"
        onPress={() => s.toggleFlag(q.id)}
        accessibilityState={{ selected: flagged }}
      />

      <Dialog
        visible={panel === 'palette'}
        title="All questions"
        message={`${answeredCount} answered · ${questions.length - answeredCount} unanswered · ${flaggedCount} flagged`}
        onClose={() => setPanel('none')}
        actions={
          <>
            <Button title="Review and submit" onPress={() => setPanel('submit')} />
            <Button variant="secondary" title="Close" onPress={() => setPanel('none')} />
          </>
        }>
        <Palette questions={questions} current={index} isAnswered={isAnswered} isFlagged={isFlagged} onPick={go} />
        <View style={styles.legend}>
          <View style={[styles.legendSwatch, styles.cellDone]} />
          <AppText variant="caption">Answered</AppText>
          <View style={styles.legendSwatch} />
          <AppText variant="caption">Unanswered</AppText>
          <Icon name="flag" size={14} color={colors.warning} />
          <AppText variant="caption">Flagged</AppText>
        </View>
      </Dialog>

      <Dialog
        visible={panel === 'submit'}
        title="Submit your exam?"
        message="You can't change your answers after submitting. Marking starts straight away."
        onClose={() => setPanel('none')}
        actions={
          <>
            <Button title="Submit exam" loading={s.submitting} onPress={s.submit} />
            <Button variant="secondary" title="Keep working" onPress={() => setPanel('none')} />
          </>
        }>
        <View style={styles.summary}>
          <AppText variant="bodyBold">{answeredCount} of {questions.length} answered</AppText>
          {questions.length - answeredCount ? (
            <AppText variant="body" color={colors.error}>
              {plural(questions.length - answeredCount, 'question')} unanswered
            </AppText>
          ) : null}
          {flaggedCount ? (
            <AppText variant="body" color={colors.warning}>
              {plural(flaggedCount, 'question')} still flagged for review
            </AppText>
          ) : null}
          <AppText variant="caption" color={colors.textMuted}>
            Time left: {s.remaining === null ? '--' : clock(s.remaining)}
          </AppText>
          {s.submitError ? <FormMessage tone="error" message={s.submitError} /> : null}
        </View>
      </Dialog>

      <Dialog
        visible={panel === 'leave'}
        title="Leave the exam?"
        message="Your answers are saved, but the timer keeps running. You can come back from your exam list before time runs out."
        onClose={() => setPanel('none')}
        actions={
          <>
            <Button variant="secondary" title="Stay" onPress={() => setPanel('none')} />
            <Button
              variant="link"
              title="Leave for now"
              onPress={() => {
                void s.flush();
                setPanel('none');
                router.replace('/exams');
              }}
            />
          </>
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  mono: { fontVariant: ['tabular-nums'] },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    backgroundColor: colors.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  timerLow: { backgroundColor: colors.warning, borderColor: colors.warning },
  timerUrgent: { backgroundColor: colors.error, borderColor: colors.error },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  strip: { gap: spacing.xs, paddingVertical: spacing.xs },
  dot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotFlag: { position: 'absolute', top: -2, right: -2, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.warning },
  qHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  qNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.questionText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qBadges: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.md },
  stem: { marginTop: spacing.md },
  footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  gridButton: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.secondaryButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm },
  cell: {
    width: 44,
    height: 44,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  cellCurrent: { borderColor: colors.textPrimary, borderWidth: 3, transform: [{ scale: 1.08 }] },
  cellFlag: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legend: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  legendSwatch: { width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: colors.stitch, backgroundColor: colors.surface, marginLeft: spacing.sm },
  summary: { gap: spacing.xs },
});
