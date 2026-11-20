'use client'

import { Camera, Download, FileImage, ScanText, Share2, Star } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { highlightParts, makeSnippet } from '@/lib/highlight'
import type { ImageRecord, Source } from '@/lib/types'
import { cn } from '@/lib/utils'

const TONES = [
  'from-sky-200 via-blue-300 to-indigo-400 dark:from-sky-950 dark:via-blue-900 dark:to-indigo-800',
  'from-amber-200 via-orange-300 to-rose-300 dark:from-amber-950 dark:via-orange-900 dark:to-rose-900',
  'from-emerald-200 via-teal-300 to-cyan-400 dark:from-emerald-950 dark:via-teal-900 dark:to-cyan-900',
  'from-violet-200 via-purple-300 to-fuchsia-300 dark:from-violet-950 dark:via-purple-900 dark:to-fuchsia-900',
  'from-slate-200 via-zinc-300 to-stone-400 dark:from-slate-900 dark:via-zinc-900 dark:to-stone-800',
  'from-pink-200 via-rose-300 to-orange-300 dark:from-pink-950 dark:via-rose-900 dark:to-orange-900',
  'from-lime-200 via-green-300 to-emerald-400 dark:from-lime-950 dark:via-green-900 dark:to-emerald-900',
  'from-indigo-200 via-blue-300 to-sky-400 dark:from-indigo-950 dark:via-blue-900 dark:to-sky-900'
]

const sourceIcons: Record<Source, typeof Camera> = {
  screenshot: ScanText,
  camera: Camera,
  import: FileImage,
  share: Share2,
  download: Download
}

export function formatRelativeDate(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 30) return `${Math.floor(days / 7)}w ago`
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(iso))
}

interface ImageCardProps {
  image: ImageRecord
  query: string
  onOpen: (image: ImageRecord) => void
  onToggleFavorite: (id: string) => void
}

export function ImageCard({ image, query, onOpen, onToggleFavorite }: ImageCardProps) {
  const SourceIcon = sourceIcons[image.source]
  const snippet = makeSnippet(image.fullText, query, 64)
  const parts = highlightParts(snippet, query)

  return (
    <Card
      className='group cursor-pointer overflow-hidden py-0 shadow-none transition-all hover:-translate-y-0.5 hover:shadow-md'
      onClick={() => onOpen(image)}
    >
      <div
        className={cn(
          'relative flex aspect-[4/3] items-end justify-center bg-gradient-to-br p-4',
          TONES[image.tone % TONES.length]
        )}
      >
        <div className='bg-background/75 ring-border/40 flex h-[72%] w-[86%] flex-col justify-center gap-1.5 rounded-sm p-3 ring-1 backdrop-blur-[2px]'>
          <div className='bg-foreground/25 h-1.5 w-3/5 rounded-full' />
          <div className='bg-foreground/20 h-1.5 w-11/12 rounded-full' />
          <div className='bg-foreground/20 h-1.5 w-4/5 rounded-full' />
          <div className='bg-foreground/15 mt-1 h-1.5 w-2/3 rounded-full' />
        </div>

        <Badge
          variant='secondary'
          className='bg-background/85 top-2.5 left-2.5 absolute gap-1 text-[10px] shadow-sm backdrop-blur-sm'
        >
          <SourceIcon className='size-3' />
          {image.source}
        </Badge>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='secondary'
              size='icon-sm'
              className='bg-background/85 top-2 right-2 absolute rounded-full shadow-sm backdrop-blur-sm'
              aria-label={image.favorite ? 'Remove from favorites' : 'Add to favorites'}
              onClick={(event) => {
                event.stopPropagation()
                onToggleFavorite(image.id)
              }}
            >
              <Star className={cn('size-3.5', image.favorite && 'fill-amber-400 text-amber-500')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{image.favorite ? 'Remove favorite' : 'Add to favorites'}</TooltipContent>
        </Tooltip>
      </div>

      <CardContent className='space-y-2 px-4 py-3.5'>
        <div className='flex items-start justify-between gap-2'>
          <p className='truncate text-sm font-medium' title={image.name}>
            {image.name}
          </p>
          <span className='text-muted-foreground shrink-0 text-[11px]'>
            {formatRelativeDate(image.createdAt)}
          </span>
        </div>
        <p className='text-muted-foreground line-clamp-2 min-h-8 text-xs leading-4'>
          {parts.map((part, index) =>
            part.match ? (
              <mark key={index} className='bg-primary/20 text-foreground rounded-sm px-0.5'>
                {part.text}
              </mark>
            ) : (
              <span key={index}>{part.text}</span>
            )
          )}
        </p>
        <div className='flex items-center justify-between gap-2'>
          <span className='text-muted-foreground truncate text-[11px]'>{image.folder}</span>
          <Badge
            variant='outline'
            className={cn(
              'shrink-0 text-[10px]',
              image.confidence >= 0.9
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'text-muted-foreground'
            )}
          >
            {Math.round(image.confidence * 100)}% OCR
          </Badge>
        </div>
      </CardContent>
    </Card>
  )
}
