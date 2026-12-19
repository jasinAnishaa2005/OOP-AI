import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { colors } from '@/theme';

export type IconName =
  | 'user'
  | 'mail'
  | 'id'
  | 'lock'
  | 'key'
  | 'eye'
  | 'eyeOff'
  | 'arrowRight'
  | 'arrowLeft'
  | 'check'
  | 'home'
  | 'book'
  | 'chart'
  | 'alert'
  | 'shield'
  | 'plus'
  | 'minus'
  | 'clock'
  | 'flag'
  | 'grid'
  | 'x'
  | 'play'
  | 'refresh'
  | 'search'
  | 'users'
  | 'layers'
  | 'server'
  | 'logout'
  | 'edit'
  | 'trash'
  | 'chevronDown'
  | 'chevronRight'
  | 'code'
  | 'file';

type Props = { name: IconName; size?: number; color?: string; strokeWidth?: number };

/** Hand-drawn style line icons in the coffee palette. */
export function Icon({ name, size = 24, color = colors.icon, strokeWidth = 1.8 }: Props) {
  const stroke = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'user' && (
        <>
          <Circle cx={12} cy={8} r={4} {...stroke} />
          <Path d="M4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5z" {...stroke} />
        </>
      )}
      {name === 'mail' && (
        <>
          <Rect x={3} y={5.5} width={18} height={13} rx={3} {...stroke} />
          <Path d="M4 7l8 6 8-6" {...stroke} />
        </>
      )}
      {name === 'id' && (
        <>
          <Rect x={2.5} y={5} width={19} height={14} rx={3} {...stroke} />
          <Circle cx={8.5} cy={11} r={2.2} {...stroke} />
          <Path d="M5.5 16.2c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14.5 10h4M14.5 13.5h3" {...stroke} />
        </>
      )}
      {name === 'lock' && (
        <>
          <Rect x={5} y={10.5} width={14} height={10} rx={3} {...stroke} />
          <Path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" {...stroke} />
        </>
      )}
      {name === 'key' && (
        <>
          <Circle cx={8} cy={14} r={4} {...stroke} />
          <Path d="M11 11l8-8M16 6l2.5 2.5M14 8l2 2" {...stroke} />
        </>
      )}
      {(name === 'eye' || name === 'eyeOff') && (
        <>
          <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...stroke} />
          <Circle cx={12} cy={12} r={3} {...stroke} />
          {name === 'eyeOff' && <Line x1={4} y1={4} x2={20} y2={20} {...stroke} />}
        </>
      )}
      {name === 'arrowRight' && <Path d="M4 12h15M13 6l6 6-6 6" {...stroke} />}
      {name === 'arrowLeft' && <Path d="M20 12H5M11 6l-6 6 6 6" {...stroke} />}
      {name === 'check' && <Path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} />}
      {name === 'home' && <Path d="M3.5 11L12 4l8.5 7M6 9.5V20h4.5v-5.5h3V20H18V9.5" {...stroke} />}
      {name === 'book' && (
        <Path d="M4 5.5C6.5 4.5 9.5 4.5 12 6.5c2.5-2 5.5-2 8-1V19c-2.5-1-5.5-1-8 1-2.5-2-5.5-2-8-1zM12 6.5V20" {...stroke} />
      )}
      {name === 'chart' && <Path d="M4 20h16M7 16.5v-5M11.5 16.5V7M16 16.5v-7.5" {...stroke} />}
      {name === 'alert' && (
        <>
          <Path d="M12 3.5L21.5 20h-19z" {...stroke} />
          <Path d="M12 10v4.5M12 17.2v.3" {...stroke} />
        </>
      )}
      {name === 'shield' && <Path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6zM8.8 12l2.2 2.2 4.3-4.4" {...stroke} />}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...stroke} />}
      {name === 'minus' && <Path d="M5 12h14" {...stroke} />}
      {name === 'clock' && (
        <>
          <Circle cx={12} cy={12} r={8.5} {...stroke} />
          <Path d="M12 7.5V12l3 2" {...stroke} />
        </>
      )}
      {name === 'flag' && <Path d="M5.5 21V4M5.5 4.5h11l-2.5 4 2.5 4h-11" {...stroke} />}
      {name === 'grid' && (
        <>
          <Rect x={4} y={4} width={6.5} height={6.5} rx={1.5} {...stroke} />
          <Rect x={13.5} y={4} width={6.5} height={6.5} rx={1.5} {...stroke} />
          <Rect x={4} y={13.5} width={6.5} height={6.5} rx={1.5} {...stroke} />
          <Rect x={13.5} y={13.5} width={6.5} height={6.5} rx={1.5} {...stroke} />
        </>
      )}
      {name === 'x' && <Path d="M6 6l12 12M18 6L6 18" {...stroke} />}
      {name === 'play' && <Path d="M8 5.5v13l10.5-6.5z" {...stroke} />}
      {name === 'refresh' && <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" {...stroke} />}
      {name === 'search' && (
        <>
          <Circle cx={10.5} cy={10.5} r={6} {...stroke} />
          <Path d="M15 15l5 5" {...stroke} />
        </>
      )}
      {name === 'users' && (
        <>
          <Circle cx={9} cy={8.5} r={3.5} {...stroke} />
          <Path d="M2.5 19.5c0-3.4 2.9-5.5 6.5-5.5s6.5 2.1 6.5 5.5M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 14.4c2 .7 3.5 2.4 3.5 5.1" {...stroke} />
        </>
      )}
      {name === 'layers' && <Path d="M12 4l9 4.5-9 4.5-9-4.5zM3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" {...stroke} />}
      {name === 'server' && (
        <>
          <Rect x={3.5} y={4} width={17} height={7} rx={2} {...stroke} />
          <Rect x={3.5} y={13} width={17} height={7} rx={2} {...stroke} />
          <Path d="M7.5 7.5h.5M7.5 16.5h.5M12 7.5h4.5M12 16.5h4.5" {...stroke} />
        </>
      )}
      {name === 'logout' && <Path d="M10 4.5H5.5v15H10M14.5 8l4 4-4 4M18.5 12H9" {...stroke} />}
      {name === 'edit' && <Path d="M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5" {...stroke} />}
      {name === 'trash' && <Path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5" {...stroke} />}
      {name === 'chevronDown' && <Path d="M6 9.5l6 6 6-6" {...stroke} />}
      {name === 'chevronRight' && <Path d="M9.5 6l6 6-6 6" {...stroke} />}
      {name === 'code' && <Path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14" {...stroke} />}
      {name === 'file' && <Path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12.5h6M9 16h6" {...stroke} />}
    </Svg>
  );
}
