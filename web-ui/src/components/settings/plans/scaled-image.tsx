import { cn } from '@/lib/utils'

interface ScaledImageProps {
  imageUrl: string
  name: string
  size: number
  thumbnail?: boolean
  className?: string
}

export function ScaledImage({
  imageUrl,
  name,
  size,
  thumbnail = true,
  className = ''
}: ScaledImageProps) {
  const baseStyles = 'flex-shrink-0 rounded-md overflow-hidden bg-muted'
  const containerSize = size
  const [imageWidth, imageHeight] = thumbnail
    ? [size, size]
    : [size * 3, size * 2] // 3:2 aspect ratio for non-thumbnail

  const [firstError, setFirstError] = useState<Error | null>(null)
  const [imgLoaded, setImgLoaded] = useState(false)

  // Handle image load successfully
  const handleLoad = () => {
    setImgLoaded(true)
  }

  // Handle image error
  const handleError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    setFirstError(e.currentTarget.error)
    console.error('Failed to load image:', imageUrl)
  }

  // Fallback UI when image fails to load
  if (firstError) {
    return (
      <div
        className={cn(
          baseStyles,
          'flex items-center justify-center',
          className
        )}
        style={{ width: `${containerSize}px`, height: `${containerSize}px` }}
      >
        <span className="text-xs text-muted-foreground">Image</span>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2">
      <div
        className={cn(
          baseStyles,
          'flex items-center justify-center',
          !imgLoaded && 'animate-pulse',
          className
        )}
        style={{ width: `${containerSize}px`, height: `${containerSize}px` }}
      >
        <img
          src={imageUrl}
          alt={name}
          width={imageWidth}
          height={imageHeight}
          className="object-cover"
          onLoad={handleLoad}
          onError={handleError}
          onLoadStart={() => setImgLoaded(false)}
          style={{ width: thumbnail ? '100%' : `${imageWidth}px`, height: 'auto' }}
        />
      </div>
      {!thumbnail && (
        <div className="space-y-0.5">
          <p className="text-xs font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">{size}</p>
        </div>
      )}
    </div>
  )
}

import React, { useState } from 'react'
