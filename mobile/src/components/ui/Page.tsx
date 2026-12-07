import { router } from 'expo-router';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, layout, radii, shadows, spacing } from '@/theme';

import { AppText } from '../AppText';
import { CheckBackground } from '../CheckBackground';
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

/** Below this width the gingham margin shrinks so the paper keeps most of the screen. */
const COMPACT = 520;

/** Signed-in screen frame: gingham around a rounded, stitched paper sheet holding the header and one centered column. */
export function Page({ title, eyebrow, subtitle, back, right, footer, refreshing, onRefresh, scroll = true, children }: Props) {
  const goBack = () => {
    if (typeof back === 'function') back();
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };
  const compact = useWindowDimensions().width < COMPACT;
  const backButton = back ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={goBack} hitSlop={8} style={styles.back}>
      <Icon name="arrowLeft" size={22} color={colors.textPrimary} strokeWidth={2} />
    </Pressable>
  ) : null;
  const titles = (
    <View style={styles.titles}>
      {eyebrow ? (
        <AppText variant="label" color={colors.accent} style={styles.eyebrow}>
          {eyebrow.toUpperCase()}
        </AppText>
      ) : null}
      {title ? (
        <AppText variant="h1" accessibilityRole="header">
          {title}
        </AppText>
      ) : null}
      {subtitle ? (
        <AppText variant="caption" color={colors.textMuted} style={styles.subtitle}>
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
  // On narrow screens the controls get their own row so long titles keep the full width.
  const stacked = compact && (back || right);
  const header =
    (title || back || right) &&
    (stacked ? (
      <View style={[styles.header, styles.headerStacked]}>
        <View style={styles.controls}>
          {backButton ?? <View />}
          {right}
        </View>
        {titles}
      </View>
    ) : (
      <View style={styles.header}>
        {backButton}
        {titles}
        {right}
      </View>
    ));
  const body = (
    <View style={[styles.sheet, !scroll && styles.flex]}>
      <View style={[styles.stitch, compact && styles.stitchCompact, !scroll && styles.flex]}>
        {header}
        {children}
      </View>
    </View>
  );
  const margin = compact ? styles.marginCompact : styles.margin;
  return (
    <CheckBackground>
      <SafeAreaView style={styles.flex} edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {scroll ? (
            <ScrollView
              contentContainerStyle={margin}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                onRefresh ? (
                  <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />
                ) : undefined
              }>
              {body}
            </ScrollView>
          ) : (
            <View style={[styles.flex, margin]}>{body}</View>
          )}
          {footer ? (
            <View style={styles.footerBar}>
              <View style={styles.footer}>{footer}</View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </CheckBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  margin: { padding: spacing.xl, paddingBottom: spacing.xxxl },
  marginCompact: { padding: spacing.sm, paddingBottom: spacing.xl },
  sheet: {
    width: '100%',
    maxWidth: layout.maxPageWidth,
    alignSelf: 'center',
    padding: spacing.xs + 1,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderColor: colors.textPrimary,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  stitch: {
    gap: spacing.lg,
    padding: spacing.xl - spacing.xs,
    borderRadius: radii.xl - spacing.xs,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.stitch,
  },
  stitchCompact: { padding: spacing.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 1.5,
    borderColor: colors.stitch,
  },
  headerStacked: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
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
  eyebrow: { letterSpacing: 1.2, fontSize: 12 },
  subtitle: { marginTop: 2 },
  footerBar: {
    borderTopWidth: 1.5,
    borderColor: colors.textPrimary,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  footer: { width: '100%', maxWidth: layout.maxPageWidth, alignSelf: 'center', gap: spacing.sm },
});
