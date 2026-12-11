# ESZETT — German Language App

A responsive German vocabulary and pronunciation learning web application built with React, TypeScript, Vite, and Tailwind CSS v4.

## Features

- **535 High-Frequency German Words** organized into 14 everyday categories (`Essentials`, `Pronouns & Connectors`, `Core Verbs`, `Daily Actions`, `People & Family`, `Time & Numbers`, `Food & Drink`, `Home & Living`, `Travel & City`, `Work & Study`, `Body & Health`, `Nature & Weather`, `Descriptions & Adjectives`, and `Shopping & Money`).
- **Pronunciation & Audio Playback**: Every word includes IPA transcription, a syllable-stressed English phonetic guide, and German Web Speech API audio playback (`Listen` at adjustable normal speed and `Slow` speed), plus expandable German/English example sentences.
- **Four Study Modes**:
  - **Explore**: Deferred search across German, English, phonetics, and examples, with CEFR level (`A1`–`B1`), learning status, bookmark, and category filters.
  - **Flashcards**: Filtered/shuffled study decks with auto-speak option, `Again` / `Learning` / `Mastered` rating, and keyboard shortcuts (`Space`, `L`, `S`, `1`–`3`, arrow keys).
  - **Quiz**: Randomized 10-question rounds in **Meaning Quiz** or audio-first **Listening Quiz** mode with streak tracking and missed-word review.
  - **Sounds**: 14 core German spelling and pronunciation rules (`ä`, `ö`, `ü`, `ß`, `ei`, `ie`, `eu / äu`, `ch`, `sch`, `sp / st`, `v`, `w`, `z`) with playable examples.
- **Cream & Espresso-Dark Themes**: Warm cream default palette with an optional espresso-dark mode and mobile bottom navigation bar.
- **Local Persistence**: Learning progress, bookmarks, and voice/theme preferences persist in `localStorage`.

## Getting Started

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```
