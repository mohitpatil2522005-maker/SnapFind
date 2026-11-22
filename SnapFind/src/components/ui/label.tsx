//! Label component — Radix UI primitive wrapper.

import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';
import { cn } from '@/lib/utils/cn';

interface LabelProps
  extends React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> {}

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  function Label(props, ref) {
    const { className, ...rest } = props;
    return (
      <LabelPrimitive.Root
        ref={ref}
        className={cn(
          'px-2 py-1.5 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
          className
        )}
        {...rest}
      />
    );
  }
);
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };