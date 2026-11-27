import {
  BlurMask,
  Canvas,
  Group,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  Skia,
  useClock,
  vec,
} from '@shopify/react-native-skia';
import { Component, type ReactNode } from 'react';
import { View } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { theme } from './theme';

/**
 * Rugo's orb, drawn exactly like the web Talk screen's: a soft glow, 16 translucent ribbons that twist slowly (each
 * with its own indigo→violet→peach→cream gradient and transparency), a warm core and a glossy highlight.
 * `level` (0–1) makes it swell and turn faster. Drawn with Skia.
 */
const RIBBONS = 16;

/** A gently morphing closed shape (glow and core). */
function blob(c: number, r: number, wobble: number, seed: number, phase: number) {
  'worklet';
  // Skia 2: paths are built with a PathBuilder, then frozen with detach().
  const path = Skia.PathBuilder.Make();
  for (let i = 0; i <= 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    const k =
      1 +
      wobble * 0.55 * Math.sin(3 * a + phase * 0.9 + seed) +
      wobble * 0.3 * Math.sin(5 * a - phase * 1.3 + seed * 2) +
      wobble * 0.15 * Math.sin(7 * a + phase * 0.6);
    const x = c + r * k * Math.cos(a);
    const y = c + r * k * Math.sin(a) * 0.92;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.close();
  return path.detach();
}

/** Where ribbon `f` (0–1) sits at time `t`: centre, radii and angle, as on the web. */
function ribbonShape(c: number, size: number, f: number, t: number, swell: number) {
  'worklet';
  return {
    cx: c,
    cy: c + (f - 0.5) * size * 0.08,
    angle: t * 0.35 + f * 1.4 + Math.sin(t * 0.5 + f * 3) * 0.25,
    rx: size * (0.3 - f * 0.05) * swell * (1 + 0.04 * Math.sin(t + f * 6)),
    ry: size * (0.12 + 0.1 * Math.abs(Math.sin(t * 0.4 + f * 2.2))) * swell,
  };
}

function Ribbon({
  index,
  size,
  t,
  swell,
}: {
  index: number;
  size: number;
  t: SharedValue<number>;
  swell: SharedValue<number>;
}) {
  const c = size / 2;
  const f = index / (RIBBONS - 1);
  const path = useDerivedValue(() => {
    const r = ribbonShape(c, size, f, t.value, swell.value);
    const b = Skia.PathBuilder.Make();
    const cos = Math.cos(r.angle);
    const sin = Math.sin(r.angle);
    for (let k = 0; k <= 48; k += 1) {
      const a = (k / 48) * Math.PI * 2;
      const ex = r.rx * Math.cos(a);
      const ey = r.ry * Math.sin(a);
      const x = r.cx + ex * cos - ey * sin;
      const y = r.cy + ex * sin + ey * cos;
      if (k === 0) b.moveTo(x, y);
      else b.lineTo(x, y);
    }
    b.close();
    return b.detach();
  });
  const from = useDerivedValue(() => {
    const r = ribbonShape(c, size, f, t.value, swell.value);
    return vec(r.cx - r.rx * Math.cos(r.angle), r.cy - r.rx * Math.sin(r.angle));
  });
  const to = useDerivedValue(() => {
    const r = ribbonShape(c, size, f, t.value, swell.value);
    return vec(r.cx + r.rx * Math.cos(r.angle), r.cy + r.rx * Math.sin(r.angle));
  });
  return (
    <Path path={path} style="stroke" strokeWidth={size * 0.022} opacity={0.18 + 0.22 * Math.sin(f * Math.PI)}>
      <LinearGradient
        start={from}
        end={to}
        positions={[0, 0.45, 0.7, 1]}
        colors={[theme.orb.indigo, theme.orb.violet, theme.orb.peach, theme.orb.cream]}
      />
    </Path>
  );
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
  const glow = useDerivedValue(() => blob(c, size * 0.3 * swell.value, 0.08, 0, t.value * 0.7));
  const core = useDerivedValue(() => blob(c, size * 0.1 * swell.value, 0.2, 3.1, t.value * 1.6));

  return (
    <Canvas style={{ width: size, height: size }} accessibilityLabel="Rugo">
      <Path path={glow}>
        <RadialGradient
          c={vec(c, c)}
          r={size * 0.4}
          positions={[0, 0.5, 1]}
          colors={['rgba(246,238,230,0.9)', 'rgba(143,128,238,0.55)', 'rgba(185,199,212,0)']}
        />
        <BlurMask blur={18} style="normal" />
      </Path>
      {Array.from({ length: RIBBONS }, (_, i) => (
        <Ribbon key={i} index={i} size={size} t={t} swell={swell} />
      ))}
      <Path path={core}>
        <RadialGradient c={vec(c, c)} r={size * 0.14} colors={['rgba(255,248,240,0.95)', 'rgba(242,165,122,0)']} />
        <BlurMask blur={6} style="normal" />
      </Path>
      <Group transform={[{ translateX: c - size * 0.1 }, { translateY: c - size * 0.13 }, { rotate: -0.5 }]}>
        <Oval x={-size * 0.08} y={-size * 0.05} width={size * 0.16} height={size * 0.1} color="rgba(255,255,255,0.35)">
          <BlurMask blur={10} style="normal" />
        </Oval>
      </Group>
    </Canvas>
  );
}
