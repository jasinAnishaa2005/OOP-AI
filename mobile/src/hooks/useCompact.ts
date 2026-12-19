import { useWindowDimensions } from 'react-native';

/** Below this width headers and list rows stack their controls under the text so long names keep the full width. */
const COMPACT_WIDTH = 520;

export function useCompact() {
  return useWindowDimensions().width < COMPACT_WIDTH;
}
