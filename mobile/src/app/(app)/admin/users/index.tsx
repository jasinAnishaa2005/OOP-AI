import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { adminApi, type UserFilters } from '@/api/oopai';
import { AppText, Badge, Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Page, SearchBox, Segmented } from '@/components';
import { useApi } from '@/hooks/useApi';
import { fetchPages } from '@/lib/pages';
import { plural } from '@/lib/format';
import { colors, spacing } from '@/theme';

type RoleFilter = 'all' | 'student' | 'admin' | 'blocked';
const PAGE = 30;

export default function AdminUsersScreen() {
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [role, setRole] = useState<RoleFilter>('all');
  const [pages, setPages] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const filters: UserFilters = {
    q: q || undefined,
    role: role === 'student' || role === 'admin' ? role : undefined,
    is_active: role === 'blocked' ? false : undefined,
  };
  const { data, error, loading, refreshing, reload } = useApi(() => fetchPages(pages, PAGE, (l, o) => adminApi.users(filters, l, o)), [filters, pages], { keepPrevious: true });

  return (
    <Page back eyebrow="Admin" title="Users" subtitle={data ? plural(data.total, 'user') : undefined} refreshing={refreshing} onRefresh={reload}>
      <SearchBox value={query} onChangeText={setQuery} placeholder="Search name, email or student ID" />
      <Segmented<RoleFilter>
        value={role}
        onChange={(r) => {
          setRole(r);
          setPages(1);
        }}
        options={[
          { value: 'all', label: 'All' },
          { value: 'student', label: 'Students' },
          { value: 'admin', label: 'Admins' },
          { value: 'blocked', label: 'Blocked' },
        ]}
      />
      {loading ? (
        <LoadingState label="Loading users…" />
      ) : !data ? (
        <ErrorState message={error ?? 'Could not load users.'} onRetry={reload} />
      ) : data.items.length === 0 ? (
        <EmptyState icon="users" title="No users found" message="Try a different search or filter." />
      ) : (
        <Card>
          {data.items.map((u) => (
            <ListRow
              key={u.id}
              icon={u.role === 'admin' ? 'shield' : 'user'}
              title={u.full_name}
              subtitle={[u.email, u.student_id].filter(Boolean).join(' · ')}
              right={
                <View style={styles.badges}>
                  {u.role === 'admin' ? <Badge label="Admin" tone="dark" /> : null}
                  {!u.is_active ? <Badge label="Blocked" tone="danger" /> : null}
                </View>
              }
              onPress={() => router.push(`/admin/users/${u.id}`)}
            />
          ))}
        </Card>
      )}
      {data && data.items.length < data.total ? (
        <Button variant="secondary" title="Load more" onPress={() => setPages((p) => p + 1)} />
      ) : null}
      {error && data ? (
        <AppText variant="caption" color={colors.error}>
          {error}
        </AppText>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', gap: spacing.xs },
});
