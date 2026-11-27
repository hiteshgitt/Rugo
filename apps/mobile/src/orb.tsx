import {
  BlurMask,
  Canvas,
  Circle,
  Path,
  RadialGradient,
  Skia,
  SweepGradient,
  useClock,
  vec,
} from '@shopify/react-native-skia';
import { Component, type ReactNode } from 'react';
import { View } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { theme } from './theme';

/**
 * Rugo's orb: stacked translucent ribbons that twist slowly around a warm glowing core (same design as the web
 * Talk screen). `level` (0–1) makes it swell and turn faster, so it can follow a voice. Drawn with Skia.
 */
const RIBBONS = 16;

function ribbons(c: number, size: number, t: number, swell: number) {
  'worklet';
  // Skia 2: paths are built with a PathBuilder, then frozen with detach().
  const path = Skia.PathBuilder.Make();
  for (let i = 0; i < RIBBONS; i += 1) {
    const f = i / (RIBBONS - 1);
    const angle = t * 0.35 + f * 1.4 + Math.sin(t * 0.5 + f * 3) * 0.25;
    const rx = size * (0.3 - f * 0.05) * swell * (1 + 0.04 * Math.sin(t + f * 6));
    const ry = size * (0.12 + 0.1 * Math.abs(Math.sin(t * 0.4 + f * 2.2))) * swell;
    const cy = c + (f - 0.5) * size * 0.08;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let k = 0; k <= 48; k += 1) {
      const a = (k / 48) * Math.PI * 2;
      const ex = rx * Math.cos(a);
      const ey = ry * Math.sin(a);
      const x = c + ex * cos - ey * sin;
      const y = cy + ex * sin + ey * cos;
      if (k === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.close();
  }
  return path.detach();
}

/** If the animated orb cannot draw on this device, show a calm static circle instead of failing the screen. */
class OrbBoundary extends Component<{ size: number; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    const { size, children } = this.props;
    if (!this.state.failed) return children;
    return (
      <View
        accessibilityLabel="Rugo"
        style={{
          width: size,
          height: size,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: size * 0.6,
            height: size * 0.6,
            borderRadius: size * 0.3,
            backgroundColor: theme.orb.violet,
            opacity: 0.55,
            borderWidth: size * 0.04,
            borderColor: theme.orb.peach,
          }}
        />
      </View>
    );
  }
}

export function Orb(props: { size?: number; level?: SharedValue<number> }) {
  return (
    <OrbBoundary size={props.size ?? 260}>
      <AnimatedOrb {...props} />
    </OrbBoundary>
  );
}

function AnimatedOrb({ size = 260, level }: { size?: number; level?: SharedValue<number> }) {
  const clock = useClock();
  const c = size / 2;
  const t = useDerivedValue(() => (clock.value / 1000) * (0.8 + (level?.value ?? 0) * 3));
  const swell = useDerivedValue(() => 1 + (level?.value ?? 0) * 0.12);
  const path = useDerivedValue(() => ribbons(c, size, t.value, swell.value));
  const glow = useDerivedValue(() => size * 0.32 * swell.value);
  const core = useDerivedValue(() => size * 0.11 * swell.value);

  return (
    <Canvas style={{ width: size, height: size }} accessibilityLabel="Rugo">
      <Circle cx={c} cy={c} r={glow}>
        <RadialGradient
          c={vec(c, c)}
          r={size * 0.36}
          colors={['rgba(246,238,230,0.9)', 'rgba(143,128,238,0.5)', 'rgba(185,199,212,0)']}
        />
        <BlurMask blur={16} style="normal" />
      </Circle>
      <Path path={path} style="stroke" strokeWidth={size * 0.02} opacity={0.32}>
        <SweepGradient
          c={vec(c, c)}
          colors={[theme.orb.indigo, theme.orb.violet, theme.orb.peach, theme.orb.cream, theme.orb.indigo]}
        />
      </Path>
      <Circle cx={c} cy={c} r={core}>
        <RadialGradient c={vec(c, c)} r={size * 0.14} colors={['rgba(255,248,240,0.95)', 'rgba(242,165,122,0)']} />
        <BlurMask blur={6} style="normal" />
      </Circle>
      <Circle cx={c - size * 0.1} cy={c - size * 0.13} r={size * 0.07} color="rgba(255,255,255,0.35)">
        <BlurMask blur={10} style="normal" />
      </Circle>
    </Canvas>
  );
}
