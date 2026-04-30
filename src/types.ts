export type ReaderTheme = 'light' | 'dark' | 'sepia';

export interface BookRecord {
  id: string;
  title: string;
  fileName: string;
  size: number;
  type: string;
  addedAt: number;
  data: ArrayBuffer;
  lastCfi?: string;
  progress?: number;
}

export interface ReaderSettings {
  theme: ReaderTheme;
  fontSize: number;
}

export interface TocItem {
  id: string;
  label: string;
  href: string;
  level: number;
}
