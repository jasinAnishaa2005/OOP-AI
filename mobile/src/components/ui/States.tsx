import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Button } from '../Button';
import { Icon, type IconName } from '../Icon';
import { Card } from './Card';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.textSecondary} size="large" />
      <AppText variant="caption" color={colors.textMuted}>
        {label}
      </AppText>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card tone="muted" style={styles.box}>
      <Icon name="alert" size={30} color={colors.error} />
      <AppText variant="bodyBold" align="center">
        We couldn’t load this
      </AppText>
      <AppText variant="caption" color={colors.textMuted} align="center">
        {message}
      </AppText>
      {onRetry ? <Button variant="secondary" title="Try again" onPress={onRetry} style={styles.action} /> : null}
    </Card>
  );
}

type EmptyProps = { icon?: IconName; title: string; message?: string; actionTitle?: string; onAction?: () => void };

export function EmptyState({ icon = 'book', title, message, actionTitle, onAction }: EmptyProps) {
  return (
    <Card tone="outline" style={styles.box}>
      <View style={styles.iconCircle}>
        <Icon name={icon} size={28} color={colors.textSecondary} />
      </View>
      <AppText variant="h2" align="center">
        {title}
      </AppText>
      {message ? (
        <AppText variant="body" color={colors.textMuted} align="center">
          {message}
        </AppText>
      ) : null}
      {actionTitle && onAction ? <Button title={actionTitle} onPress={onAction} style={styles.action} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: spacing.xxxl, alignItems: 'center', gap: spacing.md },
  box: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  action: { marginTop: spacing.sm, alignSelf: 'stretch' },
});
