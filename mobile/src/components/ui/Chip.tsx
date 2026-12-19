import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fontFamilies, radii, spacing } from '@/theme';

import { AppText } from '../AppText';
import { Icon, type IconName } from '../Icon';

type Props = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  disabled?: boolean;
};

/** A selectable pill, used for filters and multiple-choice settings. */
export function Chip({ label, selected = false, onPress, icon, disabled }: Props) {
  const color = selected ? colors.textOnDark : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed, disabled && styles.disabled]}>
      <View style={styles.row}>
        {icon ? <Icon name={icon} size={16} color={color} strokeWidth={2} /> : null}
        <AppText variant="label" color={color}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'dark';

const BADGE: Record<BadgeTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.pill, fg: colors.textSecondary },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.errorSoft, fg: colors.error },
  info: { bg: colors.infoSoft, fg: colors.textSecondary },
  dark: { bg: colors.questionPanel, fg: colors.textOnDark },
};

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: BadgeTone; icon?: IconName }) {
  const { bg, fg } = BADGE[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={13} color={fg} strokeWidth={2.2} /> : null}
      <AppText variant="caption" color={fg} style={styles.badgeText}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 38,
    paddingHorizontal: spacing.md + 2,
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  selected: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  badgeText: { fontFamily: fontFamilies.bold, fontSize: 12, lineHeight: 16 },
});
