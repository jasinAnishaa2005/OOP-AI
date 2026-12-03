import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { examsApi, topicsApi } from '@/api/oopai';
import type { DifficultyMix, ExamCreate, ExamDifficulty, QuestionType, Section, Template } from '@/api/types';
import {
  AppText,
  Badge,
  Button,
  Card,
  Divider,
  ErrorState,
  FormMessage,
  Input,
  LoadingState,
  MixBar,
  Page,
  SectionHeader,
  Segmented,
  Stepper,
} from '@/components';
import { TopicPicker } from '@/components/exam';
import { errorMessage, useApi } from '@/hooks/useApi';
import {
  DEFAULT_MIX,
  DIFFICULTY_LABEL,
  MAX_EXAM_TOPICS,
  MAX_PER_TYPE,
  MAX_QUESTIONS,
  MAX_TOTAL_MARKS,
  MIN_MINUTES_PER_QUESTION,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  minutes,
  plural,
  uuid,
} from '@/lib/format';
import { colors, spacing } from '@/theme';

type Step = 0 | 1 | 2;
const STEPS = ['Format', 'Topics', 'Review'];
const DEFAULT_MARKS: Record<QuestionType, number> = { mcq: 1, theory: 5, code_analysis: 6, code_writing: 10 };
const DIFFICULTY_OPTIONS: { value: ExamDifficulty; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

type Custom = { counts: Record<QuestionType, number>; marks: Record<QuestionType, number>; duration: number };

function sectionsOf(c: Custom): Section[] {
  return QUESTION_TYPES.filter((t) => c.counts[t] > 0).map((t) => ({ question_type: t, count: c.counts[t], marks_each: c.marks[t] }));
}

function minMinutes(sections: Section[]): number {
  return sections.reduce((n, s) => n + s.count * MIN_MINUTES_PER_QUESTION[s.question_type], 0);
}

function formatProblem(sections: Section[], duration: number, mix: DifficultyMix, difficulty: ExamDifficulty): string | null {
  if (!sections.length) return 'Add at least one question.';
  const count = sections.reduce((n, s) => n + s.count, 0);
  const total = sections.reduce((n, s) => n + s.count * s.marks_each, 0);
  if (count > MAX_QUESTIONS) return `An exam can have at most ${MAX_QUESTIONS} questions.`;
  if (total > MAX_TOTAL_MARKS) return `An exam can be worth at most ${MAX_TOTAL_MARKS} marks.`;
  if (duration < minMinutes(sections)) return `These questions need at least ${minMinutes(sections)} minutes.`;
  if (difficulty === 'mixed' && mix.easy + mix.medium + mix.hard !== 100) return 'Difficulty percentages must add up to 100.';
  return null;
}

function StepBar({ step }: { step: Step }) {
  return (
    <View style={styles.steps} accessibilityLabel={`Step ${step + 1} of 3: ${STEPS[step]}`}>
      {STEPS.map((label, i) => (
        <View key={label} style={styles.step}>
          <View style={[styles.stepDot, i <= step && styles.stepDotOn]}>
            <AppText variant="label" color={i <= step ? colors.textOnDark : colors.textMuted}>
              {i + 1}
            </AppText>
          </View>
          <AppText variant="caption" color={i === step ? colors.textPrimary : colors.textMuted}>
            {label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function TemplateCard({ t, selected, onPress }: { t: Template; selected: boolean; onPress: () => void }) {
  return (
    <Card
      tone={selected ? 'muted' : 'paper'}
      onPress={onPress}
      accessibilityLabel={`${t.name}${selected ? ', selected' : ''}`}
      style={selected ? styles.selected : undefined}>
      <View style={styles.templateHead}>
        <AppText variant="bodyBold" style={styles.flex}>
          {t.name}
        </AppText>
        {selected ? <Badge label="Selected" tone="dark" icon="check" /> : null}
      </View>
      {t.description ? (
        <AppText variant="caption" color={colors.textMuted}>
          {t.description}
        </AppText>
      ) : null}
      <AppText variant="caption" color={colors.textSecondary} style={styles.templateMeta}>
        {plural(t.question_count, 'question')} · {t.total_marks} marks · {minutes(t.duration_minutes)} · {DIFFICULTY_LABEL[t.difficulty]}
      </AppText>
      <View style={styles.badgeRow}>
        {t.sections.map((s) => (
          <Badge key={s.question_type} label={`${s.count} × ${QUESTION_TYPE_LABEL[s.question_type]}`} />
        ))}
      </View>
    </Card>
  );
}

export default function NewExamScreen() {
  const templates = useApi(useCallback(() => examsApi.templates(), []), []);
  const tree = useApi(useCallback(() => topicsApi.tree(), []), []);

  const [step, setStep] = useState<Step>(0);
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<ExamDifficulty>('mixed');
  const [mix, setMix] = useState<DifficultyMix>(DEFAULT_MIX);
  const [custom, setCustom] = useState<Custom>({
    counts: { mcq: 10, theory: 2, code_analysis: 1, code_writing: 1 },
    marks: DEFAULT_MARKS,
    duration: 45,
  });
  const [topics, setTopics] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef<{ body: string; key: string } | null>(null);

  const template = templates.data?.find((t) => t.id === templateId) ?? null;
  const sections = useMemo(() => (mode === 'custom' ? sectionsOf(custom) : template?.sections ?? []), [mode, custom, template]);
  const duration = mode === 'custom' ? custom.duration : template?.duration_minutes ?? 0;
  const problem =
    mode === 'preset' && !template ? 'Choose a preset to continue.' : formatProblem(sections, duration, mix, difficulty);
  const count = sections.reduce((n, s) => n + s.count, 0);
  const total = sections.reduce((n, s) => n + s.count * s.marks_each, 0);

  const selectedTopics = useMemo(() => {
    const names: { category: string; topics: string[] }[] = [];
    for (const c of tree.data?.categories ?? []) {
      const ts = c.groups.flatMap((g) => g.topics).filter((t) => topics.has(t.id)).map((t) => t.name);
      if (ts.length) names.push({ category: c.name, topics: ts });
    }
    return names;
  }, [tree.data, topics]);

  const pickTemplate = (t: Template) => {
    setTemplateId(t.id);
    setDifficulty(t.difficulty);
    setMix(t.difficulty_mix);
  };

  const create = async () => {
    const shared = { topics: { topic_ids: [...topics] }, title: title.trim() || null, difficulty, difficulty_mix: difficulty === 'mixed' ? mix : null };
    const body: ExamCreate =
      mode === 'preset' ? { ...shared, template_id: templateId } : { ...shared, sections, duration_minutes: custom.duration };
    // Same request, same key: a double tap or a retry after a dropped reply returns the same exam.
    const serialized = JSON.stringify(body);
    if (keyRef.current?.body !== serialized) keyRef.current = { body: serialized, key: uuid() };
    setSubmitting(true);
    setError(null);
    try {
      const exam = await examsApi.create(body, keyRef.current.key);
      router.replace(`/exam/${exam.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const loadingAll = templates.loading || tree.loading;
  const loadError = templates.error || tree.error;
  const canNext = step === 0 ? !problem : step === 1 ? topics.size > 0 && topics.size <= MAX_EXAM_TOPICS : true;

  const footer = (
    <View style={styles.footer}>
      {step > 0 ? <Button variant="secondary" title="Back" style={styles.flex} onPress={() => setStep((s) => (s - 1) as Step)} /> : null}
      {step < 2 ? (
        <Button title="Next" icon="arrowRight" style={styles.flex} disabled={!canNext} onPress={() => setStep((s) => (s + 1) as Step)} />
      ) : (
        <Button title="Generate exam" icon="arrowRight" style={styles.flex} loading={submitting} onPress={create} />
      )}
    </View>
  );

  let body;
  if (loadingAll) body = <LoadingState label="Loading presets and topics…" />;
  else if (loadError)
    body = (
      <ErrorState
        message={loadError}
        onRetry={() => {
          templates.reload();
          tree.reload();
        }}
      />
    );
  else if (step === 0)
    body = (
      <>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'preset', label: 'Preset' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
        {mode === 'preset' ? (
          (templates.data ?? [])
            .filter((t) => t.is_active)
            .map((t) => <TemplateCard key={t.id} t={t} selected={t.id === templateId} onPress={() => pickTemplate(t)} />)
        ) : (
          <Card>
            <AppText variant="label" color={colors.textSecondary}>
              Questions per type
            </AppText>
            {QUESTION_TYPES.map((t) => (
              <View key={t}>
                <Stepper
                  label={QUESTION_TYPE_LABEL[t]}
                  value={custom.counts[t]}
                  min={0}
                  max={MAX_PER_TYPE[t]}
                  onChange={(v) => setCustom((c) => ({ ...c, counts: { ...c.counts, [t]: v } }))}
                />
                {custom.counts[t] > 0 ? (
                  <View style={styles.indent}>
                    <Stepper
                      label="Marks each"
                      value={custom.marks[t]}
                      min={1}
                      max={50}
                      onChange={(v) => setCustom((c) => ({ ...c, marks: { ...c.marks, [t]: v } }))}
                    />
                  </View>
                ) : null}
              </View>
            ))}
            <Divider />
            <Stepper
              label="Duration"
              suffix=" min"
              value={custom.duration}
              min={5}
              max={240}
              step={5}
              onChange={(v) => setCustom((c) => ({ ...c, duration: v }))}
            />
            <AppText variant="caption" color={colors.textMuted}>
              {plural(count, 'question')} · {total} marks · needs at least {minMinutes(sections)} min
            </AppText>
          </Card>
        )}
        {mode === 'custom' || template ? (
          <>
            <SectionHeader title="Difficulty" />
            <Segmented value={difficulty} onChange={setDifficulty} options={DIFFICULTY_OPTIONS} />
            {difficulty === 'mixed' ? (
              <Card>
                <MixBar {...mix} />
                {(['easy', 'medium', 'hard'] as const).map((d) => (
                  <Stepper
                    key={d}
                    label={DIFFICULTY_LABEL[d]}
                    suffix="%"
                    value={mix[d]}
                    min={0}
                    max={100}
                    step={5}
                    onChange={(v) => setMix((m) => ({ ...m, [d]: v }))}
                  />
                ))}
                <AppText variant="caption" color={mix.easy + mix.medium + mix.hard === 100 ? colors.textMuted : colors.error}>
                  Total {mix.easy + mix.medium + mix.hard}% (must be 100%). The default is 30 / 50 / 20.
                </AppText>
              </Card>
            ) : null}
            {problem ? <FormMessage tone="error" message={problem} /> : null}
          </>
        ) : null}
      </>
    );
  else if (step === 1) body = tree.data ? <TopicPicker tree={tree.data} selected={topics} onChange={setTopics} /> : null;
  else
    body = (
      <>
        <Input label="Exam title (optional)" value={title} onChangeText={setTitle} placeholder="e.g. Inheritance revision" maxLength={160} />
        <Card stitched>
          <View style={styles.review}>
            <AppText variant="h2">{mode === 'preset' ? template?.name : 'Custom exam'}</AppText>
            <AppText variant="body" color={colors.textSecondary}>
              {plural(count, 'question')} · {total} marks · {minutes(duration)}
            </AppText>
            {sections.map((s) => (
              <View key={s.question_type} style={styles.reviewRow}>
                <AppText variant="body" style={styles.flex}>
                  {QUESTION_TYPE_LABEL[s.question_type]}
                </AppText>
                <AppText variant="bodyBold">
                  {s.count} × {plural(s.marks_each, 'mark')}
                </AppText>
              </View>
            ))}
            <Divider />
            <AppText variant="label" color={colors.textSecondary}>
              Difficulty: {DIFFICULTY_LABEL[difficulty]}
            </AppText>
            {difficulty === 'mixed' ? <MixBar {...mix} /> : null}
          </View>
        </Card>
        <SectionHeader title={plural(topics.size, 'topic')} action="Edit" onAction={() => setStep(1)} />
        <Card>
          {selectedTopics.map((c) => (
            <View key={c.category} style={styles.topicGroup}>
              <AppText variant="bodyBold">{c.category}</AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {c.topics.join(' · ')}
              </AppText>
            </View>
          ))}
        </Card>
        <AppText variant="caption" color={colors.textMuted}>
          The AI writes questions for your selection. It usually takes a minute or two, and you can leave this screen while it runs.
        </AppText>
        {error ? <FormMessage tone="error" message={error} /> : null}
      </>
    );

  return (
    <Page back title="New exam" eyebrow="Exam builder" footer={!loadingAll && !loadError ? footer : undefined}>
      <StepBar step={step} />
      {body}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  indent: { paddingLeft: spacing.lg },
  steps: { flexDirection: 'row', justifyContent: 'space-between' },
  step: { alignItems: 'center', gap: 4, flex: 1 },
  stepDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  selected: { borderColor: colors.textPrimary, borderWidth: 2 },
  templateHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  templateMeta: { marginTop: spacing.xs },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  review: { padding: spacing.lg, gap: spacing.sm },
  reviewRow: { flexDirection: 'row', gap: spacing.sm },
  topicGroup: { paddingVertical: spacing.xs, gap: 2 },
  footer: { flexDirection: 'row', gap: spacing.md },
});
