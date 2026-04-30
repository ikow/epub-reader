import { ChangeEvent, DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ePub from 'epubjs';
import {
  BookOpen,
  ChevronRight,
  FilePlus2,
  Library,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  deleteBook,
  getReaderSettings,
  listBooks,
  saveBook,
  saveReaderSettings,
} from './db';
import Reader from './Reader';
import type { BookRecord, ReaderSettings, ReaderTheme } from './types';

const formatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function isEpub(file: File) {
  return file.name.toLowerCase().endsWith('.epub') || file.type === 'application/epub+zip';
}

async function getEpubTitle(data: ArrayBuffer, fallback: string) {
  try {
    const book = ePub(data.slice(0));
    const metadata = await book.loaded.metadata;
    book.destroy();
    return metadata.title?.trim() || fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [books, setBooks] = useState<BookRecord[]>([]);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ReaderSettings>({ theme: 'light', fontSize: 100 });
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedBook = useMemo(
    () => books.find((book) => book.id === selectedBookId),
    [books, selectedBookId],
  );

  const refreshBooks = useCallback(async () => {
    const storedBooks = await listBooks();
    setBooks(storedBooks);
    return storedBooks;
  }, []);

  useEffect(() => {
    void (async () => {
      const initial = await refreshBooks();
      void getReaderSettings().then(setSettings);
      // Seed pre-bundled books (only on a freshly-empty library, idempotent
      // by stable id; deleting them once won't trigger a re-add).
      if (initial.length === 0 && !localStorage.getItem('epub-reader.seeded.v1')) {
        try {
          const url = `${import.meta.env.BASE_URL}books/zero-to-one.epub`;
          const response = await fetch(url);
          if (response.ok) {
            const data = await response.arrayBuffer();
            const title = await getEpubTitle(data, 'Zero to One');
            await saveBook({
              id: 'seed-zero-to-one',
              title,
              fileName: 'zero-to-one.epub',
              size: data.byteLength,
              type: 'application/epub+zip',
              addedAt: Date.now(),
              data,
            });
            localStorage.setItem('epub-reader.seeded.v1', '1');
            await refreshBooks();
          }
        } catch (err) {
          console.warn('seed failed', err);
        }
      }
    })();
  }, [refreshBooks]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const updateSettings = useCallback(async (updates: Partial<ReaderSettings>) => {
    const nextSettings = { ...settings, ...updates };
    setSettings(nextSettings);
    await saveReaderSettings(nextSettings);
  }, [settings]);

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    const epubFiles = files.filter(isEpub);

    if (epubFiles.length === 0) {
      setNotice('Choose an .epub file to add to your library.');
      return;
    }

    setIsUploading(true);
    setNotice(null);

    try {
      for (const file of epubFiles) {
        const data = await file.arrayBuffer();
        const fallbackTitle = file.name.replace(/\.epub$/i, '');
        const title = await getEpubTitle(data, fallbackTitle);
        await saveBook({
          id: crypto.randomUUID(),
          title,
          fileName: file.name,
          size: file.size,
          type: file.type || 'application/epub+zip',
          addedAt: Date.now(),
          data,
        });
      }

      await refreshBooks();
      setNotice(
        epubFiles.length === 1
          ? `Added ${epubFiles[0].name}.`
          : `Added ${epubFiles.length} EPUB files.`,
      );
    } catch (error) {
      console.error(error);
      setNotice('The upload failed. Check that the file is a valid EPUB and try again.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) {
      void addFiles(event.target.files);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    void addFiles(event.dataTransfer.files);
  }

  async function removeBook(id: string) {
    await deleteBook(id);
    if (selectedBookId === id) {
      setSelectedBookId(null);
    }
    await refreshBooks();
  }

  if (selectedBookId) {
    return (
      <Reader
        bookId={selectedBookId}
        bookTitle={selectedBook?.title ?? 'Untitled book'}
        settings={settings}
        onBack={() => {
          setSelectedBookId(null);
          void refreshBooks();
        }}
        onBookChanged={refreshBooks}
        onSettingsChange={updateSettings}
      />
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Library size={22} aria-hidden="true" />
          </span>
          <div>
            <h1>EPUB Reader</h1>
            <p>Your local browser library</p>
          </div>
        </div>

        <div className="settings-strip" aria-label="Reading settings">
          <div className="segmented-control" aria-label="Theme">
            {(['light', 'sepia', 'dark'] as ReaderTheme[]).map((theme) => (
              <button
                key={theme}
                type="button"
                className={settings.theme === theme ? 'active' : ''}
                onClick={() => void updateSettings({ theme })}
              >
                {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                <span>{theme}</span>
              </button>
            ))}
          </div>
          <label className="font-control">
            <span>Text</span>
            <input
              type="range"
              min="85"
              max="140"
              step="5"
              value={settings.fontSize}
              onChange={(event) => void updateSettings({ fontSize: Number(event.target.value) })}
            />
            <output>{settings.fontSize}%</output>
          </label>
        </div>
      </header>

      <section
        className={`upload-zone ${isDragging ? 'dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
      >
        <input
          ref={fileInputRef}
          id="epub-upload"
          type="file"
          accept=".epub,application/epub+zip"
          multiple
          onChange={onFileInputChange}
        />
        <div className="upload-copy">
          <FilePlus2 size={30} aria-hidden="true" />
          <div>
            <h2>Add EPUB files</h2>
            <p>Drag files here or choose EPUB books you own or are authorized to read.</p>
          </div>
        </div>
        <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
          {isUploading ? 'Adding...' : 'Choose files'}
        </button>
      </section>

      {notice ? <p className="notice">{notice}</p> : null}

      <section className="library-section" aria-labelledby="library-heading">
        <div className="section-heading">
          <h2 id="library-heading">Bookshelf</h2>
          <span>{books.length} books</span>
        </div>

        {books.length === 0 ? (
          <div className="empty-state">
            <BookOpen size={44} aria-hidden="true" />
            <h3>Your bookshelf is empty</h3>
            <p>
              Upload your own DRM-free EPUB files to read them here. Files stay in this browser
              through IndexedDB and are not sent to a server.
            </p>
          </div>
        ) : (
          <div className="book-grid">
            {books.map((book) => (
              <article className="book-card" key={book.id}>
                <button
                  type="button"
                  className="book-main"
                  onClick={() => setSelectedBookId(book.id)}
                >
                  <span className="book-cover" aria-hidden="true">
                    <BookOpen size={30} />
                  </span>
                  <span>
                    <strong>{book.title}</strong>
                    <small>
                      {formatBytes(book.size)} | Added {formatter.format(book.addedAt)}
                    </small>
                    {typeof book.progress === 'number' ? (
                      <span
                        className="progress-bar"
                        aria-label={`${Math.round(book.progress * 100)}% read`}
                      >
                        <span style={{ width: `${Math.round(book.progress * 100)}%` }} />
                      </span>
                    ) : null}
                  </span>
                </button>
                <div className="book-actions">
                  <button type="button" onClick={() => setSelectedBookId(book.id)}>
                    Open
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label={`Delete ${book.title}`}
                    onClick={() => void removeBook(book.id)}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
