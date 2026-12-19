import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import { AppText, Badge, Card, EmptyState, ErrorState, IconButton, LoadingState, Page } from '@/components';
import { useApi } from '@/hooks/useApi';
import { DIFFICULTY_LABEL, QUESTION_TYPE_LABEL, minutes, plural } from '@/lib/format';
import { colors, spacing } from '@/theme';

export default function AdminTemplatesScreen() {
  const { data, error, loading, refreshing, reload } = useApi(adminApi.templates, []);
  return (
    <Page
      back
      eyebrow="Admin"
      title="Presets"
      subtitle={data ? plural(data.length, 'preset') : undefined}
      refreshing={refreshing}
      onRefresh={reload}
      right={<IconButton icon="plus" tone="dark" label="New preset" onPress={() => router.push('/admin/templates/new')} />}>
      {loading ? (
        <LoadingState label="Loading presets…" />
      ) : !data ? (
        <ErrorState message={error ?? 'Could not load presets.'} onRetry={reload} />
      ) : data.length === 0 ? (
        <EmptyState icon="layers" title="No presets" actionTitle="Create preset" onAction={() => router.push('/admin/templates/new')} />
      ) : (
        data.map((t) => (
          <Card key={t.id} tone={t.is_active ? 'paper' : 'outline'} onPress={() => router.push(`/admin/templates/${t.id}`)} accessibilityLabel={`Edit ${t.name}`}>
            <View style={styles.head}>
              <AppText variant="bodyBold" style={styles.flex}>
                {t.name}
              </AppText>
              <Badge label={t.is_active ? 'Active' : 'Hidden'} tone={t.is_active ? 'success' : 'neutral'} />
            </View>
            <AppText variant="caption" color={colors.textMuted}>
              {plural(t.question_count, 'question')} · {t.total_marks} marks · {minutes(t.duration_minutes)} · {DIFFICULTY_LABEL[t.difficulty]} · order {t.sort_order}
            </AppText>
            <View style={styles.badges}>
              {t.sections.map((s) => (
                <Badge key={s.question_type} label={`${s.count} × ${QUESTION_TYPE_LABEL[s.question_type]}`} />
              ))}
            </View>
          </Card>
        ))
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
});
