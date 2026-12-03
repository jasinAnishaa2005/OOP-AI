import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/client';
import { adminApi } from '@/api/oopai';
import type { Readiness, SystemStats } from '@/api/types';
import { AppText, Badge, Card, ErrorState, LoadingState, Page, SectionHeader } from '@/components';
import { useApi } from '@/hooks/useApi';
import { dateTime } from '@/lib/format';
import { colors, spacing } from '@/theme';

type Probe = { ok: boolean; ms: number; detail?: string };
type Snapshot = { health: Probe; ready: Probe & { checks: Record<string, string> }; stats: SystemStats; at: string };

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; ms: number; error?: unknown }> {
  const t = Date.now();
  try {
    return { value: await fn(), ms: Date.now() - t };
  } catch (error) {
    return { error, ms: Date.now() - t };
  }
}

async function snapshot(): Promise<Snapshot> {
  const [h, r, stats] = await Promise.all([timed(adminApi.health), timed(adminApi.ready), adminApi.stats()]);
  // /ready answers 503 with the failing checks in the body; the client only surfaces the message.
  const readyBody = r.value as Readiness | undefined;
  return {
    health: { ok: h.value?.status === 'ok', ms: h.ms, detail: h.error instanceof ApiError ? h.error.message : undefined },
    ready: {
      ok: readyBody?.status === 'ready',
      ms: r.ms,
      checks: readyBody?.checks ?? {},
      detail: r.error instanceof ApiError ? r.error.message : undefined,
    },
    stats,
    at: new Date().toISOString(),
  };
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' | 'warning' | 'neutral' }) {
  return (
    <View style={styles.row}>
      <AppText variant="body" style={styles.flex}>
        {label}
      </AppText>
      {tone ? <Badge label={value} tone={tone} /> : <AppText variant="bodyBold">{value}</AppText>}
    </View>
  );
}

function Counts({ title, counts }: { title: string; counts: Record<string, number> }) {
  const entries = Object.entries(counts);
  return (
    <>
      <SectionHeader title={title} />
      <Card>
        {entries.length ? (
          entries.map(([k, v]) => <Row key={k} label={k.replace(/_/g, ' ')} value={String(v)} />)
        ) : (
          <AppText variant="caption" color={colors.textMuted}>
            Nothing yet.
          </AppText>
        )}
      </Card>
    </>
  );
}

export default function MonitoringScreen() {
  const { data, error, loading, refreshing, reload } = useApi(snapshot, [], { pollMs: 10000 });
  return (
    <Page back eyebrow="Admin" title="Monitoring" subtitle={data ? `Updated ${dateTime(data.at)} · refreshes every 10 s` : undefined} refreshing={refreshing} onRefresh={reload}>
      {loading ? (
        <LoadingState label="Checking the system…" />
      ) : !data ? (
        <ErrorState message={error ?? 'Could not reach the server.'} onRetry={reload} />
      ) : (
        <>
          <SectionHeader title="Probes" />
          <Card>
            <Row label={`API process (${data.health.ms} ms)`} value={data.health.ok ? 'Up' : 'Down'} tone={data.health.ok ? 'success' : 'danger'} />
            <Row label={`Readiness (${data.ready.ms} ms)`} value={data.ready.ok ? 'Ready' : 'Not ready'} tone={data.ready.ok ? 'success' : 'danger'} />
            {Object.entries(data.ready.checks).map(([k, v]) => (
              <Row key={k} label={`  ${k}`} value={v} tone={v === 'ok' ? 'success' : 'danger'} />
            ))}
            {data.ready.detail && !data.ready.ok ? (
              <AppText variant="caption" color={colors.error}>
                {data.ready.detail}
              </AppText>
            ) : null}
          </Card>
          <SectionHeader title="Configuration" />
          <Card>
            <Row label="Java sandbox" value={data.stats.sandbox_mode} tone={data.stats.sandbox_mode === 'disabled' ? 'warning' : 'success'} />
            <Row label="Generation runs in" value={data.stats.generation_execution} tone="neutral" />
          </Card>
          <Counts title="Exam generation queue" counts={data.stats.exams} />
          <Counts title="Marking queue" counts={data.stats.marking} />
          <Counts title="Sittings" counts={data.stats.sittings} />
          <Counts title="AI calls in the last 24 hours" counts={data.stats.ai_calls_last_24h} />
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
});
