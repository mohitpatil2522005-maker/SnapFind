import type { ReactNode } from 'react'
import { Geist, Geist_Mono } from 'next/font/google'
import type { Metadata } from 'next'

import { AppProviders } from '@/components/providers/app-providers'
import { cn } from '@/lib/utils'

import './globals.css'

const fontSans = Geist({ subsets: ['latin'], variable: '--font-sans' })
const fontMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: {
    default: 'SnapFind — Search the text inside your images',
    template: '%s · SnapFind'
  },
  description:
    'Local-first OCR image search. Find any screenshot, receipt or photo by the words inside it.'
}

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html lang='en' suppressHydrationWarning className={cn(fontSans.variable, fontMono.variable)}>
    <body className='min-h-screen bg-background font-sans text-foreground antialiased'>
      <AppProviders attribute='class' defaultTheme='system' enableSystem disableTransitionOnChange>
        {children}
      </AppProviders>
    </body>
  </html>
)

export default RootLayout
