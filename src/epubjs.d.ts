declare module 'epubjs' {
  export interface EpubMetadata {
    title?: string;
    creator?: string | string[];
  }

  export interface EpubTocItem {
    id?: string;
    label: string;
    href: string;
    subitems?: EpubTocItem[];
  }

  export interface EpubLocation {
    start?: {
      cfi?: string;
      percentage?: number;
    };
  }

  export interface EpubRendition {
    display(target?: string): Promise<void>;
    next(): Promise<void>;
    prev(): Promise<void>;
    destroy(): void;
    on(event: 'relocated', callback: (location: EpubLocation) => void): void;
    themes: {
      register(name: string, rules: Record<string, Record<string, string>>): void;
      select(name: string): void;
      fontSize(size: string): void;
    };
  }

  export interface EpubBook {
    loaded: {
      metadata: Promise<EpubMetadata>;
      navigation: Promise<{ toc: EpubTocItem[] }>;
    };
    locations: {
      generate(chars?: number): Promise<string[]>;
      percentageFromCfi(cfi: string): number;
    };
    renderTo(
      element: HTMLElement,
      options: {
        width: string;
        height: string;
        flow?: string;
        spread?: string;
      },
    ): EpubRendition;
    destroy(): void;
  }

  export default function ePub(input: ArrayBuffer): EpubBook;
}
