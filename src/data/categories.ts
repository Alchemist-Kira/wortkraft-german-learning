import type { CategoryMeta } from '../types/vocab';

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'essentials',
    label: 'Essentials',
    germanLabel: 'Grundlagen',
    description: 'Greetings, polite expressions, and everyday survival phrases.',
  },
  {
    id: 'pronouns',
    label: 'Pronouns & Connectors',
    germanLabel: 'Pronomen & Bindewörter',
    description: 'Pronouns, question words, prepositions, and sentence connectors.',
  },
  {
    id: 'core-verbs',
    label: 'Core Verbs',
    germanLabel: 'Grundverben',
    description: 'Most frequent German verbs including modal and auxiliary verbs.',
  },
  {
    id: 'daily-verbs',
    label: 'Daily Actions',
    germanLabel: 'Alltagsverben',
    description: 'Action verbs used in daily routines, errands, and conversations.',
  },
  {
    id: 'people',
    label: 'People & Family',
    germanLabel: 'Menschen & Familie',
    description: 'Family members, relationships, roles, and social contacts.',
  },
  {
    id: 'time-numbers',
    label: 'Time & Numbers',
    germanLabel: 'Zeit & Zahlen',
    description: 'Numbers, days, months, seasons, and time expressions.',
  },
  {
    id: 'food',
    label: 'Food & Drink',
    germanLabel: 'Essen & Trinken',
    description: 'Meals, ingredients, beverages, and dining vocabulary.',
  },
  {
    id: 'home',
    label: 'Home & Living',
    germanLabel: 'Wohnen & Haushalt',
    description: 'Rooms, furniture, appliances, and everyday household objects.',
  },
  {
    id: 'travel',
    label: 'Travel & City',
    germanLabel: 'Reisen & Stadt',
    description: 'Transport, directions, places in town, and accommodation.',
  },
  {
    id: 'work',
    label: 'Work & Study',
    germanLabel: 'Arbeit & Studium',
    description: 'Office, school, careers, technology, and communication.',
  },
  {
    id: 'body-health',
    label: 'Body & Health',
    germanLabel: 'Körper & Gesundheit',
    description: 'Body parts, symptoms, medical visits, and wellbeing.',
  },
  {
    id: 'nature',
    label: 'Nature & Weather',
    germanLabel: 'Natur & Wetter',
    description: 'Weather conditions, seasons, landscapes, and animals.',
  },
  {
    id: 'adjectives',
    label: 'Descriptions & Adjectives',
    germanLabel: 'Adjektive & Adverbien',
    description: 'High-frequency adjectives for size, quality, mood, and speed.',
  },
  {
    id: 'shopping',
    label: 'Shopping & Money',
    germanLabel: 'Einkaufen & Geld',
    description: 'Stores, prices, payments, clothing, and everyday purchases.',
  },
];

export const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
