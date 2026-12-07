import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import type { ExamSummary } from '@/api/types';
import { DIFFICULTY_LABEL, EXAM_STATUS_LABEL, examTypeLabel, minutes, plural, relativeTime } from '@/lib/format';
import { examRoute } from '@/lib/routes';
import { examHeadline, topicSubline } from '@/lib/topics';
import { colors, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { Badge, Card } from '../ui';

export function StatusBadge({ exam }: { exam: ExamSummary }) {
  if (exam.sitting_status === 'submitted') return <Badge label="Submitted" tone="success" icon="check" />;
  if (exam.sitting_status === 'in_progress') return <Badge label="In progress" tone="warning" icon="clock" />;
  const tone = exam.status === 'ready' ? 'dark' : exam.status === 'failed' ? 'danger' : 'info';
  return <Badge label={EXAM_STATUS_LABEL[exam.status]} tone={tone} />;
}

export function ExamCard({ exam }: { exam: ExamSummary }) {
  const name = examHeadline(exam);
  return (
    <Card onPress={() => router.push(examRoute(exam))} accessibilityLabel={`${name}, ${exam.title}, ${EXAM_STATUS_LABEL[exam.status]}`}>
      <View style={styles.cardHead}>
        <View style={styles.flex}>
          <AppText variant="h2" numberOfLines={2}>
            {name}
          </AppText>
          <AppText variant="caption" color={colors.accent} numberOfLines={1}>
            {topicSubline(exam.topics_preview, exam.topic_count)}
          </AppText>
        </View>
        <StatusBadge exam={exam} />
      </View>
      <AppText variant="caption" color={colors.textMuted}>
        {exam.title} · {examTypeLabel(exam.exam_type)} · {DIFFICULTY_LABEL[exam.difficulty]}
      </AppText>
      <View style={styles.meta}>
        <Meta icon="file" text={plural(exam.question_count, 'question')} />
        <Meta icon="clock" text={minutes(exam.duration_minutes)} />
        <Meta icon="check" text={`${exam.total_marks} marks`} />
      </View>
      {exam.status === 'failed' && exam.failure_reason ? (
        <AppText variant="caption" color={colors.error} numberOfLines={2}>
          {exam.failure_reason}
        </AppText>
      ) : null}
      <AppText variant="caption" color={colors.textMuted}>
        Created {relativeTime(exam.created_at)}
      </AppText>
    </Card>
  );
}

function Meta({ icon, text }: { icon: 'file' | 'clock' | 'check'; text: string }) {
  return (
    <View style={styles.metaItem}>
      <Icon name={icon} size={15} color={colors.textMuted} />
      <AppText variant="caption" color={colors.textSecondary}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.xs },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginVertical: spacing.sm },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
