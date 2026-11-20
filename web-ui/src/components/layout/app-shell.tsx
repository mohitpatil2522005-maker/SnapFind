'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  Clock3,
  FolderPlus,
  LayoutGrid,
  Moon,
  Search,
  Settings2,
  Sparkles,
  Star,
  Sun
} from 'lucide-react'
import { toast } from 'sonner'

import { AppHeader } from '@/components/layout/app-header'
import { AppSidebar, type View } from '@/components/layout/app-sidebar'
import { ImageDetailDialog } from '@/components/detail/image-detail-dialog'
import { LibraryView } from '@/components/library/library-view'
import { SettingsView } from '@/components/settings/settings-view'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { useDebounce } from '@/hooks/use-debounce'
import { mockFolders, mockImages } from '@/lib/mock-data'
import { searchImages } from '@/lib/search'
import { DEFAULT_FILTERS, type SearchFilters } from '@/lib/types'

export function AppShell() {
  const { resolvedTheme, setTheme } = useTheme()

  const [view, setView] = useState<View>('library')
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS)
  const [images, setImages] = useState(mockImages)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([
    'wifi password',
    'invoice',
    'boarding pass'
  ])

  const debouncedQuery = useDebounce(query, 150)
  const loading = query !== debouncedQuery

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommandOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const term = debouncedQuery.trim()
    if (term.length >= 3) {
      setRecentSearches((previous) =>
        [term, ...previous.filter((item) => item !== term)].slice(0, 5)
      )
    }
  }, [debouncedQuery])

  const baseImages = useMemo(() => {
    if (view === 'favorites') return images.filter((image) => image.favorite)
    if (view === 'recent')
      return [...images].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8)
    return images
  }, [images, view])

  const results = useMemo(
    () => searchImages(baseImages, debouncedQuery, filters),
    [baseImages, debouncedQuery, filters]
  )

  const selectedImage = images.find((image) => image.id === selectedId) ?? null

  const toggleFavorite = (id: string) => {
    setImages((previous) =>
      previous.map((image) =>
        image.id === id ? { ...image, favorite: !image.favorite } : image
      )
    )
  }

  const openImage = (image: (typeof images)[number]) => {
    setSelectedId(image.id)
    setDetailOpen(true)
  }

  const navigate = (next: View) => {
    setView(next)
    setCommandOpen(false)
  }

  const runSearch = (term: string) => {
    setQuery(term)
    setView('library')
    setCommandOpen(false)
  }

  return (
    <div className='bg-background flex min-h-screen w-full'>
      <AppSidebar
        view={view}
        onNavigate={navigate}
        folders={mockFolders}
        activeFolder={filters.folder}
        onFolderChange={(folder) => setFilters((previous) => ({ ...previous, folder }))}
        onOpenCommand={() => setCommandOpen(true)}
        className='sticky top-0 hidden h-screen lg:flex'
      />

      <div className='flex min-w-0 flex-1 flex-col'>
        <AppHeader
          query={query}
          onQueryChange={setQuery}
          view={view}
          onNavigate={navigate}
          folders={mockFolders}
          activeFolder={filters.folder}
          onFolderChange={(folder) => setFilters((previous) => ({ ...previous, folder }))}
          onOpenCommand={() => setCommandOpen(true)}
        />

        <main className='flex-1 px-4 py-6 lg:px-8'>
          {view === 'settings' ? (
            <SettingsView />
          ) : (
            <LibraryView
              view={view}
              images={results}
              query={debouncedQuery}
              filters={filters}
              onFiltersChange={setFilters}
              folders={mockFolders}
              onOpen={openImage}
              onToggleFavorite={toggleFavorite}
              loading={loading}
            />
          )}
        </main>
      </div>

      <ImageDetailDialog
        image={selectedImage}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onToggleFavorite={toggleFavorite}
      />

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen} title='Command palette'>
        <CommandInput placeholder='Type a command or search recent text…' />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          {recentSearches.length > 0 && (
            <CommandGroup heading='Recent searches'>
              {recentSearches.map((term) => (
                <CommandItem key={term} value={`search ${term}`} onSelect={() => runSearch(term)}>
                  <Search className='size-4' />
                  {term}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading='Actions'>
            <CommandItem value='go to library' onSelect={() => navigate('library')}>
              <LayoutGrid /> Go to library
            </CommandItem>
            <CommandItem value='go to recent' onSelect={() => navigate('recent')}>
              <Clock3 /> Recently added
            </CommandItem>
            <CommandItem value='go to favorites' onSelect={() => navigate('favorites')}>
              <Star /> Favorites
            </CommandItem>
            <CommandItem value='open settings' onSelect={() => navigate('settings')}>
              <Settings2 /> Settings
            </CommandItem>
            <CommandItem
              value='toggle theme'
              onSelect={() => {
                setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
                setCommandOpen(false)
              }}
            >
              {resolvedTheme === 'dark' ? <Sun /> : <Moon />} Toggle theme
            </CommandItem>
            <CommandItem
              value='import images'
              onSelect={() => {
                setCommandOpen(false)
                toast.success('Import started — 16 images queued for OCR (demo)')
              }}
            >
              <FolderPlus /> Import images
            </CommandItem>
            <CommandItem
              value='upgrade plan'
              onSelect={() => {
                setCommandOpen(false)
                navigate('settings')
                toast.info('Open the Account tab to see plans')
              }}
            >
              <Sparkles /> Upgrade plan
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  )
}
