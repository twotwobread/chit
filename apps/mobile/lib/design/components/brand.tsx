import Svg, { Circle, Path } from 'react-native-svg';
import { theme } from '../theme';

export function Wordmark({ width }: { width: number }) {
  return (
    <Svg accessible={false} width={width} height={(width * 100) / 260} viewBox="0 0 260 100">
      <Path
        fill={theme.color.textStrong}
        d="M58 29H33C-11 29 -11 95 33 95H58V72H34C20 72 20 52 34 52H58Z M67 5H92V34C112 20 135 31 135 56V95H110V61C110 48 92 48 92 61V95H67Z M149 62H173V95H149Z M161 26Q178 29 193 26V5H218V21L248 12V35Q236 41 218 44V60Q218 72 231 72H245V95H228Q193 95 193 63V48Q176 50 161 48Z"
      />
      <Circle cx={161} cy={37} r={15} fill={theme.color.brandAccent} />
      <Circle cx={245} cy={83} r={15} fill={theme.color.brandAccent} />
    </Svg>
  );
}
