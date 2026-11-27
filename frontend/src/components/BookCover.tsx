'use client';

import React, { useState } from 'react';

const PLACEHOLDER_COVER = '/book-cover-placeholder.svg';

interface BookCoverProps {
  coverImage?: string | null;
  isbn?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  width?: number;
  height?: number;
  loading?: 'eager' | 'lazy';
  onMouseEnter?: React.MouseEventHandler<HTMLImageElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLImageElement>;
}

export const BookCover: React.FC<BookCoverProps> = ({
  coverImage,
  isbn,
  alt,
  className,
  style,
  width = 400,
  height = 600,
  loading = 'lazy',
  onMouseEnter,
  onMouseLeave,
}) => {
  const identity = JSON.stringify([coverImage || '', isbn || '']);
  const [attemptState, setAttemptState] = useState({ identity, index: 0 });
  const sources = Array.from(
    new Set(
      [
        coverImage?.trim(),
        isbn?.trim()
          ? `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn.trim())}-L.jpg?default=false`
          : undefined,
        PLACEHOLDER_COVER,
      ].filter((source): source is string => Boolean(source))
    )
  );
  const attemptIndex = attemptState.identity === identity ? attemptState.index : 0;
  const sourceIndex = Math.min(attemptIndex, sources.length - 1);
  const src = sources[sourceIndex];

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      width={width}
      height={height}
      loading={loading}
      decoding="async"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onError={() => {
        if (sourceIndex < sources.length - 1) {
          setAttemptState({ identity, index: sourceIndex + 1 });
        }
      }}
    />
  );
};
