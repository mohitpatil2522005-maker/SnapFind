'use client'

import type { ReactNode } from 'react'
import { FolderPlus, ImageOff, SearchX, Sparkles, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { FilterBar } from '@/components/search/filter-bar'
import { ImageCard } from '@/components/library/image-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { ImageRecord, SearchFilters } from '@/lib/types'
import type { View } from '@/components/layout/app-sidebar'

interface LibraryViewProps {
  view: Exclude<View, 'settings'>
  images: ImageRecord[]
  query: string
  filters: SearchFilters
  onFiltersChange: (filters: SearchFilters) => void
  folders: string[]
  onOpen: (image: ImageRecord) => void
  onToggleFavorite: (id: string) => void
  loading: boolean
}

const viewMeta: Record<Exclude<View, 'settings'>, { title: string; subtitle: string }> = {
  library: {
    title: 'Your library',
    subtitle: 'Every image, searchable by the words inside it.'
  },
  recent: {
    title: 'Recently added',
    subtitle: 'The newest images you imported, all in one place.'
  },
  favorites: {
    title: 'Favorites',
    subtitle: 'The images you pinned for quick access.'
  }
}

export function LibraryView({
  view,
  images,
  query,
  filters,
  onFiltersChange,
  folders,
  onOpen,
  onToggleFavorite,
  loading
}: LibraryViewProps) {
  const meta = viewMeta[view]

  return (
    <div className='mx-auto w-full max-w-7xl space-y-6'>
      <div className='flex flex-wrap items-end justify-between gap-4'>
        <div className='space-y-1'>
          <div className='flex items-center gap-2'>
            <h1 className='text-2xl font-semibold tracking-tight'>{meta.title}</h1>
            <Badge variant='secondary' className='h-5 px-1.5 text-[10px]'>
              {images.length}
            </Badge>
          </div>
          <p className='text-muted-foreground text-sm'>{meta.subtitle}</p>
        </div>
        <div className='flex items-center gap-2'>
          <Button
            variant='outline'
            onClick={() => toast.success('Folder picker opened (demo)')}
            className='gap-2'
          >
            <FolderPlus className='size-4' />
            Add folder
          </Button>
          <Button
            onClick={() => toast.success('Import started — 16 images queued for OCR (demo)')}
            className='gap-2'
          >
            <Upload className='size-4' />
            Import images
          </Button>
        </div>
      </div>

      {view === 'library' && (
        <div className='grid gap-3 sm:grid-cols-3'>
          <StatsCard
            icon={<ImageOff className='size-4' />}
            label='Images indexed'
            value='1,248'
            hint='of 1,000 on Free plan'
          />
          <StatsCard
            icon={<Sparkles className='size-4' />}
            label='OCR coverage'
            value='96.4%'
            hint='1,203 images with text'
          />
          <StatsCard
            icon={<SearchX className='size-4' />}
            label='Searches today'
            value='18'
            hint='avg. 42 ms per search'
          />
        </div>
      )}

      <FilterBar
        filters={filters}
        onChange={onFiltersChange}
        folders={folders}
        resultCount={images.length}
      />

      {loading ? (
        <div className='grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'>
          {Array.from({ length: 8 }).map((_, index) => (
            <Card key={index} className='overflow-hidden py-0'>
              <Skeleton className='aspect-[4/3] w-full rounded-none' />
              <div className='space-y-2 p-4'>
                <Skeleton className='h-4 w-3/4' />
                <Skeleton className='h-3 w-full' />
                <Skeleton className='h-3 w-1/2' />
              </div>
            </Card>
          ))}
        </div>
      ) : images.length === 0 ? (
        <Card className='flex min-h-72 flex-col items-center justify-center gap-3 border-dashed p-10 text-center'>
          <div className='bg-muted flex size-12 items-center justify-center rounded-full'>
            <SearchX className='text-muted-foreground size-5' />
          </div>
          <div className='space-y-1'>
            <h2 className='font-semibold'>No matching images</h2>
            <p className='text-muted-foreground max-w-sm text-sm'>
              Try a different word, clear a filter, or import more images into your library.
            </p>
          </div>
          <Button
            variant='outline'
            size='sm'
            onClick={() =>
              onFiltersChange({ folder: null, source: null, confidenceMin: 0, dateFrom: null })
            }
          >
            Clear filters
          </Button>
        </Card>
      ) : (
        <div className='grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'>
          {images.map((image) => (
            <ImageCard
              key={image.id}
              image={image}
              query={query}
              onOpen={onOpen}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function StatsCard({
  icon,
  label,
  value,
  hint
}: {
  icon: ReactNode
  label: string
  value: string
  hint: string
}) {
  return (
    <Card className='gap-0 p-4 shadow-none'>
      <div className='flex items-center gap-2'>
        <span className='text-muted-foreground [&_svg]:size-3.5'>{icon}</span>
        <span className='text-muted-foreground text-xs font-medium'>{label}</span>
      </div>
      <p className='mt-2 text-2xl font-semibold tracking-tight'>{value}</p>
      <p className='text-muted-foreground mt-0.5 text-[11px]'>{hint}</p>
    </Card>
  )
}
