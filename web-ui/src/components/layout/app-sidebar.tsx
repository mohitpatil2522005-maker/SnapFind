'use client'

import {
  Clock3,
  Command,
  FolderClosed,
  LayoutGrid,
  Plus,
  ScanSearch,
  Settings2,
  Sparkles,
  Star
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type View = 'library' | 'recent' | 'favorites' | 'settings'

interface AppSidebarProps {
  view: View
  onNavigate: (view: View) => void
  folders: string[]
  activeFolder: string | null
  onFolderChange: (folder: string | null) => void
  onOpenCommand: () => void
  className?: string
}

const navItems: { id: View; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'library', label: 'Library', icon: LayoutGrid },
  { id: 'recent', label: 'Recent', icon: Clock3 },
  { id: 'favorites', label: 'Favorites', icon: Star },
  { id: 'settings', label: 'Settings', icon: Settings2 }
]

export function AppSidebar({
  view,
  onNavigate,
  folders,
  activeFolder,
  onFolderChange,
  onOpenCommand,
  className
}: AppSidebarProps) {
  return (
    <aside className={cn('flex h-full w-64 flex-col border-r bg-card', className)}>
      <div className='flex h-16 shrink-0 items-center gap-2.5 px-5'>
        <div className='flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm'>
          <ScanSearch className='size-4.5' />
        </div>
        <div className='flex flex-col leading-none'>
          <span className='text-sm font-semibold tracking-tight'>SnapFind</span>
          <span className='text-muted-foreground mt-1 text-[10px] font-medium tracking-wide uppercase'>
            Local-first OCR
          </span>
        </div>
      </div>

      <div className='px-3 pb-2'>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='outline'
              className='h-9 w-full justify-start gap-2 border-dashed'
              onClick={onOpenCommand}
            >
              <Command className='size-4' />
              <span>Quick search</span>
              <kbd className='bg-muted text-muted-foreground ml-auto rounded px-1.5 py-0.5 font-mono text-[10px]'>
                ⌘K
              </kbd>
            </Button>
          </TooltipTrigger>
          <TooltipContent side='right'>Open the command palette</TooltipContent>
        </Tooltip>
      </div>

      <ScrollArea className='min-h-0 flex-1'>
        <nav className='px-3 py-2'>
          <p className='text-muted-foreground mb-2 px-3 text-[11px] font-semibold tracking-wider uppercase'>
            Workspace
          </p>
          <div className='space-y-1'>
            {navItems.map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  type='button'
                  onClick={() => onNavigate(item.id)}
                  className={cn(
                    'hover:bg-accent hover:text-accent-foreground flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'
                  )}
                >
                  <Icon className={cn('size-4', active && 'text-primary')} />
                  {item.label}
                  {item.id === 'favorites' && (
                    <span className='bg-muted text-muted-foreground ml-auto rounded px-1.5 py-0.5 text-[10px]'>
                      4
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <Separator className='my-4' />

          <div className='mb-2 flex items-center justify-between px-3'>
            <p className='text-muted-foreground text-[11px] font-semibold tracking-wider uppercase'>
              Folders
            </p>
            <Button variant='ghost' size='icon-sm' aria-label='Add folder'>
              <Plus className='size-3.5' />
            </Button>
          </div>
          <div className='space-y-0.5'>
            <button
              type='button'
              onClick={() => onFolderChange(null)}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                activeFolder === null
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent/60'
              )}
            >
              <FolderClosed className='size-4' />
              All folders
            </button>
            {folders.map((folder) => (
              <button
                key={folder}
                type='button'
                onClick={() => onFolderChange(folder)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                  activeFolder === folder
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60'
                )}
              >
                <FolderClosed className='size-4 opacity-70' />
                <span className='truncate'>{folder}</span>
              </button>
            ))}
          </div>
        </nav>
      </ScrollArea>

      <div className='border-t p-3'>
        <div className='bg-muted/60 rounded-lg border p-3'>
          <div className='flex items-center gap-2'>
            <Sparkles className='size-4 text-primary' />
            <span className='text-xs font-semibold'>Free plan</span>
            <span className='text-muted-foreground ml-auto text-[10px]'>248 / 1,000</span>
          </div>
          <Progress value={24.8} className='mt-3 h-1.5' />
          <Button size='sm' className='mt-3 w-full'>
            Upgrade to Plus
          </Button>
        </div>
      </div>
    </aside>
  )
}
