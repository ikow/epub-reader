import { openDB, type DBSchema } from 'idb';
import type { BookRecord, ReaderSettings } from './types';

interface SettingRecord<T = unknown> {
  key: string;
  value: T;
}

interface ReaderDB extends DBSchema {
  books: {
    key: string;
    value: BookRecord;
  };
  settings: {
    key: string;
    value: SettingRecord;
  };
}

const DB_NAME = 'epub-reader-library';
const DB_VERSION = 1;

export const defaultSettings: ReaderSettings = {
  theme: 'light',
  fontSize: 100,
};

const database = openDB<ReaderDB>(DB_NAME, DB_VERSION, {
  upgrade(db) {
    if (!db.objectStoreNames.contains('books')) {
      db.createObjectStore('books', { keyPath: 'id' });
    }

    if (!db.objectStoreNames.contains('settings')) {
      db.createObjectStore('settings', { keyPath: 'key' });
    }
  },
});

export async function listBooks() {
  const db = await database;
  const books = await db.getAll('books');
  return books.sort((a, b) => b.addedAt - a.addedAt);
}

export async function getBook(id: string) {
  const db = await database;
  return db.get('books', id);
}

export async function saveBook(book: BookRecord) {
  const db = await database;
  await db.put('books', book);
}

export async function updateBook(id: string, updates: Partial<BookRecord>) {
  const db = await database;
  const book = await db.get('books', id);
  if (!book) {
    return;
  }

  await db.put('books', { ...book, ...updates });
}

export async function deleteBook(id: string) {
  const db = await database;
  await db.delete('books', id);
}

export async function getReaderSettings() {
  const db = await database;
  const record = await db.get('settings', 'reader');
  return { ...defaultSettings, ...(record?.value as Partial<ReaderSettings> | undefined) };
}

export async function saveReaderSettings(settings: ReaderSettings) {
  const db = await database;
  await db.put('settings', { key: 'reader', value: settings });
}
