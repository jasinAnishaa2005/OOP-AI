import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { DifficultyMix, ExamDifficulty, QuestionType, Section, Template, TemplateInput } from '@/api/types';
import { Button, Card, Checkbox, Divider, ErrorState, FormMessage, Input, LoadingState, MixBar, Page, SectionHeader, Segmented, Stepper } from '@/components';
import { AppText } from '@/components/AppText';
import { errorMessage, useApi } from '@/hooks/useApi';
import { DEFAULT_MIX, DIFFICULTY_LABEL, MAX_PER_TYPE, MAX_QUESTIONS, MAX_TOTAL_MARKS, MIN_MINUTES_PER_QUESTION, QUESTION_TYPES, QUESTION_TYPE_LABEL } from '@/lib/format';
import { colors, spacing } from '@/theme';

type Form = {
  name: string;
  description: string;
  difficulty: ExamDifficulty;
  mix: DifficultyMix;
  duration: number;
  counts: Record<QuestionType, number>;
  marks: Record<QuestionType, number>;
  sortOrder: number;
  active: boolean;
};

const EMPTY: Form = {
  name: '',
  description: '',
  difficulty: 'mixed',
  mix: DEFAULT_MIX,
  duration: 30,
  counts: { mcq: 10, theory: 0, code_analysis: 0, code_writing: 0 },
  marks: { mcq: 1, theory: 5, code_analysis: 6, code_writing: 10 },
  sortOrder: 100,
  active: true,
};

function fromTemplate(t: Template): Form {
  const counts = { ...EMPTY.counts, mcq: 0 };
  const marks = { ...EMPTY.marks };
  t.sections.forEach((s) => {
    counts[s.question_type] = s.count;
    marks[s.question_type] = s.marks_each;
  });
  return {
    name: t.name,
    description: t.description ?? '',
    difficulty: t.difficulty,
    mix: t.difficulty_mix,
    duration: t.duration_minutes,
    counts,
    marks,
    sortOrder: t.sort_order,
    active: t.is_active,
  };
}

function TemplateForm({ initial, template }: { initial: Form; template?: Template }) {
  const [f, setF] = useState<Form>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const sections: Section[] = QUESTION_TYPES.filter((t) => f.counts[t] > 0).map((t) => ({ question_type: t, count: f.counts[t], marks_each: f.marks[t] }));
  const count = sections.reduce((n, s) => n + s.count, 0);
  const total = sections.reduce((n, s) => n + s.count * s.marks_each, 0);
  const needed = sections.reduce((n, s) => n + s.count * MIN_MINUTES_PER_QUESTION[s.question_type], 0);
  const problem =
    f.name.trim().length < 2
      ? 'Give the preset a name.'
      : !sections.length
        ? 'Add at least one question.'
        : count > MAX_QUESTIONS
          ? `At most ${MAX_QUESTIONS} questions.`
          : total > MAX_TOTAL_MARKS
            ? `At most ${MAX_TOTAL_MARKS} marks.`
            : f.duration < needed
              ? `These questions need at least ${needed} minutes.`
              : f.difficulty === 'mixed' && f.mix.easy + f.mix.medium + f.mix.hard !== 100
                ? 'Difficulty percentages must add up to 100.'
                : null;

  const save = async () => {
    const body: TemplateInput = {
      name: f.name.trim(),
      description: f.description.trim() || null,
      difficulty: f.difficulty,
      // The mix only applies to mixed presets; a hidden, half-edited mix must not block saving.
      difficulty_mix: f.difficulty === 'mixed' ? f.mix : (template?.difficulty_mix ?? DEFAULT_MIX),
      duration_minutes: f.duration,
      sections,
      sort_order: f.sortOrder,
      is_active: f.active,
    };
    setSaving(true);
    setError(null);
    try {
      if (template) await adminApi.updateTemplate(template.id, body);
      else await adminApi.createTemplate(body);
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      back
      eyebrow="Admin · preset"
      title={template ? 'Edit preset' : 'New preset'}
      footer={<Button title={template ? 'Save changes' : 'Create preset'} loading={saving} disabled={!!problem} onPress={save} />}>
      <Input label="Name" value={f.name} onChangeText={(v) => set('name', v)} maxLength={120} placeholder="e.g. Quick quiz" />
      <Input label="Description" value={f.description} onChangeText={(v) => set('description', v)} maxLength={1000} multiline placeholder="Shown to students" />
      <SectionHeader title="Questions" />
      <Card>
        {QUESTION_TYPES.map((t) => (
          <View key={t}>
            <Stepper label={QUESTION_TYPE_LABEL[t]} value={f.counts[t]} min={0} max={MAX_PER_TYPE[t]} onChange={(v) => set('counts', { ...f.counts, [t]: v })} />
            {f.counts[t] > 0 ? (
              <View style={styles.indent}>
                <Stepper label="Marks each" value={f.marks[t]} min={1} max={50} onChange={(v) => set('marks', { ...f.marks, [t]: v })} />
              </View>
            ) : null}
          </View>
        ))}
        <Divider />
        <Stepper label="Duration" suffix=" min" value={f.duration} min={5} max={240} step={5} onChange={(v) => set('duration', v)} />
        <AppText variant="caption" color={colors.textMuted}>
          {count} questions · {total} marks · needs at least {needed} min
        </AppText>
      </Card>
      <SectionHeader title="Difficulty" />
      <Segmented<ExamDifficulty>
        value={f.difficulty}
        onChange={(v) => set('difficulty', v)}
        options={(['mixed', 'easy', 'medium', 'hard'] as const).map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
      />
      {f.difficulty === 'mixed' ? (
        <Card>
          <MixBar {...f.mix} />
          {(['easy', 'medium', 'hard'] as const).map((d) => (
            <Stepper key={d} label={DIFFICULTY_LABEL[d]} suffix="%" value={f.mix[d]} min={0} max={100} step={5} onChange={(v) => set('mix', { ...f.mix, [d]: v })} />
          ))}
        </Card>
      ) : null}
      <SectionHeader title="Visibility" />
      <Card>
        <Stepper label="Sort order" value={f.sortOrder} min={0} max={1000} step={10} onChange={(v) => set('sortOrder', v)} />
        <Checkbox label="Shown to students" checked={f.active} onChange={(v) => set('active', v)} />
      </Card>
      {problem ? <FormMessage tone="error" message={problem} /> : null}
      {error ? <FormMessage tone="error" message={error} /> : null}
    </Page>
  );
}

export default function TemplateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { data, error, loading, reload } = useApi(adminApi.templates, [], { enabled: !isNew });
  if (isNew) return <TemplateForm initial={EMPTY} />;
  if (loading) return <Page back title="Preset"><LoadingState /></Page>;
  const t = data?.find((x) => x.id === id);
  if (!t) return <Page back title="Preset"><ErrorState message={error ?? 'Preset not found.'} onRetry={reload} /></Page>;
  return <TemplateForm key={t.id} initial={fromTemplate(t)} template={t} />;
}

const styles = StyleSheet.create({
  indent: { paddingLeft: spacing.lg },
});
