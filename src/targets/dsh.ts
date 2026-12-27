/**
 * DeepSeek Harness (DSH) theme plugin generator.
 *
 * What it produces: three installable DSH plugin packages, one per Inkstone
 * light/dark pair. Each package carries a browser bundle whose plugin body
 * calls `ctx.theme.overrideTokens()` with the frozen DSH 0.3.0 token ladder, so
 * the DSH Web GUI — and Desktop, which renders through the same client tree —
 * paints Inkstone under DSH's own Appearance Light / Dark / System switch.
 *
 * Why a pair per package: DSH persists only the built-in `light | dark | system`
 * preference, so a third-party theme id is not selectable in the Appearance
 * row. Overriding the built-in palettes is the stable user path, and
 * `overrideTokens` requires a `{ light, dark }` value for every token — exactly
 * what a light/dark pair supplies.
 *
 * Maintenance: DSH is pre-stable. `src/targets/dsh-tokens.ts` freezes the
 * 0.3.0 ladder, `engines.dsh` caps the supported range, and the build fails
 * loudly when the mapping stops covering the frozen list. A DSH token change is
 * therefore one edit to that list plus this mapping, not a silent partial theme.
 */

/** Exact DSH range for the 0.3/0.4 theme API and the 0.4 regression checks. */
export const DSH_ENGINE_RANGE = '>=0.3.0-rc.1 <0.5.0-0';

import { alpha, contrast, darken, lighten, mix, toOklch } from '../color.ts';
import { flavorName, flavors } from '../palette/index.ts';
import type { Flavor } from '../palette/types.ts';
import { DSH_TOKENS } from './dsh-tokens.ts';
import type { DshToken } from './dsh-tokens.ts';
import { dshDisplayName, dshMenuPackageName, dshMenuRowId, dshPackageName, dshRowId, dshThemeId } from './naming.ts';
import type { GeneratedFile } from './types.ts';

/** One DSH package: a light flavour paired with a dark flavour. */
export interface DshPair {
  /** Package suffix: `ink` → `inkstone-dsh-ink`. */
  id: 'ink' | 'ink-dimmed' | 'sea';
  /** Flavour id for the light scheme. */
  light: string;
  /** Flavour id for the dark scheme. */
  dark: string;
}

/** The three shipped packages, in release order. */
export const DSH_PAIRS: readonly DshPair[] = [
  { id: 'ink', light: 'xuanzhi', dark: 'xuanmo' },
  { id: 'ink-dimmed', light: 'xuanzhi-dimmed', dark: 'xuanmo-dimmed' },
  { id: 'sea', light: 'qingci', dark: 'canghai' },
];

/** One token's value in each colour scheme. */
export type DshTokenModes = Record<DshToken, { light: string; dark: string }>;

/** Every non-static token; the static ladder is generated from ramps below. */
type StaticToken = Extract<DshToken, `--dsw-static-${string}`>;
type AliasToken = Exclude<DshToken, StaticToken>;

const STATIC_PREFIX = '--dsw-static-';

/** Official step names, in light-to-dark order, as a 0 (brightest) – 1 (darkest) position. */
const RAMP_POSITION: Record<string, number> = {
  '00': 0,
  '50': 0.02,
  '50p': 0.03,
  '55': 0.035,
  '60': 0.04,
  '75': 0.06,
  '90': 0.09,
  '100': 0.12,
  '150': 0.18,
  '200': 0.24,
  '250': 0.3,
  '300': 0.36,
  '310': 0.41,
  '400': 0.5,
  '450': 0.56,
  '500': 0.62,
  '550': 0.68,
  '600': 0.74,
  '700': 0.84,
  '750': 0.88,
  '800': 0.92,
  '850': 0.95,
  '875': 0.96,
  '900': 0.98,
  '950': 0.99,
  '1000': 1,
};

/** Longest prefix first: `neutral-bluish-*` must not match as `neutral`. */
const STATIC_FAMILIES = ['neutral-bluish', 'neutral', 'blue', 'deepseek', 'green', 'red', 'amber', 'violet'] as const;
const HUE_FAMILIES = ['blue', 'deepseek', 'green', 'red', 'amber', 'violet'] as const;

/**
 * Mix `color` into `base`; t=0 is all base, t=1 is all color. `mix` takes the
 * weight of its first argument, so the argument order is reversed here.
 */
function tint(base: string, color: string, t: number): string {
  return mix(color, base, t);
}

/** Pick the candidate with the highest contrast against `bg`. */
function pickOn(bg: string, candidates: string[]): string {
  return candidates.reduce((best, color) => (contrast(color, bg) > contrast(best, bg) ? color : best));
}

/** Hue distance in degrees, wrapping at 360. */
function hueDistance(a: number, b: number): number {
  const distance = Math.abs(a - b) % 360;
  return distance > 180 ? 360 - distance : distance;
}

/**
 * The palette's violet role behind DSH's "done" mark and violet ramps.
 *
 * Five flavours carry it in `syntax.type`. 玄墨 Dimmed moved types to 土黄 and
 * kept 萝兰紫 on decorators, so when the type colour is no longer near violet
 * the decorator takes over; that keeps "done" out of the warning amber.
 */
function violetColor(f: Flavor): string {
  return hueDistance(toOklch(f.syntax.type).h, 300) <= 45 ? f.syntax.type : f.syntax.decorator;
}

/** Position of a DSH step name; unknown names fail instead of guessing. */
function rampPosition(step: string): number {
  const position = RAMP_POSITION[step];
  if (position === undefined) throw new Error(`unknown DSH ramp step "${step}"`);
  return position;
}

/**
 * Shared neutral ramp of one flavour: position 0 is that flavour's brightest
 * surface, position 1 its darkest ink. Mixing the two ends (instead of always
 * going white → black) keeps the ramp tinted by the palette.
 *
 * Orientation is mode-independent on purpose: DSH's static ladder is one ramp
 * per scheme, and aliases in the dark scheme point at its bright half for text
 * and its dark half for surfaces (`--dsw-static-neutral-bluish-00` is the
 * tooltip label in both schemes). Inverting it for dark flavours would put dark
 * text on the dark tooltip.
 */
function neutralRamp(f: Flavor, position: number): string {
  return f.meta.appearance === 'dark'
    ? tint(f.text.primary, f.surface.sunken, position)
    : tint(f.surface.sunken, f.text.primary, position);
}

/** Cool variant of the neutral ramp: nudged toward the interaction blue. */
function bluishRamp(f: Flavor, position: number): string {
  return tint(neutralRamp(f, position), f.action, f.meta.appearance === 'dark' ? 0.03 : 0.04);
}

/**
 * Position on a saturated hue ramp. 500 (0.62) is the flavour's semantic
 * colour, brighter steps lift toward white, darker steps sink toward black.
 */
function hueRamp(color: string, position: number): string {
  return position <= 0.62
    ? lighten(color, ((0.62 - position) / 0.62) * 0.93)
    : darken(color, ((position - 0.62) / 0.38) * 0.8);
}

/** The 500 step of a semantic hue family. */
function hueBase(f: Flavor, family: string): string {
  switch (family) {
    case 'blue':
    case 'deepseek':
      return f.action;
    case 'green':
      return f.status.success;
    case 'red':
      return f.status.error;
    case 'amber':
      return f.status.warning;
    case 'violet':
      return violetColor(f);
    default:
      throw new Error(`unknown DSH static hue family "${family}"`);
  }
}

/** Generate the 77 `--dsw-static-*` values for one flavour. */
function staticTokens(f: Flavor): Record<StaticToken, string> {
  const values: Record<string, string> = {};
  const staticNames = DSH_TOKENS.filter((token): token is StaticToken => token.startsWith(STATIC_PREFIX));

  for (const token of staticNames) {
    const suffix = token.slice(STATIC_PREFIX.length);
    const family = STATIC_FAMILIES.find((candidate) => suffix.startsWith(`${candidate}-`));
    if (family === undefined) throw new Error(`unparsable DSH static token "${token}"`);
    const step = suffix.slice(family.length + 1);

    if (family === 'neutral' || family === 'neutral-bluish') {
      const ramp = family === 'neutral' ? neutralRamp : bluishRamp;
      values[token] = ramp(f, rampPosition(step));
      continue;
    }

    const base = hueBase(f, family);
    const transparent = /^(\d+[a-z]?)-a(\d+)$/.exec(step);
    if (transparent) {
      const [, baseStep, percent] = transparent;
      values[token] = alpha(hueRamp(base, rampPosition(baseStep!)), Number(percent) / 100);
      continue;
    }
    const deleteStep = /^(\d+)-delete$/.exec(step);
    if (deleteStep) {
      values[token] = darken(f.status.error, 0.3);
      continue;
    }
    values[token] = hueRamp(base, rampPosition(step));
  }

  return values as Record<StaticToken, string>;
}

/** All token values for one flavour. */
function tokenValues(f: Flavor): Record<DshToken, string> {
  const s = f.surface;
  const b = f.border;
  const t = f.text;
  const y = f.syntax;
  const st = f.status;
  const a = f.action;
  const dark = f.meta.appearance === 'dark';

  /** Same rule as `actionHover` in the palette: dark lifts, light sinks. */
  const hover = dark ? lighten(a, 0.12) : darken(a, 0.12);
  /** Tooltips are dark in both schemes; their label is the static bright end. */
  const tooltipBg = dark ? s.overlay : tint(t.primary, '#000000', 0.35);
  const menuSurface = `color-mix(in srgb, ${s.overlay} ${dark ? 45 : 58}%, transparent)`;
  const deepDiving = tint(a, t.primary, 0.35);
  /** DSH layers illustration shapes background → backing → surface → detail in both schemes. */
  const illustrationBacking = dark ? tint(s.alt, s.raised, 0.5) : b.normal;
  const violetStops = tint(a, violetColor(f), 0.55);
  const cyanStops = tint(a, y.string, 0.5);
  /** Hover cards sit on the tooltip surface, which is dark in both schemes. */
  const hovercardBg = tooltipBg;
  /** A card tile is a translucent wash lighter than the card it sits on. */
  const cardTile = dark ? alpha(t.primary, 0.06) : alpha(s.base, 0.55);
  /** macOS vibrancy sidebar: glass control fills, translucent in both schemes. */
  const glassFill = dark ? alpha(t.primary, 0.15) : alpha(s.base, 0.55);
  const glassHover = dark ? alpha(t.primary, 0.2) : alpha(s.base, 0.3);
  /** Toast actions are links on the toast surface: light flavours darken toward ink. */
  const toastAction = dark ? a : tint(a, t.primary, 0.3);

  const aliases: Record<AliasToken, string> = {
    // ---------------------------------------------------------------- surfaces
    '--dsw-alias-bg-base': s.base,
    '--dsw-alias-bg-document-preview': s.sunken,
    '--dsw-alias-bg-document-selection': alpha(a, 0.4),
    '--dsw-alias-bg-layer-1': s.alt,
    '--dsw-alias-bg-layer-2': s.raised,
    '--dsw-alias-bg-layer-3': s.overlay,
    '--dsw-alias-bg-mask-1': `rgba(0, 0, 0, ${dark ? 0.5 : 0.24})`,
    '--dsw-alias-bg-mask-2': `rgba(0, 0, 0, ${dark ? 0.2 : 0.12})`,
    '--dsw-alias-bg-mask-3': 'rgba(0, 0, 0, 0.48)',
    '--dsw-alias-bg-mask-drop': alpha(s.base, 0.7),
    '--dsw-alias-bg-mask-photo': 'rgba(0, 0, 0, 0.88)',
    '--dsw-alias-bg-module-platform': s.alt,
    '--dsw-alias-bg-multi-select': s.alt,
    '--dsw-alias-bg-overlay': s.overlay,
    /** Office preview paints its document on a stage that stays dark in both schemes. */
    '--dsw-alias-bg-presentation-stage': neutralRamp(f, 1),
    '--dsw-alias-bg-skeleton': alpha(t.primary, dark ? 0.09 : 0.05),
    '--dsw-alias-settings-card-fill': s.raised,
    '--dsw-alias-settings-card-stroke': b.strong,
    '--dsw-alias-card-fill': s.raised,
    '--dsw-alias-card-fill-hover': s.hover,
    '--dsw-alias-card-tile-fill': cardTile,

    // ----------------------------------------------------------------- borders
    '--dsw-alias-border-inverted': dark ? alpha(t.primary, 0.06) : 'transparent',
    '--dsw-alias-border-inverted2': dark ? alpha(t.primary, 0.08) : 'transparent',
    '--dsw-alias-border-l1': b.subtle,
    '--dsw-alias-border-l2': b.normal,
    '--dsw-alias-border-l2-darkmode-thin': b.normal,
    '--dsw-alias-border-l3': tint(b.normal, b.strong, 0.5),
    '--dsw-alias-border-l4': b.strong,
    '--dsw-alias-border-selected': tint(b.strong, a, 0.5),
    /** The Appearance row's selected swatch reuses the selected surface and ring treatments. */
    '--dsw-alias-appearance-selected-fill': s.active,
    '--dsw-alias-appearance-selected-border': tint(b.strong, a, 0.5),

    // ------------------------------------------------------------------ labels
    '--dsw-alias-label-caption': t.faint,
    '--dsw-alias-label-deep-diving': deepDiving,
    '--dsw-alias-label-deep-diving-shimmer': tint(a, t.primary, 0.7),
    '--dsw-alias-label-dimmed': t.faint,
    '--dsw-alias-label-document-preview': t.secondary,
    '--dsw-alias-label-primary': t.primary,
    '--dsw-alias-label-primary-bluish': t.primary,
    '--dsw-alias-label-primary-dimmed': tint(t.primary, s.base, 0.15),
    '--dsw-alias-label-primary-foreground': pickOn(a, [t.inverse, s.base]),
    '--dsw-alias-label-on-color': pickOn(a, [t.inverse, s.base]),
    '--dsw-alias-label-primary-inverted': t.inverse,
    '--dsw-alias-label-secondary': t.secondary,
    '--dsw-alias-label-shimmer': alpha(t.primary, dark ? 0.45 : 0.3),
    '--dsw-alias-label-tertiary': t.muted,
    '--dsw-alias-link': a,
    '--dsw-alias-menu-icon': t.secondary,

    // ------------------------------------------------------------ brand/buttons
    '--dsw-alias-brand-primary': a,
    '--dsw-alias-brand-primary-invert': t.inverse,
    '--dsw-alias-brand-primary-new-colorprimary-new-color': a,
    '--dsw-alias-brand-text': t.primary,
    '--dsw-alias-button-contrast-fill': t.primary,
    '--dsw-alias-button-elevated-fill': s.raised,
    '--dsw-alias-button-floating-fill': s.overlay,
    '--dsw-alias-button-floating-hover': tint(s.overlay, t.primary, 0.06),
    '--dsw-alias-button-ghost-active-border': b.strong,
    '--dsw-alias-button-ghost-active-fill': s.active,
    '--dsw-alias-button-ghost-active-hover': s.hover,
    '--dsw-alias-button-info-fill': a,
    '--dsw-alias-button-info-hover': hover,
    '--dsw-alias-button-primary-dimmed': tint(s.raised, a, 0.5),
    '--dsw-alias-button-primary-fill': a,
    '--dsw-alias-button-primary-hover': hover,
    '--dsw-alias-button-tool-bar-fill': alpha(s.overlay, 0.5),
    '--dsw-alias-button-tool-bar-fill-invisible': alpha(s.overlay, 0.36),
    '--dsw-alias-button-tool-bar-hover': alpha(s.overlay, 0.6),

    // ------------------------------------------------------ illustration/states
    '--dsw-alias-illustration-background': s.alt,
    '--dsw-alias-illustration-backing': illustrationBacking,
    '--dsw-alias-illustration-detail': b.strong,
    '--dsw-alias-illustration-inset': dark ? illustrationBacking : s.raised,
    '--dsw-alias-illustration-shadow': dark ? illustrationBacking : s.raised,
    '--dsw-alias-illustration-surface': s.raised,
    '--dsw-alias-chart-messages': a,
    '--dsw-alias-chart-system': bluishRamp(f, 0.5),
    '--dsw-alias-chart-tools': violetColor(f),
    '--dsw-alias-interactive-bg-active': s.active,
    '--dsw-alias-interactive-bg-hover': s.hover,
    '--dsw-alias-interactive-bg-hover-accent': alpha(a, 0.14),
    '--dsw-alias-interactive-bg-hover-danger': alpha(st.error, dark ? 0.15 : 0.08),
    '--dsw-alias-interactive-bg-hover-solid': s.hover,
    '--dsw-alias-state-business-primary': a,
    '--dsw-alias-state-business-tertiary': tint(s.base, a, 0.15),
    '--dsw-alias-state-done-primary': violetColor(f),
    '--dsw-alias-state-error-primary': st.error,
    '--dsw-alias-state-error-secondary': tint(s.base, st.error, 0.3),
    '--dsw-alias-state-idle-primary': b.strong,
    '--dsw-alias-state-success-primary': st.success,
    '--dsw-alias-state-success-secondary': tint(s.base, st.success, 0.3),
    '--dsw-alias-state-success-tertiary': tint(s.base, st.success, 0.15),
    '--dsw-alias-state-warn-label': tint(st.warning, t.primary, 0.35),
    '--dsw-alias-state-warn-primary': st.warning,
    '--dsw-alias-state-warn-secondary': tint(s.base, st.warning, 0.3),
    '--dsw-alias-state-warn-tertiary': tint(s.base, st.warning, 0.15),
    '--dsw-alias-switch-thumb': dark ? t.secondary : s.base,
    '--dsw-alias-turn-trigger-bg': s.sunken,
    '--dsw-alias-turn-trigger-bg-hover': s.hover,

    // -------------------------------------------------------------------- diff
    '--dsw-alias-code-diff-added': alpha(st.added, 0.12),
    '--dsw-alias-code-diff-deleted': alpha(st.deleted, 0.12),
    '--dsw-alias-file-diff-added-bg': tint(s.base, st.added, dark ? 0.18 : 0.1),
    '--dsw-alias-file-diff-added-gutter': tint(s.base, st.added, dark ? 0.12 : 0.06),
    '--dsw-alias-file-diff-added-marker': st.added,
    '--dsw-alias-file-diff-deleted-bg': tint(s.base, st.deleted, dark ? 0.18 : 0.1),
    '--dsw-alias-file-diff-deleted-gutter': tint(s.base, st.deleted, dark ? 0.12 : 0.06),
    '--dsw-alias-file-diff-deleted-marker': st.deleted,

    // -------------------------------------------------------- code and Markdown
    '--dsw-alias-markdown-citation': s.alt,
    '--dsw-alias-markdown-code-block': s.sunken,
    '--dsw-alias-markdown-code-block-banner': s.alt,
    '--dsw-alias-markdown-code-segment-selected': s.alt,
    '--dsw-alias-markdown-code-segment-unselected': tint(s.alt, s.base, 0.5),
    '--dsw-alias-markdown-inline-code': s.alt,
    '--dsw-alias-markdown-placeholder': s.alt,
    '--dsw-alias-markdown-tag': s.alt,
    '--dsw-alias-json-tree-hover': alpha(t.primary, dark ? 0.05 : 0.04),
    '--dsw-alias-json-tree-icon': t.muted,
    '--dsw-alias-json-tree-keyword': y.keyword,
    '--dsw-alias-json-tree-number': y.number,
    '--dsw-alias-json-tree-property': y.property,
    '--dsw-alias-json-tree-punctuation': y.punctuation,
    '--dsw-alias-json-tree-string': y.string,

    // --------------------------------------------------------------- overlays
    '--dsw-alias-menu-group-header-fill': `color-mix(in srgb, ${s.overlay} 94%, transparent)`,
    '--dsw-alias-hovercard-bg': hovercardBg,
    '--dsw-alias-hovercard-label-primary': bluishRamp(f, 0),
    '--dsw-alias-hovercard-label-secondary': bluishRamp(f, 0.3),
    '--dsw-alias-hovercard-label-tertiary': bluishRamp(f, 0.41),
    '--dsw-alias-hovercard-state-done': dark ? violetColor(f) : lighten(violetColor(f), 0.3),
    '--dsw-alias-hovercard-state-error': dark ? st.error : lighten(st.error, 0.3),
    '--dsw-alias-toast-action': toastAction,
    '--dsw-alias-toast-bg': s.overlay,
    '--dsw-alias-toast-label': t.primary,
    '--dsw-alias-tooltip-bg': tooltipBg,
    '--dsw-alias-tooltip-key-bg': tint(tooltipBg, '#ffffff', 0.18),
    '--dsw-alias-tooltip-label': bluishRamp(f, 0),
    '--dsw-alias-trajectory-accent': a,
    '--dsw-menu-surface-fill': menuSurface,

    // -------------------------------------------------------- sidebar/input/scroll
    '--dsw-alias-scrollbar-bg-l1': b.subtle,
    '--dsw-alias-scrollbar-bg-l2': b.normal,
    '--dsw-alias-scrollbar-hover-l1': b.normal,
    '--dsw-alias-scrollbar-hover-l2': b.strong,
    '--dsw-specific-bubble': s.raised,
    '--dsw-specific-bubble-highlight': tint(s.raised, a, 0.12),
    '--dsw-specific-file-upload-track': alpha(t.primary, dark ? 0.12 : 0.08),
    '--dsw-specific-guide-hero': s.alt,
    '--dsw-specific-input-major': s.input,
    '--dsw-specific-login-input': s.sunken,
    '--dsw-specific-menu': menuSurface,
    '--dsw-specific-selector': s.alt,
    '--dsw-specific-sidebar-fill': s.alt,
    /*
     * macOS defines the vibrancy sidebar tokens under `html[data-platform='darwin'] body`,
     * but the presenter writes every theme token as a body inline custom property, which
     * outranks that selector — so the overrides apply on darwin without platform branching
     * and are inert elsewhere.
     */
    '--dsw-specific-sidebar-glass-fill': glassFill,
    '--dsw-specific-sidebar-glass-hover': glassHover,
    '--dsw-specific-sidebar-glass-collapsed-fill': dark ? glassFill : 'transparent',
    '--dsw-specific-sidebar-glass-collapsed-hover': dark ? glassHover : s.hover,
    '--dsw-specific-sidebar-nav-item-active': s.active,
    '--dsw-specific-sidebar-nav-item-active-accent': tint(s.alt, a, 0.18),
    '--dsw-specific-sidebar-right-flash': a,
    '--dsw-specific-sidebar-tint': dark
      ? `color-mix(in srgb, ${s.alt} 50%, transparent)`
      : `color-mix(in srgb, ${tint(s.alt, a, 0.06)} 40%, transparent)`,
    '--dsw-specific-sidebar-wash-top': alpha(a, dark ? 0.08 : 0.1),
    '--dsw-specific-sidebar-wash-top-clear': alpha(a, 0),
    '--dsw-specific-sidebar-wash-bottom': alpha(violetColor(f), dark ? 0.07 : 0.09),
    '--dsw-specific-sidebar-wash-bottom-clear': alpha(violetColor(f), 0),
    '--dsw-specific-tip': s.alt,

    // ------------------------------------------------- onboarding / gradients
    '--dsw-alias-onboarding-accent': a,
    '--dsw-alias-onboarding-card-fill': `color-mix(in srgb, ${s.overlay} 80%, transparent)`,
    '--dsw-alias-onboarding-checkbox-border': b.normal,
    '--dsw-alias-onboarding-secondary-fill': s.raised,
    '--dsw-elevation-stroke-color': b.strong,
    '--dsw-gradient-onboarding-blue-stops':
      `${darken(a, 0.35)} 18.75%, ${a} 51.78%, ${lighten(a, 0.35)} 86.252%, ${darken(a, 0.35)}`,
    '--dsw-gradient-onboarding-cyan-stops':
      `${darken(cyanStops, 0.35)} 21.154%, ${cyanStops} 50.954%, ` +
      `${lighten(cyanStops, 0.4)} 85.326%, ${darken(cyanStops, 0.35)}`,
    '--dsw-gradient-onboarding-violet-stops':
      `${darken(a, 0.45)} 33.102%, ${violetStops} 50.954%, ` +
      `${lighten(violetStops, 0.35)} 85.326%, ${darken(a, 0.45)}`,
    '--dsw-linear-gradient-think': `linear-gradient(180deg, ${s.base} 20.19%, transparent 100%)`,
    '--dsw-linear-think-select': `linear-gradient(180deg, ${s.alt} 20.19%, transparent 100%)`,

    // ----------------------------------------------------------- shiki syntax
    '--shiki-background': s.sunken,
    '--shiki-foreground': t.primary,
    '--shiki-token-comment': y.comment,
    '--shiki-token-constant': y.constant,
    '--shiki-token-function': y.function,
    '--shiki-token-keyword': y.keyword,
    '--shiki-token-link': a,
    '--shiki-token-parameter': y.parameter,
    '--shiki-token-punctuation': y.punctuation,
    '--shiki-token-string': y.string,
    '--shiki-token-string-expression': y.string,
  };

  const values: Record<string, string> = { ...staticTokens(f), ...aliases };
  return assertComplete(values, `DSH ${f.meta.id}`);
}

/** Fail loudly when a mapping edit drops or invents a token. */
function assertComplete(values: Record<string, string>, label: string): Record<DshToken, string> {
  const known = new Set<string>(DSH_TOKENS);
  const missing = DSH_TOKENS.filter((token) => typeof values[token] !== 'string');
  const extra = Object.keys(values).filter((token) => !known.has(token));
  if (missing.length > 0) throw new Error(`${label}: missing DSH tokens: ${missing.join(', ')}`);
  if (extra.length > 0) throw new Error(`${label}: unknown DSH tokens: ${extra.join(', ')}`);
  return values as Record<DshToken, string>;
}

/** Look up a flavour by id; a rename fails the build instead of skipping a package. */
function findFlavor(id: string): Flavor {
  const flavor = flavors.find((item) => item.meta.id === id);
  if (!flavor) throw new Error(`DSH pair references unknown flavour "${id}"`);
  return flavor;
}

/** One directly selectable theme in the menu edition. */
export interface DshMenuFlavor {
  /** Palette flavour id. */
  id: string;
  /** Registered DSH theme id. */
  themeId: string;
  /** Chinese flavour name. */
  zh: string;
  /** English flavour name. */
  en: string;
  /** Colour scheme the registered theme declares. */
  appearance: 'light' | 'dark';
  /** Canvas colour, drawn as the menu swatch. */
  swatch: string;
}

/**
 * The flavours the menu package registers and lets the user switch, each
 * Dimmed variant directly after the flavour it dims.
 *
 * The pair editions stay Appearance-driven (one light/dark pair per package);
 * this edition opts into named themes plus its own row, the way Catppuccin
 * does, because DSH persists only the built-in light/dark/system preference.
 */
export const DSH_MENU_FLAVORS: readonly DshMenuFlavor[] = [
  'xuanzhi',
  'xuanzhi-dimmed',
  'xuanmo',
  'xuanmo-dimmed',
  'canghai',
  'qingci',
].map((id) => {
  const flavor = findFlavor(id);
  return {
    id,
    themeId: dshThemeId(id),
    // `flavorName` appends " Dimmed"; `meta.zh` alone would make the two
    // 宣纸 buttons indistinguishable.
    zh: flavorName(flavor, 'zh'),
    en: flavorName(flavor, 'en'),
    appearance: flavor.meta.appearance,
    swatch: flavor.surface.base,
  };
});

/** Resolve the flavour pair; throws when the palette renames or reorders it. */
export function resolvePair(pair: DshPair): { light: Flavor; dark: Flavor } {
  const light = findFlavor(pair.light);
  const dark = findFlavor(pair.dark);
  if (light.meta.appearance !== 'light') {
    throw new Error(`DSH pair ${pair.id}: light flavour "${pair.light}" is not a light flavour`);
  }
  if (dark.meta.appearance !== 'dark') {
    throw new Error(`DSH pair ${pair.id}: dark flavour "${pair.dark}" is not a dark flavour`);
  }
  if (light.meta.family !== dark.meta.family) {
    throw new Error(`DSH pair ${pair.id}: light and dark flavours come from different families`);
  }
  return { light, dark };
}

/** Build the complete token map for one package. */
export function buildDshTokens(pair: DshPair): DshTokenModes {
  const { light, dark } = resolvePair(pair);
  const lightTokens = tokenValues(light);
  const darkTokens = tokenValues(dark);
  const tokens = {} as DshTokenModes;
  for (const token of DSH_TOKENS) {
    tokens[token] = { light: lightTokens[token], dark: darkTokens[token] };
  }
  return tokens;
}

/** Build the single-mode token map a registered menu theme carries. */
export function buildFlavorTokens(flavorId: string): Record<DshToken, string> {
  return tokenValues(findFlavor(flavorId));
}

/** Generated package.json for one pair. */
function packageManifest(pair: DshPair, version: string): string {
  const { light, dark } = resolvePair(pair);
  const name = dshPackageName(pair.id);
  const description =
    `墨观 Inkstone for DeepSeek Harness — ${light.meta.zh} (light) + ${dark.meta.zh} (dark). ` +
    'A traditional Chinese colour theme that overrides the built-in DSH palette.';
  return `${JSON.stringify(
    {
      name,
      version,
      description,
      license: 'MIT',
      type: 'module',
      main: 'lib/index.js',
      exports: {
        '.': './lib/index.js',
        './client': './lib/client.js',
        './package.json': './package.json',
      },
      files: ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'],
      engines: { dsh: DSH_ENGINE_RANGE },
      dsh: {
        bundle: { patch: './cordis.patch.yml' },
        client: { platform: 'web', inject: ['@deepseek-ai/dsh-client-ui-theme'] },
      },
      repository: { type: 'git', url: 'git+https://github.com/Konata9/inkstone.git' },
      keywords: ['dsh', 'deepseek-harness', 'theme', 'inkstone'],
    },
    null,
    2,
  )}\n`;
}

/** Host face: the Loader imports a package's main module for every plugin row. */
function hostEntry(name: string): string {
  return `/**
 * Host face of ${name}.
 *
 * The browser bundle owns every visual decision; this entry exists because the
 * DSH Loader imports a package's main module for every plugin row.
 *
 * Generated by \`pnpm build\` — do not edit by hand.
 */
export function apply() {}
`;
}

/**
 * Menu-scoped hover layer.
 *
 * DSH's shared menu item hover reads `--dsw-alias-interactive-bg-hover`.
 * Inkstone maps that token to an opaque surface step, which is almost the same
 * colour as the translucent `--dsw-menu-surface-fill` menu background; on the
 * frosted menu the hover step is hard to see. Rebinding the token on the menu
 * material only gives menu rows a visible translucent overlay without touching
 * every other hover surface. The rule is gated so another plugin's theme keeps
 * its own menu hover.
 */
export function dshMenuHoverAttribute(packageName: string): string {
  return `data-inkstone-menu-hover-${packageName.replace(/[^a-z0-9-]/gi, '-')}`
}

function dshMenuHoverCss(attribute: string): string {
  // DSH 0.4 moved the menu backing to a translucent token. Restore Inkstone's
  // opaque menu color only while Inkstone owns the palette, so the existing
  // hover treatment stays legible and stock/foreign menus keep their material.
  return (
    `html[${attribute}] [data-menu-material]{` +
    '--dsw-alias-interactive-bg-hover:color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);' +
    '--dsw-menu-surface-fill:var(--dsw-specific-menu)' +
    '}'
  );
}

/** Browser face: register the token override layer with the DSH client runtime. */
function clientBundle(pair: DshPair, tokens: DshTokenModes): string {
  const { light, dark } = resolvePair(pair);
  const name = dshPackageName(pair.id);
  const display = dshDisplayName(light, dark);
  const tokenJson = JSON.stringify(tokens, null, 2).replace(/\n/g, '\n    ');
  const hoverAttribute = dshMenuHoverAttribute(name);
  const hoverCss = dshMenuHoverCss(hoverAttribute);
  return `/**
 * ${display} for DeepSeek Harness.
 * Generated by \`pnpm build\` — do not edit by hand.
 */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(name)},
  factory: () => {
    /** Every --dsw-* / --shiki-* colour token of DSH 0.3.0, per colour scheme. */
    const TOKENS = ${tokenJson}
    const inject = ['theme']
    const apply = (ctx) => {
      ctx.effect(() => {
        const style = document.createElement('style')
        style.textContent = ${JSON.stringify(hoverCss)}
        document.head.appendChild(style)
        document.documentElement.setAttribute(${JSON.stringify(hoverAttribute)}, '')
        return () => {
          style.remove()
          document.documentElement.removeAttribute(${JSON.stringify(hoverAttribute)})
        }
      }, ${JSON.stringify(`${name}: menu hover contrast`)})
      ctx.effect(
        () => ctx.theme.overrideTokens(${JSON.stringify(name)}, TOKENS),
        ${JSON.stringify(`${name}: token layer`)},
      )
    }
    return { apply, inject }
  },
})
`;
}

/** cordis.patch.yml: insert this package's plugin row into the profile. */
function bundlePatch(pair: DshPair): string {
  const suffix = pair.id;
  return `# Generated by \`pnpm build\` — do not edit by hand.
#
# DSH reads this patch as the profile's plugin layer: inserting the row is what
# activates the package after \`dsh plugin add\`.
- insert:
    - id: ${dshRowId(suffix)}
      name: ${dshPackageName(suffix)}
`;
}

/** Per-package README: pairing, install/remove, compatibility, exclusivity. */
function packageReadme(pair: DshPair, version: string): string {
  const { light, dark } = resolvePair(pair);
  const name = dshPackageName(pair.id);
  const display = dshDisplayName(light, dark);
  return `# ${display} for DeepSeek Harness

${light.meta.zh} (light) + ${dark.meta.zh} (dark) — an Inkstone theme plugin for
[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) ${version}.

Generated by \`pnpm build\` — do not edit by hand.

## Install

\`\`\`bash
dsh plugin --profile web add ${name}
\`\`\`

or install the release tarball / a local directory:

\`\`\`bash
dsh plugin --profile web add file:/absolute/path/to/${name}-${version}.tgz
dsh plugin --profile web add /absolute/path/to/dist/dsh/${name}
\`\`\`

Restart \`dsh web\` afterwards. The plugin declares
\`engines.dsh: "${DSH_ENGINE_RANGE}"\`; DSH refuses to install or activate it
outside that range.

## Use

Leave **Settings → General → Appearance** on Light / Dark / System: Light uses
${light.meta.zh}, Dark uses ${dark.meta.zh}, System follows the OS. The plugin
overrides the built-in palettes, so there is no extra theme picker.

**Install only one Inkstone DSH package.** The three variants each stack their
own token layer, and a second one replaces the first; it is also exclusivity
with any other DSH theme plugin (e.g. Catppuccin).

The sidebar terminal's 16 ANSI colours come from the terminal itself, not this
theme.

## Remove

\`\`\`bash
dsh plugin --profile web remove ${name}
\`\`\`
`;
}

/** Render every file of one installable package. */
export function renderDshPackage(pair: DshPair, version: string, license: string): GeneratedFile[] {
  const name = dshPackageName(pair.id);
  const dir = `dist/dsh/${name}`;
  const tokens = buildDshTokens(pair);
  return [
    { path: `${dir}/package.json`, content: packageManifest(pair, version) },
    { path: `${dir}/cordis.patch.yml`, content: bundlePatch(pair) },
    { path: `${dir}/lib/index.js`, content: hostEntry(name) },
    { path: `${dir}/lib/client.js`, content: clientBundle(pair, tokens) },
    { path: `${dir}/README.md`, content: packageReadme(pair, version) },
    { path: `${dir}/LICENSE`, content: license },
  ];
}

/** Build all three pair packages plus the menu edition under `dist/dsh/`. */
export function generateDsh(version: string, license: string): GeneratedFile[] {
  return [
    ...DSH_PAIRS.flatMap((pair) => renderDshPackage(pair, version, license)),
    ...renderDshMenuPackage(version, license),
  ];
}

/** Menu-edition package.json: one package that registers every menu flavour. */
function menuPackageManifest(version: string): string {
  const name = dshMenuPackageName();
  return `${JSON.stringify(
    {
      name,
      version,
      description:
        '墨观 Inkstone for DeepSeek Harness — 宣纸 / 宣纸 Dimmed / 玄墨 / 玄墨 Dimmed / 沧海 / 青瓷, ' +
        'switchable from Settings → General with four registered themes.',
      license: 'MIT',
      type: 'module',
      main: 'lib/index.js',
      exports: {
        '.': './lib/index.js',
        './client': './lib/client.js',
        './package.json': './package.json',
      },
      files: ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'],
      engines: { dsh: DSH_ENGINE_RANGE },
      dsh: {
        bundle: { patch: './cordis.patch.yml' },
        client: {
          platform: 'web',
          inject: [
            '@deepseek-ai/dsh-client-ui-theme',
            '@deepseek-ai/dsh-client-ui-renderer',
            '@deepseek-ai/dsh-client-ui-settings',
          ],
        },
      },
      repository: { type: 'git', url: 'git+https://github.com/Konata9/inkstone.git' },
      keywords: ['dsh', 'deepseek-harness', 'theme', 'inkstone'],
    },
    null,
    2,
  )}\n`;
}

/** Menu-edition patch: the Loader row that activates the package. */
function menuBundlePatch(): string {
  return `# Generated by \`pnpm build\` — do not edit by hand.
#
# DSH reads this patch as the profile's plugin layer: inserting the row is what
# activates the package after \`dsh plugin add\`.
- insert:
    - id: ${dshMenuRowId()}
      name: ${dshMenuPackageName()}
`;
}

/**
 * Menu browser bundle.
 *
 * Four real DSH themes (one per flavour) plus a Settings → General row. The row
 * is the analogue of Catppuccin's flavour picker: the official Appearance row
 * persists only light/dark/system, so the plugin keeps its own choice in
 * localStorage and re-applies it whenever the host re-adopts its built-in
 * preference (boot, settings reload, reconnect). "跟随 DSH" applies the pair
 * override layer (light → 宣纸, dark → 玄墨); "原生 DSH" clears the layer and
 * leaves the host's built-in palette untouched.
 */
function menuClientBundle(): string {
  const name = dshMenuPackageName();
  const themes = DSH_MENU_FLAVORS.map((flavor) => ({
    id: flavor.themeId,
    scheme: flavor.appearance,
    zh: flavor.zh,
    en: flavor.en,
    swatch: flavor.swatch,
    tokens: buildFlavorTokens(flavor.id),
  }));
  const auto = buildDshTokens(DSH_PAIRS[0]!);
  const hoverAttribute = dshMenuHoverAttribute(name);
  const hoverCss = dshMenuHoverCss(hoverAttribute);
  const themeJson = JSON.stringify(themes, null, 2).replace(/\n/g, '\n    ');
  const autoJson = JSON.stringify(auto, null, 2).replace(/\n/g, '\n    ');
  return `/**
 * 墨观 Inkstone for DeepSeek Harness — 宣纸 / 宣纸 Dimmed / 玄墨 / 玄墨 Dimmed / 沧海 / 青瓷.
 * Generated by \`pnpm build\` — do not edit by hand.
 *
 * Registers one DSH theme per flavour and contributes a Settings → General row
 * to switch them. The choice lives in localStorage and is re-applied after the
 * host adopts its own built-in preference; "跟随 DSH" restores that built-in
 * preference and applies the 宣纸/玄墨 pair layer. "原生 DSH" restores it
 * without any Inkstone layer.
 */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(name)},
  factory: (require) => {
    const React = require('react')
    const AUTO = 'auto'
    const NATIVE = 'native'
    const PACKAGE = ${JSON.stringify(name)}
    const STORAGE_KEY = 'dsh.inkstone.choice'

    /** One registered theme per flavour. */
    const THEMES = ${themeJson}

    /** Pair layer for "跟随 DSH": 宣纸 in light, 玄墨 in dark. */
    const AUTO_TOKENS = ${autoJson}

    const byId = new Map(THEMES.map((theme) => [theme.id, theme]))
    const isBuiltin = (id) => id === 'light' || id === 'dark' || id === 'system'

    function readChoice() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        return raw === AUTO || raw === NATIVE || byId.has(raw) ? raw : AUTO
      } catch {
        return AUTO
      }
    }

    function writeChoice(choice) {
      try {
        window.localStorage.setItem(STORAGE_KEY, choice)
      } catch {
        /* the in-memory switch still applies for this tab */
      }
    }

    function InkstoneRow(props) {
      const [choice, setChoice] = React.useState(props.current())
      React.useEffect(() => props.subscribe(() => setChoice(props.current())), [])
      const options = [
        { id: AUTO, label: '跟随 DSH', hint: 'Appearance · 宣纸 / 玄墨' },
        { id: NATIVE, label: '原生 DSH', hint: 'DSH 原生主题' },
      ].concat(
        THEMES.map((theme) => ({ id: theme.id, label: theme.zh + ' ' + theme.en, swatch: theme.swatch })),
      )
      return React.createElement(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px 0', borderTop: '0.5px solid var(--dsw-alias-border-l2)' } },
        React.createElement(
          'div',
          { style: { color: 'var(--dsw-alias-label-primary)', fontSize: '14px', fontWeight: 500, lineHeight: '20px' } },
          '墨观 Inkstone',
        ),
        React.createElement(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } },
          options.map((option) => {
            const selected = choice === option.id
            return React.createElement(
              'button',
              {
                key: option.id,
                type: 'button',
                'aria-pressed': selected,
                onClick: () => { props.select(option.id) },
                style: {
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: '13px',
                  lineHeight: '18px',
                  color: selected ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
                  background: selected ? 'var(--dsw-alias-interactive-bg-hover-accent)' : 'var(--dsw-alias-button-elevated-fill)',
                  border: selected ? '0.5px solid var(--dsw-alias-brand-primary)' : '0.5px solid var(--dsw-alias-border-l2)',
                },
              },
              option.swatch
                ? React.createElement('span', {
                    key: 'swatch',
                    style: {
                      width: '12px',
                      height: '12px',
                      borderRadius: '999px',
                      background: option.swatch,
                      border: '0.5px solid var(--dsw-alias-border-l3)',
                      display: 'inline-block',
                    },
                  })
                : null,
              option.label,
            )
          }),
        ),
        React.createElement(
          'div',
          { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '12px', lineHeight: '18px' } },
          '选择后立即生效并记住；「跟随 DSH」沿用 Appearance 的 Light / Dark / System（宣纸 / 玄墨）；「原生 DSH」不叠加 Inkstone，便于对比。',
        ),
      )
    }

    function apply(ctx) {
      const menuStyle = document.createElement('style')
      menuStyle.textContent = ${JSON.stringify(hoverCss)}
      document.head.appendChild(menuStyle)

      const themeDisposers = THEMES.map((theme) => ctx.theme.register({
        id: theme.id,
        colorScheme: theme.scheme,
        tokens: theme.tokens,
      }))

      let layer
      let layerPending = false
      let lastBuiltin = 'system'
      let restoreTimer
      let restoring = false
      let disposed = false
      const menuHoverAttribute = ${JSON.stringify(hoverAttribute)}
      const listeners = new Set()

      // The hover rule is injected once but only matches while an Inkstone
      // flavour or the AUTO pair layer owns the palette. A foreign third-party
      // theme must keep its own menu hover, so the attribute is removed then.
      const setMenuHoverActive = (active) => {
        const root = document.documentElement
        if (active) root.setAttribute(menuHoverAttribute, '')
        else root.removeAttribute(menuHoverAttribute)
      }
      const syncMenuHover = () => {
        const preference = ctx.theme.getTheme().preference
        setMenuHoverActive(byId.has(preference) || (isBuiltin(preference) && layer !== undefined))
      }
      const notify = () => {
        syncMenuHover()
        for (const listener of listeners) listener()
      }
      const dropLayer = () => {
        if (layer === undefined) return
        const dispose = layer
        layer = undefined
        dispose()
      }
      const ensureLayer = () => {
        if (layer !== undefined || layerPending) return
        layerPending = true
        try {
          layer = ctx.theme.overrideTokens(PACKAGE, AUTO_TOKENS)
        } finally {
          layerPending = false
        }
      }

      const current = () => {
        const preference = ctx.theme.getTheme().preference
        if (byId.has(preference)) return preference
        return readChoice() === NATIVE ? NATIVE : AUTO
      }
      const subscribe = (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }

      // ThemeRuntime.adopt() copies the durable light/dark/system value
      // straight into the runtime, while every explicit pick calls setTheme.
      // Wrapping that one entry (and restoring it on teardown) is what
      // distinguishes an Appearance click from the host re-asserting its
      // built-in preference after boot or a settings reload.
      const setThemeRaw = ctx.theme.setTheme
      const setThemeInternal = (id) => { setThemeRaw.call(ctx.theme, id) }
      const setThemeExternal = (id) => {
        if (!disposed) {
          const previous = ctx.theme.getTheme().preference
          if (restoreTimer !== undefined) {
            clearTimeout(restoreTimer)
            restoreTimer = undefined
          }
          const saved = readChoice()
          if (isBuiltin(id)) {
            const native = saved === NATIVE
            writeChoice(native ? NATIVE : AUTO)
            if (native) { if (layer !== undefined) dropLayer() }
            else if (layer === undefined) ensureLayer()
          } else if (byId.has(id)) {
            writeChoice(id)
            if (previous === id) { dropLayer(); ensureLayer() }
            else if (layer !== undefined) dropLayer()
          } else {
            writeChoice(AUTO)
            if (layer !== undefined) dropLayer()
          }
        }
        setThemeRaw.call(ctx.theme, id)
      }
      ctx.theme.setTheme = setThemeExternal

      // DSH may commit its saved built-in setting after our first paint. Keep
      // only a requested Inkstone palette when a host update arrives; never
      // re-wrap an external plugin's active theme just to interpret its name.
      const restore = () => {
        if (disposed) return
        const preference = ctx.theme.getTheme().preference
        const saved = readChoice()
        if (!isBuiltin(preference) && !byId.has(preference)) {
          if (saved !== AUTO || layer !== undefined) {
            writeChoice(AUTO)
            dropLayer()
          }
          return
        }
        if (saved === NATIVE) {
          if (byId.has(preference)) {
            if (layer !== undefined) dropLayer()
            setThemeInternal(lastBuiltin)
          } else if (isBuiltin(preference) && layer !== undefined) dropLayer()
          return
        }
        if (saved !== AUTO && byId.has(saved)) {
          if (preference === saved) {
            // The saved pick was already rendered. If a host theme event still
            // carries it, a re-entry must not reset and rebuild the same palette.
            if (layer !== undefined) {
              layerPending = true
              try {
                layer = ctx.theme.overrideTokens(PACKAGE, saved === PACKAGE ? {} : AUTO_TOKENS)
              } finally {
                layerPending = false
              }
            }
            return
          }
          setThemeInternal(saved)
          return
        }
        if (isBuiltin(preference)) ensureLayer()
      }
      const scheduleRestore = () => {
        if (restoreTimer !== undefined) clearTimeout(restoreTimer)
        restoreTimer = setTimeout(() => {
          restoreTimer = undefined
          restoring = true
          try {
            restore()
          } finally {
            restoring = false
          }
        }, 0)
      }

      const select = (choice) => {
        if (restoreTimer !== undefined) {
          clearTimeout(restoreTimer)
          restoreTimer = undefined
        }
        const preference = ctx.theme.getTheme().preference
        if (choice === AUTO) {
          writeChoice(AUTO)
          if (layer !== undefined) { dropLayer(); ensureLayer() }
          if (byId.has(preference)) setThemeInternal(lastBuiltin)
        } else if (choice === NATIVE) {
          writeChoice(NATIVE)
          if (layer !== undefined) dropLayer()
          if (!isBuiltin(preference)) setThemeInternal(lastBuiltin)
        } else if (byId.has(choice)) {
          writeChoice(choice)
          dropLayer()
          if (preference === choice) setThemeInternal(lastBuiltin)
          setThemeInternal(choice)
        } else {
          writeChoice(AUTO)
        }
        notify()
      }
      if (readChoice() === AUTO && !byId.has(ctx.theme.getTheme().preference)) ensureLayer()
      syncMenuHover()

      const onThemeChange = () => {
        const preference = ctx.theme.getTheme().preference
        if (byId.has(preference)) {
          if (restoreTimer !== undefined) {
            clearTimeout(restoreTimer)
            restoreTimer = undefined
          }
        } else if (isBuiltin(preference)) {
          lastBuiltin = preference
          if (restoreTimer !== undefined) {
            clearTimeout(restoreTimer)
            restoreTimer = undefined
          }
          // A host update can arrive while a forced restore or a caller's
          // dispatch is still on the stack. Coalesce via one fresh task so
          // nested theme/change notifications cannot recurse indefinitely.
          if (!restoring) scheduleRestore()
        }
        notify()
      }

      const initialPreference = ctx.theme.getTheme().preference
      if (isBuiltin(initialPreference)) lastBuiltin = initialPreference
      const offThemeChange = ctx.on('theme/change', onThemeChange)
      // Restore on a fresh task: the host adopts its durable built-in
      // preference asynchronously after boot, and a setTheme issued inside
      // that dispatch would otherwise be missed by the layout presenter.
      scheduleRestore()


      const offRow = ctx.slots.inject('settings.general.item', () => ctx.slots.register({
        name: 'settings.general.item',
        id: 'inkstone',
        order: 12,
        inject: () => ({ current, subscribe, select }),
      }, InkstoneRow))

      ctx.effect(() => () => {
        disposed = true
        if (restoreTimer !== undefined) clearTimeout(restoreTimer)
        menuStyle.remove()
        document.documentElement.removeAttribute(menuHoverAttribute)
        offThemeChange()
        offRow()
        dropLayer()
        if (ctx.theme.setTheme === setThemeExternal) ctx.theme.setTheme = setThemeRaw
        for (const dispose of themeDisposers) dispose()
      }, 'inkstone: themes and settings row')
    }

    const inject = ['theme', 'slots']
    return { apply, inject }
  },
})
`;
}

/** Menu-edition README: install, where the picker lives, exclusivity. */
function menuReadme(version: string): string {
  const name = dshMenuPackageName();
  const rows = DSH_MENU_FLAVORS.map((flavor) => `| \`${flavor.themeId}\` | ${flavor.zh} ${flavor.en} | ${flavor.appearance} |`).join('\n');
  return `# 墨观 Inkstone for DeepSeek Harness

宣纸 / 宣纸 Dimmed / 玄墨 / 玄墨 Dimmed / 沧海 / 青瓷, switchable from one menu — an Inkstone theme plugin
for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) ${version}.

Generated by \`pnpm build\` — do not edit by hand.

## Install

\`\`\`bash
dsh plugin --profile web add ${name}
\`\`\`

or install the release tarball / a local directory:

\`\`\`bash
dsh plugin --profile web add file:/absolute/path/to/${name}-${version}.tgz
dsh plugin --profile web add /absolute/path/to/dist/dsh/${name}
\`\`\`

Restart \`dsh web\` afterwards. The plugin declares
\`engines.dsh: "${DSH_ENGINE_RANGE}"\`; DSH refuses to install or activate it
outside that range.

## Use

Open **Settings → General** and pick one of the Inkstone buttons:

| Theme id | Flavour | Scheme |
| --- | --- | --- |
${rows}
| — | 跟随 DSH（宣纸 / 玄墨） | follows Appearance |
| — | 原生 DSH | DSH native palette, no Inkstone layer |

The choice applies immediately and survives a reload. "跟随 DSH" hands control
back to the official **Appearance** Light / Dark / System switch: Light uses
宣纸, Dark uses 玄墨. "原生 DSH" removes the Inkstone layer entirely, for an
A/B comparison with the stock palette.

**Install only one Inkstone DSH package.** The menu edition registers named
themes; the pair editions stack token layers. Mixing them (or installing another
theme plugin such as Catppuccin) makes one override the other.

The sidebar terminal's 16 ANSI colours come from the terminal itself, not this
theme.

## Remove

\`\`\`bash
dsh plugin --profile web remove ${name}
\`\`\`
`;
}

/** Render the menu-edition package under `dist/dsh/inkstone-dsh/`. */
export function renderDshMenuPackage(version: string, license: string): GeneratedFile[] {
  const name = dshMenuPackageName();
  const dir = `dist/dsh/${name}`;
  return [
    { path: `${dir}/package.json`, content: menuPackageManifest(version) },
    { path: `${dir}/cordis.patch.yml`, content: menuBundlePatch() },
    { path: `${dir}/lib/index.js`, content: hostEntry(name) },
    { path: `${dir}/lib/client.js`, content: menuClientBundle() },
    { path: `${dir}/README.md`, content: menuReadme(version) },
    { path: `${dir}/LICENSE`, content: license },
  ];
}
