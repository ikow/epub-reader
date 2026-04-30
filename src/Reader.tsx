import { useEffect, useRef, useState } from 'react';
import ePub, { type EpubBook, type EpubRendition, type EpubTocItem } from 'epubjs';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Moon,
  Sun,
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
  }

  return (
    <main className="reader-shell">
      <header className="reader-toolbar">
        <button type="button" className="icon-text-button" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />
          Library
        </button>

        <div className="reader-title">
          <h1>{title}</h1>
          <p>{book?.fileName}</p>
        </div>

        <div className="reader-settings" aria-label="Reading settings">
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
        <aside className="toc-panel" aria-labelledby="toc-heading">
          <div className="toc-heading">
            <List size={18} aria-hidden="true" />
            <h2 id="toc-heading">Contents</h2>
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

        <section className="reading-stage" aria-label="Book pages">
          {isLoading ? (
            <div className="reader-status">
              <Loader2 className="spin" size={28} aria-hidden="true" />
              <span>Opening EPUB...</span>
            </div>
          ) : null}
          {error ? <div className="reader-status error">{error}</div> : null}
          <div ref={containerRef} className="epub-container" />
        </section>
      </div>

      <footer className="reader-footer">
        <button type="button" onClick={() => void renditionRef.current?.prev()} disabled={!!error}>
          <ChevronLeft size={18} aria-hidden="true" />
          Previous
        </button>
        <div className="reader-progress" aria-label={`${Math.round(progress * 100)}% read`}>
          <span>{Math.round(progress * 100)}%</span>
          <div>
            <span style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
        <button type="button" onClick={() => void renditionRef.current?.next()} disabled={!!error}>
          Next
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </footer>
    </main>
  );
}
