import { useCallback, useEffect, useRef, useState } from 'react';
import ePub, { type EpubBook, type EpubRendition, type EpubTocItem } from 'epubjs';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Maximize,
  Minimize,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { getBook, updateBook } from './db';
import type { BookRecord, ReaderSettings, ReaderTheme, TocItem } from './types';

interface ReaderProps {
  bookId: string;
  bookTitle: string;
  settings: ReaderSettings;
  onBack: () => void;
  onBookChanged: () => void;
  onSettingsChange: (updates: Partial<ReaderSettings>) => Promise<void>;
}

const themeRules: Record<ReaderTheme, Record<string, Record<string, string>>> = {
  light: {
    body: { color: '#1f2933', background: '#fbfaf7' },
    a: { color: '#0f6f72' },
  },
  dark: {
    body: { color: '#e7edf3', background: '#121417' },
    a: { color: '#7dd7df' },
  },
  sepia: {
    body: { color: '#352816', background: '#f4ecd8' },
    a: { color: '#8b5a19' },
  },
};

function flattenToc(items: EpubTocItem[], level = 0): TocItem[] {
  return items.flatMap((item, index) => [
    {
      id: item.id || `${item.href}-${index}`,
      label: item.label,
      href: item.href,
      level,
    },
    ...flattenToc(item.subitems ?? [], level + 1),
  ]);
}

function applySettings(rendition: EpubRendition, settings: ReaderSettings) {
  rendition.themes.select(settings.theme);
  rendition.themes.fontSize(`${settings.fontSize}%`);
}

export default function Reader({
  bookId,
  bookTitle,
  settings,
  onBack,
  onBookChanged,
  onSettingsChange,
}: ReaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<EpubRendition | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const [book, setBook] = useState<BookRecord | null>(null);
  const [title, setTitle] = useState(bookTitle);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [progress, setProgress] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isTocOpen, setIsTocOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(async () => {
    const goingIn = !isFullscreen;
    if (goingIn) {
      try {
        await document.documentElement.requestFullscreen?.();
      } catch {
        // iOS Safari and others without document fullscreen — fall back to CSS-only mode.
      }
      setIsFullscreen(true);
    } else {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen?.();
        }
      } catch {
        // ignore
      }
      setIsFullscreen(false);
    }
  }, [isFullscreen]);

  useEffect(() => {
    const handler = () => {
      // Sync our state with the browser if user exits via Esc / system gesture.
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev && document.fullscreenEnabled ? false : prev));
      }
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Keyboard shortcuts: arrow keys to navigate, F for fullscreen, Escape closes drawer.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (event.key === 'ArrowRight' || event.key === ' ') {
        event.preventDefault();
        void renditionRef.current?.next();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        void renditionRef.current?.prev();
      } else if (event.key === 'f' || event.key === 'F') {
        void toggleFullscreen();
      } else if (event.key === 'Escape' && isTocOpen) {
        setIsTocOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isTocOpen, toggleFullscreen]);

  useEffect(() => {
    settingsRef.current = settings;
    const rendition = renditionRef.current;
    if (rendition) {
      applySettings(rendition, settings);
    }
  }, [settings]);

  useEffect(() => {
    let cancelled = false;

    async function openBook() {
      setIsLoading(true);
      setError(null);
      setToc([]);

      const storedBook = await getBook(bookId);
      if (cancelled) {
        return;
      }

      if (!storedBook || !containerRef.current) {
        setError('This book is no longer in your library.');
        setIsLoading(false);
        return;
      }

      setBook(storedBook);
      setTitle(storedBook.title);
      setProgress(storedBook.progress ?? 0);
      containerRef.current.innerHTML = '';

      try {
        const epubBook = ePub(storedBook.data.slice(0));
        bookRef.current = epubBook;

        const [metadata, navigation] = await Promise.all([
          epubBook.loaded.metadata,
          epubBook.loaded.navigation,
          epubBook.locations.generate(1200),
        ]);

        if (cancelled) {
          epubBook.destroy();
          return;
        }

        const resolvedTitle = metadata.title?.trim() || storedBook.title;
        setTitle(resolvedTitle);
        setToc(flattenToc(navigation.toc ?? []));
        if (resolvedTitle !== storedBook.title) {
          await updateBook(storedBook.id, { title: resolvedTitle });
          onBookChanged();
        }

        const rendition = epubBook.renderTo(containerRef.current, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none',
        });

        Object.entries(themeRules).forEach(([name, rules]) => {
          rendition.themes.register(name, rules);
        });
        applySettings(rendition, settingsRef.current);
        renditionRef.current = rendition;

        rendition.on('relocated', (location) => {
          const cfi = location.start?.cfi;
          const nextProgress =
            location.start?.percentage ??
            (cfi ? bookRef.current?.locations.percentageFromCfi(cfi) : undefined) ??
            0;
          setProgress(nextProgress);

          if (saveTimerRef.current) {
            window.clearTimeout(saveTimerRef.current);
          }

          saveTimerRef.current = window.setTimeout(() => {
            void updateBook(storedBook.id, {
              lastCfi: cfi,
              progress: nextProgress,
            }).then(onBookChanged);
          }, 250);
        });

        await rendition.display(storedBook.lastCfi);
      } catch (renderError) {
        console.error(renderError);
        setError('This EPUB could not be opened in the browser.');
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void openBook();

    return () => {
      cancelled = true;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      renditionRef.current?.destroy();
      bookRef.current?.destroy();
      renditionRef.current = null;
      bookRef.current = null;
    };
  }, [bookId, onBookChanged]);

  async function goTo(href: string) {
    await renditionRef.current?.display(href);
    setIsTocOpen(false);
  }

  const shellClass = `reader-shell${isFullscreen ? ' is-fullscreen' : ''}`;

  return (
    <main className={shellClass}>
      <header className="reader-toolbar">
        <div className="toolbar-row toolbar-row--primary">
          <button
            type="button"
            className="icon-text-button"
            onClick={onBack}
            aria-label="Back to library"
          >
            <ArrowLeft size={18} aria-hidden="true" />
            <span className="hide-on-narrow">Library</span>
          </button>

          <div className="reader-title">
            <h1>{title}</h1>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => setIsTocOpen((open) => !open)}
              aria-label={isTocOpen ? 'Close contents' : 'Open contents'}
              aria-pressed={isTocOpen}
              disabled={toc.length === 0}
            >
              <List size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="reader-settings toolbar-row toolbar-row--settings" aria-label="Reading settings">
          <div className="segmented-control compact" aria-label="Theme">
            {(['light', 'sepia', 'dark'] as ReaderTheme[]).map((theme) => (
              <button
                key={theme}
                type="button"
                className={settings.theme === theme ? 'active' : ''}
                onClick={() => void onSettingsChange({ theme })}
                aria-label={`${theme} theme`}
              >
                {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
              </button>
            ))}
          </div>
          <label className="font-control compact">
            <span>Aa</span>
            <input
              type="range"
              min="85"
              max="140"
              step="5"
              value={settings.fontSize}
              onChange={(event) => void onSettingsChange({ fontSize: Number(event.target.value) })}
            />
          </label>
        </div>
      </header>

      <div className="reader-layout">
        <aside
          className={`toc-panel${isTocOpen ? ' is-open' : ''}`}
          aria-labelledby="toc-heading"
          aria-hidden={!isTocOpen}
        >
          <div className="toc-heading">
            <List size={18} aria-hidden="true" />
            <h2 id="toc-heading">Contents</h2>
            <button
              type="button"
              className="icon-button toc-close"
              onClick={() => setIsTocOpen(false)}
              aria-label="Close contents"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {toc.length > 0 ? (
            <nav>
              {toc.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  style={{ paddingLeft: `${0.8 + item.level * 0.9}rem` }}
                  onClick={() => void goTo(item.href)}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          ) : (
            <p>No table of contents found.</p>
          )}
        </aside>
        {isTocOpen && (
          <button
            type="button"
            className="toc-scrim"
            aria-label="Close contents"
            onClick={() => setIsTocOpen(false)}
          />
        )}

        <section className="reading-stage" aria-label="Book pages">
          {isLoading ? (
            <div className="reader-status">
              <Loader2 className="spin" size={28} aria-hidden="true" />
              <span>Opening EPUB...</span>
            </div>
          ) : null}
          {error ? <div className="reader-status error">{error}</div> : null}
          <div ref={containerRef} className="epub-container" />
          <button
            type="button"
            className="page-tap page-tap--prev"
            aria-label="Previous page"
            onClick={() => void renditionRef.current?.prev()}
          />
          <button
            type="button"
            className="page-tap page-tap--next"
            aria-label="Next page"
            onClick={() => void renditionRef.current?.next()}
          />
        </section>
      </div>

      <footer className="reader-footer">
        <button
          type="button"
          className="icon-text-button footer-nav"
          onClick={() => void renditionRef.current?.prev()}
          disabled={!!error}
          aria-label="Previous page"
        >
          <ChevronLeft size={18} aria-hidden="true" />
          <span className="hide-on-narrow">Previous</span>
        </button>
        <div className="reader-progress" aria-label={`${Math.round(progress * 100)}% read`}>
          <span>{Math.round(progress * 100)}%</span>
          <div>
            <span style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
        <button
          type="button"
          className="icon-text-button footer-nav"
          onClick={() => void renditionRef.current?.next()}
          disabled={!!error}
          aria-label="Next page"
        >
          <span className="hide-on-narrow">Next</span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </footer>

      {isFullscreen && (
        <button
          type="button"
          className="fullscreen-exit"
          onClick={() => void toggleFullscreen()}
          aria-label="Exit fullscreen"
        >
          <Minimize size={18} aria-hidden="true" />
        </button>
      )}
    </main>
  );
}
