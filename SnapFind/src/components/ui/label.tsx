//! Label component — simple HTML label with standard styling.

import * as React from 'react';
import { cn } from '@/lib/utils/cn';

interface LabelProps
  extends React.LabelHTMLAttributes<HTMLLabelElement> {}

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  function Label({ className, ...props }, ref) {
    return (
      <label
        ref={ref}
        className={cn(
          'px-2 py-1.5 text-sm font-medium leading-none',
          className
        )}
        {...props}
      />
    );
  }
);
Label.displayName = 'Label';

export { Label };