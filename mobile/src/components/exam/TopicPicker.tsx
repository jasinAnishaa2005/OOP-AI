import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Category, TopicTree } from '@/api/types';
import { MAX_EXAM_TOPICS } from '@/lib/format';
import { colors, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon } from '../Icon';
import { Badge, Card, SearchBox } from '../ui';

type Props = { tree: TopicTree; selected: Set<string>; onChange: (next: Set<string>) => void };

type TriState = 'none' | 'some' | 'all';

function Tick({ state, label, onPress }: { state: TriState; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: state === 'all' ? true : state === 'some' ? 'mixed' : false }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={[styles.tick, state !== 'none' && styles.tickOn]}>
      {state === 'all' ? <Icon name="check" size={16} color={colors.textOnDark} strokeWidth={3} /> : null}
      {state === 'some' ? <Icon name="minus" size={16} color={colors.textOnDark} strokeWidth={3} /> : null}
    </Pressable>
  );
}

function stateOf(ids: string[], selected: Set<string>): TriState {
  const n = ids.filter((id) => selected.has(id)).length;
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
}

/** Category → chapter → topic tree with tri-state checkboxes and search. */
export function TopicPicker({ tree, selected, onChange }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const categories = useMemo<Category[]>(() => {
    const active = tree.categories.filter((c) => c.is_active);
    if (!q) return active;
    return active
      .map((c) => ({
        ...c,
        groups: c.groups
          .map((g) => ({
            ...g,
            topics: g.topics.filter(
              (t) => t.name.toLowerCase().includes(q) || g.name.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
            ),
          }))
          .filter((g) => g.topics.length),
      }))
      .filter((c) => c.groups.length);
  }, [tree, q]);

  const toggle = (ids: string[]) => {
    const next = new Set(selected);
    if (stateOf(ids, selected) === 'all') ids.forEach((id) => next.delete(id));
    else ids.forEach((id) => next.add(id));
    onChange(next);
  };
  const expand = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <View style={styles.root}>
      <SearchBox value={query} onChangeText={setQuery} placeholder="Search 179 topics" />
      <View style={styles.summary}>
        <AppText variant="label" color={selected.size > MAX_EXAM_TOPICS ? colors.error : colors.textSecondary}>
          {selected.size} of {MAX_EXAM_TOPICS} topics selected
        </AppText>
        {selected.size ? (
          <Pressable accessibilityRole="button" onPress={() => onChange(new Set())} hitSlop={8}>
            <AppText variant="label" color={colors.textSecondary} style={styles.link}>
              Clear
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {categories.length === 0 ? (
        <AppText variant="body" color={colors.textMuted} align="center">
          No topics match “{query}”.
        </AppText>
      ) : null}
      {categories.map((c) => {
        const ids = c.groups.flatMap((g) => g.topics.filter((t) => t.is_active).map((t) => t.id));
        const expanded = !!q || open.has(c.id);
        const state = stateOf(ids, selected);
        return (
          <Card key={c.id} style={styles.category} tone={state === 'none' ? 'paper' : 'muted'}>
            <View style={styles.row}>
              <Tick state={state} label={`Select all of ${c.name}`} onPress={() => toggle(ids)} />
              <Pressable
                style={styles.rowText}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => expand(c.id)}>
                <View style={styles.flex}>
                  <AppText variant="bodyBold">{c.name}</AppText>
                  <AppText variant="caption" color={colors.textMuted}>
                    {c.groups.length} chapters · {ids.length} topics
                  </AppText>
                </View>
                {state !== 'none' ? <Badge label={`${ids.filter((i) => selected.has(i)).length}`} tone="dark" /> : null}
                <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
              </Pressable>
            </View>
            {expanded
              ? c.groups.map((g) => {
                  const gids = g.topics.filter((t) => t.is_active).map((t) => t.id);
                  const gOpen = !!q || open.has(g.id);
                  return (
                    <View key={g.id} style={styles.group}>
                      <View style={styles.row}>
                        <Tick state={stateOf(gids, selected)} label={`Select all of ${g.name}`} onPress={() => toggle(gids)} />
                        <Pressable
                          style={styles.rowText}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: gOpen }}
                          onPress={() => expand(g.id)}>
                          <AppText variant="body" style={styles.flex}>
                            {g.name}
                          </AppText>
                          <AppText variant="caption" color={colors.textMuted}>
                            {gids.length}
                          </AppText>
                          <Icon name={gOpen ? 'chevronDown' : 'chevronRight'} size={16} color={colors.textMuted} />
                        </Pressable>
                      </View>
                      {gOpen
                        ? g.topics
                            .filter((t) => t.is_active)
                            .map((t) => (
                              <Pressable
                                key={t.id}
                                style={styles.topic}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected.has(t.id) }}
                                onPress={() => toggle([t.id])}>
                                <Tick state={selected.has(t.id) ? 'all' : 'none'} label={t.name} onPress={() => toggle([t.id])} />
                                <AppText variant="body" style={styles.flex}>
                                  {t.name}
                                </AppText>
                              </Pressable>
                            ))
                        : null}
                    </View>
                  );
                })
              : null}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { textDecorationLine: 'underline' },
  category: { gap: spacing.xs, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  group: { marginLeft: spacing.lg, borderLeftWidth: 1.5, borderLeftColor: colors.stitch, paddingLeft: spacing.md },
  topic: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40, marginLeft: spacing.lg },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickOn: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
});
