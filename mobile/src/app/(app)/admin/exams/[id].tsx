import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { AdminQuestion, AdminResult, QuestionResult } from '@/api/types';
import { AppText, Badge, Button, Card, CodeBlock, ErrorState, Icon, LoadingState, Page, SectionHeader, StatGrid, StatTile } from '@/components';
import { QuestionReview, RemarkDialog, StatusBadge } from '@/components/exam';
import { useApi } from '@/hooks/useApi';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, dateTime, marks, minutes, plural } from '@/lib/format';
import { colors, spacing } from '@/theme';

function Label({ children }: { children: string }) {
  return (
    <AppText variant="label" color={colors.textSecondary} style={styles.label}>
      {children}
    </AppText>
  );
}

function AdminQuestionCard({ q }: { q: AdminQuestion }) {
  const [open, setOpen] = useState(false);
  const g = q.marking_guide;
  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.qHead}>
        <View style={styles.flex}>
          <AppText variant="caption" color={colors.textMuted}>
            Q{q.position} · {QUESTION_TYPE_LABEL[q.question_type]} · {DIFFICULTY_LABEL[q.difficulty]} · {plural(q.marks, 'mark')}
          </AppText>
          <AppText variant="bodyBold" numberOfLines={open ? undefined : 2}>
            {q.stem}
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            {q.topic.name}
          </AppText>
        </View>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </Pressable>
      {open ? (
        <View style={styles.body}>
          {q.content.options?.map((o, i) => (
            <AppText key={i} variant="body" color={q.answer.correct_option === i ? colors.success : colors.textPrimary}>
              {String.fromCharCode(65 + i)}. {o} {q.answer.correct_option === i ? '✓' : ''}
            </AppText>
          ))}
          {q.content.code ? <CodeBlock code={q.content.code} maxHeight={300} /> : null}
          {q.content.starter_code ? (
            <>
              <Label>Starter code</Label>
              <CodeBlock code={q.content.starter_code} maxHeight={240} />
            </>
          ) : null}
          {q.answer.model_answer || q.answer.expected_answer ? (
            <>
              <Label>Model answer</Label>
              <AppText variant="body">{q.answer.model_answer ?? q.answer.expected_answer}</AppText>
            </>
          ) : null}
          {q.answer.reference_solution ? (
            <>
              <Label>Reference solution</Label>
              <CodeBlock code={q.answer.reference_solution} maxHeight={300} />
            </>
          ) : null}
          {g.rubric?.length ? (
            <>
              <Label>Rubric</Label>
              {g.rubric.map((r) => (
                <View key={r.criterion} style={styles.row}>
                  <AppText variant="body" style={styles.flex}>
                    {r.criterion}
                  </AppText>
                  <AppText variant="bodyBold">{r.marks}</AppText>
                </View>
              ))}
            </>
          ) : null}
          {g.key_points?.length ? (
            <>
              <Label>Key points</Label>
              {g.key_points.map((k) => (
                <AppText key={k} variant="body">
                  • {k}
                </AppText>
              ))}
            </>
          ) : null}
          {g.test_cases?.length ? (
            <>
              <Label>Test cases</Label>
              {g.test_cases.map((t) => (
                <AppText key={t.name} variant="caption">
                  {t.name}: {t.description} → {t.expected}
                </AppText>
              ))}
            </>
          ) : null}
          {q.explanation ? (
            <>
              <Label>Explanation</Label>
              <AppText variant="body">{q.explanation}</AppText>
            </>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function answered(q: QuestionResult): boolean {
  if (q.question_type === 'mcq') return q.student_answer?.choice !== undefined && q.student_answer?.choice !== null;
  return q.method !== 'none';
}

function StudentResult({ examId, result, onChange }: { examId: string; result: AdminResult; onChange: (r: AdminResult) => void }) {
  const [editing, setEditing] = useState<QuestionResult | null>(null);
  const marked = result.marking_status === 'marked';
  const questions = [...result.questions].sort((a, b) => a.position - b.position);
  const number = new Map(questions.map((q, i) => [q.id, i + 1]));
  return (
    <>
      <SectionHeader title="Student result" />
      <Card>
        <AppText variant="bodyBold">{result.student_name}</AppText>
        <AppText variant="caption" color={colors.textMuted}>
          {result.student_email}
          {result.student_id ? ` · ${result.student_id}` : ''} · submitted {dateTime(result.submitted_at)}
        </AppText>
        <AppText variant="h2" style={styles.label}>
          {marked && result.score != null ? `${marks(result.score)} / ${result.total_marks} (${result.percentage}%)` : `Marking ${result.marking_status}`}
        </AppText>
      </Card>
      {marked
        ? questions.map((q) => (
            <QuestionReview key={q.id} number={number.get(q.id)} item={{ ...q, question: q }} answerLabel="Student's answer">
              {answered(q) ? <Button variant="secondary" title="Re-mark" icon="edit" onPress={() => setEditing(q)} /> : null}
            </QuestionReview>
          ))
        : null}
      {result.adjustments.length ? (
        <>
          <SectionHeader title="Re-marking history" />
          <Card>
            {result.adjustments.map((a, i) => (
              <View key={i} style={styles.attempt}>
                <AppText variant="bodyBold">
                  Q{number.get(a.question_id) ?? '?'}: {marks(a.previous_awarded)} → {marks(a.new_awarded)}
                </AppText>
                <AppText variant="body">{a.reason}</AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  {a.admin_name ?? 'Deleted admin'} · {dateTime(a.created_at)}
                </AppText>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {editing ? (
        <RemarkDialog
          examId={examId}
          question={editing}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            setEditing(null);
            onChange(r);
          }}
        />
      ) : null}
    </>
  );
}

export default function AdminExamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: e, error, loading, refreshing, reload } = useApi(() => adminApi.exam(id), [id], {
    pollMs: 4000,
    poll: (x) => x.status === 'pending' || x.status === 'generating',
  });
  const result = useApi(() => adminApi.result(id), [id], {
    enabled: e?.sitting_status === 'submitted',
    pollMs: 4000,
    poll: (r) => r.marking_status === 'pending' || r.marking_status === 'marking',
  });
  if (loading) return <Page back title="Exam"><LoadingState /></Page>;
  if (!e) return <Page back title="Exam"><ErrorState message={error ?? 'Exam not found.'} onRetry={reload} /></Page>;

  const tokensIn = e.attempts.reduce((t, a) => t + (a.input_tokens ?? 0), 0);
  const tokensOut = e.attempts.reduce((t, a) => t + (a.output_tokens ?? 0), 0);
  return (
    <Page back eyebrow="Admin · exam" title={e.title} subtitle={`Created ${dateTime(e.created_at)}`} refreshing={refreshing} onRefresh={reload}>
      <View style={styles.badges}>
        <StatusBadge exam={e} />
        <Badge label={DIFFICULTY_LABEL[e.difficulty]} />
        {e.model ? <Badge label={`${e.provider ?? ''} ${e.model}`} tone="info" /> : null}
        {e.prompt_version ? <Badge label={`prompt ${e.prompt_version}`} /> : null}
      </View>
      {e.failure_reason ? (
        <AppText variant="body" color={colors.error}>
          {e.failure_reason}
        </AppText>
      ) : null}
      <StatGrid>
        <StatTile icon="file" label="Questions" value={String(e.question_count)} />
        <StatTile icon="clock" label="Time" value={minutes(e.duration_minutes)} />
        <StatTile icon="server" label="AI attempts" value={String(e.attempts.length)} />
        <StatTile icon="chart" label="Tokens in/out" value={`${tokensIn}/${tokensOut}`} />
      </StatGrid>
      <AppText variant="caption" color={colors.textMuted} selectable>
        Owner {e.user_id}
      </AppText>
      <Pressable onPress={() => router.push(`/admin/users/${e.user_id}`)} accessibilityRole="link">
        <AppText variant="label" color={colors.textSecondary} style={styles.link}>
          View owner
        </AppText>
      </Pressable>
      {e.attempts.length ? (
        <>
          <SectionHeader title="AI attempts" />
          <Card>
            {e.attempts.map((a, i) => (
              <View key={i} style={styles.attempt}>
                <View style={styles.row}>
                  <AppText variant="bodyBold" style={styles.flex}>
                    {a.question_type.replace(/_/g, ' ')} · try {a.attempt_number}
                  </AppText>
                  <Badge label={a.outcome} tone={a.outcome === 'success' ? 'success' : 'danger'} />
                </View>
                <AppText variant="caption" color={colors.textMuted}>
                  {a.latency_ms} ms · tokens {a.input_tokens ?? '–'} in / {a.output_tokens ?? '–'} out · {dateTime(a.created_at)}
                </AppText>
                {a.error ? (
                  <AppText variant="caption" color={colors.error}>
                    {a.error}
                  </AppText>
                ) : null}
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {result.data ? <StudentResult examId={id} result={result.data} onChange={result.setData} /> : null}
      {result.error ? (
        <AppText variant="body" color={colors.error}>
          {result.error}
        </AppText>
      ) : null}
      <SectionHeader title="Questions and answer keys" />
      {e.questions.length ? (
        [...e.questions].sort((a, b) => a.position - b.position).map((q) => <AdminQuestionCard key={q.id} q={q} />)
      ) : (
        <AppText variant="body" color={colors.textMuted}>
          No questions yet.
        </AppText>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  qHead: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  body: { gap: spacing.xs, marginTop: spacing.md },
  label: { marginTop: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  attempt: { paddingVertical: spacing.sm, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.stitch },
  link: { textDecorationLine: 'underline' },
});
