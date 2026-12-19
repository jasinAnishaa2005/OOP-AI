import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Answer, CorrectAnswer, Criterion, Execution, Question } from '@/api/types';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, RUN_STATUS_LABEL, marks } from '@/lib/format';
import { questionPath, topicTrail } from '@/lib/topics';
import { colors, radii, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { Badge, Card, CodeBlock, Divider, OutputBlock, ProgressBar, scoreColor } from '../ui';

export type Reviewed = {
  question: Question;
  student_answer: Answer | null;
  awarded: number;
  max_marks: number;
  feedback: string | null;
  criteria: Criterion[] | null;
  correct_answer: CorrectAnswer;
  explanation: string | null;
  execution?: Execution | null;
  adjusted?: boolean;
  /** Shown above the stem, e.g. the exam a mistake came from. */
  context?: string;
};

function Label({ children }: { children: string }) {
  return (
    <AppText variant="label" color={colors.textSecondary} style={styles.label}>
      {children}
    </AppText>
  );
}

function StudentAnswer({ q, answer }: { q: Question; answer: Answer | null }) {
  if (!answer || (answer.choice === undefined && !answer.text && !answer.code)) {
    return (
      <AppText variant="body" color={colors.textMuted} style={styles.italic}>
        Not answered
      </AppText>
    );
  }
  if (q.question_type === 'mcq' && answer.choice !== undefined) {
    return <AppText variant="body">{`${String.fromCharCode(65 + answer.choice)}. ${q.content.options?.[answer.choice] ?? ''}`}</AppText>;
  }
  if (answer.code !== undefined) return <CodeBlock code={answer.code} maxHeight={320} />;
  return <AppText variant="body">{answer.text}</AppText>;
}

function McqOptions({ q, chosen, correct }: { q: Question; chosen?: number; correct?: number }) {
  return (
    <View style={styles.options}>
      {(q.content.options ?? []).map((opt, i) => {
        const isCorrect = i === correct;
        const isWrongPick = i === chosen && !isCorrect;
        return (
          <View
            key={i}
            style={[styles.option, isCorrect && styles.optionCorrect, isWrongPick && styles.optionWrong]}
            accessibilityLabel={`Option ${String.fromCharCode(65 + i)}${isCorrect ? ', correct answer' : ''}${i === chosen ? ', your answer' : ''}`}>
            <AppText variant="bodyBold" style={styles.optionLetter}>
              {String.fromCharCode(65 + i)}
            </AppText>
            <AppText variant="body" style={styles.flex}>
              {opt}
            </AppText>
            {isCorrect ? <Icon name="check" size={18} color={colors.success} strokeWidth={2.4} /> : null}
            {isWrongPick ? <Icon name="x" size={18} color={colors.error} strokeWidth={2.4} /> : null}
          </View>
        );
      })}
    </View>
  );
}

export function QuestionStem({ q }: { q: Question }) {
  return (
    <View style={styles.gap}>
      <AppText variant="body">{q.stem}</AppText>
      {q.content.code ? <CodeBlock code={q.content.code} maxHeight={360} /> : null}
    </View>
  );
}

type ReviewProps = {
  item: Reviewed;
  number?: number;
  initiallyOpen?: boolean;
  /** Show the chapter and category under the topic (off when the page already names a single topic). */
  showTrail?: boolean;
  /** Heading for the student's answer, e.g. "Student's answer" on admin screens. */
  answerLabel?: string;
  /** Shown at the end of the expanded card. */
  children?: ReactNode;
};

export function QuestionReview({ item, number, initiallyOpen = false, showTrail = true, answerLabel = 'Your answer', children }: ReviewProps) {
  const [open, setOpen] = useState(initiallyOpen);
  const q = item.question;
  const ratio = item.max_marks ? (item.awarded / item.max_marks) * 100 : 0;
  const correct = item.correct_answer;
  const reference = correct.model_answer ?? correct.expected_answer;
  return (
    <Card style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${number ? `Question ${number}, ` : ''}${marks(item.awarded)} of ${marks(item.max_marks)} marks. ${open ? 'Collapse' : 'Expand'}`}
        onPress={() => setOpen((o) => !o)}
        style={styles.head}>
        <View style={styles.flex}>
          {item.context ? (
            <AppText variant="caption" color={colors.textMuted}>
              {item.context}
            </AppText>
          ) : null}
          <AppText variant="label" color={colors.accent} accessibilityLabel={`Topic: ${q.topic.name}`}>
            {q.topic.name}
          </AppText>
          {showTrail ? (
            <AppText variant="caption" color={colors.textMuted}>
              {topicTrail(questionPath(q))}
            </AppText>
          ) : null}
          <View style={styles.badges}>
            {number ? <Badge label={`Q${number}`} tone="dark" /> : null}
            <Badge label={QUESTION_TYPE_LABEL[q.question_type]} />
            <Badge label={DIFFICULTY_LABEL[q.difficulty]} tone="info" />
            {item.adjusted ? <Badge label="Re-marked" tone="warning" /> : null}
          </View>
          <AppText variant="bodyBold" numberOfLines={open ? undefined : 2} style={styles.title}>
            {q.stem}
          </AppText>

        </View>
        <View style={styles.score}>
          <AppText variant="h2" color={scoreColor(ratio)}>
            {marks(item.awarded)}
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            / {marks(item.max_marks)}
          </AppText>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
        </View>
      </Pressable>
      <ProgressBar value={ratio} color={scoreColor(ratio)} height={5} />

      {open ? (
        <View style={styles.body}>
          {q.content.code ? <CodeBlock code={q.content.code} maxHeight={360} /> : null}
          {q.question_type === 'mcq' ? (
            <McqOptions q={q} chosen={item.student_answer?.choice} correct={correct.correct_option} />
          ) : (
            <>
              <Label>{answerLabel}</Label>
              <StudentAnswer q={q} answer={item.student_answer} />
            </>
          )}

          {item.execution?.status ? (
            <>
              <Label>{`Code run: ${RUN_STATUS_LABEL[item.execution.status]}`}</Label>
              {item.execution.compile_output ? <OutputBlock text={item.execution.compile_output} tone="error" /> : null}
              {item.execution.stdout ? <OutputBlock text={item.execution.stdout} /> : null}
              {item.execution.stderr ? <OutputBlock text={item.execution.stderr} tone="error" /> : null}
            </>
          ) : null}

          {item.feedback ? (
            <View style={styles.feedback}>
              <Label>Feedback</Label>
              <AppText variant="body">{item.feedback}</AppText>
            </View>
          ) : null}

          {item.criteria?.length ? (
            <View style={styles.gap}>
              <Label>Marking criteria</Label>
              {item.criteria.map((c, i) => (
                <View key={i} style={styles.criterion}>
                  <View style={styles.criterionHead}>
                    <AppText variant="body" style={styles.flex}>
                      {c.criterion}
                    </AppText>
                    <AppText variant="bodyBold" color={scoreColor(c.marks ? (c.awarded / c.marks) * 100 : 0)}>
                      {marks(c.awarded)}/{marks(c.marks)}
                    </AppText>
                  </View>
                  {c.comment ? (
                    <AppText variant="caption" color={colors.textMuted}>
                      {c.comment}
                    </AppText>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          {reference || correct.reference_solution ? <Divider /> : null}
          {reference ? (
            <>
              <Label>{q.question_type === 'code_analysis' ? 'Expected answer' : 'Model answer'}</Label>
              <AppText variant="body">{reference}</AppText>
            </>
          ) : null}
          {correct.reference_solution ? (
            <>
              <Label>Reference solution</Label>
              <CodeBlock code={correct.reference_solution} maxHeight={400} />
            </>
          ) : null}
          {item.explanation ? (
            <>
              <Label>Explanation</Label>
              <AppText variant="body">{item.explanation}</AppText>
            </>
          ) : null}
          {children}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: spacing.sm },
  card: { gap: spacing.sm },
  head: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginVertical: spacing.xs },
  title: { marginBottom: 2 },
  score: { alignItems: 'center', minWidth: 48 },
  body: { gap: spacing.sm, marginTop: spacing.sm },
  label: { marginTop: spacing.xs },
  italic: { fontStyle: 'italic' },
  options: { gap: spacing.xs },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.stitch,
  },
  optionCorrect: { borderColor: colors.success, backgroundColor: colors.successSoft },
  optionWrong: { borderColor: colors.error, backgroundColor: colors.errorSoft },
  optionLetter: { width: 20 },
  feedback: { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.surfaceMuted, gap: spacing.xs },
  criterion: { paddingVertical: spacing.xs, gap: 2 },
  criterionHead: { flexDirection: 'row', gap: spacing.sm },
});
