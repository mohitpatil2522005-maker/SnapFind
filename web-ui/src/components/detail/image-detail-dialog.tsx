'use client'

import { Check, Copy, ExternalLink, FolderOpen, Star } from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { highlightParts, makeSnippet } from '@/lib/highlight'
import type { ImageRecord } from '@/lib/types'
import { cn } from '@/lib/utils'
import { formatRelativeDate } from '@/components/library/image-card'

interface ImageDetailDialogProps {
  image: ImageRecord | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onToggleFavorite: (id: string) => void
}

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

export function ImageDetailDialog({
  image,
  open,
  onOpenChange,
  onToggleFavorite
}: ImageDetailDialogProps) {
  if (!image) return null

  const parts = highlightParts(image.fullText, '')

  const copyText = async () => {
    await navigator.clipboard.writeText(image.fullText)
    toast.success('Extracted text copied to clipboard')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='max-h-[90vh] max-w-5xl gap-0 overflow-hidden p-0'>
        <div className='grid max-h-[90vh] md:grid-cols-[1.05fr_1fr]'>
          <div
            className={cn(
              'from-foreground/5 relative hidden min-h-96 items-center justify-center bg-gradient-to-br p-8 md:flex',
              TONES[image.tone % TONES.length]
            )}
          >
            <div className='bg-background/85 ring-border/50 flex aspect-[4/3] w-[88%] flex-col justify-center gap-2.5 rounded-sm p-7 shadow-lg ring-1 backdrop-blur-[3px]'>
              {image.fullText
                .split(/\n|(?<=\.)\s+/)
                .slice(0, 7)
                .map((line, index) => (
                  <div
                    key={index}
                    className={cn(
                      'bg-foreground/20 h-2 rounded-full',
                      index % 3 === 0 ? 'w-4/5' : index % 3 === 1 ? 'w-11/12' : 'w-2/3'
                    )}
                  />
                ))}
            </div>
            <Badge className='absolute bottom-4 left-4 bg-background/85 text-foreground backdrop-blur-sm'>
              {image.width} × {image.height}
            </Badge>
          </div>

          <div className='flex min-h-0 flex-col'>
            <DialogHeader className='shrink-0 space-y-2 border-b p-5 text-left'>
              <div className='flex items-start gap-3'>
                <div className='min-w-0 flex-1'>
                  <DialogTitle className='truncate text-base font-semibold'>{image.name}</DialogTitle>
                  <DialogDescription className='mt-1 flex items-center gap-2 text-xs'>
                    <FolderOpen className='size-3' />
                    {image.folder} · {formatRelativeDate(image.createdAt)}
                  </DialogDescription>
                </div>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label='Toggle favorite'
                  onClick={() => onToggleFavorite(image.id)}
                >
                  <Star
                    className={cn(
                      'size-4',
                      image.favorite && 'fill-amber-400 text-amber-500'
                    )}
                  />
                </Button>
              </div>
              <div className='flex flex-wrap gap-2'>
                <Badge variant='secondary' className='text-[10px]'>
                  {image.engine}
                </Badge>
                <Badge variant='outline' className='text-[10px]'>
                  {image.languages.join(', ')}
                </Badge>
                <Badge variant='outline' className='text-[10px]'>
                  {image.wordCount} words
                </Badge>
              </div>
            </DialogHeader>

            <Tabs defaultValue='text' className='flex min-h-0 flex-1 flex-col'>
              <div className='shrink-0 px-5 pt-4'>
                <TabsList className='grid w-full grid-cols-2'>
                  <TabsTrigger value='text'>Extracted text</TabsTrigger>
                  <TabsTrigger value='details'>Details</TabsTrigger>
                </TabsList>
              </div>

              <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>
                <TabsContent value='text' className='mt-0 space-y-3'>
                  <div className='bg-muted/50 rounded-lg border p-4 text-sm leading-7 whitespace-pre-wrap'>
                    {parts.map((part, index) =>
                      part.match ? (
                        <mark key={index} className='bg-primary/20 rounded px-0.5'>
                          {part.text}
                        </mark>
                      ) : (
                        <span key={index}>{part.text}</span>
                      )
                    )}
                  </div>
                  <p className='text-muted-foreground flex items-center gap-1.5 text-[11px]'>
                    <Check className='size-3' />
                    OCR completed with {image.engine} · {image.wordCount} words detected
                  </p>
                </TabsContent>

                <TabsContent value='details' className='mt-0'>
                  <dl className='divide-y text-sm'>
                    <DetailRow label='File name' value={image.name} />
                    <DetailRow label='Folder' value={image.folder} />
                    <DetailRow label='Source' value={image.source} />
                    <DetailRow label='MIME type' value={image.mimeType} />
                    <DetailRow label='Dimensions' value={`${image.width} × ${image.height}`} />
                    <DetailRow
                      label='File size'
                      value={`${(image.fileSize / 1024 / 1024).toFixed(2)} MB`}
                    />
                    <DetailRow label='OCR engine' value={image.engine} />
                    <DetailRow label='Languages' value={image.languages.join(', ')} />
                    <DetailRow label='Added' value={new Date(image.createdAt).toLocaleString()} />
                    <DetailRow label='Preview text' value={makeSnippet(image.fullText, '', 48)} />
                  </dl>
                </TabsContent>
              </div>
            </Tabs>

            <div className='shrink-0 space-y-2 border-t p-5'>
              <div className='flex items-center justify-between text-xs'>
                <span className='text-muted-foreground'>OCR confidence</span>
                <span className='font-medium'>{Math.round(image.confidence * 100)}%</span>
              </div>
              <Progress value={image.confidence * 100} className='h-1.5' />
              <Separator className='my-3' />
              <div className='flex gap-2'>
                <Button className='flex-1 gap-2' onClick={copyText}>
                  <Copy className='size-4' />
                  Copy text
                </Button>
                <Button
                  variant='outline'
                  className='gap-2'
                  onClick={() => toast.success('Opening file in your default app (demo)')}
                >
                  <ExternalLink className='size-4' />
                  Open file
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex items-start justify-between gap-6 py-2.5'>
      <dt className='text-muted-foreground shrink-0 text-xs'>{label}</dt>
      <dd className='text-right text-xs font-medium break-words'>{value}</dd>
    </div>
  )
}
