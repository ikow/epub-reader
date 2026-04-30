# EPUB Reader

A small online EPUB reader built with Vite, React, TypeScript, IndexedDB, and epub.js. It runs entirely in the browser and stores uploaded books locally in IndexedDB.

## Features

- Bookshelf with drag and drop or file picker upload for `.epub` files.
- Local persistence for the library, last read location, progress, theme, and font size.
- Reader view with EPUB pagination, previous and next controls, table of contents, title display, and saved progress per book.
- Light, dark, and sepia themes with adjustable font size.
- Responsive layout for desktop and mobile.

## Local Development

```bash
npm install
npm run dev
```

Vite will print a local URL, usually `http://localhost:5173/epub-reader/`.

## Build

```bash
npm run lint
npm run build
```

The production output is written to `dist/`.

## Deployment

This repository includes a GitHub Actions workflow at `.github/workflows/deploy-pages.yml`. It builds with Vite and publishes the `dist/` folder to GitHub Pages. The Vite base path is set to `/epub-reader/` for `https://ikow.github.io/epub-reader/`.

In the GitHub repository settings, set **Pages** to deploy from **GitHub Actions** if it is not already configured that way. After that, pushes to `main` will deploy automatically.

## Copyright-Safe Usage

This app does not include book search, downloader, LibGen, or other third-party catalog integration. Upload only EPUB files that you own, created yourself, received with permission, or are otherwise authorized to read. Uploaded files stay in the browser's local IndexedDB storage and are not sent to a server by this app.
