import type { CompoundPart } from '../types/vocab';

export const COMPOUND_PARTS: Record<string, CompoundPart[]> = {
  Krankenhaus: [
    { part: 'krank', meaning: 'sick' },
    { part: 'Haus', meaning: 'house', article: 'das' },
  ],
  Schlafzimmer: [
    { part: 'schlafen', meaning: 'to sleep' },
    { part: 'Zimmer', meaning: 'room', article: 'das' },
  ],
  Wohnzimmer: [
    { part: 'wohnen', meaning: 'to live / reside' },
    { part: 'Zimmer', meaning: 'room', article: 'das' },
  ],
  Kühlschrank: [
    { part: 'kühl', meaning: 'cool' },
    { part: 'Schrank', meaning: 'cupboard', article: 'der' },
  ],
  Handtuch: [
    { part: 'Hand', meaning: 'hand', article: 'die' },
    { part: 'Tuch', meaning: 'cloth', article: 'das' },
  ],
  Frühstück: [
    { part: 'früh', meaning: 'early' },
    { part: 'Stück', meaning: 'piece / bite', article: 'das' },
  ],
  Mittagessen: [
    { part: 'Mittag', meaning: 'midday', article: 'der' },
    { part: 'Essen', meaning: 'meal / food', article: 'das' },
  ],
  Abendessen: [
    { part: 'Abend', meaning: 'evening', article: 'der' },
    { part: 'Essen', meaning: 'meal / food', article: 'das' },
  ],
  Speisekarte: [
    { part: 'Speise', meaning: 'dish / food', article: 'die' },
    { part: 'Karte', meaning: 'card', article: 'die' },
  ],
  Bahnhof: [
    { part: 'Bahn', meaning: 'railway / track', article: 'die' },
    { part: 'Hof', meaning: 'yard / court', article: 'der' },
  ],
  Flughafen: [
    { part: 'Flug', meaning: 'flight', article: 'der' },
    { part: 'Hafen', meaning: 'port / harbor', article: 'der' },
  ],
  Haltestelle: [
    { part: 'halten', meaning: 'to stop' },
    { part: 'Stelle', meaning: 'spot / place', article: 'die' },
  ],
  Fahrrad: [
    { part: 'fahren', meaning: 'to ride / drive' },
    { part: 'Rad', meaning: 'wheel', article: 'das' },
  ],
  Flugzeug: [
    { part: 'Flug', meaning: 'flight', article: 'der' },
    { part: 'Zeug', meaning: 'gear / thing', article: 'das' },
  ],
  Fahrkarte: [
    { part: 'fahren', meaning: 'to travel' },
    { part: 'Karte', meaning: 'card / ticket', article: 'die' },
  ],
  Ausflug: [
    { part: 'aus', meaning: 'out' },
    { part: 'Flug', meaning: 'flight / trip', article: 'der' },
  ],
  Eingang: [
    { part: 'ein', meaning: 'in' },
    { part: 'Gang', meaning: 'passage / walk', article: 'der' },
  ],
  Ausgang: [
    { part: 'aus', meaning: 'out' },
    { part: 'Gang', meaning: 'passage / walk', article: 'der' },
  ],
  Supermarkt: [
    { part: 'super', meaning: 'super / large' },
    { part: 'Markt', meaning: 'market', article: 'der' },
  ],
  Großmutter: [
    { part: 'groß', meaning: 'grand / big' },
    { part: 'Mutter', meaning: 'mother', article: 'die' },
  ],
  Großvater: [
    { part: 'groß', meaning: 'grand / big' },
    { part: 'Vater', meaning: 'father', article: 'der' },
  ],
  Uhrzeit: [
    { part: 'Uhr', meaning: 'clock', article: 'die' },
    { part: 'Zeit', meaning: 'time', article: 'die' },
  ],
  Montag: [
    { part: 'Mond', meaning: 'moon', article: 'der' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Dienstag: [
    { part: 'Dienst / Tyr', meaning: 'service / Tuesday root' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Mittwoch: [
    { part: 'Mitte', meaning: 'middle', article: 'die' },
    { part: 'Woche', meaning: 'week', article: 'die' },
  ],
  Donnerstag: [
    { part: 'Donner', meaning: 'thunder', article: 'der' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Freitag: [
    { part: 'Freia', meaning: 'Freya (Norse)' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Samstag: [
    { part: 'Sabbat', meaning: 'Sabbath root' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Sonntag: [
    { part: 'Sonne', meaning: 'sun', article: 'die' },
    { part: 'Tag', meaning: 'day', article: 'der' },
  ],
  Aufgabe: [
    { part: 'auf', meaning: 'on / up' },
    { part: 'Gabe', meaning: 'gift / assignment', article: 'die' },
  ],
  Nachricht: [
    { part: 'nach', meaning: 'after / toward' },
    { part: 'richten', meaning: 'to direct / report' },
  ],
  Zeitung: [
    { part: 'Zeit', meaning: 'time', article: 'die' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  Gesundheit: [
    { part: 'gesund', meaning: 'healthy' },
    { part: '-heit', meaning: 'state suffix (always die)' },
  ],
  Vorsicht: [
    { part: 'vor', meaning: 'ahead / forward' },
    { part: 'Sicht', meaning: 'sight / view', article: 'die' },
  ],
  Bäckerei: [
    { part: 'Bäcker', meaning: 'baker', article: 'der' },
    { part: '-ei', meaning: 'shop suffix (always die)' },
  ],
  Wohnung: [
    { part: 'wohnen', meaning: 'to reside' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  Rechnung: [
    { part: 'rechnen', meaning: 'to calculate' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  Prüfung: [
    { part: 'prüfen', meaning: 'to test / check' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  Kleidung: [
    { part: 'kleiden', meaning: 'to clothe' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  Quittung: [
    { part: 'quitt', meaning: 'settled / even' },
    { part: '-ung', meaning: 'noun suffix (always die)' },
  ],
  langweilig: [
    { part: 'lang', meaning: 'long' },
    { part: 'Weile', meaning: 'while / time', article: 'die' },
  ],
  geradeaus: [
    { part: 'gerade', meaning: 'straight' },
    { part: 'aus', meaning: 'out / ahead' },
  ],
};
