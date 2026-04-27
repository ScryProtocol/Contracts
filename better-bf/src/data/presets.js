// Preset like/dislike options shown during onboarding and in the Profile editor.
// Also the master list of love-language choices.
//
// A category can either expose a flat `options` array (rendered as one chip
// cloud) or a `groups` object keyed by sub-header name (rendered as sub-groups
// within the same screen). Use `getAllOptions(cat)` to get the flat list
// regardless of shape — scoring doesn't care which it came from.

export const PRESETS = {
  Food: {
    label: 'Food & drink',
    emoji: '🍜',
    groups: {
      Cuisines: {
        emoji: '🌎',
        options: [
          'Spicy Thai', 'Italian pasta', 'Sushi', 'Ramen', 'Korean BBQ', 'Indian', 'Ethiopian',
          'Mexican', 'Taco trucks', 'Vietnamese pho', 'Dim sum', 'Dumplings', 'Hot pot', 'Izakaya',
          'French bistro', 'Mediterranean', 'Greek', 'Spanish tapas', 'Middle Eastern', 'Peruvian',
          'Soul food', 'Cajun', 'Southern BBQ', 'Pizza night', 'Burgers', 'Poke bowls', 'Banh mi',
          'Steakhouse', 'BBQ ribs', 'Smash burgers', 'Wings night', 'Brisket', 'Texas BBQ',
          'Hot wings', 'Diner breakfast',
        ],
      },
      'Sweets & snacks': {
        emoji: '🍰',
        options: [
          'Dark chocolate', 'Milk chocolate', 'Mochi', 'Macarons', 'Croissants', 'Cinnamon rolls',
          'Cheesecake', 'Tiramisu', 'Ice cream', 'Gelato', 'Soft serve', 'Taiyaki', 'Crêpes',
          'Fresh berries', 'Stone fruit', 'Sourdough', 'Pastries', 'Donuts',
        ],
      },
      Drinks: {
        emoji: '☕',
        options: [
          'Oat milk latte', 'Matcha latte', 'Drip coffee', 'Espresso', 'Cold brew', 'Pour over',
          'Chai', 'Boba tea', 'Hojicha', 'Earl grey', 'Herbal tea',
          'Natural wine', 'Red wine', 'White wine', 'Champagne', 'Sake', 'Craft beer', 'IPA',
          'Gin & tonic', 'Old fashioned', 'Martini (dirty)', 'Spicy margarita', 'Mezcal', 'Aperol spritz',
          'Mocktails', 'Kombucha',
          'Bourbon', 'Single-malt scotch', 'Rye whiskey', 'Negroni', 'Manhattan',
          'Boulevardier', 'Stout', 'Hazy IPA', 'Pilsner',
        ],
      },
      Savory: {
        emoji: '🧀',
        options: [
          'Cheese plates', 'Charcuterie', 'Oysters', 'Caviar', 'Fresh bread', 'Olive oil & balsamic',
          'Truffle anything', 'Kimchi', 'Miso soup', 'Curry', 'Fried chicken', 'Steak frites',
        ],
      },
      Dietary: {
        emoji: '🥗',
        options: [
          'Vegetarian', 'Vegan', 'Pescatarian', 'Gluten-free', 'Dairy-free', 'Halal', 'Kosher',
          'Low-spice', 'Loves spicy', 'Nut allergy', 'Shellfish allergy', 'Sober-friendly',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Cilantro', 'Blue cheese', 'Very sweet desserts', 'Raw onions', 'Olives', 'Mushrooms',
          'Anchovies', 'Bell peppers', 'Black licorice', 'Fast food', 'Buffets', 'Fine dining (stuffy)',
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
          'Hiking', 'Beach days', 'Camping', 'Kayaking', 'Paddleboarding', 'Snorkeling', 'Surfing',
          'Skiing', 'Snowboarding', 'Ice skating', 'Bike rides', 'Long drives', 'Road trips',
          'Picnics', 'Sunset walks', "Farmer's markets", 'Pumpkin patch', 'Apple picking',
          'Botanical gardens', 'State parks', 'National parks', 'Tidepooling', 'Stargazing',
        ],
      },
      Nightlife: {
        emoji: '🍸',
        options: [
          'Speakeasy bars', 'Wine bars', 'Natural wine bar', 'Cocktail lounge', 'Dive bar',
          'Rooftop bar', 'Hotel lobby bar', 'Sake bar', 'Karaoke', 'Piano bar',
          'Dance club', 'LGBTQ+ club', 'Live music venue', 'Jazz club', 'Comedy club',
          'Burlesque', 'Drag shows', 'Open mic',
        ],
      },
      'Cafés & chill': {
        emoji: '☕',
        options: [
          'Specialty coffee', 'Book café', 'Matcha café', 'Cat café', 'Boba shop',
          'Bookstores', 'Indie bookstores', 'Vinyl shops', 'Libraries',
          'Thrift shopping', 'Flea markets', 'Vintage fairs', 'Estate sales',
          'Window shopping', 'Designer boutique browsing',
        ],
      },
      'Arts & culture': {
        emoji: '🖼️',
        options: [
          'Art galleries', 'Museums', 'Modern art', 'Natural history museum', 'Science museum',
          'Aquariums', 'Zoos', 'Planetarium', 'Theater', 'Broadway', 'Ballet', 'Opera',
          'Symphony', 'Art walks', 'Gallery openings', 'Film festivals',
        ],
      },
      'Classes & making': {
        emoji: '🎨',
        options: [
          'Pottery class', 'Painting night', 'Candle making', 'Ceramics', 'Sip & paint',
          'Cooking classes', 'Baking together', 'Pasta making', 'Sushi rolling',
          'Flower arranging', 'Calligraphy', 'Mixology class', 'Wine tasting', 'Whiskey tasting',
        ],
      },
      'Fitness & wellness': {
        emoji: '🧘',
        options: [
          'Yoga', 'Hot yoga', 'Pilates', 'Barre', 'Spin class', 'Rock climbing', 'Bouldering',
          'Running together', 'Tennis', 'Pickleball', 'Swimming', 'Dance class',
          'Couples massage', 'Spa day', 'Bathhouse', 'Hot springs', 'Sauna', 'Float tank',
        ],
      },
      'Games & play': {
        emoji: '🎯',
        options: [
          'Bowling', 'Mini golf', 'Arcade', 'Retro arcade bar', 'Pinball',
          'Escape room', 'Board game café', 'Trivia night', 'Ax throwing',
          'Billiards', 'Darts', 'Laser tag', 'Go-karts', 'Batting cages',
          'Ping pong', 'Pickleball', 'Top golf', 'Disc golf', 'Paintball',
          'Driving range', 'Shooting range', 'Indoor karting',
        ],
      },
      'Sports & spectator': {
        emoji: '🏟️',
        options: [
          'NBA games', 'NFL games', 'MLB games', 'NHL games', 'MLS games',
          'College football', 'College basketball', 'F1 races', 'NASCAR',
          'UFC/MMA', 'Boxing', 'Soccer matches', 'Tailgates',
          'Sports bars', 'Watch parties', 'Fantasy football',
        ],
      },
      'Cars & motorsports': {
        emoji: '🚗',
        options: [
          'Cars & coffee', 'Auto shows', 'Car museums', 'Track days',
          'Scenic drives', 'Mountain road runs', 'Classic car shows',
          'Detail shop visits', 'Rally watching', 'Motorcycle rides',
        ],
      },
      'Beer / whiskey / cigars': {
        emoji: '🍺',
        options: [
          'Brewery tours', 'Craft beer tastings', 'Beer gardens', 'IPA flights',
          'Whiskey tastings', 'Bourbon trail', 'Scotch tasting', 'Mezcal tasting',
          'Cigar lounge', 'Speakeasy whiskey bar', 'Distillery tour',
        ],
      },
      'Date staples': {
        emoji: '💞',
        options: [
          'Candlelit dinners', 'Brunch', 'Sunday coffee', 'Bakery crawl', 'Ice cream walks',
          'Movie theaters', 'Drive-in theater', 'Movie night in', 'Takeout + show',
          'Cozy nights in', 'Bath + wine', 'Star-gazing',
        ],
      },
      'Travel & adventure': {
        emoji: '✈️',
        options: [
          'Weekend getaways', 'Day trips', 'Camping trips', 'Staycations', 'Bed & breakfasts',
          'City breaks', 'Food tours', 'Wine country', 'Beach trips', 'Ski trips',
          'Theme parks', 'Disney', 'Universal Studios', 'Festivals',
          'Backpacking trips', 'Fishing trips', 'Hunting trips', 'Whiskey trail trips',
          'Off-roading weekends', 'Boat / lake trips',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Loud clubs', 'Crowded events', 'Haunted houses', 'Scary movies', 'Bar crawls',
          'Early mornings', 'Intense hikes', 'Long flights', 'Team sports (playing)',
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
          'Pokémon','Zelda: Tears of the Kingdom', 'Zelda: Breath of the Wild', 'Mario Kart',
          'Super Mario Wonder', 'Animal Crossing', 'Splatoon 3', 'Smash Bros',
          'Metroid', 'Kirby', 'Fire Emblem', 'Mario Party',
        ],
      },
      'RPGs & JRPGs': {
        emoji: '⚔️',
        options: [
          'Elden Ring', "Baldur's Gate 3", 'Final Fantasy XIV', 'Final Fantasy VII Rebirth',
          'Persona 5 Royal', 'Persona 3 Reload', 'Genshin Impact', 'Honkai: Star Rail',
          'Zenless Zone Zero', 'Wuthering Waves', 'Skyrim', 'Witcher 3',
          'Cyberpunk 2077', 'Dragon Age', 'Mass Effect',
        ],
      },
      'Cozy & sim': {
        emoji: '🌻',
        options: [
          'Stardew Valley', 'Animal Crossing', 'Cozy Grove', 'Palia', 'Spiritfarer',
          'Unpacking', 'Coral Island', 'Fields of Mistria', 'Infinity Nikki',
          'Dress to Impress (Roblox)', 'The Sims 4', 'House Flipper',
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
          'Final Fantasy XIV', 'World of Warcraft', 'Old School RuneScape', 'Guild Wars 2',
          'Lost Ark', 'Destiny 2', 'Warframe',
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
          'Silksong', 'Outer Wilds', 'Disco Elysium', 'Undertale', 'Omori', 'Slay the Spire',
        ],
      },
      Platform: {
        emoji: '🖥️',
        options: [
          'PC', 'Steam Deck', 'Switch', 'Switch 2', 'PS5', 'PS Portal', 'Xbox Series X',
          'Mobile/gacha', 'VR (Quest)', 'VR (PSVR2)', 'Retro consoles',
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
          'Rom-coms', 'Horror', 'Psychological thrillers', 'Slasher horror',
          'A24 indie', 'Sci-fi', 'Action', 'Superhero', 'Musicals', 'Animated features',
          'Documentaries', 'True crime docs', 'Foreign films', 'Silent classics',
          'Noir', 'Westerns', 'Coming-of-age', 'Dark academia',
        ],
      },
      'Directors & eras': {
        emoji: '🎥',
        options: [
          'Wes Anderson', 'Greta Gerwig', 'Christopher Nolan', 'Denis Villeneuve',
          'Bong Joon-ho', 'Park Chan-wook', 'Quentin Tarantino', 'Sofia Coppola',
          'Studio Ghibli films', 'Pixar', 'Marvel', 'DC', 'Star Wars',
          '80s classics', '90s rom-coms', 'Black & white films',
        ],
      },
      TV: {
        emoji: '📺',
        options: [
          'K-dramas', 'C-dramas', 'J-dramas', 'Reality TV', 'Dating shows', 'Love Island',
          'Bachelor franchise', 'Sitcoms', 'The Office', 'Parks & Rec', 'Friends',
          'Prestige drama', 'Succession', 'White Lotus', 'Severance', 'The Bear',
          'Crime procedurals', 'British comedy', 'Cooking shows', 'Great British Bake Off',
          'Animated (adult)', 'Bluey', 'Anime (general)',
        ],
      },
      'Anime': {
        emoji: '🔥',
        options: [
          'Frieren', 'Dan Da Dan', 'Jujutsu Kaisen', 'Chainsaw Man', 'Solo Leveling',
          'Spy x Family', 'Oshi no Ko', 'Apothecary Diaries', 'Delicious in Dungeon',
          'Wind Breaker', 'Kaiju No. 8', 'Bleach: TYBW',
        ],
      },
      'Shonen classics': {
        emoji: '⚡',
        options: [
          'One Piece', 'Naruto / Shippuden', 'Bleach', 'Demon Slayer', 'My Hero Academia',
          'Hunter x Hunter', 'Fullmetal Alchemist: Brotherhood', 'Dragon Ball Z', 'Yu Yu Hakusho',
          'JoJo\'s Bizarre Adventure',
        ],
      },
      'Studio Ghibli': {
        emoji: '🐉',
        options: [
          'Spirited Away', 'My Neighbor Totoro', "Howl's Moving Castle", 'Princess Mononoke',
          'Kiki\'s Delivery Service', 'Ponyo', 'The Boy and the Heron', 'Castle in the Sky',
          "When Marnie Was There", 'Whisper of the Heart',
        ],
      },
      'Seinen & prestige': {
        emoji: '🎭',
        options: [
          'Attack on Titan', 'Vinland Saga', 'Monster', 'Berserk', 'Neon Genesis Evangelion',
          'Cowboy Bebop', 'Mushishi', 'Mob Psycho 100', '86', 'Made in Abyss', 'Vagabond',
        ],
      },
      'Romance & slice-of-life': {
        emoji: '💕',
        options: [
          'Fruits Basket', 'Toradora!', 'Horimiya', 'Kaguya-sama: Love is War',
          'My Dress-Up Darling', 'Clannad', 'A Silent Voice', 'Your Name',
          'Weathering with You', 'Suzume', 'Skip and Loafer', 'Nana',
          'Laid-Back Camp', 'K-On!', 'Yuru Camp',
        ],
      },
      Genres: {
        emoji: '📚',
        options: [
          'Shonen', 'Shojo', 'Seinen', 'Josei', 'Isekai', 'Mecha', 'Sports anime',
          'Cyberpunk', 'Slice of life', 'Romance', 'Horror', 'Psychological', 'BL', 'Yuri',
          'Ecchi (not into)', 'Harem (not into)',
        ],
      },
      'Manga & merch': {
        emoji: '🛍️',
        options: [
          'Reading manga', 'Webtoons', 'Manhwa', 'Light novels', 'Nendoroids', 'Figures',
          'Plushies', 'Art books', 'Cosplay', 'Conventions', 'Anime Expo',
        ],
      },
      'Movie-date style': {
        emoji: '🍿',
        options: [
          'Indie theater', 'IMAX releases', 'Drive-in', 'Dinner + movie',
          'Midnight premieres', 'Movie marathons', 'Letterboxd logging',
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
          'K-pop', 'J-pop', 'C-pop', 'Latin pop', 'Reggaeton',
          'Hip-hop', 'R&B', 'Neo-soul', 'Trap',
          'Jazz', 'Lo-fi', 'Ambient', 'Classical', 'Folk', 'Country', 'Americana',
          'EDM', 'House', 'Techno', 'Drum & bass', 'Hyperpop',
          'Metal', 'Punk', 'Emo revival', 'Afrobeats', 'Disco', 'Funk',
        ],
      },
      'Artists she plays': {
        emoji: '⭐',
        options: [
          'Taylor Swift', 'Olivia Rodrigo', 'Sabrina Carpenter', 'Chappell Roan',
          'Mitski', 'Phoebe Bridgers', 'Lana Del Rey', 'Lorde', 'Billie Eilish',
          'SZA', 'Beyoncé', 'Rihanna', 'Frank Ocean', 'Tyler, the Creator',
          'The Weeknd', 'Bad Bunny', 'Karol G', 'Rosalía',
          'BTS', 'NewJeans', 'Le Sserafim', 'TWICE', 'BLACKPINK', 'Stray Kids', 'aespa',
          'Clairo', 'Beabadoobee', 'boygenius', 'Japanese Breakfast',
          'Fleetwood Mac', 'Arctic Monkeys', 'The 1975', 'Radiohead',
          'Kendrick Lamar', 'Drake', 'Doja Cat',
        ],
      },
      'Concert & venue vibes': {
        emoji: '🎤',
        options: [
          'Arena tours', 'Festival weekends', 'Coachella', 'Outside Lands', 'Lollapalooza',
          'Intimate venues', 'Jazz clubs', 'Acoustic coffeehouse', 'Piano bars',
          'EDM festivals', 'Raves', 'Symphony halls', 'Opera house',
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
          'Specialty coffee shop', 'Matcha bar', 'Boba shop', 'Book café', 'Cat café',
          'Dog café', 'Dessert café', 'French bakery café', 'Brunch spots',
          'Hidden gem indie café',
        ],
      },
      Bars: {
        emoji: '🍸',
        options: [
          'Speakeasies', 'Natural wine bars', 'Cocktail lounge', 'Hotel lobby bar',
          'Rooftop bar', 'Dive bar', 'Sports bar', 'Beer garden', 'Irish pub',
          'Sake bar', 'Whiskey bar', 'Mezcal bar', 'Queer bars',
        ],
      },
      'Clubs & nightlife': {
        emoji: '💃',
        options: [
          'Dance clubs', 'LGBTQ+ clubs', 'Warehouse parties', 'Live music venues',
          'Jazz clubs', 'Blues bars', 'Piano bars', 'Comedy clubs', 'Burlesque',
        ],
      },
      'Scenes & neighborhoods': {
        emoji: '🌆',
        options: [
          'Chinatown', 'Koreatown', 'Little Tokyo', 'Little Italy', 'Arts district',
          'Waterfront walks', 'Riverwalk', 'Downtown at night',
          'Bookstore neighborhood', 'Historic districts',
        ],
      },
      Shopping: {
        emoji: '🛍️',
        options: [
          'Thrift stores', 'Vintage shops', 'Flea markets', 'Night markets', 'Farmers markets',
          'Record stores', 'Designer boutiques', 'Sephora/Ulta', 'Artisan markets',
        ],
      },
      'Chill spots': {
        emoji: '🌳',
        options: [
          'Botanical gardens', 'Parks with picnic blankets', 'Lakeside',
          'Rooftop parks', 'Aquariums', 'Art museums', 'Zen gardens',
          'Conservatories', 'Observatories',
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
          'Peonies', 'Roses', 'Tulips', 'Sunflowers', 'Ranunculus', 'Orchids', 'Lilies',
          'Hydrangeas', 'Wildflower mix', 'Dried bouquets', 'Single-stem weekly',
        ],
      },
      Jewelry: {
        emoji: '💎',
        options: [
          'Delicate gold', 'Vintage jewelry', 'Fine jewelry', 'Sterling silver',
          'Pearls', 'Statement earrings', 'Huggies', 'Chain necklaces',
          'Pendant necklace', 'Stacking rings', 'Anklets', 'Charm bracelets',
        ],
      },
      'Self-care': {
        emoji: '🛁',
        options: [
          'Skincare sets', 'Korean skincare', 'Luxury skincare', 'Perfume',
          'Candles (bergamot)', 'Candles (vanilla)', 'Candles (sandalwood)', 'Candles (fig)',
          'Bath salts', 'Silk pajamas', 'Robes', 'Silk scrunchies', 'Satin pillowcase',
          'Gua sha', 'Hair oils',
          'Cologne', 'Beard oil', 'Beard balm', 'Aftershave', 'Razor (DE/safety)',
          'Men\'s skincare', 'Hair pomade',
        ],
      },
      'Watches & EDC': {
        emoji: '⌚',
        options: [
          'Mechanical watch', 'Dive watch', 'Field watch', 'Vintage watch', 'Apple Watch',
          'Garmin', 'Leather wallet', 'Card holder', 'Money clip', 'Pocket knife',
          'Multi-tool', 'Keychain', 'AirTag wallet', 'Sunglasses (Ray-Ban)', 'Sunglasses (Persol)',
          'Engraved cuff', 'Signet ring', 'Cufflinks', 'Tie bar',
        ],
      },
      'Sneakers & gear': {
        emoji: '👟',
        options: [
          'Jordans', 'Air Force 1s', 'Dunks', 'Yeezys', 'New Balance 990s', 'Sambas',
          'Hoka runners', 'Salomons', 'Vans', 'Converse',
          'Hoodies', 'Bomber jacket', 'Leather jacket', 'Flannel shirts',
          'Carhartt', 'Dickies', 'Patagonia', 'Arc\'teryx',
          'Sports cap', 'Beanies (men\'s)', 'Cargo pants', 'Workout gear',
        ],
      },
      'Hobby & gear': {
        emoji: '🎯',
        options: [
          'Cast iron pan', 'Chef knife', 'Whetstone', 'Espresso machine', 'Hand grinder',
          'Whiskey decanter', 'Cocktail kit', 'BBQ smoker', 'Pellet grill', 'Pizza oven',
          'Dumbbell set', 'Pull-up bar', 'Foam roller', 'Massage gun',
          'Power drill', 'Toolbox', 'Workbench',
          'Speakers (KEF/Klipsch)', 'Turntable', 'Hi-fi headphones', 'Studio monitors',
          'DSLR camera', 'Lens (35mm)', 'Camera bag', 'Drone',
          'Mountain bike', 'Road bike', 'Surfboard', 'Snowboard', 'Skis',
          'Fishing rod', 'Tackle box', 'Tent', 'Sleeping bag', 'Cooler (Yeti)',
        ],
      },
      'Home & decor': {
        emoji: '🏡',
        options: [
          'Ceramic mugs', 'Hand-thrown pottery', 'Throw blankets', 'Cashmere blanket',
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
          'AirPods', 'Kindle', 'iPad', 'Film camera', 'Polaroid', 'Apple Watch',
          'Portable speaker', 'Smart lights', 'E-reader accessories',
        ],
      },
      'Cute & handmade': {
        emoji: '🧸',
        options: [
          'Handwritten notes', 'Love letters', 'Photo books', 'Scrapbook',
          'Stuffed animals', 'Squishmallows', 'Pop figures', 'Cute stationery',
          'Sticker packs', 'Washi tape',
          'Custom whiskey glass', 'Engraved zippo', 'Engraved knife',
          'Custom playing cards', 'Patch jacket', 'Vinyl pressing of "your" song',
        ],
      },
      Edible: {
        emoji: '🍫',
        options: [
          'Artisan chocolate', 'Bean-to-bar chocolate', 'Fruit basket (seasonal)',
          'Matcha kit', 'Tea sampler', 'Bakery box', 'Specialty honey',
          'Hot sauce flight', 'Jerky box', 'Bourbon flight', 'Single-malt scotch',
          'Cigar sampler', 'Steak box', 'Coffee bean subscription',
        ],
      },
      'Not into': {
        emoji: '🙅',
        options: [
          'Generic chocolate boxes', 'Mass-market cards', 'Cliché red roses',
          'Teddy bears from drugstore', 'Stuffed animals with hearts',
          'Gift cards only', 'Perfume (scent-sensitive)',
        ],
      },
    },
  },

  Vibes: {
    label: 'Vibes & energy',
    emoji: '✨',
    options: [
      'Cozy', 'Curious', 'Slow mornings', 'Golden hour', 'Rainy reading days', 'Spontaneous',
      'Nature-forward', 'Minimal', 'Playful', 'Romantic', 'Adventurous', 'Thoughtful',
      'Quiet nights in', 'Homebody', 'Social butterfly', 'Chaotic good',
      'Dark academia', 'Cottagecore', 'Coastal grandma', 'Clean girl', 'Old money',
      'Y2K', 'Soft girl', 'Tomboy', 'E-girl', 'Goth', 'Indie sleaze',
      'Outdoorsy', 'Gym rat', 'Gearhead', 'Workshop guy', 'Sneakerhead',
      'Streetwear', 'Workwear', 'Tech-forward', 'Audiophile',
      'Foodie / chef-at-home', 'Hands-on tinkerer',
      'Introvert', 'Extrovert', 'Ambivert', 'Early bird', 'Night owl',
      'Big planner', 'Go-with-the-flow',
      // Dislikes
      'Loud', 'Rushed', 'Crowded', 'Chaotic', 'Formal', 'Small talk', 'Surprises',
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
