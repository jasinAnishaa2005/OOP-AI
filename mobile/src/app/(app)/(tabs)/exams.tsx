import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { examsApi } from '@/api/oopai';
import type { ExamSummary } from '@/api/types';
import { Button, EmptyState, ErrorState, IconButton, LoadingState, Page, Segmented } from '@/components';
import { ExamCard } from '@/components/exam';
import { useApi } from '@/hooks/useApi';
import { fetchPages } from '@/lib/pages';
import { plural } from '@/lib/format';

type Filter = 'all' | 'todo' | 'done' | 'failed';
const PAGE = 30;

function bucket(e: ExamSummary): Filter {
  if (e.status === 'failed') return 'failed';
  if (e.sitting_status === 'submitted') return 'done';
  return 'todo';
}

export default function ExamsScreen() {
  const [filter, setFilter] = useState<Filter>('all');
  const [pages, setPages] = useState(1);
  const fetcher = useCallback(() => fetchPages(pages, PAGE, (l, o) => examsApi.list(l, o)), [pages]);
  const { data, error, loading, refreshing, reload } = useApi(fetcher, [pages], { keepPrevious: true,
    pollMs: 4000,
    poll: (d) => d.items.some((e) => e.status === 'pending' || e.status === 'generating'),
  });
  const items = useMemo(
    () => (data?.items ?? []).filter((e) => filter === 'all' || bucket(e) === filter),
    [data, filter],
  );

  return (
    <Page
      eyebrow="Exam library"
      title="My exams"
      subtitle={data ? plural(data.total, 'exam') : undefined}
      refreshing={refreshing}
      onRefresh={reload}
      right={<IconButton icon="plus" tone="dark" label="Create exam" onPress={() => router.push('/exam/new')} />}>
      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'todo', label: 'To take' },
          { value: 'done', label: 'Done' },
          { value: 'failed', label: 'Failed' },
        ]}
      />
      {loading ? (
        <LoadingState label="Loading exams…" />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="book"
          title={filter === 'all' ? 'No exams yet' : 'Nothing here'}
          message={filter === 'all' ? 'Create your first exam from any of the 179 syllabus topics.' : 'No exams match this filter.'}
          actionTitle={filter === 'all' ? 'Create exam' : undefined}
          onAction={() => router.push('/exam/new')}
        />
      ) : (
        <>
          {items.map((e) => (
            <ExamCard key={e.id} exam={e} />
          ))}
        </>
      )}
      {/* Filtering is local, so older matches may still be on later pages. */}
      {data && data.items.length < data.total ? (
        <Button variant="secondary" title="Load more" onPress={() => setPages((p) => p + 1)} />
      ) : null}
    </Page>
  );
}
