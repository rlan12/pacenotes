import { Text, type TextProps } from 'react-native';

import { type TypeVariant, type } from '@/theme';

export type TxtProps = TextProps & {
  variant?: TypeVariant;
  color?: string;
  align?: 'left' | 'center' | 'right';
};

/** Text with the app's type scale applied. */
export function Txt({ variant = 'body', color, align, style, ...rest }: TxtProps) {
  return (
    <Text
      {...rest}
      style={[type[variant], color ? { color } : null, align ? { textAlign: align } : null, style]}
    />
  );
}
