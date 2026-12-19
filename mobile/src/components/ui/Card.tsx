import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii, shadows, spacing } from '@/theme';

type Tone = 'paper' | 'dark' | 'muted' | 'outline';

type Props = {
  children: ReactNode;
  tone?: Tone;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Dashed inner stitch, as on the sign-in paper. */
  stitched?: boolean;
};

export function Card({ children, tone = 'paper', onPress, accessibilityLabel, style, stitched = false }: Props) {
  const content = stitched ? <View style={styles.stitch}>{children}</View> : children;
  const base = [styles.card, styles[tone], !stitched && styles.padded, style];
  if (!onPress) return <View style={base}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [...base, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.lg, borderWidth: 1.5 },
  padded: { padding: spacing.lg },
  paper: { backgroundColor: colors.surface, borderColor: colors.border, ...shadows.soft },
  dark: { backgroundColor: colors.questionPanel, borderColor: colors.questionPanel, ...shadows.soft },
  muted: { backgroundColor: colors.secondaryButton, borderColor: colors.stitch },
  outline: { backgroundColor: 'transparent', borderColor: colors.border, borderStyle: 'dashed' },
  stitch: {
    margin: spacing.xs,
    padding: spacing.lg - spacing.xs,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.stitch,
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.995 }] },
});
