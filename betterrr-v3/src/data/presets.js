// Preset like/dislike options shown during onboarding and in the Profile editor.
// Also the master list of love-language choices.
//
// A category can either expose a flat `options` array (rendered as one chip
// cloud) or a `groups` object keyed by sub-header name (rendered as sub-groups
// within the same screen). Use `getAllOptions(cat)` to get the flat list
// regardless of shape — scoring doesn't care which it came from.
//
// Tags are intentionally BROAD ('coffee', 'walk', 'cooking together') because
// scoring/matching is bidirectional substring (see lib/scoring.js). A profile
// tagged 'coffee' fuzzy-matches every coffee-shaped idea; a profile tagged
// only 'pour over' matches almost nothing. Each group leads with umbrella
// terms, then a few specifics for color.

export const PRESETS = {
  Food: {
    label: 'Food & drink',
    emoji: '🍜',
    groups: {
      Cuisines: {
        emoji: '🌎',
        options: [
          'Healthy', 'Thai', 'Vietnamese', 'Japanese', 'Sushi', 'Ramen', 'Korean', 'Chinese',
          'Cantonese', 'Sichuan', 'Dim sum', 'Taiwanese', 'Hong Kong', 'Filipino',
          'Malaysian', 'Indonesian', 'Singaporean', 'Indian', 'Pakistani',
          'Bangladeshi', 'Sri Lankan', 'Nepalese', 'Middle Eastern', 'Lebanese',
          'Israeli', 'Turkish', 'Persian', 'Afghan', 'Greek', 'Mediterranean',
          'Italian', 'Pizza', 'Pasta', 'French', 'Spanish', 'Tapas', 'Portuguese',
          'German', 'Austrian', 'Swiss', 'Polish', 'Russian', 'Ukrainian',
          'Georgian', 'Scandinavian', 'Nordic', 'Mexican', 'Tacos', 'Peruvian',
          'Brazilian', 'Argentinian', 'Colombian', 'Caribbean', 'Cuban',
          'Ethiopian', 'Moroccan', 'Egyptian', 'West African', 'East African',
          'American', 'Southern', 'Cajun', 'BBQ', 'Burgers', 'Steakhouse',
          'Seafood', 'Diner', 'British', 'Irish', 'Australian', 'Vegetarian',
          'Vegan', 'Plant-based', 'Fusion', 'Spicy',
        ],
      },
      'Sweets & bakery': {
        emoji: '🍰',
        options: [
          'Chocolate', 'Dark chocolate', 'Milk chocolate', 'White chocolate',
          'Bean-to-bar', 'Ice cream', 'Gelato', 'Sorbet', 'Frozen yogurt',
          'Pastries', 'Croissants', 'Pain au chocolat', 'Danish', 'Cinnamon rolls',
          'Sticky buns', 'Donuts', 'Beignets', 'Churros', 'Cakes', 'Cheesecake',
          'Tiramisu', 'Tres leches', 'Carrot cake', 'Red velvet', 'Cookies',
          'Brownies', 'Blondies', 'Pies', 'Tarts', 'Fruit tart', 'Lemon tart',
          'Pecan pie', 'Apple pie', 'Mochi', 'Daifuku', 'Macarons', 'Madeleines',
          'Eclairs', 'Profiteroles', 'Baklava', 'Kunafa', 'Halva', 'Crêpes',
          'Pancakes', 'Waffles', 'French toast', 'Pudding', 'Panna cotta',
          'Mousse', 'Fresh fruit', 'Berries', 'Stone fruit', 'Tropical fruit',
          'Sourdough', 'Bakery',
        ],
      },
      Drinks: {
        emoji: '☕',
        options: [
          'Coffee', 'Espresso', 'Americano', 'Long black', 'Latte', 'Cappuccino',
          'Flat white', 'Cortado', 'Macchiato', 'Cold brew', 'Iced coffee',
          'Pour over', 'French press', 'Aeropress', 'Moka pot', 'Tea', 'Black tea',
          'Green tea', 'White tea', 'Oolong', 'Herbal tea', 'Chai', 'Matcha',
          'Hojicha', 'Genmaicha', 'Boba', 'Thai iced tea', 'Bubble tea',
          'Hot chocolate', 'Golden milk', 'Smoothie', 'Protein shake', 'Juice',
          'Fresh pressed', 'Lemonade', 'Kombucha', 'Kefir', 'Sparkling water',
          'Mineral water', 'Wine', 'Red', 'White', 'Rosé', 'Orange wine',
          'Sparkling', 'Champagne', 'Prosecco', 'Cava', 'Sake', 'Beer', 'Lager',
          'Pilsner', 'IPA', 'Hazy IPA', 'Stout', 'Porter', 'Sour', 'Wheat',
          'Non-alcoholic beer', 'Cider', 'Mead', 'Cocktails', 'Spritz',
          'Aperol spritz', 'Negroni', 'Old fashioned', 'Martini', 'Margarita',
          'Mojito', 'Whiskey sour', 'Whiskey', 'Bourbon', 'Scotch', 'Rye',
          'Mezcal', 'Tequila', 'Gin', 'Vodka', 'Rum', 'Mocktails', 'Zero-proof',
        ],
      },
      Savory: {
        emoji: '🧀',
        options: [
          'Cheese', 'Charcuterie', 'Oysters', 'Caviar', 'Fresh bread',
          'Olive oil', 'Truffle', 'Kimchi', 'Miso', 'Curry', 'Fried chicken',
          'Steak', 'Dumplings', 'Noodles', 'Soup',
        ],
      },
      Dietary: {
        emoji: '🥗',
        options: [
          'Vegetarian', 'Vegan', 'Pescatarian', 'Gluten-free', 'Dairy-free',
          'Halal', 'Kosher', 'Low-spice', 'Loves spicy', 'Nut allergy',
          'Shellfish allergy', 'Sober-friendly',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Cilantro', 'Blue cheese', 'Very sweet desserts', 'Raw onions',
          'Olives', 'Mushrooms', 'Anchovies', 'Bell peppers', 'Black licorice',
          'Fast food', 'Buffets', 'Fine dining (stuffy)',
        ],
      },
    },
  },
General: {
    label: 'General likes',
    emoji: '❤️',
    groups: {
      'Interests & hobbies': {
        emoji: '💡',
        options: [
          'Photography', 'Baking', 'Plants', 'Writing', 'Reading', 'Volunteering', 'Investing',
          'Tech', 'Entrepreneurship', 'History', 'Art',
          'Science', 'Astronomy', 'Astrology', 'Tarot', 'Podcasts',
          'Audiobooks', 'Stand-up comedy', 'Architecture', 'Interior design',
          'Fashion', 'Language learning', 'Trivia nights',
        ],
      },
      'Lifestyle & habits': {
        emoji: '🌱',
        options: [
          'Minimalism', 'Zero-waste', 'Sustainability', 'Digital nomad',
          'Van life', 'City living', 'Suburbs', 'Country life', 
          'Always traveling', 'Homebody', 'Daily meditation', 'Journaling',
          'Early bird', 'Night owl',
        ],
      },
      'Pets & animals': {
        emoji: '🐾',
        options: [
          'Dogs', 'Cats', 'Reptiles', 'Birds', 'Aquariums', 'Equestrian',
          'Fostering animals', 'Dog park trips', 'Cuddling with pets',
          'Allergic to cats', 'Allergic to dogs',
        ],
      },

      'Not into': {
        emoji: '🙅',
        options: [
          'Parties', 'Clubbing', 'Loud music', 'Large crowds', 'Small talk',
          'Public speaking', 'Spicy food', 'Hot weather', 'Cold weather',
          'Waking up early', 'Staying up late', 'Traveling', 'Flying',
          'Long-distance relationships', 'Pets', 'Animals',
        ],
      },
    },
  },
      
  Activities: {
    label: 'Activities',
    emoji: '🎨',
    groups: {
      Outdoors: {
        emoji: '🌲',
        options: [
          'Hiking', 'Beach', 'Camping', 'Kayaking', 'Paddleboarding', 'Snorkeling',
          'Surfing', 'Skiing', 'Snowboarding', 'Ice skating', 'Bike rides',
          'Long drives', 'Road trips', 'Picnics', 'Walks', 'Sunset walks',
          'Farmer\'s markets', 'Pumpkin patch', 'Apple picking', 'Botanical gardens',
          'State parks', 'National parks', 'Tidepooling', 'Stargazing', 'Nature',
          'Outdoors',
        ],
      },
      Nightlife: {
        emoji: '🍸',
        options: [
          'Bars', 'Speakeasy', 'Wine bar', 'Cocktail lounge', 'Dive bar',
          'Rooftop bar', 'Hotel lobby bar', 'Sake bar', 'Karaoke', 'Piano bar',
          'Dance club', 'LGBTQ+ club', 'Live music', 'Jazz', 'Comedy shows',
          'Burlesque', 'Drag shows', 'Open mic',
        ],
      },
      'Cafés & chill': {
        emoji: '☕',
        options: [
          'Coffee shops', 'Specialty coffee', 'Book café', 'Matcha café',
          'Cat café', 'Boba shop', 'Bookstores', 'Indie bookstores', 'Vinyl shops',
          'Libraries', 'Thrift shopping', 'Flea markets', 'Vintage', 'Estate sales',
          'Window shopping', 'Boutique browsing',
        ],
      },
      'Arts & culture': {
        emoji: '🖼️',
        options: [
          'Art galleries', 'Museums', 'Modern art', 'Natural history museum',
          'Science museum', 'Aquariums', 'Zoos', 'Planetarium', 'Theater',
          'Broadway', 'Ballet', 'Opera', 'Symphony', 'Art walks',
          'Gallery openings', 'Film festivals',
        ],
      },
      'Classes & making': {
        emoji: '🎨',
        options: [
          'Drawing', 'Pottery', 'Painting', 'Candle making', 'Ceramics', 'Sip & paint',
          'Cooking classes', 'Baking', 'Cooking together', 'Pasta making',
          'Sushi rolling', 'Flower arranging', 'Calligraphy', 'Mixology',
          'Wine tasting', 'Whiskey tasting', 'Creative', 'Hands-on',
        ],
      },
      'Fitness & wellness': {
        emoji: '🧘',
        options: [
          'Yoga', 'Hot yoga', 'Pilates', 'Barre', 'Spin class', 'Rock climbing',
          'Bouldering', 'Running', 'Tennis', 'Pickleball', 'Swimming', 'Dance',
          'Couples massage', 'Spa', 'Bathhouse', 'Hot springs', 'Sauna',
          'Float tank', 'Skincare',
        ],
      },
      'Games & play': {
        emoji: '🎯',
        options: [
          'Board games', 'Bowling', 'Mini golf', 'Arcade', 'Pinball',
          'Escape room', 'Trivia', 'Ax throwing', 'Billiards', 'Darts',
          'Laser tag', 'Go-karts', 'Batting cages', 'Ping pong', 'Top golf',
          'Disc golf', 'Paintball', 'Driving range', 'Shooting range',
        ],
      },
      'Sports & spectator': {
        emoji: '🏟️',
        options: [
          'NBA', 'NFL', 'MLB', 'NHL', 'MLS', 'College football',
          'College basketball', 'F1', 'NASCAR', 'UFC', 'MMA', 'Boxing',
          'Soccer', 'Tailgates', 'Sports bars', 'Watch parties',
          'Fantasy football',
        ],
      },
      'Cars & motorsports': {
        emoji: '🚗',
        options: [
          'Cars & coffee', 'Auto shows', 'Car museums', 'Track days',
          'Scenic drives', 'Mountain road runs', 'Classic cars', 'Detail shops',
          'Rally watching', 'Motorcycle rides',
        ],
      },
      'Beer / whiskey / cigars': {
        emoji: '🍺',
        options: [
          'Brewery tours', 'Craft beer', 'Beer gardens', 'IPA flights',
          'Whiskey tastings', 'Bourbon', 'Scotch tasting', 'Mezcal tasting',
          'Cigar lounge', 'Whiskey bar', 'Distillery tour',
        ],
      },
      'Date staples': {
        emoji: '💞',
        options: [
          'Candlelit dinners', 'Brunch', 'Coffee dates', 'Bakery crawl',
          'Ice cream', 'Movie theaters', 'Drive-in', 'Movie night', 'Takeout',
          'Cozy nights in', 'Bath + wine', 'Stargazing', 'Romantic',
        ],
      },
      'Travel & adventure': {
        emoji: '✈️',
        options: [
          'Weekend getaways', 'Day trips', 'Camping trips', 'Staycations',
          'Bed & breakfasts', 'City breaks', 'Food tours', 'Wine country',
          'Beach trips', 'Ski trips', 'Theme parks', 'Disney', 'Universal',
          'Festivals', 'Backpacking', 'Fishing', 'Hunting', 'Whiskey trail',
          'Off-roading', 'Boat trips', 'Lake trips',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Loud clubs', 'Crowded events', 'Haunted houses', 'Scary movies',
          'Bar crawls', 'Early mornings', 'Intense hikes', 'Long flights',
          'Team sports (playing)',
        ],
      },
    },
  },

  Gaming: {
    label: 'Gaming',
    emoji: '🎮',
    groups: {
      'MOBAs & esports': {
        emoji: '⚔️',
        options: [
          'League of Legends', 'Valorant', 'Dota 2', 'Overwatch 2', 'CS2',
          'Worlds watch parties', 'LCS/LEC', 'VCT', 'Watching esports',
        ],
      },
      Nintendo: {
        emoji: '🍄',
        options: [
          'Pokémon', 'Zelda: Tears of the Kingdom', 'Zelda: Breath of the Wild',
          'Mario Kart', 'Super Mario Wonder', 'Animal Crossing', 'Splatoon 3',
          'Smash Bros', 'Metroid', 'Kirby', 'Fire Emblem', 'Mario Party',
        ],
      },
      'RPGs & JRPGs': {
        emoji: '⚔️',
        options: [
          'Elden Ring', "Baldur's Gate 3", 'Final Fantasy XIV',
          'Final Fantasy VII Rebirth', 'Persona 5 Royal', 'Persona 3 Reload',
          'Genshin Impact', 'Honkai: Star Rail', 'Zenless Zone Zero',
          'Wuthering Waves', 'Skyrim', 'Witcher 3', 'Cyberpunk 2077',
          'Dragon Age', 'Mass Effect',
        ],
      },
      'Cozy & sim': {
        emoji: '🌻',
        options: [
          'Stardew Valley', 'Animal Crossing', 'Cozy Grove', 'Palia',
          'Spiritfarer', 'Unpacking', 'Coral Island', 'Fields of Mistria',
          'Infinity Nikki', 'Dress to Impress (Roblox)', 'The Sims 4',
          'House Flipper',
        ],
      },
      'Shooters & battle royale': {
        emoji: '🔫',
        options: [
          'Valorant', 'CS2', 'Call of Duty', 'Apex Legends', 'Fortnite',
          'Rainbow Six Siege', 'Destiny 2', 'Helldivers 2', 'The Finals',
        ],
      },
      'MMOs & live service': {
        emoji: '🌍',
        options: [
          'Final Fantasy XIV', 'World of Warcraft', 'Old School RuneScape',
          'Guild Wars 2', 'Lost Ark', 'Destiny 2', 'Warframe',
        ],
      },
      'Fighting & party': {
        emoji: '🥊',
        options: [
          'Street Fighter 6', 'Tekken 8', 'Smash Ultimate', 'Mortal Kombat 1',
          'Guilty Gear Strive', 'Mario Party', 'Jackbox',
        ],
      },
      'Indie & narrative': {
        emoji: '🎨',
        options: [
          'Hades II', 'Balatro', 'Vampire Survivors', 'Celeste', 'Hollow Knight',
          'Silksong', 'Outer Wilds', 'Disco Elysium', 'Undertale', 'Omori',
          'Slay the Spire',
        ],
      },
      Platform: {
        emoji: '🖥️',
        options: [
          'PC', 'Steam Deck', 'Switch', 'Switch 2', 'PS5', 'PS Portal',
          'Xbox Series X', 'Mobile/gacha', 'VR (Quest)', 'VR (PSVR2)',
          'Retro consoles',
        ],
      },
    },
  },

  Movies: {
    label: 'Movies & TV',
    emoji: '🎬',
    groups: {
      'Film genres': {
        emoji: '🎞️',
        options: [
          'Rom-coms', 'Horror', 'Thrillers', 'A24 indie', 'Sci-fi', 'Action',
          'Superhero', 'Musicals', 'Animated', 'Documentaries', 'True crime',
          'Foreign films', 'Silent classics', 'Noir', 'Westerns',
          'Coming-of-age', 'Dark academia',
        ],
      },
      'Directors & eras': {
        emoji: '🎥',
        options: [
          'Wes Anderson', 'Greta Gerwig', 'Christopher Nolan',
          'Denis Villeneuve', 'Bong Joon-ho', 'Park Chan-wook',
          'Quentin Tarantino', 'Sofia Coppola', 'Studio Ghibli', 'Pixar',
          'Marvel', 'DC', 'Star Wars', '80s classics', '90s rom-coms',
          'Black & white',
        ],
      },
      TV: {
        emoji: '📺',
        options: [
          'K-dramas', 'C-dramas', 'J-dramas', 'Reality TV', 'Dating shows',
          'Love Island', 'Bachelor', 'Sitcoms', 'The Office', 'Parks & Rec',
          'Friends', 'Prestige drama', 'Succession', 'White Lotus', 'Severance',
          'The Bear', 'Crime procedurals', 'British comedy', 'Cooking shows',
          'Great British Bake Off', 'Animated (adult)', 'Bluey',
          'Anime (general)',
        ],
      },
      'Movie-date style': {
        emoji: '🍿',
        options: [
          'Indie theater', 'IMAX', 'Drive-in', 'Dinner + movie',
          'Midnight premieres', 'Movie marathons', 'Letterboxd',
        ],
      },
    },
  },

  Anime: {
    label: 'Anime & manga',
    emoji: '🔥',
    groups: {
      'Current favorites': {
        emoji: '🔥',
        options: [
          'Frieren', 'Dan Da Dan', 'Jujutsu Kaisen', 'Chainsaw Man',
          'Solo Leveling', 'Spy x Family', 'Oshi no Ko', 'Apothecary Diaries',
          'Delicious in Dungeon', 'Wind Breaker', 'Kaiju No. 8',
          'Bleach: TYBW',
        ],
      },
      'Shonen classics': {
        emoji: '⚡',
        options: [
          'One Piece', 'Naruto', 'Bleach', 'Demon Slayer', 'My Hero Academia',
          'Hunter x Hunter', 'Fullmetal Alchemist', 'Dragon Ball Z',
          'Yu Yu Hakusho', "JoJo's Bizarre Adventure",
        ],
      },
      'Studio Ghibli': {
        emoji: '🐉',
        options: [
          'Spirited Away', 'My Neighbor Totoro', "Howl's Moving Castle",
          'Princess Mononoke', "Kiki's Delivery Service", 'Ponyo',
          'The Boy and the Heron', 'Castle in the Sky', 'When Marnie Was There',
          'Whisper of the Heart',
        ],
      },
      'Seinen & prestige': {
        emoji: '🎭',
        options: [
          'Attack on Titan', 'Vinland Saga', 'Monster', 'Berserk',
          'Neon Genesis Evangelion', 'Cowboy Bebop', 'Mushishi',
          'Mob Psycho 100', '86', 'Made in Abyss', 'Vagabond',
        ],
      },
      'Romance & slice-of-life': {
        emoji: '💕',
        options: [
          'Fruits Basket', 'Toradora!', 'Horimiya', 'Kaguya-sama',
          'My Dress-Up Darling', 'Clannad', 'A Silent Voice', 'Your Name',
          'Weathering with You', 'Suzume', 'Skip and Loafer', 'Nana',
          'Laid-Back Camp', 'K-On!', 'Yuru Camp',
        ],
      },
      Genres: {
        emoji: '📚',
        options: [
          'Shonen', 'Shojo', 'Seinen', 'Josei', 'Isekai', 'Mecha', 'Sports',
          'Cyberpunk', 'Slice of life', 'Romance', 'Horror', 'Psychological',
          'BL', 'Yuri',
        ],
      },
      'Manga & merch': {
        emoji: '🛍️',
        options: [
          'Manga', 'Webtoons', 'Manhwa', 'Light novels', 'Nendoroids',
          'Figures', 'Plushies', 'Art books', 'Cosplay', 'Conventions',
          'Anime Expo',
        ],
      },
    },
  },

  Music: {
    label: 'Music',
    emoji: '🎵',
    groups: {
      Genres: {
        emoji: '🎧',
        options: [
          'Indie pop', 'Indie rock', 'Bedroom pop', 'Dream pop', 'Shoegaze',
          'K-pop', 'J-pop', 'C-pop', 'Latin pop', 'Reggaeton', 'Hip-hop',
          'R&B', 'Neo-soul', 'Trap', 'Jazz', 'Lo-fi', 'Ambient', 'Classical',
          'Folk', 'Country', 'Americana', 'EDM', 'House', 'Techno',
          'Drum & bass', 'Hyperpop', 'Metal', 'Punk', 'Emo', 'Afrobeats',
          'Disco', 'Funk',
        ],
      },
      'Artists they play': {
        emoji: '⭐',
        options: [
          'Taylor Swift', 'Olivia Rodrigo', 'Sabrina Carpenter', 'Chappell Roan',
          'Mitski', 'Phoebe Bridgers', 'Lana Del Rey', 'Lorde', 'Billie Eilish',
          'SZA', 'Beyoncé', 'Rihanna', 'Frank Ocean', 'Tyler, the Creator',
          'The Weeknd', 'Bad Bunny', 'Karol G', 'Rosalía', 'BTS', 'NewJeans',
          'Le Sserafim', 'TWICE', 'BLACKPINK', 'Stray Kids', 'aespa', 'Clairo',
          'Beabadoobee', 'boygenius', 'Japanese Breakfast', 'Fleetwood Mac',
          'Arctic Monkeys', 'The 1975', 'Radiohead', 'Kendrick Lamar', 'Drake',
          'Doja Cat',
        ],
      },
      'Concert & venue vibes': {
        emoji: '🎤',
        options: [
          'Concerts', 'Arena tours', 'Festivals', 'Coachella', 'Outside Lands',
          'Lollapalooza', 'Intimate venues', 'Jazz clubs', 'Acoustic',
          'Piano bars', 'EDM festivals', 'Raves', 'Symphony', 'Opera house',
        ],
      },
    },
  },

  Places: {
    label: 'Places & hangouts',
    emoji: '📍',
    groups: {
      Cafés: {
        emoji: '☕',
        options: [
          'Coffee shops', 'Specialty coffee', 'Matcha bar', 'Boba shop',
          'Book café', 'Cat café', 'Dog café', 'Dessert café', 'French bakery',
          'Brunch spots', 'Indie cafés',
        ],
      },
      Bars: {
        emoji: '🍸',
        options: [
          'Bars', 'Speakeasies', 'Wine bars', 'Cocktail lounge', 'Hotel bar',
          'Rooftop bar', 'Dive bar', 'Sports bar', 'Beer garden', 'Irish pub',
          'Sake bar', 'Whiskey bar', 'Mezcal bar', 'Queer bars',
        ],
      },
      'Clubs & nightlife': {
        emoji: '💃',
        options: [
          'Dance clubs', 'LGBTQ+ clubs', 'Warehouse parties', 'Live music',
          'Jazz clubs', 'Blues bars', 'Piano bars', 'Comedy clubs', 'Burlesque',
        ],
      },
      'Scenes & neighborhoods': {
        emoji: '🌆',
        options: [
          'Chinatown', 'Koreatown', 'Little Tokyo', 'Little Italy',
          'Arts district', 'Waterfront', 'Riverwalk', 'Downtown',
          'Bookstore neighborhood', 'Historic districts',
        ],
      },
      Shopping: {
        emoji: '🛍️',
        options: [
          'Thrift', 'Vintage', 'Flea markets', 'Night markets',
          'Farmers markets', 'Record stores', 'Boutiques', 'Sephora',
          'Artisan markets',
        ],
      },
      'Chill spots': {
        emoji: '🌳',
        options: [
          'Botanical gardens', 'Parks', 'Lakeside', 'Rooftop parks',
          'Aquariums', 'Art museums', 'Zen gardens', 'Conservatories',
          'Observatories',
        ],
      },
    },
  },

  Gifts: {
    label: 'Gifts & little things',
    emoji: '🎁',
    groups: {
      Flowers: {
        emoji: '💐',
        options: [
          'Flowers', 'Peonies', 'Roses', 'Tulips', 'Sunflowers', 'Ranunculus',
          'Orchids', 'Lilies', 'Hydrangeas', 'Wildflower mix', 'Dried bouquets',
          'Single-stem weekly',
        ],
      },
      Jewelry: {
        emoji: '💎',
        options: [
          'Jewelry', 'Gold', 'Vintage jewelry', 'Fine jewelry', 'Sterling silver',
          'Pearls', 'Earrings', 'Huggies', 'Necklaces', 'Pendant', 'Rings',
          'Anklets', 'Bracelets',
        ],
      },
      'Self-care': {
        emoji: '🛁',
        options: [
          'Skincare', 'Korean skincare', 'Luxury skincare', 'Perfume', 'Candles',
          'Bath salts', 'Silk pajamas', 'Robes', 'Silk scrunchies',
          'Satin pillowcase', 'Gua sha', 'Hair oils', 'Cologne', 'Beard oil',
          'Beard balm', 'Aftershave', 'Razor', "Men's skincare", 'Hair pomade',
        ],
      },
      'Watches & EDC': {
        emoji: '⌚',
        options: [
          'Watch', 'Mechanical watch', 'Dive watch', 'Field watch',
          'Vintage watch', 'Apple Watch', 'Garmin', 'Wallet', 'Card holder',
          'Money clip', 'Pocket knife', 'Multi-tool', 'Keychain',
          'Sunglasses', 'Cuff', 'Signet ring', 'Cufflinks', 'Tie bar',
        ],
      },
      'Sneakers & gear': {
        emoji: '👟',
        options: [
          'Sneakers', 'Jordans', 'Air Force 1s', 'Dunks', 'Yeezys',
          'New Balance', 'Sambas', 'Hoka', 'Salomons', 'Vans', 'Converse',
          'Hoodies', 'Bomber jacket', 'Leather jacket', 'Flannel',
          'Carhartt', 'Dickies', 'Patagonia', "Arc'teryx", 'Cap', 'Beanies',
          'Cargo pants', 'Workout gear',
        ],
      },
      'Hobby & gear': {
        emoji: '🎯',
        options: [
          'Cast iron pan', 'Chef knife', 'Whetstone', 'Espresso machine',
          'Hand grinder', 'Whiskey decanter', 'Cocktail kit', 'BBQ smoker',
          'Pellet grill', 'Pizza oven', 'Dumbbells', 'Pull-up bar',
          'Foam roller', 'Massage gun', 'Power drill', 'Toolbox', 'Workbench',
          'Speakers', 'Turntable', 'Headphones', 'Studio monitors',
          'DSLR camera', 'Lens', 'Camera bag', 'Drone', 'Mountain bike',
          'Road bike', 'Surfboard', 'Snowboard', 'Skis', 'Fishing rod',
          'Tackle box', 'Tent', 'Sleeping bag', 'Cooler',
        ],
      },
      'Home & decor': {
        emoji: '🏡',
        options: [
          'Ceramic mugs', 'Pottery', 'Throw blankets', 'Cashmere blanket',
          'Art prints', 'Vintage frames', 'Plants', 'Rare plants', 'Succulents',
          'Vinyl records', 'Bookends', 'Coffee table books',
        ],
      },
      'Clothing & accessories': {
        emoji: '🧣',
        options: [
          'Cashmere sweater', 'Designer bag', 'Concert tees', 'Cozy socks',
          'Silk scarves', 'Hair clips', 'Beanies', 'Sunglasses',
        ],
      },
      'Tech & gadgets': {
        emoji: '🎧',
        options: [
          'AirPods', 'Kindle', 'iPad', 'Film camera', 'Polaroid',
          'Apple Watch', 'Portable speaker', 'Smart lights',
          'E-reader accessories',
        ],
      },
      'Cute & handmade': {
        emoji: '🧸',
        options: [
          'Handwritten notes', 'Love letters', 'Photo books', 'Scrapbook',
          'Stuffed animals', 'Squishmallows', 'Pop figures', 'Stationery',
          'Sticker packs', 'Washi tape', 'Custom whiskey glass',
          'Engraved zippo', 'Engraved knife', 'Custom playing cards',
          'Patch jacket', 'Vinyl pressing',
        ],
      },
      Edible: {
        emoji: '🍫',
        options: [
          'Chocolate', 'Bean-to-bar chocolate', 'Fruit basket', 'Matcha kit',
          'Tea sampler', 'Bakery box', 'Honey', 'Hot sauce', 'Jerky box',
          'Bourbon flight', 'Scotch', 'Cigar sampler', 'Steak box',
          'Coffee bean subscription',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Generic chocolate boxes', 'Mass-market cards', 'Cliché red roses',
          'Drugstore teddy bears', 'Stuffed animals with hearts',
          'Gift cards only', 'Perfume (scent-sensitive)',
        ],
      },
    },
  },

  Vibes: {
    label: 'Vibes & energy',
    emoji: '✨',
    options: [
      'Cozy', 'Curious', 'Slow mornings', 'Golden hour', 'Rainy reading days',
      'Spontaneous', 'Nature-forward', 'Minimal', 'Playful', 'Romantic',
      'Adventurous', 'Thoughtful', 'Quiet nights in', 'Homebody',
      'Social butterfly', 'Chaotic good', 'Dark academia', 'Cottagecore',
      'Coastal grandma', 'Clean girl', 'Old money', 'Y2K', 'Soft girl',
      'Tomboy', 'E-girl', 'Goth', 'Indie sleaze', 'Outdoorsy', 'Gym rat',
      'Gearhead', 'Workshop guy', 'Sneakerhead', 'Streetwear', 'Workwear',
      'Tech-forward', 'Audiophile', 'Foodie', 'Tinkerer', 'Introvert',
      'Extrovert', 'Ambivert', 'Early bird', 'Night owl', 'Big planner',
      'Go-with-the-flow',
      // Dislikes
      'Loud', 'Rushed', 'Crowded', 'Chaotic', 'Formal', 'Small talk',
      'Surprises',
    ],
  },
};

// Flatten a category to a single list of options, whether it uses groups or a
// flat `options` array. Used for "is this a custom-added item?" checks and by
// any consumer that doesn't care about sub-groupings.
export function getAllOptions(categoryId) {
  const cat = PRESETS[categoryId];
  if (!cat) return [];
  if (cat.options) return cat.options;
  if (cat.groups) return Object.values(cat.groups).flatMap(g => g.options || []);
  return [];
}

// Returns an array of { groupName, emoji, options } for rendering, regardless
// of whether the category uses groups or a flat options list. For flat
// categories the single group is named ''.
export function getRenderGroups(categoryId) {
  const cat = PRESETS[categoryId];
  if (!cat) return [];
  if (cat.groups) {
    return Object.entries(cat.groups).map(([groupName, g]) => ({
      groupName, emoji: g.emoji, options: g.options || [],
    }));
  }
  return [{ groupName: '', emoji: cat.emoji, options: cat.options || [] }];
}

export const LOVE_LANGUAGES = [
  { id: 'Acts of service',       emoji: '🤲', desc: 'Small helpful actions' },
  { id: 'Quality time',          emoji: '☕', desc: 'Undivided attention' },
  { id: 'Physical touch',        emoji: '🤗', desc: 'Closeness and contact' },
  { id: 'Words of affirmation',  emoji: '💬', desc: 'Told, not shown' },
  { id: 'Gifts',                 emoji: '🎁', desc: 'Thoughtful somethings' },
];
