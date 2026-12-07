import { StyleSheet, View } from 'react-native';

import type { TopicPath } from '@/api/types';
import { groupTopics, topicHeadline, topicSubline } from '@/lib/topics';
import { colors, radii, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon } from '../Icon';

type Props = {
  paths: TopicPath[];
  /** Full topic count when `paths` is only a preview. */
  total?: number;
  /** List every topic by category and chapter under the headline. */
  detailed?: boolean;
};

/** The exam's syllabus identity: topic name, where it sits, and optionally every topic it covers. */
export function TopicHeader({ paths, total = paths.length, detailed = false }: Props) {
  const headline = topicHeadline(paths, total);
  if (!headline) return null;
  return (
    <View
      style={styles.root}
      accessibilityRole="header"
      accessibilityLabel={`Topic: ${headline}. ${topicSubline(paths, total) ?? ''}`}>
      <View style={styles.accent} />
      <View style={styles.body}>
        <View style={styles.eyebrow}>
          <Icon name="book" size={14} color={colors.accent} strokeWidth={2.2} />
          <AppText variant="caption" color={colors.accent} style={styles.eyebrowText}>
            {total === 1 ? 'TOPIC' : `TOPICS · ${total}`}
          </AppText>
        </View>
        <AppText variant="h2">{headline}</AppText>
        <AppText variant="caption" color={colors.textMuted}>
          {topicSubline(paths, total)}
        </AppText>
        {detailed && total > 1 ? <TopicBreakdown paths={paths} /> : null}
      </View>
    </View>
  );
}

/** Every topic in `paths`, grouped under its category and chapter. */
export function TopicBreakdown({ paths }: { paths: TopicPath[] }) {
  return groupTopics(paths).map((g) => (
    <View key={g.category.id} style={styles.group}>
      <AppText variant="label" color={colors.textSecondary}>
        {g.category.name}
      </AppText>
      {g.chapters.map((c) => (
        <AppText key={c.chapter.id} variant="caption" color={colors.textPrimary}>
          <AppText variant="caption" color={colors.textMuted}>
            {c.chapter.name}:{' '}
          </AppText>
          {c.topics.map((t) => t.name).join(' · ')}
        </AppText>
      ))}
    </View>
  ));
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.topicBand,
    overflow: 'hidden',
  },
  accent: { width: 6, backgroundColor: colors.accent },
  body: { flex: 1, minWidth: 0, padding: spacing.md, gap: 2 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  eyebrowText: { fontWeight: '700', letterSpacing: 1.2 },
  group: { marginTop: spacing.sm, gap: 2 },
});
