import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { theme } from './theme';

const { v3, chit } = theme.color;
const glyphs = {
  route: (
    <>
      <Path
        d="M5 19.5h7.5a2.75 2.75 0 0 0 0-5.5H6a3 3 0 0 1 0-6h2"
        stroke={v3.ink}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <Circle cx="4.5" cy="19.5" r="2.5" fill={v3.button.primary} />
      <Path d="M16.5 14C15 14 11 9.7 11 7a5.5 5.5 0 0 1 11 0c0 2.7-4 7-5.5 7Z" fill={v3.button.primary} />
      <Circle cx="16.5" cy="7" r="2.1" fill={v3.section} />
    </>
  ),
  receipt: (
    <>
      <Path
        d="M4.5 6A3.5 3.5 0 0 1 8 2.5h8A3.5 3.5 0 0 1 19.5 6v14q0 2-1.7 1l-2.1-1.4L12 22l-3.7-2.4L6.2 21q-1.7 1-1.7-1Z"
        fill={v3.section}
        stroke={v3.ink}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <Path d="M8.5 7.5h7m-7 4h3" stroke={v3.ink} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="15" cy="15" r="2" fill={v3.button.primary} />
    </>
  ),
  wallet: (
    <>
      <Path d="M2.5 9q0-3.2 3-4l9-2.3q3-.7 3 2.3v4Z" fill={chit.albumSand} stroke={v3.ink} strokeWidth="2" />
      <Rect x="2.5" y="7" width="18.5" height="14" rx="4" fill={v3.section} stroke={v3.ink} strokeWidth="2" />
      <Path d="M21 10.5a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a3.5 3.5 0 0 1 0-7Z" fill={v3.ink} />
      <Circle cx="17" cy="14" r="1.6" fill={chit.albumSand} />
    </>
  ),
  confirmed: (
    <>
      <Path d="M21.5 12a9.5 9.5 0 1 1-9.5-9.5" stroke={chit.clearGreen} strokeWidth="2" strokeLinecap="round" />
      <Path
        d="m7.5 12 3.5 3.5L19.5 5"
        stroke={chit.clearGreen}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="19.5" cy="5" r="2.5" fill={chit.clearGreen} />
    </>
  ),
};

// The enclosing control provides the label and the touch target.
export function ChitIcon({ name, size = 24 }: { name: keyof typeof glyphs; size?: number }) {
  return (
    <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24" fill="none">
      {glyphs[name]}
    </Svg>
  );
}
