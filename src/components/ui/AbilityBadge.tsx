import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { radii, withAlpha } from '../../theme';
import { ABILITY_DEFINITIONS, type AbilityId } from '../../game/abilities';
import { AppText } from './AppText';

type BadgeSize = 'xs' | 'sm' | 'md';

const SIZES: Record<
  BadgeSize,
  { icon: number; text: number; padH: number; padV: number; gap: number }
> = {
  xs: { icon: 8, text: 6.5, padH: 3, padV: 1, gap: 2 },
  sm: { icon: 10, text: 8, padH: 5, padV: 2, gap: 3 },
  md: { icon: 13, text: 10, padH: 7, padV: 3, gap: 4 },
};

interface AbilityBadgeProps {
  ability: AbilityId;
  size?: BadgeSize;
  /** Muestra el nombre junto al icono. */
  showLabel?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function AbilityBadge({
  ability,
  size = 'sm',
  showLabel = false,
  style,
}: AbilityBadgeProps) {
  const definition = ABILITY_DEFINITIONS[ability];
  const dims = SIZES[size];

  return (
    <View
      accessibilityLabel={`Habilidad: ${definition.name}. ${definition.description}`}
      style={[
        styles.badge,
        {
          borderColor: withAlpha(definition.color, 0.45),
          backgroundColor: withAlpha(definition.color, 0.14),
          paddingHorizontal: dims.padH,
          paddingVertical: dims.padV,
          gap: dims.gap,
        },
        style,
      ]}
    >
      <MaterialCommunityIcons
        name={definition.icon}
        size={dims.icon}
        color={definition.color}
      />
      {showLabel ? (
        <AppText
          variant="label"
          size={dims.text}
          color={definition.color}
          numberOfLines={1}
          style={styles.label}
        >
          {definition.name}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  label: {
    letterSpacing: 0.4,
  },
});
