import type { CategoryId, CefrLevel, Gender, PartOfSpeech, WordSeed } from '../../types/vocab';

export function w(
  german: string,
  english: string,
  ipa: string,
  phonetic: string,
  category: CategoryId,
  pos: PartOfSpeech,
  level: CefrLevel,
  exampleDe: string,
  exampleEn: string,
  article?: Gender,
  plural?: string,
): WordSeed {
  return {
    german,
    english,
    ipa,
    phonetic,
    category,
    pos,
    level,
    exampleDe,
    exampleEn,
    ...(article ? { article } : {}),
    ...(plural ? { plural } : {}),
  };
}
