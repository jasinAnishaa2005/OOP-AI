import { router } from 'expo-router';
import { useState } from 'react';

import { adminApi } from '@/api/oopai';
import type { ExamStatus } from '@/api/types';
import { Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Page, Segmented } from '@/components';
import { StatusBadge } from '@/components/exam';
import { useApi } from '@/hooks/useApi';
import { fetchPages } from '@/lib/pages';
import { DIFFICULTY_LABEL, plural, relativeTime } from '@/lib/format';
import { examHeadline } from '@/lib/topics';

type Filter = 'all' | ExamStatus;
const PAGE = 30;

export default function AdminExamsScreen() {
  const [filter, setFilter] = useState<Filter>('all');
  const [pages, setPages] = useState(1);
  const status = filter === 'all' ? undefined : filter;
  const { data, error, loading, refreshing, reload } = useApi(() => fetchPages(pages, PAGE, (l, o) => adminApi.exams(status, l, o)), [status, pages], { keepPrevious: true,
    pollMs: 8000,
    poll: (d) => d.items.some((e) => e.status === 'pending' || e.status === 'generating'),
  });

  return (
    <Page back eyebrow="Admin" title="All exams" subtitle={data ? plural(data.total, 'exam') : undefined} refreshing={refreshing} onRefresh={reload}>
      <Segmented<Filter>
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setPages(1);
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'ready', label: 'Ready' },
          { value: 'generating', label: 'Writing' },
          { value: 'failed', label: 'Failed' },
        ]}
      />
      {loading ? (
        <LoadingState label="Loading exams…" />
      ) : !data ? (
        <ErrorState message={error ?? 'Could not load exams.'} onRetry={reload} />
      ) : data.items.length === 0 ? (
        <EmptyState icon="book" title="No exams" message="No exams match this filter." />
      ) : (
        <Card>
          {data.items.map((e) => (
            <ListRow
              key={e.id}
              icon="file"
              title={examHeadline(e)}
              subtitle={`${e.title} · ${plural(e.question_count, 'question')} · ${DIFFICULTY_LABEL[e.difficulty]} · ${relativeTime(e.created_at)}${e.failure_reason ? ` · ${e.failure_reason}` : ''}`}
              right={<StatusBadge exam={e} />}
              onPress={() => router.push(`/admin/exams/${e.id}`)}
            />
          ))}
        </Card>
      )}
      {data && data.items.length < data.total ? <Button variant="secondary" title="Load more" onPress={() => setPages((p) => p + 1)} /> : null}
    </Page>
  );
}
