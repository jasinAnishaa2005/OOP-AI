import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { sittingApi } from '@/api/oopai';
import type { Answer, Question, RunOut } from '@/api/types';
import { errorMessage } from '@/hooks/useApi';
import { RUN_STATUS_LABEL } from '@/lib/format';
import { colors, radii, spacing, typography } from '@/theme';

import { AppText } from '../AppText';
import { Button } from '../Button';
import { FormMessage } from '../FormMessage';
import { Badge, CodeBlock, CodeInput, OutputBlock } from '../ui';

const LETTERS = ['A', 'B', 'C', 'D'];

function McqOptions({ options, choice, onChange }: { options: string[]; choice?: number; onChange: (c: number) => void }) {
  return (
    <View style={styles.options} accessibilityRole="radiogroup">
      {options.map((o, i) => {
        const selected = choice === i;
        return (
          <Pressable
            key={i}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(i)}
            style={({ pressed }) => [styles.option, selected && styles.optionOn, pressed && styles.pressed]}>
            <View style={[styles.letter, selected && styles.letterOn]}>
              <AppText variant="label" color={selected ? colors.textOnDark : colors.textSecondary}>
                {LETTERS[i]}
              </AppText>
            </View>
            <AppText variant="body" style={styles.flex}>
              {o}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function RunPanel({ examId, questionId, code }: { examId: string; questionId: string; code: string }) {
  const [stdin, setStdin] = useState('');
  const [showInput, setShowInput] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      setResult(await sittingApi.run(examId, questionId, code, stdin));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <View style={styles.run}>
      <View style={styles.runRow}>
        <Button title="Run code" icon="play" variant="secondary" loading={running} disabled={!code.trim()} onPress={run} style={styles.flex} />
        <Button variant="link" title={showInput ? 'Hide input' : 'Add input'} onPress={() => setShowInput((v) => !v)} />
      </View>
      {showInput ? (
        <TextInput
          value={stdin}
          onChangeText={setStdin}
          placeholder="Standard input for your program"
          placeholderTextColor={colors.placeholder}
          multiline
          style={styles.stdin}
          maxLength={10000}
        />
      ) : null}
      {error ? <FormMessage tone="error" message={error} /> : null}
      {result ? (
        <View style={styles.runResult}>
          <View style={styles.runRow}>
            <Badge label={RUN_STATUS_LABEL[result.status]} tone={result.status === 'ok' ? 'success' : 'danger'} />
            <AppText variant="caption" color={colors.textMuted}>
              {result.duration_ms} ms{result.exit_code != null ? ` · exit ${result.exit_code}` : ''}
              {result.truncated ? ' · output cut short' : ''}
            </AppText>
          </View>
          {result.compile_output ? <OutputBlock text={result.compile_output} tone="error" /> : null}
          {result.status !== 'compile_error' && result.status !== 'unavailable' ? <OutputBlock text={result.stdout} /> : null}
          {result.stderr ? <OutputBlock text={result.stderr} tone="error" /> : null}
          {!result.has_main && result.status === 'ok' ? (
            <AppText variant="caption" color={colors.textMuted}>
              No main method was found, so the code compiled but nothing ran.
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The answer input for one question: options, written answer, or Java editor with a run button. */
export function AnswerArea({
  examId,
  question,
  answer,
  onChange,
}: {
  examId: string;
  question: Question;
  answer: Answer | null | undefined;
  onChange: (a: Answer | null) => void;
}) {
  const text = (v: string, key: 'text' | 'code') => onChange(v.trim() ? { [key]: v } : null);
  switch (question.question_type) {
    case 'mcq':
      return <McqOptions options={question.content.options ?? []} choice={answer?.choice} onChange={(choice) => onChange({ choice })} />;
    case 'code_analysis':
    case 'theory':
      return (
        <View style={styles.gap}>
          {question.question_type === 'code_analysis' && question.content.code ? <CodeBlock code={question.content.code} maxHeight={360} /> : null}
          <TextInput
            value={answer?.text ?? ''}
            onChangeText={(v) => text(v, 'text')}
            placeholder="Write your answer here…"
            placeholderTextColor={colors.placeholder}
            multiline
            textAlignVertical="top"
            maxLength={10000}
            accessibilityLabel="Your answer"
            style={styles.textArea}
          />
          <AppText variant="caption" color={colors.textMuted} align="right">
            {(answer?.text ?? '').length} / 10000
          </AppText>
        </View>
      );
    case 'code_writing': {
      const code = answer?.code ?? question.content.starter_code ?? '';
      return (
        <View style={styles.gap}>
          <CodeInput
            value={code}
            onChangeText={(v) => text(v, 'code')}
            placeholder="// Write your Java solution"
            maxLength={20000}
            accessibilityLabel="Your Java code"
          />
          <RunPanel examId={examId} questionId={question.id} code={code} />
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: spacing.sm },
  options: { gap: spacing.sm },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.answerCardAlt,
    minHeight: 56,
  },
  optionOn: { backgroundColor: colors.answerCard, borderColor: colors.textPrimary },
  pressed: { opacity: 0.85 },
  letter: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  letterOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  textArea: {
    ...typography.body,
    color: colors.textPrimary,
    minHeight: 200,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  run: { gap: spacing.sm },
  runRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  stdin: {
    ...typography.code,
    color: colors.textPrimary,
    minHeight: 64,
    padding: spacing.sm,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  runResult: { gap: spacing.sm },
});
