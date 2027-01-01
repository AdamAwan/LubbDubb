import { useContext, type JSX, type ReactNode } from 'react';
import {
  createTheme,
  MantineContext,
  MantineProvider,
  Paper,
  Title,
  type CSSVariablesResolver,
  type MantineColorsTuple,
  type VariantColorsResolver,
} from '@mantine/core';
import { Tag } from './tag.js';

// → docs/spec/look.md#the-component-library

const HUE: Record<string, string> = {
  red: 'var(--cn-red)',
  amber: 'var(--cn-amber)',
  green: 'var(--cn-green)',
  blue: 'var(--cn-accent)',
  violet: 'var(--cn-violet)',
  tone: 'var(--tone, var(--cn-fg-dim))',
};

const mix = (hue: string, share: number, ground: string): string =>
  `color-mix(in srgb, ${hue} ${String(share)}%, ${ground})`;

const CLEAR = '1px solid transparent';

const variantColors: VariantColorsResolver = ({ variant, color }) => {
  const hue = HUE[color ?? 'tone'];
  if (variant === 'filled')
    return hue === undefined
      ? {
          background: 'var(--accent)',
          hover: mix('var(--accent)', 88, 'var(--cn-fg)'),
          color: 'var(--on-warm)',
          border: CLEAR,
        }
      : { background: hue, hover: mix(hue, 88, 'var(--cn-fg)'), color: 'var(--cn-on-accent)', border: CLEAR };
  const ink = hue ?? HUE.tone!;
  if (variant === 'light')
    return {
      background: mix(ink, 14, 'var(--cn-panel)'),
      hover: mix(ink, 22, 'var(--cn-panel)'),
      color: mix(ink, 66, 'var(--cn-fg)'),
      border: CLEAR,
    };
  if (variant === 'strong')
    return {
      background: mix(ink, 28, 'var(--cn-panel)'),
      hover: mix(ink, 34, 'var(--cn-panel)'),
      color: mix(ink, 48, 'var(--cn-fg)'),
      border: CLEAR,
    };
  if (variant === 'outline')
    return {
      background: 'transparent',
      hover: mix(ink, 14, 'var(--cn-panel)'),
      color: mix(ink, 80, 'var(--cn-fg)'),
      border: `1px solid ${mix(ink, 40, 'var(--cn-panel)')}`,
    };
  if (variant === 'subtle')
    return { background: 'transparent', hover: 'var(--cn-hover)', color: 'var(--cn-fg-dim)', border: CLEAR };
  return {
    background: 'var(--cn-panel-2)',
    hover: 'var(--cn-hover)',
    color: 'var(--cn-fg)',
    border: '1px solid var(--cn-line-hi)',
  };
};

const ramp = (value: string): MantineColorsTuple =>
  Array.from({ length: 10 }, () => value) as unknown as MantineColorsTuple;

const theme = createTheme({
  primaryColor: 'accent',
  colors: { accent: ramp('var(--accent)'), ...Object.fromEntries(Object.entries(HUE).map(([k, v]) => [k, ramp(v)])) },
  variantColorResolver: variantColors,
  fontFamily: 'var(--cn-ui)',
  fontFamilyMonospace: 'var(--cn-mono)',
  headings: { fontFamily: 'var(--cn-ui)', fontWeight: '600' },
  fontSizes: { xs: '11px', sm: '12px', md: '14px', lg: '16px', xl: '22px' },
  spacing: { xs: '8px', sm: '12px', md: '16px', lg: '24px', xl: '32px' },
  radius: { sm: 'var(--r-sm)', md: 'var(--r-md)', lg: 'var(--cn-r)' },
  defaultRadius: 'md',
});

const SURFACES = {
  '--mantine-color-body': 'var(--cn-panel)',
  '--mantine-color-text': 'var(--cn-fg)',
  '--mantine-color-bright': 'var(--cn-fg)',
  '--mantine-color-dimmed': 'var(--cn-fg-dim)',
  '--mantine-color-placeholder': 'var(--cn-fg-faint)',
  '--mantine-color-anchor': 'var(--cn-blue-ink)',
  '--mantine-color-error': 'var(--cn-red)',
  '--mantine-color-default': 'var(--cn-panel-2)',
  '--mantine-color-default-hover': 'var(--cn-hover)',
  '--mantine-color-default-color': 'var(--cn-fg)',
  '--mantine-color-default-border': 'var(--cn-line)',
  '--mantine-color-disabled': 'var(--cn-panel-2)',
  '--mantine-color-disabled-color': 'var(--cn-fg-faint)',
  '--mantine-color-disabled-border': 'var(--cn-line)',
  '--mantine-color-dark-4': 'var(--cn-line)',
  '--mantine-color-dark-5': 'var(--cn-track)',
  '--mantine-color-dark-6': 'var(--cn-panel-2)',
  '--mantine-color-dark-7': 'var(--cn-panel)',
  '--mantine-color-dark-8': 'var(--cn-bg)',
};

const cssVariables: CSSVariablesResolver = () => ({ variables: {}, dark: SURFACES, light: SURFACES });

/** The library's setup. `root` is the app's, which writes the variables; nested, it is nothing. */
export function Kit({ root = false, children }: { root?: boolean; children: ReactNode }): JSX.Element {
  const inside = useContext(MantineContext) !== null;
  if (inside) return <>{children}</>;
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariables}
      forceColorScheme="dark"
      withCssVariables={root}
      deduplicateCssVariables={false}
      withStaticClasses={false}
      withGlobalClasses={false}
    >
      {children}
    </MantineProvider>
  );
}

/** A card: one ground, one line, one corner. */
export function Card({
  className,
  label,
  children,
}: {
  className?: string;
  label?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <Kit>
      <Paper component="section" withBorder radius="lg" className={className} aria-label={label}>
        {children}
      </Paper>
    </Kit>
  );
}

/** A card's heading row: its name, how many it holds, a quiet note, and its controls at the right. */
export function CardHead({
  title,
  count,
  note,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}): JSX.Element {
  return (
    <Kit>
      <div className="kit-head">
        <Title order={3} fz="md">
          {title}
        </Title>
        {count !== undefined && <Tag>{count}</Tag>}
        {note !== undefined && <span className="kit-note">{note}</span>}
        {children !== undefined && <span className="kit-acts">{children}</span>}
      </div>
    </Kit>
  );
}
