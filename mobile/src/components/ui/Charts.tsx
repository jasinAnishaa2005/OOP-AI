import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Circle as Dot, Text as SvgText } from 'react-native-svg';

import { colors, fontFamilies, palette, spacing } from '@/theme';

import { AppText } from '../AppText';
import { ProgressBar } from './Bits';

export function scoreColor(percentage: number): string {
  if (percentage >= 70) return colors.success;
  if (percentage >= 50) return colors.warning;
  return colors.error;
}

/** Circular score gauge. */
export function ScoreRing({ percentage, size = 132, label }: { percentage: number; size?: number; label?: string }) {
  const stroke = Math.round(size * 0.09);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percentage));
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`Score ${p.toFixed(0)} percent`}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.pill} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={scoreColor(p)}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${(c * p) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.ringCenter]}>
        <AppText variant="h1" style={{ fontSize: size * 0.22, lineHeight: size * 0.28 }}>
          {p.toFixed(0)}%
        </AppText>
        {label ? (
          <AppText variant="caption" color={colors.textMuted}>
            {label}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

export type BarItem = { key: string; label: string; percentage: number; detail?: string };

/** Labelled horizontal percentage bars. */
export function BarList({ items }: { items: BarItem[] }) {
  return (
    <View style={styles.bars}>
      {items.map((item) => (
        <View key={item.key} style={styles.bar} accessibilityLabel={`${item.label}: ${item.percentage.toFixed(0)} percent`}>
          <View style={styles.barHead}>
            <AppText variant="body" style={styles.flex} numberOfLines={2}>
              {item.label}
            </AppText>
            <AppText variant="bodyBold" color={scoreColor(item.percentage)}>
              {item.percentage.toFixed(0)}%
            </AppText>
          </View>
          <ProgressBar value={item.percentage} color={scoreColor(item.percentage)} />
          {item.detail ? (
            <AppText variant="caption" color={colors.textMuted}>
              {item.detail}
            </AppText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** Line chart of percentages (0–100) in time order. */
export function TrendChart({ points, height = 170 }: { points: { label: string; value: number }[]; height?: number }) {
  const [width, setWidth] = useState(0);
  const pad = { left: 30, right: 10, top: 12, bottom: 22 };
  const w = Math.max(width - pad.left - pad.right, 1);
  const h = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v: number) => pad.top + h - (Math.max(0, Math.min(100, v)) / 100) * h;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = points.length > 1 ? `${path} L${x(points.length - 1)},${pad.top + h} L${x(0)},${pad.top + h} Z` : '';
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessibilityLabel="Score trend chart">
      {width > 0 && (
        <Svg width={width} height={height}>
          {[0, 50, 100].map((g) => (
            <Line key={g} x1={pad.left} x2={width - pad.right} y1={y(g)} y2={y(g)} stroke={colors.stitch} strokeDasharray="4 5" />
          ))}
          {[0, 50, 100].map((g) => (
            <SvgText key={`t${g}`} x={pad.left - 6} y={y(g) + 4} fontSize={10} fill={colors.textMuted} textAnchor="end" fontFamily={fontFamilies.regular}>
              {g}
            </SvgText>
          ))}
          {area ? <Path d={area} fill={palette.latte} opacity={0.35} /> : null}
          <Path d={path} stroke={colors.textSecondary} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
          {points.map((p, i) => (
            <Dot key={i} cx={x(i)} cy={y(p.value)} r={4} fill={colors.surface} stroke={scoreColor(p.value)} strokeWidth={2.5} />
          ))}
          {points.length > 1 && (
            <>
              <SvgText x={x(0)} y={height - 4} fontSize={10} fill={colors.textMuted} fontFamily={fontFamilies.regular}>
                {points[0].label}
              </SvgText>
              <SvgText x={x(points.length - 1)} y={height - 4} fontSize={10} fill={colors.textMuted} textAnchor="end" fontFamily={fontFamilies.regular}>
                {points[points.length - 1].label}
              </SvgText>
            </>
          )}
        </Svg>
      )}
    </View>
  );
}

/** One bar split into easy / medium / hard shares. */
export function MixBar({ easy, medium, hard }: { easy: number; medium: number; hard: number }) {
  const parts = [
    { key: 'Easy', v: easy, c: colors.success },
    { key: 'Medium', v: medium, c: colors.warning },
    { key: 'Hard', v: hard, c: colors.error },
  ];
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.mix}>
        {parts.map((p) => (p.v > 0 ? <View key={p.key} style={{ flex: p.v, backgroundColor: p.c }} /> : null))}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <View key={p.key} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: p.c }]} />
            <AppText variant="caption" color={colors.textSecondary}>
              {p.key} {p.v}%
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  ringCenter: { alignItems: 'center', justifyContent: 'center' },
  bars: { gap: spacing.md },
  bar: { gap: spacing.xs },
  barHead: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  mix: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.pill },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
