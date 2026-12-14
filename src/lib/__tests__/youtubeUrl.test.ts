import { describe, it, expect } from 'vitest';
import {
  isValidYouTubeVideoId,
  parseYouTubeTimestamp,
  parseYouTubeUrl,
} from '../youtubeUrl';

describe('youtubeUrl', () => {
  describe('valid URL shapes and raw IDs', () => {
    it('parses standard watch URLs', () => {
      const res = parseYouTubeUrl('https://www.youtube.com/watch?v=HldJZwfcGbQ');
      expect(res).toEqual({
        ok: true,
        videoId: 'HldJZwfcGbQ',
        canonicalUrl: 'https://www.youtube.com/watch?v=HldJZwfcGbQ',
      });
    });

    it('parses youtu.be short links', () => {
      const res = parseYouTubeUrl('https://youtu.be/4-eDoThe6qo');
      expect(res).toEqual({
        ok: true,
        videoId: '4-eDoThe6qo',
        canonicalUrl: 'https://www.youtube.com/watch?v=4-eDoThe6qo',
      });
    });

    it('parses shorts, embed, and live paths', () => {
      const shorts = parseYouTubeUrl('https://www.youtube.com/shorts/AbCdEfGh_12');
      expect(shorts.ok).toBe(true);
      if (shorts.ok) expect(shorts.videoId).toBe('AbCdEfGh_12');

      const embed = parseYouTubeUrl('https://www.youtube-nocookie.com/embed/AbCdEfGh-12?autoplay=1');
      expect(embed.ok).toBe(true);
      if (embed.ok) expect(embed.videoId).toBe('AbCdEfGh-12');

      const live = parseYouTubeUrl('https://youtube.com/live/XyZ12345678');
      expect(live.ok).toBe(true);
      if (live.ok) expect(live.videoId).toBe('XyZ12345678');
    });

    it('parses mobile and music subdomains', () => {
      const mobile = parseYouTubeUrl('https://m.youtube.com/watch?v=HldJZwfcGbQ&feature=share');
      expect(mobile.ok).toBe(true);
      if (mobile.ok) expect(mobile.videoId).toBe('HldJZwfcGbQ');

      const music = parseYouTubeUrl('https://music.youtube.com/watch?v=4-eDoThe6qo');
      expect(music.ok).toBe(true);
      if (music.ok) expect(music.videoId).toBe('4-eDoThe6qo');

      const nocookie = parseYouTubeUrl('https://youtube-nocookie.com/embed/4-eDoThe6qo');
      expect(nocookie.ok).toBe(true);
      if (nocookie.ok) expect(nocookie.videoId).toBe('4-eDoThe6qo');
    });

    it('parses scheme-less URLs and protocol-relative URLs', () => {
      const schemeless = parseYouTubeUrl('youtube.com/watch?v=HldJZwfcGbQ');
      expect(schemeless.ok).toBe(true);
      if (schemeless.ok) expect(schemeless.videoId).toBe('HldJZwfcGbQ');

      const shortSchemeless = parseYouTubeUrl('youtu.be/4-eDoThe6qo?t=12');
      expect(shortSchemeless).toEqual({
        ok: true,
        videoId: '4-eDoThe6qo',
        startSeconds: 12,
        canonicalUrl: 'https://www.youtube.com/watch?v=4-eDoThe6qo&t=12s',
      });

      const protoRel = parseYouTubeUrl('//www.youtube.com/watch?v=HldJZwfcGbQ');
      expect(protoRel.ok).toBe(true);
      if (protoRel.ok) expect(protoRel.videoId).toBe('HldJZwfcGbQ');
    });

    it('parses raw 11-character video IDs with surrounding whitespace', () => {
      const raw = parseYouTubeUrl('  HldJZwfcGbQ  ');
      expect(raw).toEqual({
        ok: true,
        videoId: 'HldJZwfcGbQ',
        canonicalUrl: 'https://www.youtube.com/watch?v=HldJZwfcGbQ',
      });

      expect(isValidYouTubeVideoId('4-eDoThe6qo')).toBe(true);
      expect(isValidYouTubeVideoId('too_short')).toBe(false);
    });
  });

  describe('timestamp parsing', () => {
    it('parses integer, s-suffixed, and h/m/s timestamp formats', () => {
      expect(parseYouTubeTimestamp('95')).toBe(95);
      expect(parseYouTubeTimestamp('95s')).toBe(95);
      expect(parseYouTubeTimestamp('1m35s')).toBe(95);
      expect(parseYouTubeTimestamp('1h2m3s')).toBe(3723);
      expect(parseYouTubeTimestamp('2m')).toBe(120);
      expect(parseYouTubeTimestamp('1h30s')).toBe(3630);
      expect(parseYouTubeTimestamp('')).toBeUndefined();
      expect(parseYouTubeTimestamp('invalid')).toBeUndefined();
    });

    it('extracts ?t=, #t=, and ?start= from URLs', () => {
      const qT = parseYouTubeUrl('https://www.youtube.com/watch?v=HldJZwfcGbQ&t=1m35s');
      expect(qT.ok).toBe(true);
      if (qT.ok) expect(qT.startSeconds).toBe(95);

      const hashT = parseYouTubeUrl('https://www.youtube.com/watch?v=HldJZwfcGbQ#t=42s');
      expect(hashT.ok).toBe(true);
      if (hashT.ok) expect(hashT.startSeconds).toBe(42);

      const startQ = parseYouTubeUrl('https://www.youtube.com/embed/4-eDoThe6qo?start=120');
      expect(startQ.ok).toBe(true);
      if (startQ.ok) expect(startQ.startSeconds).toBe(120);
    });
  });

  describe('error handling and allowlist enforcement', () => {
    it('returns EMPTY_URL for empty or whitespace inputs', () => {
      expect(parseYouTubeUrl('')).toMatchObject({ ok: false, code: 'EMPTY_URL' });
      expect(parseYouTubeUrl('   \n  ')).toMatchObject({ ok: false, code: 'EMPTY_URL' });
    });

    it('rejects non-YouTube domains and lookalike hosts with INVALID_YOUTUBE_URL', () => {
      expect(parseYouTubeUrl('https://vimeo.com/123456789')).toMatchObject({
        ok: false,
        code: 'INVALID_YOUTUBE_URL',
      });
      expect(parseYouTubeUrl('https://youtube.com.evil.example/watch?v=HldJZwfcGbQ')).toMatchObject({
        ok: false,
        code: 'INVALID_YOUTUBE_URL',
      });
      expect(parseYouTubeUrl('https://notyoutube.com/watch?v=HldJZwfcGbQ')).toMatchObject({
        ok: false,
        code: 'INVALID_YOUTUBE_URL',
      });
      expect(parseYouTubeUrl('javascript:alert(1)')).toMatchObject({
        ok: false,
        code: 'INVALID_YOUTUBE_URL',
      });
    });

    it('rejects malformed or missing video IDs with INVALID_VIDEO_ID', () => {
      expect(parseYouTubeUrl('shortid')).toMatchObject({
        ok: false,
        code: 'INVALID_VIDEO_ID',
      });
      expect(parseYouTubeUrl('https://www.youtube.com/watch?v=bad')).toMatchObject({
        ok: false,
        code: 'INVALID_VIDEO_ID',
      });
      expect(parseYouTubeUrl('https://www.youtube.com/watch')).toMatchObject({
        ok: false,
        code: 'INVALID_VIDEO_ID',
      });
      expect(parseYouTubeUrl('https://youtu.be/')).toMatchObject({
        ok: false,
        code: 'INVALID_VIDEO_ID',
      });
      expect(parseYouTubeUrl('https://www.youtube.com/shorts/123')).toMatchObject({
        ok: false,
        code: 'INVALID_VIDEO_ID',
      });
    });
  });
});
