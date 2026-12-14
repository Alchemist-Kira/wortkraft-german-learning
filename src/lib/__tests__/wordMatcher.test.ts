import { describe, it, expect } from 'vitest';
import {
  findLocalVocabMatch,
  findLocalVocabMatches,
  normalizeGermanToken,
} from '../wordMatcher';

describe('wordMatcher', () => {
  it('matches exact WORDS entries and strips surrounding punctuation', () => {
    const hallo = findLocalVocabMatch('Hallo!');
    expect(hallo).not.toBeNull();
    expect(hallo?.german).toBe('Hallo');
    expect(hallo?.matchedBy).toBe('exact');
    expect(hallo?.english).toContain('hello');

    const haus = findLocalVocabMatch('„Haus“');
    expect(haus).not.toBeNull();
    expect(haus?.german).toBe('Haus');
    expect(haus?.article).toBe('das');
    expect(haus?.matchedBy).toBe('exact');
  });

  it('ranks exact-case matches strictly ahead of case-insensitive matches for German homographs', () => {
    const lowerSie = findLocalVocabMatch('sie');
    expect(lowerSie).not.toBeNull();
    expect(lowerSie?.german).toBe('sie');
    expect(lowerSie?.english).toContain('she');

    const upperSie = findLocalVocabMatch('Sie');
    expect(upperSie).not.toBeNull();
    expect(upperSie?.german).toBe('Sie');
    expect(upperSie?.english).toContain('formal');

    const lowerMorgen = findLocalVocabMatch('morgen');
    expect(lowerMorgen).not.toBeNull();
    expect(lowerMorgen?.german).toBe('morgen');
    expect(lowerMorgen?.pos).toBe('adv');

    const upperMorgen = findLocalVocabMatch('Morgen');
    expect(upperMorgen).not.toBeNull();
    expect(upperMorgen?.german).toBe('Morgen');
    expect(upperMorgen?.pos).toBe('noun');
    expect(upperMorgen?.article).toBe('der');

    // Also verifies both candidates are returned in ranked order
    const allMorgen = findLocalVocabMatches('Morgen');
    expect(allMorgen.length).toBeGreaterThanOrEqual(2);
    expect(allMorgen[0].german).toBe('Morgen');
    expect(allMorgen[1].german).toBe('morgen');
  });

  it('matches noun plurals and dative plural forms', () => {
    const haeuser = findLocalVocabMatch('Häuser');
    expect(haeuser).not.toBeNull();
    expect(haeuser?.german).toBe('Haus');
    expect(haeuser?.matchedBy).toBe('plural');

    const kinder = findLocalVocabMatch('Kinder');
    expect(kinder).not.toBeNull();
    expect(kinder?.german).toBe('Kind');
    expect(kinder?.matchedBy).toBe('plural');

    const kindern = findLocalVocabMatch('Kindern');
    expect(kindern).not.toBeNull();
    expect(kindern?.german).toBe('Kind');
    expect(kindern?.matchedBy).toBe('stem');
  });

  it('matches conservative German verb and adjective inflections verified against WORDS', () => {
    const lernt = findLocalVocabMatch('lernt');
    expect(lernt).not.toBeNull();
    expect(lernt?.german).toBe('lernen');
    expect(lernt?.matchedBy).toBe('stem');

    const gelernt = findLocalVocabMatch('gelernt');
    expect(gelernt).not.toBeNull();
    expect(gelernt?.german).toBe('lernen');
    expect(gelernt?.matchedBy).toBe('stem');

    const spricht = findLocalVocabMatch('spricht');
    expect(spricht).not.toBeNull();
    expect(spricht?.german).toBe('sprechen');

    const bin = findLocalVocabMatch('bin');
    expect(bin).not.toBeNull();
    expect(bin?.german).toBe('sein');

    const gute = findLocalVocabMatch('gute');
    expect(gute).not.toBeNull();
    expect(gute?.german).toBe('gut');
    expect(gute?.matchedBy).toBe('stem');
  });

  it('enriches matches with COMPOUND_PARTS when available', () => {
    const bahnhof = findLocalVocabMatch('Bahnhof');
    expect(bahnhof).not.toBeNull();
    expect(bahnhof?.compoundParts).toEqual([
      { part: 'Bahn', meaning: 'railway / track', article: 'die' },
      { part: 'Hof', meaning: 'yard / court', article: 'der' },
    ]);

    const krankenhaus = findLocalVocabMatch('Krankenhäuser');
    expect(krankenhaus).not.toBeNull();
    expect(krankenhaus?.german).toBe('Krankenhaus');
    expect(krankenhaus?.compoundParts?.length).toBe(2);
  });

  it('returns null for non-matching tokens and empty punctuation', () => {
    expect(findLocalVocabMatch('Quantenmechanik')).toBeNull();
    expect(findLocalVocabMatch('...')).toBeNull();
    expect(findLocalVocabMatch('')).toBeNull();
    expect(normalizeGermanToken('  (Deutsch?)  ')).toBe('Deutsch');
  });
});
