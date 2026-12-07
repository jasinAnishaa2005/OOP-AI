import type { ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { useCompact } from '@/hooks/useCompact';
import { colors, radii, spacing, typography } from '@/theme';

import { AppText } from '../AppText';
import { Icon, type IconName } from '../Icon';

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="h2">{title}</AppText>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <AppText variant="label" color={colors.textSecondary} style={styles.link}>
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function StatTile({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: IconName }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statLabel}>
        {icon ? <Icon name={icon} size={16} color={colors.textMuted} /> : null}
        <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
          {label}
        </AppText>
      </View>
      <AppText variant="h1" numberOfLines={1}>
        {value}
      </AppText>
      {hint ? (
        <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <View style={styles.statGrid}>{children}</View>;
}

export function ProgressBar({ value, color = colors.textSecondary, height = 8 }: { value: number; color?: string; height?: number }) {
  const width = `${Math.max(0, Math.min(100, value))}%` as const;
  return (
    <View style={[styles.track, { height, borderRadius: height }]}>
      <View style={{ width, height, borderRadius: height, backgroundColor: color }} />
    </View>
  );
}

type StepperProps = { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string };

export function Stepper({ label, value, min, max, step = 1, onChange, suffix }: StepperProps) {
  const button = (icon: IconName, next: number, disabled: boolean, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      disabled={disabled}
      onPress={() => onChange(next)}
      hitSlop={6}
      style={({ pressed }) => [styles.stepBtn, disabled && styles.disabled, pressed && styles.pressed]}>
      <Icon name={icon} size={18} color={colors.textPrimary} strokeWidth={2.2} />
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      <AppText variant="body" style={styles.flex}>
        {label}
      </AppText>
      {button('minus', Math.max(min, value - step), value <= min, `Decrease ${label}`)}
      <AppText variant="bodyBold" style={styles.stepValue} accessibilityLiveRegion="polite">
        {value}
        {suffix ?? ''}
      </AppText>
      {button('plus', Math.min(max, value + step), value >= max, `Increase ${label}`)}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, selected && styles.segmentSelected]}>
            <AppText variant="label" color={selected ? colors.textOnDark : colors.textSecondary} numberOfLines={1}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  icon,
  right,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  right?: ReactNode;
  onPress?: () => void;
}) {
  // On narrow screens a badge beside the text would squeeze long names into fragments, so it goes underneath.
  const stacked = useCompact() && right;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {icon ? (
        <View style={styles.rowIcon}>
          <Icon name={icon} size={20} color={colors.textSecondary} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <AppText variant="bodyBold">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color={colors.textMuted}>
            {subtitle}
          </AppText>
        ) : null}
        {stacked ? <View style={styles.rowRightStacked}>{right}</View> : null}
      </View>
      {stacked ? null : right}
      {onPress ? <Icon name="chevronRight" size={18} color={colors.textMuted} /> : null}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, tone = 'paper' }: { icon: IconName; label: string; onPress: () => void; tone?: 'paper' | 'dark' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.iconButton, tone === 'dark' && styles.iconButtonDark, pressed && styles.pressed]}>
      <Icon name={icon} size={20} color={tone === 'dark' ? colors.textOnDark : colors.textPrimary} strokeWidth={2} />
    </Pressable>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function FieldLabel({ children }: { children: string }) {
  return (
    <AppText variant="label" color={colors.textSecondary} style={styles.fieldLabel}>
      {children}
    </AppText>
  );
}

export function Input({ label, error, style, ...rest }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View>
      <FieldLabel>{label}</FieldLabel>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.placeholder}
        style={[styles.input, !!error && { borderColor: colors.error }, style]}
        {...rest}
      />
      {error ? (
        <AppText variant="caption" color={colors.error}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

export function SearchBox({ value, onChangeText, placeholder }: { value: string; onChangeText: (v: string) => void; placeholder: string }) {
  return (
    <View style={styles.search}>
      <Icon name="search" size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={colors.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.searchInput}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChangeText('')} hitSlop={8}>
          <Icon name="x" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  link: { textDecorationLine: 'underline' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  stat: {
    flexGrow: 1,
    flexBasis: 140,
    padding: spacing.md + 2,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.stitch,
    backgroundColor: colors.surface,
    gap: 2,
  },
  statLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  track: { backgroundColor: colors.pill, overflow: 'hidden', width: '100%' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 44, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.8 },
  segmented: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.pill,
    borderWidth: 1.5,
    borderColor: colors.stitch,
  },
  segment: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, paddingHorizontal: spacing.sm },
  segmentSelected: { backgroundColor: colors.textPrimary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowRightStacked: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    backgroundColor: colors.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonDark: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
  divider: { height: 1.5, backgroundColor: colors.stitch, opacity: 0.7 },
  fieldLabel: { marginBottom: spacing.xs },
  input: {
    ...typography.body,
    color: colors.textPrimary,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.inputBorder,
    backgroundColor: colors.inputBackground,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    outlineWidth: 0,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, ...typography.body, color: colors.textPrimary, paddingVertical: spacing.sm, outlineWidth: 0 },
});
