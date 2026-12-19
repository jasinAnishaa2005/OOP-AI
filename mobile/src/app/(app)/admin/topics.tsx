import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { adminApi } from '@/api/oopai';
import type { TopicTree } from '@/api/types';
import { AppText, Card, ErrorState, FormMessage, Icon, LoadingState, Page, SearchBox } from '@/components';
import { errorMessage, useApi } from '@/hooks/useApi';
import { colors, spacing } from '@/theme';

type Kind = 'categories' | 'groups' | 'topics';

function Toggle({ value, label, onChange, busy }: { value: boolean; label: string; onChange: (v: boolean) => void; busy: boolean }) {
  return (
    <Switch
      value={value}
      disabled={busy}
      onValueChange={onChange}
      accessibilityLabel={`${label} ${value ? 'active' : 'hidden'}`}
      trackColor={{ true: colors.textSecondary, false: colors.stitch }}
      thumbColor={colors.surface}
    />
  );
}

export default function AdminTopicsScreen() {
  const { data, error, loading, refreshing, reload, setData } = useApi(adminApi.topicTree, []);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const q = query.trim().toLowerCase();

  const toggle = async (kind: Kind, id: string, is_active: boolean) => {
    setBusy(id);
    setSaveError(null);
    try {
      await adminApi.updateNode(kind, id, { is_active });
      const tree = await adminApi.topicTree();
      setData(tree);
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const flip = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const tree: TopicTree | undefined = data;
  return (
    <Page
      back
      eyebrow="Admin"
      title="Topic library"
      subtitle={tree ? `${tree.category_count} categories · ${tree.group_count} chapters · ${tree.topic_count} topics` : undefined}
      refreshing={refreshing}
      onRefresh={reload}>
      <SearchBox value={query} onChangeText={setQuery} placeholder="Search topics" />
      <AppText variant="caption" color={colors.textMuted}>
        Hidden items keep their history but can&apos;t be chosen for new exams.
      </AppText>
      {saveError ? <FormMessage tone="error" message={saveError} /> : null}
      {loading ? (
        <LoadingState label="Loading topics…" />
      ) : !tree ? (
        <ErrorState message={error ?? 'Could not load topics.'} onRetry={reload} />
      ) : (
        tree.categories.map((c) => {
          const groups = c.groups
            .map((g) => ({ ...g, topics: q ? g.topics.filter((t) => t.name.toLowerCase().includes(q)) : g.topics }))
            .filter((g) => !q || g.topics.length);
          if (q && !groups.length) return null;
          const expanded = !!q || open.has(c.id);
          return (
            <Card key={c.id} tone={c.is_active ? 'paper' : 'outline'}>
              <View style={styles.row}>
                <Pressable style={styles.grow} onPress={() => flip(c.id)} accessibilityRole="button" accessibilityState={{ expanded }}>
                  <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
                  <AppText variant="bodyBold" style={styles.flex}>
                    {c.name}
                  </AppText>
                </Pressable>
                <Toggle value={c.is_active} label={c.name} busy={busy === c.id} onChange={(v) => toggle('categories', c.id, v)} />
              </View>
              {expanded
                ? groups.map((g) => (
                    <View key={g.id} style={styles.group}>
                      <View style={styles.row}>
                        <AppText variant="body" style={styles.flex}>
                          {g.name}
                        </AppText>
                        <Toggle value={g.is_active} label={g.name} busy={busy === g.id} onChange={(v) => toggle('groups', g.id, v)} />
                      </View>
                      {g.topics.map((t) => (
                        <View key={t.id} style={[styles.row, styles.topic]}>
                          <AppText variant="caption" style={styles.flex} color={t.is_active ? colors.textPrimary : colors.textMuted}>
                            {t.name}
                          </AppText>
                          <Toggle value={t.is_active} label={t.name} busy={busy === t.id} onChange={(v) => toggle('topics', t.id, v)} />
                        </View>
                      ))}
                    </View>
                  ))
                : null}
            </Card>
          );
        })
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  grow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  group: { marginLeft: spacing.lg, paddingLeft: spacing.md, borderLeftWidth: 1.5, borderLeftColor: colors.stitch, marginTop: spacing.sm },
  topic: { marginLeft: spacing.md },
});
