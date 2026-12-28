import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { AdminResult, QuestionResult } from '@/api/types';
import { errorMessage } from '@/hooks/useApi';
import { marks } from '@/lib/format';
import { spacing } from '@/theme';

import { AppText } from '../AppText';
import { Button } from '../Button';
import { Dialog, Input, Stepper } from '../ui';

type Props = { examId: string; question: QuestionResult; onClose: () => void; onSaved: (result: AdminResult) => void };

/** Re-marks one question: per rubric criterion (within each criterion's maximum) or, for MCQs, as a whole. */
export function RemarkDialog({ examId, question, onClose, onSaved }: Props) {
  const rubric = question.criteria ?? [];
  const [values, setValues] = useState(() => rubric.map((c) => c.awarded));
  const [whole, setWhole] = useState(question.awarded);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = rubric.length ? values.reduce((a, b) => a + b, 0) : whole;
  const unchanged = rubric.length ? values.every((v, i) => v === rubric[i].awarded) : whole === question.awarded;

  const save = async () => {
    if (reason.trim().length < 3) {
      setError('Give a reason for the change.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const seen = { reason: reason.trim(), expected_awarded: question.awarded };
      const body = rubric.length
        ? { ...seen, criteria: values, expected_criteria: rubric.map((c) => c.awarded) }
        : { ...seen, awarded: whole };
      onSaved(await adminApi.adjustMark(examId, question.id, body));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      visible
      title="Re-mark question"
      message="Marks stay within each limit, in steps of 0.5. The student sees the new marks; the reason is kept in the history."
      onClose={onClose}
      actions={
        <>
          <Button title="Save new marks" loading={saving} disabled={unchanged} onPress={save} />
          <Button variant="secondary" title="Cancel" disabled={saving} onPress={onClose} />
        </>
      }>
      <ScrollView style={styles.list} contentContainerStyle={styles.gap}>
        {rubric.length ? (
          rubric.map((c, i) => (
            <Stepper
              key={i}
              label={`${c.criterion} (max ${c.marks})`}
              value={values[i]}
              min={0}
              max={c.marks}
              step={0.5}
              onChange={(v) => setValues((vs) => vs.map((x, j) => (j === i ? v : x)))}
            />
          ))
        ) : (
          <Stepper label={`Marks (max ${question.max_marks})`} value={whole} min={0} max={question.max_marks} step={0.5} onChange={setWhole} />
        )}
      </ScrollView>
      <AppText variant="bodyBold">
        New total {marks(total)} / {marks(question.max_marks)} (was {marks(question.awarded)})
      </AppText>
      <Input label="Reason" value={reason} onChangeText={setReason} placeholder="Why the marks change" maxLength={500} multiline error={error} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 320 },
  gap: { gap: spacing.sm },
});
