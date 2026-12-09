import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, shadows, spacing } from '@/theme';

import { AppText } from '../AppText';

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  onClose: () => void;
  children?: ReactNode;
  /** Buttons, stacked full width. */
  actions: ReactNode;
};

export function Dialog({ visible, title, message, onClose, children, actions }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close dialog">
        <Pressable style={styles.sheet} onPress={() => undefined} accessibilityViewIsModal>
          <View style={styles.stitch}>
            <AppText variant="h2" accessibilityRole="header">
              {title}
            </AppText>
            {message ? (
              <AppText variant="body" color={colors.textSecondary}>
                {message}
              </AppText>
            ) : null}
            {children}
            <View style={styles.actions}>{actions}</View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(78, 46, 32, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderColor: colors.textPrimary,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    ...shadows.soft,
  },
  stitch: {
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.stitch,
    padding: spacing.lg,
    gap: spacing.md,
  },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
