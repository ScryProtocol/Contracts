// Preset like/dislike options shown during onboarding and in the Profile editor.
// Also the master list of love-language choices.

export const PRESETS = {
  Food: {
    label: 'Food & drink',
    emoji: '🍜',
    options: ['Spicy Thai', 'Italian pasta', 'Sushi', 'Ramen', 'Indian', 'Ethiopian', 'Mexican', 'Oat milk lattes', 'Dark chocolate', 'Oysters', 'Fresh berries', 'Homemade pizza', 'Tacos', 'Dumplings', 'Cheese plates', 'Wine', 'Cocktails', 'Matcha', 'Croissants', 'Sourdough', 'Cilantro', 'Blue cheese', 'Very sweet desserts', 'Raw onions', 'Olives'],
  },
  Activities: {
    label: 'Activities & outings',
    emoji: '🎨',
    options: ['Pottery class', 'Hiking', 'Bookstores', 'Candlelit dinners', 'Live jazz', 'Live music', 'Farmer\'s markets', 'Museums', 'Art galleries', 'Long drives', 'Cooking together', 'Beach days', 'Road trips', 'Board games', 'Movie theaters', 'Wine tastings', 'Thrift shopping', 'Yoga', 'Bike rides', 'Picnics', 'Comedy shows', 'Karaoke', 'Loud clubs', 'Crowded events', 'Haunted houses'],
  },
  Gifts: {
    label: 'Gifts & little things',
    emoji: '🎁',
    options: ['Handwritten notes', 'Flowers (peonies)', 'Flowers (roses)', 'Flowers (tulips)', 'Vintage jewelry', 'Fine jewelry', 'Books', 'Candles (bergamot)', 'Candles (vanilla)', 'Ceramic mugs', 'Silk scrunchies', 'Stationery', 'Perfume', 'Skincare', 'Art prints', 'Plants', 'Chocolate (dark)', 'Earrings', 'Socks (cute)', 'Stuffed animals', 'Generic chocolate boxes', 'Mass-market cards'],
  },
  Vibes: {
    label: 'Vibes & energy',
    emoji: '✨',
    options: ['Cozy', 'Curious', 'Slow mornings', 'Golden hour', 'Rainy reading days', 'Spontaneous', 'Nature-forward', 'Minimal', 'Playful', 'Romantic', 'Adventurous', 'Thoughtful', 'Quiet nights in', 'Loud', 'Rushed', 'Crowded', 'Chaotic', 'Formal'],
  },
};

export const LOVE_LANGUAGES = [
  { id: 'Acts of service',       emoji: '🤲', desc: 'Small helpful actions' },
  { id: 'Quality time',          emoji: '☕', desc: 'Undivided attention' },
  { id: 'Physical touch',        emoji: '🤗', desc: 'Closeness and contact' },
  { id: 'Words of affirmation',  emoji: '💬', desc: 'Told, not shown' },
  { id: 'Gifts',                 emoji: '🎁', desc: 'Thoughtful somethings' },
];
