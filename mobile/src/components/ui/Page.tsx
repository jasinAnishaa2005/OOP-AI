import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, layout, radii, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon } from '../Icon';

type Props = {
  title?: string;
  eyebrow?: string;
  subtitle?: string;
  /** Show a back button; a function replaces the default `router.back()`. */
  back?: boolean | (() => void);
  right?: ReactNode;
  /** Pinned below the scrolling content (e.g. the primary action of a form). */
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
  children: ReactNode;
};

/** Signed-in screen frame: paper background, header with optional back button, one centered column. */
export function Page({ title, eyebrow, subtitle, back, right, footer, refreshing, onRefresh, scroll = true, children }: Props) {
  const goBack = () => {
    if (typeof back === 'function') back();
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };
  const header = (title || back || right) && (
    <View style={styles.header}>
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={goBack} hitSlop={8} style={styles.back}>
          <Icon name="arrowLeft" size={22} color={colors.textPrimary} strokeWidth={2} />
        </Pressable>
      ) : null}
      <View style={styles.titles}>
        {eyebrow ? (
          <AppText variant="caption" color={colors.textMuted} style={styles.eyebrow}>
            {eyebrow.toUpperCase()}
          </AppText>
        ) : null}
        {title ? (
          <AppText variant="h1" accessibilityRole="header" numberOfLines={2}>
            {title}
          </AppText>
        ) : null}
        {subtitle ? (
          <AppText variant="caption" color={colors.textMuted}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
    </View>
  );
  const body = (
    <View style={styles.column}>
      {header}
      {children}
    </View>
  );
  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />
              ) : undefined
            }>
            {body}
          </ScrollView>
        ) : (
          <View style={[styles.flex, styles.scroll]}>{body}</View>
        )}
        {footer ? (
          <View style={styles.footerBar}>
            <View style={styles.footer}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxxl },
  column: { width: '100%', maxWidth: layout.maxPageWidth, alignSelf: 'center', gap: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xs },
  back: {
    width: 42,
    height: 42,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titles: { flex: 1, minWidth: 0 },
  eyebrow: { letterSpacing: 1.2 },
  footerBar: {
    borderTopWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  footer: { width: '100%', maxWidth: layout.maxPageWidth, alignSelf: 'center', gap: spacing.sm },
});
