# ESZETT — Improvement Roadmap

Based on **"Alle lernen Deutsch falsch (So funktioniert es)"** by **Deutsch Hub** (`https://youtu.be/HldJZwfcGbQ`, 9m 28s).

> Note: YouTube's timedtext caption endpoint returned empty responses without a signed browser session, so this analysis is grounded in the video's official title, full description, chapter breakdown, and indexed summary alongside a direct audit of the ESZETT codebase.

---

## 1. Core Principles from the Video

| Chapter | Principle | Core Idea |
|---|---|---|
| `01:04` | **Stop treating German as a problem** | German has logical structure; compound nouns (*Komposita*) reuse small root words you already know. |
| `02:15` | **80/20 Comprehensible Input** | Spend most study time absorbing real spoken German in context rather than memorizing dry grammar rules. |
| `04:02` | **Learn vocabulary the right way** | Learn natural phrase "chunks" and compound-word patterns instead of isolated single words out of context. |
| `06:19` | **Shadowing technique** | Repeat aloud immediately after native-paced audio to train mouth muscle memory and natural cadence. |
| `07:16` | **3-Block Daily Routine** | Replace fragile motivation with three short daily blocks (listening, vocabulary/chunks, speaking) to avoid the 3-week dropout wall. |

---

## 2. Current ESZETT Strengths vs. Gaps

| Video Principle | What ESZETT Already Does | Where the Gap Is |
|---|---|---|
| **Logical German & Compounds** | Displays `der`/`die`/`das` gender badges with interactive tooltips (`ArticleBadge.tsx`) and 14 spelling-to-sound rules (`PronunciationView.tsx`). | Compound nouns in `src/data/words/` (e.g., `Krankenhaus`, `Schlafzimmer`, `Hauptbahnhof`, `Wochenende`, `Kühlschrank`) are shown as single strings without breaking down root words or explaining why the last word sets the gender. |
| **80/20 Input & Audio** | Web Speech playback (`speech.ts`) with `Listen` (`1.0x`), `Slow`, and `Listening Quiz` (`QuizView.tsx`). | Every audio play requires manual tapping. There is no continuous hands-free listening playlist or mini-dialogue mode for passive immersion. |
| **Chunks & Context Over Isolated Words** | Every one of the 535 entries in `src/data/words/` already has `exampleDe` and `exampleEn`. | Examples are collapsed by default in `WordCard.tsx` and hidden until flip in `FlashcardView.tsx`. Quizzes only test single-word translation (`Meaning Quiz` / `Listening Quiz`), not sentence context or collocations. |
| **Active Speaking (Shadowing)** | Normal and slow playback buttons on cards, flashcards, and sound rules. | Passive listening only—no guided "listen -> pause -> repeat aloud" timer or optional mic self-check to bridge passive recognition to active speaking. |
| **Retention & Daily Routine** | Persists `new` / `learning` / `mastered` status, `reviewCount`, and `lastReviewed` in `localStorage` (`storage.ts`). | `Due / Unmastered` in `FlashcardView.tsx` is a flat list with no time-based spaced-repetition intervals, and there is no daily streak or 3-block routine tracker. |

---

## 3. Prioritized Improvement Roadmap

### P0 — Highest Learning Impact

#### 1. Shadowing Practice Mode (Active Speaking)
- **Why:** Listening alone builds passive recognition; shadowing trains speech muscles and rhythm.
- **How to build in ESZETT:**
  - Add a **Shadowing** toggle or sub-mode inside `FlashcardView.tsx` (or a dedicated mode tab) that plays the German word and example sentence at `1.0x`, pauses for an adjustable `2s`–`4s` **Speak Now** window with a subtle progress bar, and optionally loops to the next card.
  - Optional enhancement: add a client-side `MediaRecorder` mic button (explicit user permission, zero server upload) so learners can record themselves repeating a sentence and immediately compare it against the TTS playback.

#### 2. Compound Word Breakdown (*Komposita* Trick)
- **Why:** Many of our 535 words are compounds. Showing their building blocks cuts memorization effort and teaches German noun gender automatically (the last noun always determines `der`/`die`/`das`).
- **How to build in ESZETT:**
  - Extend `WordEntry` in `src/types/vocab.ts` with an optional `parts?: Array<{ part: string; meaning: string; article?: Gender }>`.
  - Populate `parts` on existing compound nouns across `group1.ts`, `group2.ts`, and `group3.ts` (for example: `Krankenhaus` = `krank` (sick) + `das Haus` (house) -> inherits `das`; `Kühlschrank` = `kühl` (cool) + `der Schrank` (cupboard) -> inherits `der`; `Schlafzimmer` = `schlafen` + `das Zimmer`; `Frühstück` = `früh` + `das Stück`; `Handtuch` = `die Hand` + `das Tuch`; `Flughafen` = `der Flug` + `der Hafen`).
  - Render a clean pill breakdown inside `WordCard.tsx` and on the back of `FlashcardView.tsx`.

#### 3. True Spaced Repetition (SRS) Scheduling
- **Why:** `WordProgress` already records `lastReviewed` and `reviewCount` in `src/lib/storage.ts`, but `Due / Unmastered` does not schedule reviews over increasing intervals (`1d -> 3d -> 7d -> 14d`).
- **How to build in ESZETT:**
  - Add an optional `nextReviewAt?: number` timestamp to `WordProgress` (keeping `wortkraft_v1_progress` backward-compatible).
  - In `FlashcardView.tsx`, compute `nextReviewAt` on rating (`Again` = same session + 10 min, `Learning` = +1 day / +3 days scaling with `reviewCount`, `Mastered` = +7 / +14 / +30 days) and surface a `Due today (N)` count in the header and deck selector.

---

### P1 — Closing the Passive-to-Active Gap

#### 4. Chunks, Collocations & Sentence-Cloze Quiz
- **Why:** Beginners freeze when speaking because they translate word-by-word instead of pulling ready-made phrases (*Chunks*).
- **How to build in ESZETT:**
  - Add a **Sentence Cloze** quiz type in `QuizView.tsx` alongside `Meaning Quiz` and `Listening Quiz`: display `exampleDe` with the target German word blanked out (`___`) plus the English sentence `exampleEn`, and ask the learner to pick the missing German word (with its `der`/`die`/`das` article or conjugated form).
  - Expand `WordEntry` or add a dedicated `chunks` dataset for high-utility verb-preposition and everyday collocations (e.g., `warten auf + Acc.`, `Angst haben vor`, `Lust haben auf`, `Es geht um`).

#### 5. Hands-Free Comprehensible Input Playlist
- **Why:** Enables the 80/20 input habit while walking, commuting, or resting without staring at the screen.
- **How to build in ESZETT:**
  - Add a **Play Playlist** bar in `ExploreView.tsx` (respecting active Category / Level / Saved filters) that plays: German word -> short pause -> German example sentence -> next word, with Play/Pause and speed controls.
  - Note: relies on the active browser voice in `speech.ts`, so work cleanly with the `startWatchdogTimer` and `endWatchdogTimer` chain.

#### 6. 3-Block Daily Routine Tracker
- **Why:** Prevents the 3-week dropout described in the video by turning daily study into three small, achievable targets.
- **How to build in ESZETT:**
  - Track today's activity automatically in `localStorage`:
    1. **Input block**: 10 words/sentences listened
    2. **Memory block**: 10 flashcards reviewed
    3. **Active block**: 1 quiz round or 5 shadowed sentences
  - Display a minimal, non-intrusive 3-segment daily progress indicator and day streak inside `Header.tsx` or a collapsible top bar.

---

### P2 — Content & UX Depth

#### 7. Graded A1/A2 Micro-Dialogues
- Add 10–15 short everyday dialogues (ordering at a bakery, buying a train ticket, introducing yourself, visiting a pharmacy, small talk) written using the existing 535-word vocabulary, with tap-to-listen per line and full-dialogue playback.

#### 8. Context-First Display Option
- Add a toggle in `ExploreView.tsx` and Settings (`Expand examples by default`) so learners who prefer learning in full sentences see `exampleDe` and `exampleEn` immediately on every `WordCard` without clicking **Example** 60 times.

---

## 4. Recommended Implementation Order

1. **Milestone 1 (Quick Wins, Low Risk):** Add `Sentence Cloze` mode to `QuizView.tsx`, add `Expand examples by default` in `ExploreView.tsx`, and add `parts` breakdowns to the compound nouns in `src/data/words/`.
2. **Milestone 2 (Speaking & Immersion):** Add `Shadowing` mode (listen + speak-now timer) and `Hands-Free Playlist` built on `src/lib/speech.ts`.
3. **Milestone 3 (Retention Loop):** Add `nextReviewAt` SRS scheduling and the `3-Block Daily Routine` tracker in `src/lib/storage.ts`.
