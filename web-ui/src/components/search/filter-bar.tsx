'use client'

import { RotateCcw, SlidersHorizontal } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import type { SearchFilters, Source } from '@/lib/types'

interface FilterBarProps {
  filters: SearchFilters
  onChange: (filters: SearchFilters) => void
  folders: string[]
  resultCount: number
}

const sources: { value: Source; label: string }[] = [
  { value: 'screenshot', label: 'Screenshots' },
  { value: 'camera', label: 'Camera' },
  { value: 'import', label: 'Imports' },
  { value: 'share', label: 'Shared' },
  { value: 'download', label: 'Downloads' }
]

export function FilterBar({ filters, onChange, folders, resultCount }: FilterBarProps) {
  const activeCount =
    (filters.folder ? 1 : 0) +
    (filters.source ? 1 : 0) +
    (filters.confidenceMin > 0 ? 1 : 0) +
    (filters.dateFrom !== null ? 1 : 0)

  return (
    <div className='border-border/70 bg-card/60 rounded-lg border p-3'>
      <div className='flex flex-wrap items-end gap-3'>
        <div className='space-y-1.5'>
          <Label className='text-muted-foreground text-[11px] font-medium'>Folder</Label>
          <Select
            value={filters.folder ?? 'all'}
            onValueChange={(value) => onChange({ ...filters, folder: value === 'all' ? null : value })}
          >
            <SelectTrigger className='h-8 w-40'>
              <SelectValue placeholder='All folders' />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='all'>All folders</SelectItem>
              {folders.map((folder) => (
                <SelectItem key={folder} value={folder}>
                  {folder}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className='space-y-1.5'>
          <Label className='text-muted-foreground text-[11px] font-medium'>Source</Label>
          <Select
            value={filters.source ?? 'all'}
            onValueChange={(value) =>
              onChange({ ...filters, source: value === 'all' ? null : (value as Source) })
            }
          >
            <SelectTrigger className='h-8 w-36'>
              <SelectValue placeholder='Any source' />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='all'>Any source</SelectItem>
              {sources.map((source) => (
                <SelectItem key={source.value} value={source.value}>
                  {source.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className='space-y-1.5'>
          <Label className='text-muted-foreground text-[11px] font-medium'>Added within</Label>
          <Select
            value={String(filters.dateFrom ?? 'all')}
            onValueChange={(value) =>
              onChange({ ...filters, dateFrom: value === 'all' ? null : Number(value) })
            }
          >
            <SelectTrigger className='h-8 w-32'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='all'>Any time</SelectItem>
              <SelectItem value='7'>7 days</SelectItem>
              <SelectItem value='30'>30 days</SelectItem>
              <SelectItem value='90'>90 days</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className='min-w-52 flex-1 space-y-1.5'>
          <div className='flex items-center justify-between'>
            <Label className='text-muted-foreground text-[11px] font-medium'>Min. confidence</Label>
            <span className='text-muted-foreground font-mono text-[11px]'>
              {Math.round(filters.confidenceMin * 100)}%
            </span>
          </div>
          <Slider
            value={[filters.confidenceMin]}
            max={1}
            step={0.05}
            onValueChange={([value]) => onChange({ ...filters, confidenceMin: value })}
            aria-label='Minimum OCR confidence'
          />
        </div>

        <div className='flex items-center gap-2 pb-0.5'>
          {activeCount > 0 && (
            <Button
              variant='ghost'
              size='sm'
              className='text-muted-foreground h-8'
              onClick={() =>
                onChange({ folder: null, source: null, confidenceMin: 0, dateFrom: null })
              }
            >
              <RotateCcw className='size-3.5' />
              Reset
            </Button>
          )}
          <Badge variant='secondary' className='h-8 gap-1.5 px-2.5'>
            <SlidersHorizontal className='size-3' />
            {resultCount} {resultCount === 1 ? 'result' : 'results'}
          </Badge>
        </div>
      </div>
    </div>
  )
}
