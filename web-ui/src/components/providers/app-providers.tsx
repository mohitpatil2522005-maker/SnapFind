'use client'

import type { ComponentProps, ReactNode } from 'react'
import { ThemeProvider as NextThemesProvider } from 'next-themes'

import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'

const AppProviders = ({ children, ...props }: ComponentProps<typeof NextThemesProvider>) => (
  <NextThemesProvider {...props}>
    <TooltipProvider delayDuration={200}>
      {children}
      <Toaster position='bottom-right' richColors closeButton />
    </TooltipProvider>
  </NextThemesProvider>
)

export { AppProviders }

export function ProvidersOnly({ children }: { children: ReactNode }) {
  return <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
}
