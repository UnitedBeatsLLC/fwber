'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';

interface GifPickerProps {
  onPick: (file: File) => void;
  onClose: () => void;
}

interface GifResult {
  id: string;
  url: string;
  preview: string;
}

const TENOR_KEY = process.env.NEXT_PUBLIC_TENOR_API_KEY;

/**
 * Composer GIF slot (parity §7.6). Searches Tenor when a key is configured;
 * without one the panel degrades to an honest empty state instead of a fake picker.
 * Picked GIFs are downloaded and handed to the caller as a File so they ride the
 * existing media upload path (`POST /messages` multipart).
 */
export default function GifPicker({ onPick, onClose }: GifPickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GifResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isPicking, setIsPicking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!TENOR_KEY || !query.trim()) return;
    setIsSearching(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        q: query.trim(),
        key: TENOR_KEY,
        limit: '18',
        media_filter: 'tinygif',
        contentfilter: 'medium',
      });
      const res = await fetch(`https://tenor.googleapis.com/v2/search?${params}`);
      if (!res.ok) throw new Error(`Tenor ${res.status}`);
      const data = await res.json();
      const mapped: GifResult[] = (data.results || []).map((r: any) => ({
        id: r.id,
        url: r.media_formats?.gif?.url || r.media_formats?.tinygif?.url || '',
        preview: r.media_formats?.tinygif?.url || r.media_formats?.nanogif?.url || '',
      })).filter((r: GifResult) => r.url);
      setResults(mapped);
    } catch (err) {
      console.error('[GifPicker] search failed:', err);
      setError('GIF search is unavailable right now.');
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const pick = async (gif: GifResult) => {
    setIsPicking(gif.id);
    setError(null);
    try {
      const res = await fetch(gif.url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      const blob = await res.blob();
      const file = new File([blob], `gif-${gif.id}.gif`, {
        type: blob.type || 'image/gif',
      });
      onPick(file);
    } catch (err) {
      console.error('[GifPicker] download failed:', err);
      setError('Could not download that GIF. Try another.');
    } finally {
      setIsPicking(null);
    }
  };

  return (
    <div className="absolute bottom-full left-0 mb-2 w-80 max-h-80 overflow-hidden rounded-lg border border-border dark:border-border bg-card dark:bg-background shadow-xl z-20 flex flex-col">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border dark:border-border">
        <span className="text-sm font-semibold text-foreground">GIFs</span>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Close
        </button>
      </div>

      {!TENOR_KEY ? (
        <div className="p-4 text-xs text-muted-foreground">
          GIF search needs a Tenor API key. Set{' '}
          <code className="text-foreground">NEXT_PUBLIC_TENOR_API_KEY</code> to enable it.
        </div>
      ) : (
        <>
          <form onSubmit={search} className="flex items-center gap-2 px-3 py-2 border-b border-border dark:border-border">
            <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search GIFs..."
              className="flex-1 bg-transparent text-sm text-foreground outline-none"
              autoFocus
            />
          </form>
          {error && <div className="px-3 py-2 text-xs text-red-500">{error}</div>}
          <div className="flex-1 overflow-y-auto p-2 grid grid-cols-2 gap-2">
            {isSearching && (
              <div className="col-span-2 flex justify-center py-6">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              </div>
            )}
            {!isSearching && results.length === 0 && !error && (
              <div className="col-span-2 text-xs text-muted-foreground text-center py-6">
                {query ? 'No GIFs found.' : 'Search for a GIF to send.'}
              </div>
            )}
            {results.map((gif) => (
              <button
                key={gif.id}
                type="button"
                onClick={() => pick(gif)}
                disabled={isPicking !== null}
                className="relative rounded overflow-hidden hover:opacity-80 disabled:opacity-50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={gif.preview} alt="" className="w-full h-auto" loading="lazy" />
                {isPicking === gif.id && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                  </span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
