import { ScrollView, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, palette, radii, spacing, typography } from '@/theme';

import { AppText } from '../AppText';

/** Read-only Java listing with line numbers; scrolls sideways instead of wrapping. */
export function CodeBlock({ code, maxHeight }: { code: string; maxHeight?: number }) {
  const lines = code.replace(/\t/g, '    ').split('\n');
  const gutter = String(lines.length).length;
  return (
    <View style={[styles.block, maxHeight ? { maxHeight } : null]}>
      <ScrollView nestedScrollEnabled>
        <ScrollView horizontal nestedScrollEnabled contentContainerStyle={styles.inner}>
          <View>
            {lines.map((line, i) => (
              <View key={i} style={styles.line}>
                <AppText variant="code" color={palette.lightMocha} style={styles.gutter} selectable={false}>
                  {String(i + 1).padStart(gutter, ' ')}
                </AppText>
                <AppText variant="code" color={colors.questionText} selectable>
                  {line || ' '}
                </AppText>
              </View>
            ))}
          </View>
        </ScrollView>
      </ScrollView>
    </View>
  );
}

/** Monospace multi-line editor for Java answers. */
export function CodeInput({ style, ...rest }: TextInputProps) {
  return (
    <TextInput
      multiline
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      autoComplete="off"
      textAlignVertical="top"
      placeholderTextColor={palette.lightMocha}
      style={[styles.editor, style]}
      {...rest}
    />
  );
}

export function OutputBlock({ text, tone = 'plain' }: { text: string; tone?: 'plain' | 'error' }) {
  return (
    <ScrollView horizontal style={[styles.output, tone === 'error' && styles.outputError]} contentContainerStyle={styles.outputInner}>
      <AppText variant="code" color={tone === 'error' ? colors.error : colors.textPrimary} selectable>
        {text || '(no output)'}
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: radii.md, backgroundColor: colors.questionPanel, overflow: 'hidden' },
  inner: { padding: spacing.md },
  line: { flexDirection: 'row' },
  gutter: { marginRight: spacing.md, opacity: 0.8 },
  editor: {
    ...typography.code,
    minHeight: 260,
    color: colors.questionText,
    backgroundColor: colors.questionPanel,
    borderRadius: radii.md,
    padding: spacing.md,
    outlineWidth: 0,
  },
  output: { maxHeight: 220, borderRadius: radii.sm, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.stitch },
  outputError: { borderColor: colors.error },
  outputInner: { padding: spacing.md },
});
