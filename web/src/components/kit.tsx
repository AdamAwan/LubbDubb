import type { ComponentProps, JSX, ReactNode } from 'react';
import {
  Badge,
  Button as MantineButton,
  createTheme,
  MantineProvider,
  type CSSVariablesResolver,
  type MantineColorsTuple,
  type VariantColorsResolver,
} from '@mantine/core';
import { BareButton, type Usage } from './button.js';

// → docs/spec/look.md#the-component-library

type KitTone = 'red' | 'amber' | 'green' | 'grey';

const HUE: Record<string, string> = {
  red: 'var(--cn-red)',
  amber: 'var(--cn-amber)',
  green: 'var(--cn-green)',
  grey: 'var(--cn-fg-dim)',
};

const mix = (hue: string, share: number, ground: string): string =>
  `color-mix(in srgb, ${hue} ${String(share)}%, ${ground})`;

const variantColors: VariantColorsResolver = ({ variant, color }) => {
  if (variant === 'filled')
    return {
      background: 'var(--accent)',
      hover: mix('var(--accent)', 88, 'var(--cn-fg)'),
      color: 'var(--on-warm)',
      border: '1px solid transparent',
    };
  if (variant === 'light') {
    const hue = HUE[color ?? 'grey'] ?? HUE.grey!;
    return {
      background: mix(hue, 20, 'var(--cn-panel)'),
      hover: mix(hue, 28, 'var(--cn-panel)'),
      color: mix(hue, 60, 'var(--cn-fg)'),
      border: '1px solid transparent',
    };
  }
  return {
    background: 'var(--cn-panel-2)',
    hover: 'var(--cn-hover)',
    color: 'var(--cn-fg)',
    border: '1px solid var(--cn-line-hi)',
  };
};

const accent = Array.from({ length: 10 }, () => 'var(--accent)') as unknown as MantineColorsTuple;

const theme = createTheme({
  primaryColor: 'accent',
  colors: { accent },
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
  '--mantine-color-dimmed': 'var(--cn-fg-dim)',
  '--mantine-color-default-border': 'var(--cn-line)',
  '--mantine-color-dark-4': 'var(--cn-line)',
};

const cssVariables: CSSVariablesResolver = () => ({ variables: {}, dark: SURFACES, light: SURFACES });

export function Kit({ children }: { children: ReactNode }): JSX.Element {
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariables}
      forceColorScheme="dark"
      deduplicateCssVariables={false}
      withStaticClasses={false}
      withGlobalClasses={false}
    >
      {children}
    </MantineProvider>
  );
}

/** A button from the library. `primary` is the one act the page most wants pressed. */
export function KitButton({
  primary = false,
  children,
  ...rest
}: { primary?: boolean; children: ReactNode } & Usage &
  Pick<ComponentProps<'button'>, 'className' | 'onClick'>): JSX.Element {
  return (
    <MantineButton component={BareButton} variant={primary ? 'filled' : 'default'} h={32} px="sm" fz="sm" {...rest}>
      {children}
    </MantineButton>
  );
}

/** A state worth noticing, as a soft pill in the words' own case. */
export function Pill({ tone = 'grey', children }: { tone?: KitTone; children: ReactNode }): JSX.Element {
  return (
    <Badge variant="light" color={tone} tt="none" fw={600} fz="xs" maw="100%">
      {children}
    </Badge>
  );
}
