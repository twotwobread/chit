import { BedDouble, Coffee, MapPin, ShoppingBag, TrainFront, Trees, Utensils } from 'lucide-react-native';

import type { theme } from '../design';
import { IconTile, iconTileColor, V3_ICON_SIZE, type IconTileTone } from './SecondaryScreenRows';

export type PlaceTypeKey = keyof typeof theme.placeType;

const placeTypeVisuals: Record<PlaceTypeKey, { Icon: typeof MapPin; tone: IconTileTone }> = {
  sights: { Icon: Trees, tone: 'mint' },
  food: { Icon: Utensils, tone: 'coral' },
  cafe: { Icon: Coffee, tone: 'gold' },
  lodging: { Icon: BedDouble, tone: 'coral' },
  shopping: { Icon: ShoppingBag, tone: 'gold' },
  transport: { Icon: TrainFront, tone: 'blue' },
  etc: { Icon: MapPin, tone: 'blue' },
};

export function placeTypeTone(type: PlaceTypeKey): IconTileTone {
  return (placeTypeVisuals[type] ?? placeTypeVisuals.etc).tone;
}

/** Decorative icon for a place type; callers keep the type label in text for assistive tech. */
export function PlaceTypeGlyph({
  size = V3_ICON_SIZE,
  tone,
  type,
}: {
  size?: number;
  tone?: IconTileTone;
  type: PlaceTypeKey;
}) {
  const visual = placeTypeVisuals[type] ?? placeTypeVisuals.etc;
  return <visual.Icon color={iconTileColor(tone ?? visual.tone)} size={size} strokeWidth={2} />;
}

/** 42dp rounded-square tile tinted by place type (mock `i.mint/.gold/...`). */
export function PlaceTypeIconTile({ tone, type }: { tone?: IconTileTone; type: PlaceTypeKey }) {
  const resolvedTone = tone ?? placeTypeTone(type);
  return (
    <IconTile tone={resolvedTone}>
      <PlaceTypeGlyph tone={resolvedTone} type={type} />
    </IconTile>
  );
}
