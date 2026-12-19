import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { meApi, topicsApi, type MistakeFilters } from '@/api/oopai';
import type { Difficulty, QuestionType } from '@/api/types';
import { AppText, Button, Chip, EmptyState, ErrorState, LoadingState, Page } from '@/components';
import { QuestionReview } from '@/components/exam';
import { useApi } from '@/hooks/useApi';
import { fetchPages } from '@/lib/pages';
import { DIFFICULTIES, DIFFICULTY_LABEL, QUESTION_TYPES, QUESTION_TYPE_SHORT, plural, shortDate } from '@/lib/format';
import { colors, spacing } from '@/theme';

const PAGE = 20;

export default function MistakesScreen() {
  const [filters, setFilters] = useState<MistakeFilters>({});
  const [pages, setPages] = useState(1);
  const tree = useApi(useCallback(() => topicsApi.tree(), []), []);
  const fetcher = useCallback(() => fetchPages(pages, PAGE, (l, o) => meApi.mistakes(filters, l, o)), [filters, pages]);
  const { data, error, loading, refreshing, reload } = useApi(fetcher, [filters, pages], { keepPrevious: true });

  const set = (patch: MistakeFilters) => {
    setPages(1);
    setFilters((f) => ({ ...f, ...patch }));
  };
  const active = Object.values(filters).some(Boolean);

  return (
    <Page
      eyebrow="Learn from errors"
      title="Mistake review"
      subtitle={data ? `${plural(data.total, 'question')} lost marks` : undefined}
      refreshing={refreshing}
      onRefresh={reload}>
      <View style={styles.filters}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {QUESTION_TYPES.map((t: QuestionType) => (
            <Chip
              key={t}
              label={QUESTION_TYPE_SHORT[t]}
              selected={filters.question_type === t}
              onPress={() => set({ question_type: filters.question_type === t ? undefined : t })}
            />
          ))}
          {DIFFICULTIES.map((d: Difficulty) => (
            <Chip
              key={d}
              label={DIFFICULTY_LABEL[d]}
              selected={filters.difficulty === d}
              onPress={() => set({ difficulty: filters.difficulty === d ? undefined : d })}
            />
          ))}
        </ScrollView>
        {tree.data ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {tree.data.categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={filters.category_id === c.id}
                onPress={() => set({ category_id: filters.category_id === c.id ? undefined : c.id, topic_id: undefined })}
              />
            ))}
          </ScrollView>
        ) : null}
        {active ? <Button variant="link" title="Clear filters" onPress={() => { setPages(1); setFilters({}); }} /> : null}
      </View>

      {loading ? (
        <LoadingState label="Gathering your mistakes…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data?.items.length ? (
        <EmptyState
          icon="check"
          title={active ? 'No mistakes match' : 'No mistakes to review'}
          message={active ? 'Try a different filter.' : 'Questions that lose marks in marked exams show up here with the correct answer and an explanation.'}
        />
      ) : (
        <>
          {data.items.map((m) => (
            <QuestionReview
              key={`${m.exam_id}-${m.question.id}`}
              item={{ ...m, context: `${m.exam_title} · ${shortDate(m.submitted_at)}` }}
            />
          ))}
          {data.items.length < data.total ? (
            <Button variant="secondary" title="Load more" onPress={() => setPages((p) => p + 1)} />
          ) : (
            <AppText variant="caption" color={colors.textMuted} align="center">
              That’s all of them.
            </AppText>
          )}
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  filters: { gap: spacing.sm },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
});
