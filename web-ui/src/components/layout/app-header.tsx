'use client'

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { Menu, Moon, Search, Sun, X } from 'lucide-react'
import { toast } from 'sonner'

import { AppSidebar, type View } from '@/components/layout/app-sidebar'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface AppHeaderProps {
  query: string
  onQueryChange: (query: string) => void
  view: View
  onNavigate: (view: View) => void
  folders: string[]
  activeFolder: string | null
  onFolderChange: (folder: string | null) => void
  onOpenCommand: () => void
}

export function AppHeader({
  query,
  onQueryChange,
  view,
  onNavigate,
  folders,
  activeFolder,
  onFolderChange,
  onOpenCommand
}: AppHeaderProps) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const isDark = mounted && resolvedTheme === 'dark'
  const toggleTheme = () => setTheme(isDark ? 'light' : 'dark')

  return (
    <header className='bg-background/80 sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b px-4 backdrop-blur-md lg:px-6'>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant='ghost' size='icon' className='lg:hidden' aria-label='Open navigation'>
            <Menu className='size-5' />
          </Button>
        </SheetTrigger>
        <SheetContent side='left' className='w-64 p-0'>
          <SheetTitle className='sr-only'>Navigation</SheetTitle>
          <AppSidebar
            view={view}
            onNavigate={onNavigate}
            folders={folders}
            activeFolder={activeFolder}
            onFolderChange={onFolderChange}
            onOpenCommand={onOpenCommand}
            className='border-none'
          />
        </SheetContent>
      </Sheet>

      <div className='relative w-full max-w-xl'>
        <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2' />
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onQueryChange('')
          }}
          placeholder='Search the text inside your images…'
          className='h-9 pl-9 pr-20 shadow-none'
          aria-label='Search images by text'
        />
        {query ? (
          <button
            type='button'
            onClick={() => onQueryChange('')}
            aria-label='Clear search'
            className='text-muted-foreground hover:text-foreground absolute top-1/2 right-9 -translate-y-1/2'
          >
            <X className='size-4' />
          </button>
        ) : (
          <button
            type='button'
            onClick={onOpenCommand}
            aria-label='Open command palette'
            className='absolute top-1/2 right-2.5 -translate-y-1/2'
          >
            <Kbd className='px-1.5 py-0.5 text-[10px]'>⌘ K</Kbd>
          </button>
        )}
      </div>

      <div className='ml-auto flex items-center gap-1.5'>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant='ghost' size='icon' onClick={toggleTheme} aria-label='Toggle theme'>
              {isDark ? <Sun className='size-4' /> : <Moon className='size-4' />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Toggle theme</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant='ghost' size='icon' className='rounded-full' aria-label='Account menu'>
              <Avatar className='size-7'>
                <AvatarFallback className='bg-primary text-primary-foreground text-[11px] font-semibold'>
                  MS
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-56'>
            <DropdownMenuLabel>
              <div className='flex flex-col'>
                <span className='text-sm'>Mohit Sharma</span>
                <span className='text-muted-foreground text-xs font-normal'>mohit@example.com</span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onNavigate('settings')}>Settings</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toast.success('All changes are saved locally')}>
              Sync now
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => toast('Signed out of the demo')}>Log out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
