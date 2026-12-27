/**
 * Post-build checks for every generated target.
 *
 * Catches the failure modes that are easy to miss in a generator: malformed
 * color values, missing workbench keys (VS Code silently ignores those), broken
 * OpenCode token references, and Lua themes that do not parse.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

import { parse as parseLua } from 'luaparse';
import { parse as parseToml } from 'smol-toml';

import { contrast, isValidHex } from './color.ts';
import { flavors } from './palette/index.ts';
import { buildDshTokens, buildFlavorTokens, dshMenuHoverAttribute, DSH_ENGINE_RANGE, DSH_MENU_FLAVORS, DSH_PAIRS, renderDshMenuPackage, renderDshPackage } from './targets/dsh.ts';
import { DSH_TOKENS } from './targets/dsh-tokens.ts';
import { vscodeAnsiKey, zedAnsiKey } from './targets/ansi.ts';
import { generateGhostty } from './targets/ghostty.ts';
import { generateKaku, generateKakuToml } from './targets/kaku.ts';
import { dshMenuPackageName, dshMenuRowId, dshPackageName, dshRowId, kakuTomlFileName } from './targets/naming.ts';
import {
  generateOpencode,
  OPENCODE_HUES,
  OPENCODE_MARKDOWN_KEYS,
  OPENCODE_STEPS,
  OPENCODE_SYNTAX_KEYS,
} from './targets/opencode.ts';
import { buildTheme, vscodeThemeContribution } from './targets/vscode.ts';
import { generateZed } from './targets/zed.ts';
import { ZED_FAMILY_NAME } from './targets/naming.ts';
import { readRootVersion } from './version.ts';

const requiredColors = [
  'editor.background',
  'editor.foreground',
  'editor.lineHighlightBackground',
  'editor.selectionBackground',
  'editorCursor.foreground',
  'sideBar.background',
  'sideBar.foreground',
  'activityBar.background',
  'activityBar.foreground',
  'statusBar.background',
  'statusBar.foreground',
  'titleBar.activeBackground',
  'tab.activeBackground',
  'tab.inactiveBackground',
  'panel.background',
  'input.background',
  'input.foreground',
  'button.background',
  'button.foreground',
  'list.activeSelectionBackground',
  'list.hoverBackground',
  'menu.background',
  'menu.foreground',
  'dropdown.background',
  'terminal.background',
  'terminal.foreground',
  'terminal.ansiRed',
  'terminal.ansiBlue',
  'terminal.ansiBrightWhite',
  'gitDecoration.addedResourceForeground',
  'editorError.foreground',
  'editorWarning.foreground',
  'editorInfo.foreground',
  'diffEditor.insertedTextBackground',
  'diffEditor.removedTextBackground',
];

const requiredScopes = [
  'comment',
  'keyword',
  'string',
  'constant.numeric',
  'entity.name.function',
  'entity.name.type',
  'variable',
  'meta.decorator',
  'entity.name.tag',
  'entity.other.attribute-name',
  'invalid',
  'markup.heading',
];

interface VscodeManifest {
  contributes?: {
    themes?: Array<{
      label?: string;
      uiTheme?: string;
      path?: string;
    }>;
  };
}

/**
 * The extension manifest lists its themes by hand. Compare it with the
 * generator so a new flavor cannot ship with a missing picker entry.
 *
 * This checks the manifest only; theme-file existence is covered by the
 * release drift check, which runs after `pnpm build`.
 */
function checkVscodeManifest(issues: string[]): void {
  const manifestPath = fileURLToPath(new URL('../packages/vscode/package.json', import.meta.url));
  let manifest: VscodeManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as VscodeManifest;
  } catch (error) {
    issues.push(
      `packages/vscode/package.json: cannot read manifest — ${(error as Error).message}`,
    );
    return;
  }

  const contributed = manifest.contributes?.themes;
  if (!Array.isArray(contributed)) {
    issues.push('packages/vscode/package.json: contributes.themes is missing');
    return;
  }

  const expected = flavors.map(vscodeThemeContribution);
  if (contributed.length !== expected.length) {
    issues.push(
      `packages/vscode/package.json: contributes.themes has ${contributed.length} entries, ` +
        `expected ${expected.length}`,
    );
  }

  const total = Math.max(contributed.length, expected.length);
  for (let index = 0; index < total; index += 1) {
    const actual = contributed[index];
    const want = expected[index];
    if (!actual) {
      issues.push(
        `packages/vscode/package.json: missing theme entry "${want?.label}" -> ${want?.path}`,
      );
      continue;
    }
    if (!want) {
      issues.push(`packages/vscode/package.json: unexpected theme entry "${actual.label}"`);
      continue;
    }
    for (const field of ['label', 'uiTheme', 'path'] as const) {
      if (actual[field] !== want[field]) {
        issues.push(
          `packages/vscode/package.json: contributes.themes[${index}].${field} is ` +
            `${JSON.stringify(actual[field])}, expected ${JSON.stringify(want[field])} for ${want.label}`,
        );
      }
    }
  }
}

export function checkThemes(): string[] {
  const issues: string[] = [];

  checkVscodeManifest(issues);

  for (const flavor of flavors) {
    const theme = buildTheme(flavor);
    const label = flavor.meta.id;

    if (theme.type !== flavor.meta.appearance) issues.push(`${label}: wrong theme type`);
    if (!theme.name.includes(flavor.meta.zh)) issues.push(`${label}: name is missing the Chinese flavor name`);

    for (const [key, value] of Object.entries(theme.colors)) {
      if (!isValidHex(value)) issues.push(`${label}: ${key} has invalid color ${value}`);
      if (!/^[a-z][a-zA-Z0-9.]*$/i.test(key)) issues.push(`${label}: suspicious workbench key "${key}"`);
    }

    for (const key of requiredColors) {
      if (!(key in theme.colors)) issues.push(`${label}: missing required color ${key}`);
    }

    const scopeSet = new Set(theme.tokenColors.flatMap((rule) => rule.scope));
    for (const scope of requiredScopes) {
      if (!scopeSet.has(scope)) issues.push(`${label}: missing token scope ${scope}`);
    }

    for (const rule of theme.tokenColors) {
      if (rule.scope.length === 0) issues.push(`${label}: token rule "${rule.name}" has no scopes`);
      const foreground = rule.settings.foreground;
      if (foreground && !isValidHex(foreground)) {
        issues.push(`${label}: token rule "${rule.name}" has invalid color ${foreground}`);
      }
    }

    const semantic = Object.keys(theme.semanticTokenColors);
    if (semantic.length < 20) issues.push(`${label}: semanticTokenColors looks too small (${semantic.length})`);

    for (const [slot, hex] of flavor.ansi.entries()) {
      const key = vscodeAnsiKey(slot);
      if (theme.colors[key] !== hex) issues.push(`${label}: ${key} drifted from the ANSI palette`);
    }
  }

  // --- Ghostty ---------------------------------------------------------
  for (const file of generateGhostty()) {
    const lines = file.content.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'));
    const entries = new Map<string, string>();
    for (const line of lines) {
      const match = /^([a-z-]+)\s*=\s*(.+)$/.exec(line.trim());
      if (!match) {
        issues.push(`ghostty ${file.path}: unparseable line "${line}"`);
        continue;
      }
      entries.set(match[1]!, match[2]!);
    }
    for (const required of ['background', 'foreground', 'cursor-color', 'cursor-text', 'selection-background']) {
      if (!entries.has(required)) issues.push(`ghostty ${file.path}: missing ${required}`);
    }
    for (const [key, value] of entries) {
      if (key === 'palette') continue;
      if (!isValidHex(value)) issues.push(`ghostty ${file.path}: invalid color for ${key}: ${value}`);
    }
    const palette = file.content
      .split('\n')
      .map((line) => /^palette\s*=\s*(\d+)=(.+)$/.exec(line.trim()))
      .filter((match): match is RegExpExecArray => Boolean(match));
    if (palette.length !== 16) issues.push(`ghostty ${file.path}: expected 16 palette slots, found ${palette.length}`);
    const indices = new Set(palette.map((match) => match[1]));
    if (indices.size !== 16) issues.push(`ghostty ${file.path}: duplicate palette indices`);
  }

  // --- Kaku / WezTerm --------------------------------------------------
  for (const file of generateKaku()) {
    try {
      parseLua(file.content);
    } catch (error) {
      issues.push(`kaku ${file.path}: Lua syntax error — ${(error as Error).message}`);
    }
    for (const required of ['ansi = {', 'brights = {', 'tab_bar = {', 'selection_bg', 'cursor_bg']) {
      if (!file.content.includes(required)) issues.push(`kaku ${file.path}: missing ${required}`);
    }
    if (/#[0-9a-f]{8}\b/i.test(file.content)) {
      issues.push(`kaku ${file.path}: 8-digit hex colors are not supported by WezTerm/Kaku`);
    }
    const ansiCount = (file.content.match(/^    '#[0-9a-f]{6}',$/gm) ?? []).length;
    if (ansiCount !== 16) issues.push(`kaku ${file.path}: expected 16 ANSI colors, found ${ansiCount}`);
  }

  // --- Kaku / WezTerm TOML ---------------------------------------------
  const kakuTomlFiles = generateKakuToml();
  for (const file of kakuTomlFiles) {
    let document: Record<string, unknown>;
    try {
      document = parseToml(file.content) as unknown as Record<string, unknown>;
    } catch (error) {
      issues.push(`kaku toml ${file.path}: TOML syntax error — ${(error as Error).message}`);
      continue;
    }

    const colors = document.colors as Record<string, unknown> | undefined;
    if (!colors) {
      issues.push(`kaku toml ${file.path}: missing [colors]`);
      continue;
    }

    for (const required of [
      'foreground',
      'background',
      'cursor_bg',
      'cursor_fg',
      'selection_bg',
      'ansi',
      'brights',
      'tab_bar',
    ]) {
      if (colors[required] === undefined) {
        issues.push(`kaku toml ${file.path}: missing colors.${required}`);
      }
    }

    for (const key of ['background', 'foreground', 'cursor_bg', 'cursor_fg', 'selection_bg']) {
      const value = colors[key];
      if (typeof value !== 'string' || !isValidHex(value)) {
        issues.push(`kaku toml ${file.path}: invalid colors.${key}`);
      }
    }

    const metadata = document.metadata as Record<string, unknown> | undefined;
    if (typeof metadata?.name !== 'string' || metadata.name === '') {
      issues.push(`kaku toml ${file.path}: missing [metadata].name`);
    }

    const ansi = Array.isArray(colors.ansi) ? colors.ansi : [];
    const brights = Array.isArray(colors.brights) ? colors.brights : [];
    if (ansi.length !== 8 || brights.length !== 8) {
      issues.push(`kaku toml ${file.path}: expected 8 ansi and 8 bright colors`);
    } else {
      // Both formats come from one palette, so a drift here means one of the
      // two generators lost a slot.
      const flavor = flavors.find((candidate) => file.path.endsWith(kakuTomlFileName(candidate)));
      const slots = [...ansi, ...brights];
      if (flavor && slots.some((value, index) => value !== flavor.ansi[index])) {
        issues.push(`kaku toml ${file.path}: ANSI palette drifted from the flavor`);
      }
    }

    if (/#[0-9a-f]{8}\b/i.test(file.content)) {
      issues.push(`kaku toml ${file.path}: 8-digit hex colors are not supported by WezTerm/Kaku`);
    }
  }

  // --- OpenCode --------------------------------------------------------
  const opencodeAliases = ['accent', 'interactive', 'neutral'];

  function readReference(root: Record<string, unknown>, reference: string): unknown {
    return reference
      .slice(1)
      .split('.')
      .reduce<unknown>((value, key) => (value && typeof value === 'object'
        ? (value as Record<string, unknown>)[key]
        : undefined), root);
  }

  /** Resolve a `$token` / `$hue.name.step` chain to a concrete value, if it is valid. */
  function resolvedColor(root: Record<string, unknown>, value: unknown, depth = 0): string | undefined {
    if (typeof value !== 'string') return undefined;
    if (value === 'transparent' || isValidHex(value)) return value;
    if (depth > 20 || !value.startsWith('$')) return undefined;
    return resolvedColor(root, readReference(root, value), depth + 1);
  }

  for (const file of generateOpencode()) {
    let document: Record<string, unknown>;
    try {
      document = JSON.parse(file.content) as Record<string, unknown>;
    } catch (error) {
      issues.push(`opencode ${file.path}: invalid JSON — ${(error as Error).message}`);
      continue;
    }

    const flavor = flavors.find((entry) => file.path.endsWith(`${entry.meta.id}.json`));
    if (!flavor) {
      issues.push(`opencode ${file.path}: does not match a palette flavor`);
      continue;
    }

    if (document.$schema !== 'https://opencode.ai/theme.json') {
      issues.push(`opencode ${file.path}: wrong $schema`);
    }
    const base = document.base as Record<string, unknown> | undefined;
    if (!base) {
      issues.push(`opencode ${file.path}: missing base`);
      continue;
    }

    const mode = flavor.meta.appearance;
    const modeDefinition = document[mode] as Record<string, unknown> | undefined;
    const otherMode = document[mode === 'dark' ? 'light' : 'dark'];
    if (!modeDefinition) issues.push(`opencode ${file.path}: missing ${mode} mode`);
    if (otherMode) issues.push(`opencode ${file.path}: unexpected second mode`);

    const hue = modeDefinition?.hue as Record<string, unknown> | undefined;
    if (!hue) {
      issues.push(`opencode ${file.path}: missing hue scales`);
    } else {
      for (const name of OPENCODE_HUES) {
        const scale = hue[name] as Record<string, unknown> | undefined;
        if (!scale || typeof scale !== 'object') {
          issues.push(`opencode ${file.path}: missing hue ${name}`);
          continue;
        }
        for (const step of OPENCODE_STEPS) {
          if (!isValidHex(String(scale[step]))) {
            issues.push(`opencode ${file.path}: hue.${name}.${step} is not a hex color`);
          }
        }
      }
      for (const alias of opencodeAliases) {
        const value = hue[alias];
        if (typeof value !== 'string' || !value.startsWith('$hue.')) {
          issues.push(`opencode ${file.path}: hue.${alias} must alias a hue scale`);
        } else if (!hue[value.slice(5)]) {
          issues.push(`opencode ${file.path}: hue.${alias} points at a missing scale`);
        }
      }
    }

    // Hue aliases resolve to a whole scale; expand them so `$hue.accent.500`
    // passes the same reference check the OpenCode resolver performs.
    const expandedHue: Record<string, unknown> = {};
    const expandHue = (name: string, stack: string[] = []): unknown => {
      if (expandedHue[name]) return expandedHue[name];
      const value = hue?.[name];
      if (typeof value === 'string' && value.startsWith('$hue.')) {
        const target = value.slice(5);
        if (stack.includes(target)) return undefined;
        const resolved = expandHue(target, [...stack, name]);
        expandedHue[name] = resolved;
        return resolved;
      }
      expandedHue[name] = value;
      return value;
    };
    if (hue) for (const name of Object.keys(hue)) expandHue(name);

    const merged: Record<string, unknown> = { ...base, hue: expandedHue };
    let checkedColors = 0;
    const walk = (value: unknown, path: string) => {
      if (typeof value === 'string') {
        if (resolvedColor(merged, value) === undefined) {
          issues.push(`opencode ${file.path}: ${path} is not a valid color (${value})`);
        }
        checkedColors += 1;
        return;
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) return;
      for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
    };
    for (const [key, value] of Object.entries(base)) {
      if (key === 'categorical') continue;
      walk(value, key);
    }

    const syntax = base.syntax as Record<string, unknown> | undefined;
    for (const token of OPENCODE_SYNTAX_KEYS) {
      if (!syntax || !(token in syntax)) issues.push(`opencode ${file.path}: missing syntax.${token}`);
    }
    const markdown = base.markdown as Record<string, unknown> | undefined;
    for (const token of OPENCODE_MARKDOWN_KEYS) {
      if (!markdown || !(token in markdown)) issues.push(`opencode ${file.path}: missing markdown.${token}`);
    }

    const checkContrast = (label: string, fg: unknown, bg: unknown, minimum: number) => {
      const foreground = resolvedColor(merged, fg);
      const background = resolvedColor(merged, bg);
      if (!foreground || !background || !isValidHex(foreground) || !isValidHex(background)) return;
      const ratio = contrast(foreground, background);
      if (ratio < minimum) {
        issues.push(`opencode ${file.path}: ${label} is ${ratio.toFixed(2)}:1 (min ${minimum}:1)`);
      }
    };

    const text = base.text as Record<string, unknown>;
    const background = base.background as Record<string, unknown>;
    const syntaxRecord = syntax ?? {};
    const diff = base.diff as Record<string, any>;
    checkContrast('text.base / background', text.base, background.base, 7);
    checkContrast('text.muted / background', text.muted, background.base, 4.5);
    checkContrast('text.faint / background', text.faint, background.base, 3);
    checkContrast('syntax.comment / background', syntaxRecord.comment, background.base, 4.5);
    checkContrast('syntax.keyword / background', syntaxRecord.keyword, background.base, 4.5);
    checkContrast('syntax.operator / background', syntaxRecord.operator, background.base, 3);
    for (const kind of ['error', 'warning', 'success', 'info'] as const) {
      checkContrast(
        `feedback.${kind}`,
        (text.feedback as Record<string, any>)[kind].base,
        (background.feedback as Record<string, any>)[kind].base,
        4.5,
      );
    }
    checkContrast('diff.text.added / diff fill', diff.text.added, diff.background.added, 4.5);
    checkContrast('diff.text.removed / diff fill', diff.text.removed, diff.background.removed, 4.5);
    checkContrast(
      'diff.lineNumber.text / added gutter',
      diff.lineNumber.text,
      diff.lineNumber.background.added,
      3,
    );
    checkContrast(
      'text.action.destructive / destructive fill',
      (text.action as Record<string, any>).destructive.base,
      (background.action as Record<string, any>).destructive.base,
      4.5,
    );
    checkContrast(
      'text.action.primary.$focused / focus fill',
      (text.action as Record<string, any>).primary.$focused,
      (background.action as Record<string, any>).primary.$focused,
      4.5,
    );

    if (checkedColors === 0) issues.push(`opencode ${file.path}: no color tokens were checked`);
  }

  const requiredZedStyles = [
    'background',
    'surface.background',
    'elevated_surface.background',
    'border',
    'border.focused',
    'text',
    'text.muted',
    'icon',
    'status_bar.background',
    'title_bar.background',
    'tab_bar.background',
    'tab.active_background',
    'editor.foreground',
    'editor.background',
    'editor.gutter.background',
    'editor.active_line.background',
    'editor.line_number',
    'terminal.background',
    'terminal.foreground',
  ];

  const requiredZedSyntax = [
    'comment',
    'keyword',
    'function',
    'string',
    'number',
    'type',
    'operator',
    'variable',
    'property',
    'punctuation',
  ];

  for (const file of generateZed(readRootVersion())) {
    if (file.path.endsWith('.toml')) {
      let doc: Record<string, unknown>;
      try {
        doc = parseToml(file.content) as Record<string, unknown>;
      } catch (error) {
        issues.push(`zed ${file.path}: invalid TOML — ${(error as Error).message}`);
        continue;
      }
      if (doc.id !== 'inkstone') issues.push(`zed ${file.path}: expected id = "inkstone"`);
      if (doc.name !== ZED_FAMILY_NAME) issues.push(`zed ${file.path}: expected name = "${ZED_FAMILY_NAME}"`);
      if (!doc.version) issues.push(`zed ${file.path}: missing version`);
      continue;
    }

    let doc: Record<string, unknown>;
    try {
      doc = JSON.parse(file.content) as Record<string, unknown>;
    } catch (error) {
      issues.push(`zed ${file.path}: invalid JSON — ${(error as Error).message}`);
      continue;
    }

    if (doc.$schema !== 'https://zed.dev/schema/themes/v0.2.0.json') {
      issues.push(`zed ${file.path}: wrong $schema`);
    }
    if (doc.name !== ZED_FAMILY_NAME) {
      issues.push(`zed ${file.path}: expected family name "${ZED_FAMILY_NAME}"`);
    }
    if (doc.author !== 'Konata9') {
      issues.push(`zed ${file.path}: expected author "Konata9"`);
    }

    const themes = doc.themes as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(themes)) {
      issues.push(`zed ${file.path}: themes must be an array`);
      continue;
    }
    if (themes.length !== flavors.length) {
      issues.push(`zed ${file.path}: expected ${flavors.length} themes, found ${themes.length}`);
    }

    for (const theme of themes) {
      const themeName = String(theme.name);
      const flavor = flavors.find((item) => themeName.includes(item.meta.en));
      if (!flavor) {
        issues.push(`zed ${file.path}: theme "${themeName}" does not match any flavor`);
        continue;
      }
      if (theme.appearance !== flavor.meta.appearance) {
        issues.push(`zed ${file.path}: theme "${themeName}" has appearance ${theme.appearance}, expected ${flavor.meta.appearance}`);
      }

      const style = theme.style as Record<string, unknown> | undefined;
      if (!style || typeof style !== 'object') {
        issues.push(`zed ${file.path}: theme "${themeName}" missing style`);
        continue;
      }

      for (const key of requiredZedStyles) {
        if (!(key in style)) issues.push(`zed ${file.path}: theme "${themeName}" missing style.${key}`);
      }

      const zedAnsiKeys = Array.from({ length: 16 }, (_, slot) => zedAnsiKey(slot));
      for (const ansiKey of zedAnsiKeys) {
        if (!style[ansiKey] || !isValidHex(String(style[ansiKey]))) {
          issues.push(`zed ${file.path}: theme "${themeName}" invalid or missing ${ansiKey}`);
        }
      }

      const syntax = style.syntax as Record<string, Record<string, unknown>> | undefined;
      if (!syntax || typeof syntax !== 'object') {
        issues.push(`zed ${file.path}: theme "${themeName}" missing syntax`);
      } else {
        for (const token of requiredZedSyntax) {
          const rule = syntax[token];
          if (!rule || !rule.color || !isValidHex(String(rule.color))) {
            issues.push(`zed ${file.path}: theme "${themeName}" syntax.${token} is missing or has invalid color`);
          }
        }
      }

      const bg = String(style['editor.background']);
      const fg = String(style['editor.foreground']);
      if (isValidHex(bg) && isValidHex(fg)) {
        const ratio = contrast(fg, bg);
        if (ratio < 7) {
          issues.push(`zed ${file.path}: theme "${themeName}" editor text contrast is ${ratio.toFixed(2)}:1 (min 7:1)`);
        }
      }

      const commentColor = syntax?.comment?.color ? String(syntax.comment.color) : undefined;
      if (commentColor && isValidHex(bg) && isValidHex(commentColor)) {
        const ratio = contrast(commentColor, bg);
        if (ratio < 4.5) {
          issues.push(`zed ${file.path}: theme "${themeName}" comment contrast is ${ratio.toFixed(2)}:1 (min 4.5:1)`);
        }
      }
    }
  }

  checkDsh(issues);

  return issues;
}

/** One registration passed to the DSH module loader by a generated client bundle. */
interface DshRegistration {
  id?: unknown;
  factory?: unknown;
}

/** Minimal style element the DSH bundles create for the menu hover rule. */
interface DshFakeStyle {
  textContent: string;
  removed: boolean;
  remove(): void;
}

/** Generated values accepted by the DSH token legality check. */
function isDshColorValue(value: string): boolean {
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value)) return true;
  if (/^rgba?\(/.test(value)) return true;
  if (/^color-mix\(in srgb,/.test(value)) return true;
  if (value === 'transparent') return true;
  if (/^linear-gradient\(/.test(value)) return true;
  // Onboarding gradient stops are a bare four-stop list: three positioned
  // stops plus the closing colour at the implicit 100%.
  return /^(#[0-9a-f]{6}(?:[0-9a-f]{2})? [0-9.]+%, ){3}#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value);
}

/** Assert one contrast pair from a token map, with optional ceiling. */
function checkDshContrast(
  values: Record<string, string>,
  issues: string[],
  label: string,
  foreground: string,
  background: string,
  min: number,
  max?: number,
): void {
  const fg = values[foreground];
  const bg = values[background];
  if (fg === undefined || bg === undefined) {
    issues.push(`${label}: missing ${foreground} or ${background} for the contrast check`);
    return;
  }
  if (!isValidHex(fg) || !isValidHex(bg)) {
    issues.push(`${label}: contrast pair ${foreground} / ${background} is not hex (${fg} / ${bg})`);
    return;
  }
  const ratio = contrast(fg, bg);
  if (ratio < min) {
    issues.push(`${label}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1 (min ${min}:1)`);
  } else if (max !== undefined && ratio > max) {
    issues.push(`${label}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1 (max ${max}:1)`);
  }
}

/** Exercise the generated browser bundle in a sandbox: registration, plugin shape, override call. */
function checkDshBundle(
  source: string,
  packageName: string,
  tokens: Record<string, { light: string; dark: string }>,
  label: string,
  issues: string[],
): void {
  const hoverAttribute = dshMenuHoverAttribute(packageName);
  const registrations: DshRegistration[] = [];
  const styles: DshFakeStyle[] = [];
  const attributes = new Map<string, string>();
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(registration: DshRegistration): void {
          registrations.push(registration);
        },
      },
    },
    document: {
      documentElement: {
        setAttribute(name: string, value: string): void {
          attributes.set(name, value);
        },
        removeAttribute(name: string): void {
          attributes.delete(name);
        },
      },
      createElement(): DshFakeStyle {
        return {
          textContent: '',
          removed: false,
          remove(): void {
            this.removed = true;
          },
        };
      },
      head: {
        appendChild(style: DshFakeStyle): void {
          styles.push(style);
        },
      },
    },
  };
  try {
    runInNewContext(source, sandbox, { filename: `${label}/lib/client.js` });
  } catch (error) {
    issues.push(`${label}: client bundle throws — ${(error as Error).message}`);
    return;
  }
  if (registrations.length !== 1) {
    issues.push(`${label}: client bundle registered ${registrations.length} times (expected exactly 1)`);
    return;
  }
  const registration = registrations[0]!;
  if (registration.id !== packageName) {
    issues.push(`${label}: client bundle id is ${String(registration.id)}, expected ${packageName}`);
  }
  if (typeof registration.factory !== 'function') {
    issues.push(`${label}: client bundle factory is not a function`);
    return;
  }

  let exported: Record<string, unknown>;
  try {
    exported = (registration.factory as () => Record<string, unknown>)();
  } catch (error) {
    issues.push(`${label}: client bundle factory throws — ${(error as Error).message}`);
    return;
  }
  if (typeof exported.apply !== 'function') {
    issues.push(`${label}: client bundle does not export apply`);
    return;
  }
  const inject = exported.inject;
  if (!Array.isArray(inject) || !inject.includes('theme')) {
    issues.push(`${label}: client bundle does not inject the "theme" service`);
  }

  const calls: Array<{ source: unknown; tokens: Record<string, { light: string; dark: string }> }> = [];
  const cleanups: Array<() => void> = [];
  const fakeCtx = {
    effect: (effect: () => unknown) => {
      const cleanup = effect();
      if (typeof cleanup === 'function') cleanups.push(cleanup as () => void);
      return cleanup;
    },
    theme: {
      overrideTokens(from: unknown, map: Record<string, { light: string; dark: string }>) {
        calls.push({ source: from, tokens: map });
        return () => {};
      },
    },
  };
  try {
    (exported.apply as (ctx: unknown) => void)(fakeCtx);
  } catch (error) {
    issues.push(`${label}: apply() throws in the sandbox — ${(error as Error).message}`);
    return;
  }
  if (calls.length !== 1) {
    issues.push(`${label}: apply() called theme.overrideTokens ${calls.length} times (expected exactly 1)`);
    return;
  }
  const call = calls[0]!;
  if (call.source !== packageName) {
    issues.push(`${label}: overrideTokens layer source is ${String(call.source)}, expected ${packageName}`);
  }

  if (
    styles.length !== 1 ||
    !styles[0]!.textContent.includes('[data-menu-material]') ||
    !styles[0]!.textContent.includes(`html[${hoverAttribute}]`)
  ) {
    issues.push(`${label}: bundle does not inject the gated menu hover contrast rule`);
  }
  if (!attributes.has(hoverAttribute)) {
    issues.push(`${label}: bundle did not activate the menu hover rule while installed`);
  }

  const generated = Object.keys(call.tokens);
  if (generated.length !== DSH_TOKENS.length) {
    issues.push(`${label}: bundle carries ${generated.length} tokens, expected ${DSH_TOKENS.length}`);
  }
  for (const token of DSH_TOKENS) {
    const modes = call.tokens[token];
    if (!modes || typeof modes.light !== 'string' || typeof modes.dark !== 'string') {
      issues.push(`${label}: bundle token ${token} is not a { light, dark } pair`);
      continue;
    }
    if (modes.light !== tokens[token]!.light || modes.dark !== tokens[token]!.dark) {
      issues.push(`${label}: bundle token ${token} drifted from buildDshTokens()`);
    }
  }
  for (const cleanup of cleanups.reverse()) cleanup();
  if (attributes.has(hoverAttribute)) {
    issues.push(`${label}: teardown left the menu hover rule active`);
  }
}

/** Two bundles may be active at once (for example a pair edition and the menu edition); each owns its own gate attribute. */
function checkDshHoverCoexistence(
  bundles: Array<{ packageName: string; source: string }>,
  issues: string[],
): void {
  const label = 'dsh menu hover coexistence';
  const registrations: DshRegistration[] = [];
  const styles: DshFakeStyle[] = [];
  const attributes = new Map<string, string>();
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(registration: DshRegistration): void {
          registrations.push(registration);
        },
      },
    },
    document: {
      documentElement: {
        setAttribute(name: string, value: string): void {
          attributes.set(name, value);
        },
        removeAttribute(name: string): void {
          attributes.delete(name);
        },
      },
      createElement(): DshFakeStyle {
        return {
          textContent: '',
          removed: false,
          remove(): void {
            this.removed = true;
          },
        };
      },
      head: {
        appendChild(style: DshFakeStyle): void {
          styles.push(style);
        },
      },
    },
  };
  for (const bundle of bundles) {
    try {
      runInNewContext(bundle.source, sandbox, { filename: `${bundle.packageName}/lib/client.js (coexistence)` });
    } catch (error) {
      issues.push(`${label}: ${bundle.packageName} throws — ${(error as Error).message}`);
      return;
    }
  }
  if (registrations.length !== bundles.length) {
    issues.push(`${label}: loaded ${registrations.length} bundles, expected ${bundles.length}`);
    return;
  }
  const cleanups: Array<() => void> = [];
  for (const registration of registrations) {
    if (typeof registration.factory !== 'function') {
      issues.push(`${label}: a bundle did not register a factory`);
      return;
    }
    const module = (registration.factory as () => Record<string, unknown>)();
    const ctx = {
      effect(effect: () => unknown): () => void {
        const dispose = effect();
        if (typeof dispose === 'function') cleanups.push(dispose as () => void);
        return typeof dispose === 'function' ? (dispose as () => void) : () => {};
      },
      theme: {
        overrideTokens(): () => void {
          return () => {};
        },
      },
    };
    try {
      (module.apply as (ctx: unknown) => void)(ctx);
    } catch (error) {
      issues.push(`${label}: apply() throws — ${(error as Error).message}`);
      return;
    }
  }
  const first = dshMenuHoverAttribute(bundles[0]!.packageName);
  const second = dshMenuHoverAttribute(bundles[1]!.packageName);
  if (styles.length !== bundles.length) {
    issues.push(`${label}: injected ${styles.length} styles, expected ${bundles.length}`);
  }
  if (!attributes.has(first) || !attributes.has(second)) {
    issues.push(`${label}: both active bundles must own their hover attribute`);
    return;
  }
  // Each bundle contributes a style effect followed by a token effect.
  cleanups[0]?.();
  cleanups[1]?.();
  if (attributes.has(first)) {
    issues.push(`${label}: the first bundle's teardown left its own hover attribute active`);
  }
  if (!attributes.has(second)) {
    issues.push(`${label}: the first bundle's teardown disabled the second bundle's hover rule`);
  }
  cleanups[2]?.();
  cleanups[3]?.();
  if (attributes.has(second)) {
    issues.push(`${label}: the second bundle's teardown left its hover attribute active`);
  }
}

/**
 * DSH package checks.
 *
 * Deliberately in-memory: `pnpm validate` runs before (and without) the build,
 * so reading `dist/dsh/` would either fail on a clean checkout or bless a stale
 * directory. Every check renders the same files the build will write.
 */
function checkDsh(issues: string[]): void {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    version: string;
  }).version;
  const license = readFileSync(join(root, 'LICENSE'), 'utf8');
  const requiredFiles = [
    'package.json',
    'cordis.patch.yml',
    'lib/index.js',
    'lib/client.js',
    'README.md',
    'LICENSE',
  ];

  const hoverBundles: Array<{ packageName: string; source: string }> = [];

  for (const pair of DSH_PAIRS) {
    const packageName = dshPackageName(pair.id);
    const label = `dsh ${packageName}`;
    const dir = `dist/dsh/${packageName}`;
    const files = renderDshPackage(pair, version, license);
    const contents = new Map(files.map((file) => [file.path, file.content]));

    if (files.length !== requiredFiles.length) {
      issues.push(`${label}: generated ${files.length} files, expected ${requiredFiles.length}`);
    }
    for (const name of requiredFiles) {
      if (!contents.has(`${dir}/${name}`)) issues.push(`${label}: missing ${name}`);
    }

    const manifestText = contents.get(`${dir}/package.json`);
    if (manifestText === undefined) continue;
    let manifest: Record<string, any>;
    try {
      manifest = JSON.parse(manifestText) as Record<string, any>;
    } catch (error) {
      issues.push(`${label}: invalid package.json — ${(error as Error).message}`);
      continue;
    }

    const fields: Array<[string, boolean]> = [
      ['name', manifest.name === packageName],
      ['version', manifest.version === version],
      ['main', manifest.main === 'lib/index.js'],
      ['exports["."]', manifest.exports?.['.'] === './lib/index.js'],
      ['exports["./client"]', manifest.exports?.['./client'] === './lib/client.js'],
      ['dsh.bundle.patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml'],
      ['dsh.client.platform', manifest.dsh?.client?.platform === 'web'],
      ['engines.dsh', manifest.engines?.dsh === DSH_ENGINE_RANGE],
    ];
    for (const [field, ok] of fields) {
      if (!ok) issues.push(`${label}: package.json ${field} is missing or wrong`);
    }
    const filesField = manifest.files;
    if (
      !Array.isArray(filesField) ||
      !['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'].every((entry) => filesField.includes(entry))
    ) {
      issues.push(`${label}: package.json "files" does not ship lib, patch, README and LICENSE`);
    }
    const inject = manifest.dsh?.client?.inject;
    if (!Array.isArray(inject) || !inject.includes('@deepseek-ai/dsh-client-ui-theme')) {
      issues.push(`${label}: package.json dsh.client.inject misses @deepseek-ai/dsh-client-ui-theme`);
    }

    const patch = contents.get(`${dir}/cordis.patch.yml`) ?? '';
    if (
      !patch.includes('- insert:') ||
      !patch.includes(`id: ${dshRowId(pair.id)}`) ||
      !patch.includes(`name: ${packageName}`)
    ) {
      issues.push(`${label}: cordis.patch.yml does not insert row ${dshRowId(pair.id)}`);
    }

    const host = contents.get(`${dir}/lib/index.js`) ?? '';
    if (!host.includes('export function apply')) {
      issues.push(`${label}: lib/index.js does not export apply`);
    }

    const readme = contents.get(`${dir}/README.md`) ?? '';
    if (!readme.includes(`dsh plugin --profile web remove ${packageName}`)) {
      issues.push(`${label}: README misses the remove command`);
    }

    const tokens = buildDshTokens(pair);
    const frozen = [...DSH_TOKENS].sort();
    const generated = Object.keys(tokens).sort();
    const missing = frozen.filter((token) => !generated.includes(token));
    const extra = generated.filter((token) => !frozen.includes(token as (typeof frozen)[number]));
    if (missing.length > 0 || extra.length > 0) {
      issues.push(
        `${label}: token coverage mismatch — ` +
          `${missing.length} missing${missing.length ? ` (${missing.slice(0, 10).join(', ')})` : ''}, ` +
          `${extra.length} extra${extra.length ? ` (${extra.slice(0, 10).join(', ')})` : ''}`,
      );
    }

    for (const token of DSH_TOKENS) {
      for (const mode of ['light', 'dark'] as const) {
        const value = tokens[token][mode];
        if (!isDshColorValue(value)) {
          issues.push(`${label}: ${token} (${mode}) has an unsupported value ${value}`);
        }
      }
    }

    const light: Record<string, string> = {};
    const dark: Record<string, string> = {};
    for (const token of DSH_TOKENS) {
      light[token] = tokens[token].light;
      dark[token] = tokens[token].dark;
    }
    for (const [mode, values] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      checkDshModeContrast(values, issues, `${label} ${mode}`);
    }

    const client = contents.get(`${dir}/lib/client.js`);
    if (client !== undefined) {
      checkDshBundle(client, packageName, tokens, label, issues);
      hoverBundles.push({ packageName, source: client });
    }
  }

  if (hoverBundles.length >= 2) checkDshHoverCoexistence(hoverBundles.slice(0, 2), issues);

  checkDshMenu(issues, version, license);
}

/** Contrast bands every generated mode (pair half or registered flavour) must hold. */
function checkDshModeContrast(values: Record<string, string>, issues: string[], scope: string): void {
  checkDshContrast(values, issues, scope, '--dsw-alias-label-primary', '--dsw-alias-bg-base', 7, 12.5);
  checkDshContrast(values, issues, scope, '--dsw-alias-label-secondary', '--dsw-alias-bg-base', 4.5, 8);
  checkDshContrast(values, issues, scope, '--dsw-alias-label-tertiary', '--dsw-alias-bg-base', 4.5);
  // "Done" is an icon/status mark, not body copy: 3:1 keeps the violet visible
  // without demanding the contrast of a text token.
  checkDshContrast(values, issues, `${scope} done`, '--dsw-alias-state-done-primary', '--dsw-alias-bg-base', 3);
  checkDshContrast(values, issues, scope, '--dsw-alias-toast-label', '--dsw-alias-toast-bg', 4.5);
  checkDshContrast(
    values,
    issues,
    scope,
    '--dsw-alias-label-primary-foreground',
    '--dsw-alias-brand-primary',
    4.5,
  );
  checkDshContrast(values, issues, scope, '--dsw-static-neutral-bluish-00', '--dsw-alias-tooltip-bg', 4.5);
  for (const token of [
    '--shiki-token-keyword',
    '--shiki-token-string',
    '--shiki-token-string-expression',
    '--shiki-token-comment',
    '--shiki-token-function',
    '--shiki-token-constant',
    '--shiki-token-parameter',
  ]) {
    checkDshContrast(values, issues, `${scope} syntax`, token, '--dsw-alias-markdown-code-block', 4.5, 9);
  }
  checkDshContrast(values, issues, `${scope} syntax`, '--shiki-token-punctuation', '--dsw-alias-markdown-code-block', 4, 9);

  // Hover cards and toasts are floating layers, not body copy: primary and
  // secondary labels hold text contrast, tertiary and state marks hold 3:1.
  checkDshContrast(values, issues, `${scope} hovercard`, '--dsw-alias-hovercard-label-primary', '--dsw-alias-hovercard-bg', 4.5);
  checkDshContrast(values, issues, `${scope} hovercard`, '--dsw-alias-hovercard-label-secondary', '--dsw-alias-hovercard-bg', 4.5);
  checkDshContrast(values, issues, `${scope} hovercard`, '--dsw-alias-hovercard-label-tertiary', '--dsw-alias-hovercard-bg', 3);
  checkDshContrast(values, issues, `${scope} hovercard`, '--dsw-alias-hovercard-state-done', '--dsw-alias-hovercard-bg', 3);
  checkDshContrast(values, issues, `${scope} hovercard`, '--dsw-alias-hovercard-state-error', '--dsw-alias-hovercard-bg', 3);
  checkDshContrast(values, issues, `${scope} toast`, '--dsw-alias-toast-action', '--dsw-alias-toast-bg', 4.5);
  checkDshContrast(values, issues, scope, '--dsw-alias-label-on-color', '--dsw-alias-brand-primary', 4.5);
  checkDshContrast(values, issues, `${scope} tooltip`, '--dsw-alias-tooltip-label', '--dsw-alias-tooltip-bg', 4.5);

  // The JSON tree renders on `bg-layer-1`; keyword and punctuation are
  // structural marks, so they hold 4:1 and 3.5:1 instead of text contrast.
  checkDshContrast(values, issues, `${scope} json tree`, '--dsw-alias-json-tree-icon', '--dsw-alias-bg-layer-1', 3);
  for (const token of ['--dsw-alias-json-tree-string', '--dsw-alias-json-tree-number', '--dsw-alias-json-tree-property']) {
    checkDshContrast(values, issues, `${scope} json tree`, token, '--dsw-alias-bg-layer-1', 4.5);
  }
  checkDshContrast(values, issues, `${scope} json tree`, '--dsw-alias-json-tree-keyword', '--dsw-alias-bg-layer-1', 4);
  checkDshContrast(values, issues, `${scope} json tree`, '--dsw-alias-json-tree-punctuation', '--dsw-alias-bg-layer-1', 3.5);
}

/** One registered theme as the menu bundle declares it. */
interface DshMenuThemeDefinition {
  id: string;
  colorScheme: string;
  tokens: Record<string, string>;
}

/** The menu bundle's Settings row registration. */
interface DshMenuRowRegistration {
  options: {
    name: string;
    id?: string;
    inject: () => Record<string, unknown>;
  };
  component: unknown;
}

/** Exercise the menu bundle: every registered theme, the Settings row, and both switch paths. */
function checkDshMenuBundle(source: string, packageName: string, issues: string[]): void {
  const label = `dsh ${packageName}`;
  const hoverAttribute = dshMenuHoverAttribute(packageName);
  const registrations: DshRegistration[] = [];
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  /** Drain the bundle's deferred restore tasks (bounded so a loop fails the check instead of hanging). */
  const settle = (): void => {
    for (let pass = 0; pass < 20 && timers.size > 0; pass += 1) {
      const pending = [...timers.values()];
      timers.clear();
      for (const task of pending) task();
    }
  };
  const styles: DshFakeStyle[] = [];
  const attributes = new Map<string, string>();
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(registration: DshRegistration): void {
          registrations.push(registration);
        },
      },
      localStorage: {
        store: new Map<string, string>(),
        getItem(key: string): string | null {
          return this.store.get(key) ?? null;
        },
        setItem(key: string, value: string): void {
          this.store.set(key, value);
        },
      },
    },
    document: {
      documentElement: {
        setAttribute(name: string, value: string): void {
          attributes.set(name, value);
        },
        removeAttribute(name: string): void {
          attributes.delete(name);
        },
      },
      createElement(): DshFakeStyle {
        return {
          textContent: '',
          removed: false,
          remove(): void {
            this.removed = true;
          },
        };
      },
      head: {
        appendChild(style: DshFakeStyle): void {
          styles.push(style);
        },
      },
    },
    setTimeout(callback: () => void): number {
      nextTimer += 1;
      timers.set(nextTimer, callback);
      return nextTimer;
    },
    clearTimeout(id: number): void {
      timers.delete(id);
    },
  };
  try {
    runInNewContext(source, sandbox, { filename: `${label}/lib/client.js` });
  } catch (error) {
    issues.push(`${label}: menu client bundle throws — ${(error as Error).message}`);
    return;
  }
  if (registrations.length !== 1) {
    issues.push(`${label}: menu client bundle registered ${registrations.length} times (expected exactly 1)`);
    return;
  }
  const registration = registrations[0]!;
  if (registration.id !== packageName) {
    issues.push(`${label}: menu client bundle id is ${String(registration.id)}, expected ${packageName}`);
  }
  if (typeof registration.factory !== 'function') {
    issues.push(`${label}: menu client bundle factory is not a function`);
    return;
  }

  const fakeReact = {
    createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
    useState<T>(value: T): [T, () => void] {
      return [value, () => {}];
    },
    useEffect: () => {},
  };
  let exported: Record<string, unknown>;
  try {
    exported = (registration.factory as (require: (specifier: string) => unknown) => Record<string, unknown>)(
      (specifier) => {
        if (specifier === 'react') return fakeReact;
        throw new Error(`unexpected module request ${specifier}`);
      },
    );
  } catch (error) {
    issues.push(`${label}: menu client bundle factory throws — ${(error as Error).message}`);
    return;
  }
  if (typeof exported.apply !== 'function') {
    issues.push(`${label}: menu client bundle does not export apply`);
    return;
  }
  const inject = exported.inject;
  if (!Array.isArray(inject) || !inject.includes('theme') || !inject.includes('slots')) {
    issues.push(`${label}: menu client bundle does not inject theme and slots`);
  }

  const themes: DshMenuThemeDefinition[] = [];
  const rows: DshMenuRowRegistration[] = [];
  const layers = new Map<string, Record<string, { light: string; dark: string }>>();
  const listeners = new Set<() => void>();
  let preference = 'system';
  let layersRevision = 0;
  // DSH publishes immutable snapshots; Identity must change even when a hook
  // clears a particular layer or reassigns restored theme tokens.
  let snapshotRevision = 0;
  const publishSnapshot = (): void => {
    snapshotRevision += 1;
    for (const listener of listeners) listener();
  };
  const snapshot = (): { preference: string; revision: number } => ({ preference, revision: snapshotRevision });
  const runtime = {
    register(definition: DshMenuThemeDefinition): () => void {
      themes.push(definition);
      publishSnapshot();
      return () => {
        const index = themes.indexOf(definition);
        if (index >= 0) themes.splice(index, 1);
        publishSnapshot();
      };
    },
    getTheme: snapshot,
    setTheme(id: string): void {
      if (preference === id) return;
      preference = id;
      publishSnapshot();
    },
    /** Model `ThemeRuntime.adopt()`: the host writes the preference without calling `setTheme`. */
    adopt(id: string): void {
      if (preference === id) return;
      preference = id;
      publishSnapshot();
    },
    overrideTokens(
      from: string,
      tokens: Record<string, { light: string; dark: string }>,
    ): () => void {
      layersRevision += 1;
      const revision = layersRevision;
      layers.set(from, tokens);
      publishSnapshot();
      return () => {
        if (layersRevision !== revision) return;
        layers.delete(from);
        publishSnapshot();
      };
    },
  };
  const cleanups: Array<() => void> = [];
  const fakeCtx: Record<string, any> = {
    effect(effect: () => unknown): () => void {
      const dispose = effect();
      if (typeof dispose === 'function') cleanups.push(dispose as () => void);
      return typeof dispose === 'function' ? (dispose as () => void) : () => {};
    },
    on(_event: string, listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    theme: runtime,
    slots: {
      inject(_name: string, callback: () => unknown): () => void {
        callback();
        return () => {};
      },
      register(options: DshMenuRowRegistration['options'], component: unknown): () => void {
        rows.push({ options, component });
        return () => {};
      },
    },
  };
  try {
    // Stub calls originate in the outer realm; bind their receiver and let
    // plugin code read/write the same service object. Keep the original
    // setter function reference to verify teardown really reinstalls it.
    const stubSetTheme = runtime.setTheme;
    runtime.setTheme = stubSetTheme.bind(runtime);
    runtime.adopt = runtime.adopt.bind(runtime);
    runtime.overrideTokens = runtime.overrideTokens.bind(runtime);
    runtime.register = runtime.register.bind(runtime);
    runtime.getTheme = runtime.getTheme.bind(runtime);
    const boundTheme = runtime;
    Object.defineProperty(fakeCtx, 'theme', { get: () => boundTheme, enumerable: true });
    (exported.apply as (ctx: unknown) => void)(fakeCtx);
  } catch (error) {
    issues.push(`${label}: menu apply() throws in the sandbox — ${(error as Error).message}`);
    return;
  }
  if (
    styles.length !== 1 ||
    !styles[0]!.textContent.includes('[data-menu-material]') ||
    !styles[0]!.textContent.includes(`html[${hoverAttribute}]`)
  ) {
    issues.push(`${label}: menu bundle does not inject the gated menu hover contrast rule`);
  }
  if (!attributes.has(hoverAttribute)) {
    issues.push(`${label}: menu did not activate the menu hover rule on boot`);
  }

  const requiredMenuCss = [
    `html[${hoverAttribute}] [data-menu-material]`,
    '--dsw-alias-interactive-bg-hover:color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent)',
    '--dsw-menu-surface-fill:var(--dsw-specific-menu)',
  ];
  if (styles.length !== 1 || requiredMenuCss.some((rule) => !styles[0]!.textContent.includes(rule))) {
    issues.push(`${label}: menu bundle does not restore the opaque surface and gated hover treatment together`);
  }

  if (themes.length !== DSH_MENU_FLAVORS.length) {
    issues.push(`${label}: menu registers ${themes.length} themes, expected ${DSH_MENU_FLAVORS.length}`);
  }
  for (const flavor of DSH_MENU_FLAVORS) {
    const theme = themes.find((candidate) => candidate.id === flavor.themeId);
    if (!theme) {
      issues.push(`${label}: menu does not register ${flavor.themeId}`);
      continue;
    }
    if (theme.colorScheme !== flavor.appearance) {
      issues.push(`${label}: ${flavor.themeId} declares ${theme.colorScheme}, expected ${flavor.appearance}`);
    }
    const expected = buildFlavorTokens(flavor.id);
    const keys = Object.keys(theme.tokens);
    if (keys.length !== DSH_TOKENS.length) {
      issues.push(`${label}: ${flavor.themeId} carries ${keys.length} tokens, expected ${DSH_TOKENS.length}`);
    }
    for (const token of DSH_TOKENS) {
      if (theme.tokens[token] !== expected[token]) {
        issues.push(`${label}: ${flavor.themeId} token ${token} drifted from buildFlavorTokens()`);
        break;
      }
    }
  }

  if (rows.length !== 1) {
    issues.push(`${label}: menu registered ${rows.length} settings rows, expected exactly 1`);
    return;
  }
  const row = rows[0]!;
  if (row.options.name !== 'settings.general.item') {
    issues.push(`${label}: menu row targets ${row.options.name}, expected settings.general.item`);
  }
  if (row.options.id !== 'inkstone') {
    issues.push(`${label}: menu row id is ${String(row.options.id)}, expected "inkstone"`);
  }
  const face = row.options.inject();
  if (typeof face.select !== 'function' || typeof face.current !== 'function' || typeof face.subscribe !== 'function') {
    issues.push(`${label}: menu row face is missing select/current/subscribe`);
    return;
  }
  if (typeof row.component !== 'function') {
    issues.push(`${label}: menu row component is not a function`);
  } else {
    // Render once with the framework-free props so a broken row fails here
    // instead of blanking the user's Settings page.
    let tree: unknown;
    try {
      tree = (row.component as (props: Record<string, unknown>) => unknown)({ ...face });
    } catch (error) {
      issues.push(`${label}: menu row throws while rendering — ${(error as Error).message}`);
    }
    const texts: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') {
        texts.push(node);
      } else if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (node !== null && typeof node === 'object') {
        const children = (node as { children?: unknown[] }).children;
        if (Array.isArray(children)) children.forEach(walk);
      }
    };
    walk(tree);
    if (!texts.some((text) => text.includes('墨观 Inkstone'))) {
      issues.push(`${label}: menu row does not render its title`);
    }
    for (const flavor of DSH_MENU_FLAVORS) {
      if (!texts.some((text) => text.includes(flavor.zh))) {
        issues.push(`${label}: menu row does not render the ${flavor.zh} option`);
      }
    }
    if (!texts.some((text) => text.includes('原生 DSH'))) {
      issues.push(`${label}: menu row does not render the native DSH option`);
    }
  }
  settle();
  if (!layers.has(packageName)) {
    issues.push(`${label}: menu did not apply the 跟随 DSH pair layer on boot`);
  }

  const select = face.select as (choice: string) => void;
  const current = face.current as () => string;
  const first = DSH_MENU_FLAVORS[0]!;
  select(first.themeId);
  settle();
  if (preference !== first.themeId) {
    issues.push(`${label}: selecting ${first.themeId} left the preference at ${preference}`);
  }
  if (layers.has(packageName)) {
    issues.push(`${label}: selecting a named theme kept the pair layer stacked on top`);
  }
  if (current() !== first.themeId) {
    issues.push(`${label}: current() reports ${current()} after selecting ${first.themeId}`);
  }
  select('auto');
  settle();
  if (preference !== 'system') {
    issues.push(`${label}: selecting auto did not restore the built-in preference (got ${preference})`);
  }
  if (!layers.has(packageName)) {
    issues.push(`${label}: selecting auto did not re-apply the pair layer`);
  }
  runtime.setTheme('dark');
  settle();
  if (layers.size === 0) {
    issues.push(`${label}: an external Appearance change dropped the pair layer`);
  }
  if (current() !== 'auto') {
    issues.push(`${label}: current() reports ${current()} after an external Appearance change`);
  }
  select('native');
  settle();
  if (preference !== 'dark') {
    issues.push(`${label}: selecting native did not restore the built-in preference (got ${preference})`);
  }
  if (layers.has(packageName)) {
    issues.push(`${label}: selecting native kept the pair layer`);
  }
  if (current() !== 'native') {
    issues.push(`${label}: current() reports ${current()} after selecting native`);
  }
  runtime.setTheme('system');
  settle();
  if (preference !== 'system') {
    issues.push(`${label}: an Appearance change in native mode did not stick (got ${preference})`);
  }
  if (current() !== 'native') {
    issues.push(`${label}: an Appearance change in native mode changed the choice to ${current()}`);
  }
  if (layers.size !== 0) {
    issues.push(`${label}: an Appearance change in native mode applied a token layer`);
  }
  runtime.setTheme('other-theme');
  if (attributes.has(hoverAttribute)) {
    issues.push(`${label}: the menu hover rule stayed active on another plugin's theme`);
  }
  for (const cleanup of cleanups.reverse()) cleanup();
  if (attributes.has(hoverAttribute)) {
    issues.push(`${label}: teardown left the menu hover rule active`);
  }
  if (styles.length !== 1 || !styles[0]!.removed) {
    issues.push(`${label}: teardown did not remove the menu hover style`);
  }
}

interface DshMenuBoot {
  ctx: Record<string, any>;
  runtime: Record<string, any>;
  storage: Map<string, string>;
  layers: Map<string, unknown>;
  face: { select: (choice: string) => void; current: () => string };
  preference: () => string;
  pendingTimers: () => number;
  settle: () => void;
  dispose: () => void;
  shimmedSetter: unknown;
  currentSetter: () => unknown;
}

/**
 * Exercise the persistence contract the live bundle has to survive: a named
 * flavour must outlive the Host adopting its durable built-in preference, while
 * an explicit Appearance pick must clear it and keep AUTO mode's pair layer.
 * Each boot gets a fresh runtime and the same localStorage, which is exactly a
 * browser reload.
 */
function checkDshMenuPersistence(source: string, packageName: string, issues: string[]): void {
  const label = `dsh ${packageName}`;
  const first = DSH_MENU_FLAVORS[0]!;

  const boot = (savedChoice: string | null, builtinPreference: string): DshMenuBoot | undefined => {
    const registrations: DshRegistration[] = [];
    const timers = new Map<number, () => void>();
    let nextTimer = 0;
    const storage = new Map<string, string>();
    if (savedChoice !== null) storage.set('dsh.inkstone.choice', savedChoice);
    const settle = (): void => {
      for (let pass = 0; pass < 20 && timers.size > 0; pass += 1) {
        const pending = [...timers.values()];
        timers.clear();
        for (const task of pending) task();
      }
    };
    const sandbox = {
      window: {
        __ModuleLoader__: {
          load(registration: DshRegistration): void {
            registrations.push(registration);
          },
        },
        localStorage: {
          getItem(key: string): string | null {
            return storage.get(key) ?? null;
          },
          setItem(key: string, value: string): void {
            storage.set(key, value);
          },
          removeItem(key: string): void {
            storage.delete(key);
          },
        },
      },
      document: {
        documentElement: {
          setAttribute(): void {},
          removeAttribute(): void {},
        },
        createElement(): DshFakeStyle {
          return {
            textContent: '',
            removed: false,
            remove(): void {
              this.removed = true;
            },
          };
        },
        head: {
          appendChild(): void {},
        },
      },
      setTimeout(callback: () => void): number {
        nextTimer += 1;
        timers.set(nextTimer, callback);
        return nextTimer;
      },
      clearTimeout(id: number): void {
        timers.delete(id);
      },
    };
    try {
      runInNewContext(source, sandbox, { filename: `${label}/lib/client.js (reload)` });
    } catch (error) {
      issues.push(`${label}: menu bundle throws while reloading — ${(error as Error).message}`);
      return undefined;
    }
    const registration = registrations[0];
    if (!registration || typeof registration.factory !== 'function') {
      issues.push(`${label}: reloaded menu bundle did not register a factory`);
      return undefined;
    }

    const themes: DshMenuThemeDefinition[] = [];
    const rows: DshMenuRowRegistration[] = [];
    const layers = new Map<string, unknown>();
    const listeners = new Set<() => void>();
    const disposers: Array<() => void> = [];
    let preference = builtinPreference;
    let currentTheme = builtinPreference;
    const notify = (): void => {
      for (const listener of listeners) listener();
    };
    const runtime: Record<string, any> = {
      publishCount: 0,
      register(definition: DshMenuThemeDefinition): () => void {
        themes.push(definition);
        return () => {
          themes.splice(themes.indexOf(definition), 1);
        };
      },
      getTheme(): { preference: string; active: { id: string } } {
        return { preference, active: { id: currentTheme } };
      },
      setTheme(id: string): void {
        if (this !== runtime) issues.push(`${label}: setTheme lost the runtime receiver`);
        // ThemeRuntime.setTheme is a same-id no-op: it does not publish a
        // fresh snapshot for the current preference.
        if (preference === id) return;
        runtime.publishCount += 1;
        preference = id;
        currentTheme = id;
        notify();
      },
      /** `adopt()` writes the preference directly, never through `setTheme`. */
      adopt(id: string): void {
        preference = id;
        currentTheme = id;
        notify();
      },
      overrideTokens(
        from: string,
        tokens: Record<string, { light: string; dark: string }>,
      ): () => void {
        layers.set(from, tokens);
        notify();
        return () => {
          layers.delete(from);
          notify();
        };
      },
    };
    let installedSetter: unknown = runtime.setTheme;
    const ctx: Record<string, any> = {
      effect(effect: () => unknown): () => void {
        const dispose = effect();
        if (typeof dispose === 'function') disposers.push(dispose as () => void);
        return () => {};
      },
      on(_event: string, listener: () => void): () => void {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      get theme(): Record<string, any> {
        return runtime;
      },
      set theme(value: unknown) {
        issues.push(`cross-realm assignment context=${value === runtime}`);
      },
      slots: {
        inject(_name: string, callback: () => unknown): () => void {
          callback();
          return () => {};
        },
        register(options: DshMenuRowRegistration['options'], component: unknown): () => void {
          rows.push({ options, component });
          return () => {};
        },
      },
    };
    const originalSetTheme = runtime.setTheme.bind(runtime);
    runtime.setTheme = originalSetTheme;
    Object.defineProperty(runtime, 'setTheme', {
      enumerable: true,
      get: () => installedSetter,
      set: (value: unknown) => {
        installedSetter = value;
      },
    });

    let exported: Record<string, unknown>;
    try {
      exported = (registration.factory as (require: (specifier: string) => unknown) => Record<string, unknown>)(
        (specifier) => {
          if (specifier === 'react') return {};
          throw new Error(`unexpected module request ${specifier}`);
        },
      );
    } catch (error) {
      issues.push(`${label}: reloaded menu bundle factory throws — ${(error as Error).message}`);
      return undefined;
    }
    try {
      (exported.apply as (ctx: unknown) => void)(ctx);
      runtime.setThemeHook = installedSetter;
    } catch (error) {
      issues.push(`${label}: reloaded menu apply() throws — ${(error as Error).message}`);
      return undefined;
    }
    const row = rows[0];
    if (!row) {
      issues.push(`${label}: reloaded menu bundle registered no settings row`);
      return undefined;
    }
    const face = row.options.inject() as { select: (choice: string) => void; current: () => string };
    return {
      ctx,
      runtime,
      storage,
      layers,
      face,
      preference: () => preference,
      pendingTimers: () => timers.size,
      settle,
      dispose: () => {
        for (const dispose of disposers.reverse()) dispose();
      },
      shimmedSetter: originalSetTheme,
      currentSetter: () => installedSetter,
    };
  };

  const followed = boot(null, 'system');
  if (followed) {
    followed.settle();
    followed.face.select('auto');
    followed.settle();
    if (!followed.layers.has(packageName)) {
      issues.push(`${label}: 跟随 DSH left AUTO mode without the pair layer`);
    }
    followed.dispose();
  }

  const autoReload = boot('auto', 'system');
  if (autoReload) {
    autoReload.settle();
    if (!autoReload.layers.has(packageName)) {
      issues.push(`${label}: an AUTO reload did not apply the pair layer`);
    }
    if (autoReload.storage.get('dsh.inkstone.choice') !== 'auto') {
      issues.push(`${label}: an AUTO reload changed the saved choice`);
    }
    autoReload.dispose();
  }

  const native = boot('native', 'system');
  if (native) {
    native.settle();
    if (native.preference() !== 'system') {
      issues.push(`${label}: a native-mode boot changed the built-in preference to ${native.preference()}`);
    }
    if (native.layers.has(packageName)) {
      issues.push(`${label}: a native-mode boot applied the pair layer`);
    }
    if (native.storage.get('dsh.inkstone.choice') !== 'native') {
      issues.push(`${label}: a native-mode boot changed the saved choice`);
    }
    if (native.face.current() !== 'native') {
      issues.push(`${label}: current() reports ${native.face.current()} in native mode`);
    }
    native.ctx.theme.setTheme('dark');
    native.settle();
    if (native.preference() !== 'dark') {
      issues.push(`${label}: an Appearance change in native mode did not stick (got ${native.preference()})`);
    }
    if (native.storage.get('dsh.inkstone.choice') !== 'native') {
      issues.push(`${label}: an explicit Appearance change cleared native mode`);
    }
    if (native.layers.has(packageName)) {
      issues.push(`${label}: an explicit Appearance change applied a layer in native mode`);
    }
    native.dispose();
  }

  const foreign = boot(first.themeId, 'other-theme');
  if (foreign) {
    foreign.settle();
    if (foreign.preference() !== 'other-theme') {
      issues.push(`${label}: a saved Inkstone flavour overrode another plugin's active theme`);
    }
    if (foreign.storage.get('dsh.inkstone.choice') !== 'auto') {
      issues.push(`${label}: another plugin's active theme did not clear the saved Inkstone flavour`);
    }
    foreign.dispose();
  }

  const switched = boot(first.themeId, 'system');
  if (switched) {
    switched.settle();
    switched.runtime.register({ id: 'other-theme', colorScheme: 'dark', tokens: {} });
    switched.ctx.theme.setTheme('other-theme');
    switched.settle();
    if (switched.layers.has(packageName)) {
      issues.push(`${label}: switching to another plugin's theme kept Inkstone's layer active`);
    }
    if (switched.preference() !== 'other-theme') {
      issues.push(`${label}: switching to another plugin's theme did not stick`);
    }
    if (switched.storage.get('dsh.inkstone.choice') !== 'auto') {
      issues.push(`${label}: switching to another plugin's theme did not clear the saved Inkstone flavour`);
    }
    switched.dispose();
  }

  const explicit = boot(first.themeId, 'system');
  if (explicit) {
    explicit.settle();
    explicit.runtime.adopt('dark');
    explicit.ctx.theme.setTheme('dark');
    explicit.settle();
    if (explicit.preference() !== 'dark' || explicit.storage.get('dsh.inkstone.choice') !== 'auto') {
      issues.push(`${label}: late host adoption restored the old named choice after an Appearance pick`);
    }
    explicit.dispose();
  }

  const named = boot(first.themeId, 'system');
  if (named) {
    named.settle();

    if (named.preference() !== first.themeId) {
      issues.push(`${label}: a saved named theme was not re-applied on boot (got ${named.preference()})`);
    }
    if (named.storage.get('dsh.inkstone.choice') !== first.themeId) {
      issues.push(`${label}: boot overwrote the saved named theme with ${named.storage.get('dsh.inkstone.choice')}`);
    }



    // The host may deliver a stale built-in preference after a saved name is
    // already active. Once that event is reverted, the theme must redraw both
    // its name and colorScheme even when setTheme's same-id early return kicks in.
    // Re-attaching this installed theme must not confuse a restore with the
    // already selected named palette; a host value can arrive after the timer.
    const liveNamed = boot(first.themeId, 'system');
    if (liveNamed) {
      liveNamed.storage.set('dsh.inkstone.choice', first.themeId);
      liveNamed.settle();
      liveNamed.ctx.theme.setTheme('other-theme');
      liveNamed.settle();
      liveNamed.ctx.theme.setTheme(first.themeId);
      liveNamed.settle();
      liveNamed.runtime.adopt('dark');
      liveNamed.settle();
      if (liveNamed.preference() !== first.themeId || liveNamed.layers.has(packageName)) {
        issues.push(`${label}: saved named theme did not survive a late host built-in update`);
      }
      liveNamed.dispose();
    }

    const latest = boot('auto', 'system');
    if (latest) {
      latest.dispose();
      latest.runtime.adopt('dark');
      latest.settle();
      if (latest.preference() !== 'dark' || latest.layers.has(packageName)) {
        issues.push(`${label}: a late host preference adopted after teardown was overwritten`);
      }
      latest.runtime.setTheme('light');
      latest.settle();
      if (latest.preference() !== 'light' || latest.layers.has(packageName)) {
        issues.push(`${label}: a later Appearance pick did not stick after teardown`);
      }
    }
    // A later forced dark built-in selection must also yield to the saved name
    // in this runtime. Once the name is active again, a second assertion must
    // really publish, not silently take the same-id no-op.
    const lateHost = boot(first.themeId, 'system');
    if (lateHost) {
      lateHost.storage.set('dsh.inkstone.choice', first.themeId);
      lateHost.settle();
      lateHost.runtime.adopt('light');
      lateHost.settle();
      if (lateHost.preference() !== first.themeId || lateHost.layers.has(packageName)) {
        issues.push(`${label}: the host reapplied a built-in mode over the saved named theme`);
      }
      lateHost.dispose();
    }

    // An explicit Appearance pick is newer than the saved flavour: it wins,
    // persists as AUTO, and re-applies the pair layer.

    named.ctx.theme.setTheme('dark');
    named.settle();
    // This is the user's explicit Appearance choice from a saved named palette.
    // The host can send the matching built-in preference later as well.
    if (named.preference() !== 'dark') {
      issues.push(`${label}: an explicit Appearance pick did not stick after the host adopted it (got ${named.preference()})`);
    }
    if (named.storage.get('dsh.inkstone.choice') !== 'auto') {
      issues.push(`${label}: an explicit Appearance pick left the saved choice at ${named.storage.get('dsh.inkstone.choice')}`);
    }
    if (!named.layers.has(packageName)) {
      issues.push(`${label}: an explicit Appearance pick did not apply the pair layer`);
    }

    named.dispose();
    if (named.currentSetter() === named.shimmedSetter) {
      issues.push(`${label}: teardown left Inkstone wrapper installed`);
    }
    if (named.layers.size !== 0) {
      issues.push(`${label}: teardown left the pair layer active`);
    }
  }

  // Composition with another plugin that wraps the shared setter AFTER us:
  // our teardown must leave that wrapper in place, and the disposed wrapper
  // must stay a transparent pass-through in the chain.
  const composed = boot(first.themeId, 'system');
  if (composed) {
    composed.settle();
    const inkstoneSetter = composed.ctx.theme.setTheme as (id: string) => void;
    let laterCalls = 0;
    const laterSetter = (id: string): void => {
      laterCalls += 1;
      inkstoneSetter.call(composed.ctx.theme, id);
    };
    composed.ctx.theme.setTheme = laterSetter;
    composed.dispose();
    if (composed.ctx.theme.setTheme !== laterSetter) {
      issues.push(`${label}: teardown clobbered a setter wrapped by a later plugin`);
    }
    if (composed.pendingTimers() !== 0 || composed.layers.has(packageName)) {
      issues.push(`${label}: teardown left deferred theme work behind`);
    }
    const saved = composed.storage.get('dsh.inkstone.choice');
    composed.ctx.theme.setTheme('light');
    if (composed.pendingTimers() !== 0) {
      issues.push(`${label}: a disposed Inkstone wrapper scheduled a restore`);
    }
    composed.settle();
    if (composed.layers.has(packageName)) {
      issues.push(`${label}: a disposed Inkstone wrapper re-added the pair layer`);
    }
    if (laterCalls !== 1 || composed.preference() !== 'light') {
      issues.push(`${label}: a later plugin's setter stopped working after Inkstone teardown`);
    }
    if (composed.storage.get('dsh.inkstone.choice') !== saved) {
      issues.push(`${label}: a disposed Inkstone wrapper still writes its saved choice`);
    }
    // The later plugin eventually restores the wrapper it captured (ours),
    // which is disposed and must only delegate to the original setter.
    composed.ctx.theme.setTheme = inkstoneSetter;
    composed.ctx.theme.setTheme('dark');
    composed.settle();
    if (composed.layers.has(packageName)) {
      issues.push(`${label}: the disposed Inkstone wrapper re-added the pair layer`);
    }
    if (composed.pendingTimers() !== 0) {
      issues.push(`${label}: the disposed Inkstone wrapper scheduled a restore`);
    }
    if (composed.preference() !== 'dark') {
      issues.push(`${label}: the disposed Inkstone wrapper broke the setter chain`);
    }
  }
}

/** Menu-edition package checks: structure, per-flavour tokens, and the live switch behaviour. */
function checkDshMenu(issues: string[], version: string, license: string): void {
  const packageName = dshMenuPackageName();
  const label = `dsh ${packageName}`;
  const dir = `dist/dsh/${packageName}`;
  const files = renderDshMenuPackage(version, license);
  const contents = new Map(files.map((file) => [file.path, file.content]));
  const requiredFiles = ['package.json', 'cordis.patch.yml', 'lib/index.js', 'lib/client.js', 'README.md', 'LICENSE'];

  if (files.length !== requiredFiles.length) {
    issues.push(`${label}: generated ${files.length} files, expected ${requiredFiles.length}`);
  }
  for (const name of requiredFiles) {
    if (!contents.has(`${dir}/${name}`)) issues.push(`${label}: missing ${name}`);
  }

  const manifestText = contents.get(`${dir}/package.json`);
  if (manifestText === undefined) return;
  let manifest: Record<string, any>;
  try {
    manifest = JSON.parse(manifestText) as Record<string, any>;
  } catch (error) {
    issues.push(`${label}: invalid package.json — ${(error as Error).message}`);
    return;
  }
  const fields: Array<[string, boolean]> = [
    ['name', manifest.name === packageName],
    ['version', manifest.version === version],
    ['main', manifest.main === 'lib/index.js'],
    ['exports["."]', manifest.exports?.['.'] === './lib/index.js'],
    ['exports["./client"]', manifest.exports?.['./client'] === './lib/client.js'],
    ['dsh.bundle.patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml'],
    ['dsh.client.platform', manifest.dsh?.client?.platform === 'web'],
    ['engines.dsh', manifest.engines?.dsh === DSH_ENGINE_RANGE],
  ];
  for (const [field, ok] of fields) {
    if (!ok) issues.push(`${label}: package.json ${field} is missing or wrong`);
  }
  const injection: unknown[] = Array.isArray(manifest.dsh?.client?.inject) ? manifest.dsh.client.inject : [];
  for (const dependency of [
    '@deepseek-ai/dsh-client-ui-theme',
    '@deepseek-ai/dsh-client-ui-renderer',
    '@deepseek-ai/dsh-client-ui-settings',
  ]) {
    if (!injection.includes(dependency)) issues.push(`${label}: package.json dsh.client.inject misses ${dependency}`);
  }
  const filesField = manifest.files;
  if (
    !Array.isArray(filesField) ||
    !['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'].every((entry) => filesField.includes(entry))
  ) {
    issues.push(`${label}: package.json "files" does not ship lib, patch, README and LICENSE`);
  }

  const patch = contents.get(`${dir}/cordis.patch.yml`) ?? '';
  if (
    !patch.includes('- insert:') ||
    !patch.includes(`id: ${dshMenuRowId()}`) ||
    !patch.includes(`name: ${packageName}`)
  ) {
    issues.push(`${label}: cordis.patch.yml does not insert row ${dshMenuRowId()}`);
  }

  const host = contents.get(`${dir}/lib/index.js`) ?? '';
  if (!host.includes('export function apply')) issues.push(`${label}: lib/index.js does not export apply`);

  const readme = contents.get(`${dir}/README.md`) ?? '';
  if (!readme.includes(`dsh plugin --profile web remove ${packageName}`)) {
    issues.push(`${label}: README misses the remove command`);
  }

  for (const flavor of DSH_MENU_FLAVORS) {
    const tokens = buildFlavorTokens(flavor.id);
    const keys = Object.keys(tokens).sort();
    const frozen = [...DSH_TOKENS].sort();
    const missing = frozen.filter((token) => !keys.includes(token));
    const extra = keys.filter((token) => !frozen.includes(token as (typeof frozen)[number]));
    if (missing.length > 0 || extra.length > 0) {
      issues.push(
        `${label} ${flavor.id}: token coverage mismatch — ` +
          `${missing.length} missing${missing.length ? ` (${missing.slice(0, 10).join(', ')})` : ''}, ` +
          `${extra.length} extra${extra.length ? ` (${extra.slice(0, 10).join(', ')})` : ''}`,
      );
    }
    for (const token of DSH_TOKENS) {
      if (!isDshColorValue(tokens[token])) {
        issues.push(`${label} ${flavor.id}: ${token} has an unsupported value ${tokens[token]}`);
      }
    }
    checkDshModeContrast(tokens, issues, `${label} ${flavor.id}`);
  }

  const client = contents.get(`${dir}/lib/client.js`);
  if (client !== undefined) {
    checkDshMenuBundle(client, packageName, issues);
    checkDshMenuPersistence(client, packageName, issues);
  }
}
