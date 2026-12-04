/**
 * Public landmarks for the generated demo history. Every place is a well-known public
 * spot (stations, museums, parks, markets); "Home" and "Work" sit on public squares.
 * Nothing here is anyone's real home or routine.
 */
export const HOME = { id: "demo-home", name: "Home", lat: 51.5262, lon: -0.1093, type: "Home", zone: "uk" };
export const WORK = { id: "demo-work", name: "Work · Granary Square", lat: 51.5354, lon: -0.1253, type: "Work", zone: "uk" };

const p = (id, name, lat, lon, zone = "uk", type = "Unknown") => ({ id: `demo-${id}`, name, lat, lon, zone, type });

export const LONDON = {
  gym: p("ironmonger-row", "Ironmonger Row Baths", 51.5265, -0.0957),
  supermarket: p("angel-shops", "Angel Central", 51.5338, -0.1057),
  lunch: [
    p("coal-drops-yard", "Coal Drops Yard", 51.5358, -0.1262),
    p("kings-cross-market", "Kerb at King's Cross", 51.5349, -0.1245),
    p("british-library", "The British Library", 51.5299, -0.1277),
    p("regents-canal-kx", "Regent's Canal towpath", 51.5361, -0.1229),
  ],
  evening: [
    p("eagle-farringdon", "The Eagle, Farringdon Road", 51.5245, -0.1096),
    p("barbican", "Barbican Centre", 51.5202, -0.0937),
    p("brick-lane", "Brick Lane", 51.5216, -0.0717),
    p("soho-square", "Soho Square", 51.5153, -0.1322),
    p("bfi-southbank", "BFI Southbank", 51.5068, -0.1153),
    p("shoreditch-high-st", "Boxpark Shoreditch", 51.5236, -0.0757),
    p("upper-street", "Upper Street, Islington", 51.5410, -0.1028),
    p("chinatown", "Chinatown, Gerrard Street", 51.5115, -0.1310),
    p("borough-market", "Borough Market", 51.5055, -0.0910),
    p("o2-arena", "The O2", 51.5030, 0.0032),
    p("wembley", "Wembley Stadium", 51.5560, -0.2796),
    p("royal-albert-hall", "Royal Albert Hall", 51.5009, -0.1774),
  ],
  weekend: [
    p("british-museum", "British Museum", 51.5194, -0.1270),
    p("tate-modern", "Tate Modern", 51.5076, -0.0994),
    p("national-gallery", "National Gallery", 51.5089, -0.1283),
    p("va", "V&A South Kensington", 51.4966, -0.1722),
    p("natural-history-museum", "Natural History Museum", 51.4967, -0.1764),
    p("regents-park", "Regent's Park", 51.5313, -0.1570),
    p("primrose-hill", "Primrose Hill", 51.5394, -0.1608),
    p("hampstead-heath", "Parliament Hill, Hampstead Heath", 51.5600, -0.1520),
    p("victoria-park", "Victoria Park", 51.5362, -0.0390),
    p("columbia-road", "Columbia Road Flower Market", 51.5293, -0.0710),
    p("broadway-market", "Broadway Market", 51.5370, -0.0618),
    p("camden-market", "Camden Market", 51.5414, -0.1460),
    p("southbank-centre", "Southbank Centre", 51.5067, -0.1167),
    p("covent-garden", "Covent Garden", 51.5117, -0.1240),
    p("sky-garden", "Sky Garden", 51.5112, -0.0835),
    p("hyde-park", "Hyde Park, Serpentine", 51.5053, -0.1650),
    p("greenwich", "Royal Observatory Greenwich", 51.4769, -0.0005),
    p("kew-gardens", "Kew Gardens", 51.4787, -0.2956),
    p("richmond-park", "Richmond Park", 51.4479, -0.2896),
    p("little-venice", "Little Venice", 51.5225, -0.1830),
  ],
  stations: {
    kingsCross: p("kings-cross", "King's Cross station", 51.5308, -0.1238),
    stPancras: p("st-pancras", "St Pancras International", 51.5310, -0.1260),
    paddington: p("paddington", "Paddington station", 51.5154, -0.1755),
    euston: p("euston", "Euston station", 51.5282, -0.1337),
    londonBridge: p("london-bridge", "London Bridge station", 51.5050, -0.0860),
    liverpoolSt: p("liverpool-street", "Liverpool Street station", 51.5178, -0.0823),
    victoria: p("victoria", "Victoria station", 51.4952, -0.1441),
  },
  airports: {
    heathrow: p("heathrow-t5", "Heathrow Terminal 5", 51.4723, -0.4889),
    gatwick: p("gatwick-north", "Gatwick Airport North Terminal", 51.1610, -0.1770),
    stansted: p("stansted", "Stansted Airport", 51.8860, 0.2389),
  },
};

/** Cities for day trips and holidays: where you arrive, where you sleep, what you see. */
export const AWAY = {
  brighton: {
    arrive: p("brighton-station", "Brighton station", 50.8290, -0.1410),
    sights: [p("brighton-pier", "Brighton Palace Pier", 50.8167, -0.1366), p("the-lanes", "The Lanes, Brighton", 50.8219, -0.1404), p("brighton-beach", "Brighton beach", 50.8200, -0.1450)],
  },
  oxford: {
    arrive: p("oxford-station", "Oxford station", 51.7535, -1.2700),
    sights: [p("radcliffe-camera", "Radcliffe Camera", 51.7534, -1.2540), p("christ-church", "Christ Church, Oxford", 51.7500, -1.2560), p("port-meadow", "Port Meadow", 51.7660, -1.2780)],
  },
  cambridge: {
    arrive: p("cambridge-station", "Cambridge station", 52.1943, 0.1371),
    sights: [p("kings-college", "King's College Chapel", 52.2043, 0.1165), p("the-backs", "The Backs, Cambridge", 52.2050, 0.1140), p("grantchester", "Grantchester Meadows", 52.1880, 0.1000)],
  },
  bath: {
    arrive: p("bath-spa", "Bath Spa station", 51.3776, -2.3570),
    sights: [p("roman-baths", "Roman Baths", 51.3811, -2.3590), p("royal-crescent", "Royal Crescent", 51.3871, -2.3685), p("pulteney-bridge", "Pulteney Bridge", 51.3830, -2.3570)],
  },
  edinburgh: {
    arrive: p("waverley", "Edinburgh Waverley", 55.9521, -3.1890),
    stay: p("edinburgh-old-town", "Old Town flat, Edinburgh", 55.9500, -3.1860),
    sights: [p("edinburgh-castle", "Edinburgh Castle", 55.9486, -3.1999), p("arthurs-seat", "Arthur's Seat", 55.9441, -3.1618), p("dean-village", "Dean Village", 55.9526, -3.2150), p("leith", "The Shore, Leith", 55.9760, -3.1700), p("calton-hill", "Calton Hill", 55.9553, -3.1826)],
  },
  manchester: {
    arrive: p("manchester-piccadilly", "Manchester Piccadilly", 53.4774, -2.2309),
    stay: p("manchester-family", "Family home, Didsbury", 53.4170, -2.2310),
    sights: [p("northern-quarter", "Northern Quarter", 53.4840, -2.2350), p("science-museum-mcr", "Science and Industry Museum", 53.4770, -2.2550), p("salford-quays", "MediaCityUK, Salford Quays", 53.4720, -2.2980)],
  },
  cotswolds: {
    stay: p("bourton", "Bourton-on-the-Water", 51.8850, -1.7590),
    sights: [p("bibury", "Bibury", 51.7590, -1.8330), p("stow", "Stow-on-the-Wold", 51.9300, -1.7240), p("broadway-tower", "Broadway Tower", 52.0250, -1.8370)],
  },
  lakes: {
    stay: p("keswick", "Keswick", 54.6010, -3.1340),
    sights: [p("catbells", "Catbells", 54.5690, -3.1700), p("bowness", "Bowness-on-Windermere", 54.3630, -2.9190), p("buttermere", "Buttermere", 54.5410, -3.2780), p("ambleside", "Ambleside", 54.4280, -2.9620)],
  },
  cornwall: {
    arrive: p("st-erth", "St Erth station", 50.1700, -5.4440),
    stay: p("st-ives", "St Ives harbour", 50.2110, -5.4800),
    sights: [p("porthmeor", "Porthmeor Beach", 50.2150, -5.4830), p("tate-st-ives", "Tate St Ives", 50.2149, -5.4825), p("zennor", "Zennor", 50.1900, -5.5670)],
  },
  paris: {
    arrive: p("gare-du-nord", "Gare du Nord", 48.8809, 2.3553, "cet"),
    stay: p("le-marais", "Hotel in Le Marais", 48.8590, 2.3620, "cet"),
    sights: [p("eiffel-tower", "Eiffel Tower", 48.8584, 2.2945, "cet"), p("louvre", "Musée du Louvre", 48.8606, 2.3376, "cet"), p("sacre-coeur", "Sacré-Cœur", 48.8867, 2.3431, "cet"), p("canal-st-martin", "Canal Saint-Martin", 48.8710, 2.3650, "cet"), p("jardin-luxembourg", "Jardin du Luxembourg", 48.8462, 2.3372, "cet")],
  },
  amsterdam: {
    arrive: p("amsterdam-centraal", "Amsterdam Centraal", 52.3791, 4.9003, "cet"),
    stay: p("jordaan", "Hotel in the Jordaan", 52.3740, 4.8810, "cet"),
    sights: [p("rijksmuseum", "Rijksmuseum", 52.3600, 4.8852, "cet"), p("vondelpark", "Vondelpark", 52.3580, 4.8686, "cet"), p("anne-frank-huis", "Anne Frank House", 52.3752, 4.8840, "cet"), p("ndsm", "NDSM Wharf", 52.4010, 4.8920, "cet")],
  },
  barcelona: {
    airport: p("bcn-airport", "Barcelona El Prat Airport", 41.2887, 2.0727, "cet"),
    stay: p("gothic-quarter", "Hotel in the Gothic Quarter", 41.3834, 2.1770, "cet"),
    sights: [p("sagrada-familia", "Sagrada Família", 41.4036, 2.1744, "cet"), p("la-boqueria", "La Boqueria", 41.3818, 2.1716, "cet"), p("barceloneta", "Barceloneta Beach", 41.3784, 2.1925, "cet"), p("park-guell", "Park Güell", 41.4145, 2.1527, "cet"), p("montjuic", "Montjuïc", 41.3640, 2.1590, "cet")],
  },
  lisbon: {
    airport: p("lis-airport", "Lisbon Airport", 38.7742, -9.1342, "lis"),
    stay: p("alfama", "Guesthouse in Alfama", 38.7118, -9.1300, "lis"),
    sights: [p("belem-tower", "Belém Tower", 38.6916, -9.2160, "lis"), p("time-out-market", "Time Out Market Lisboa", 38.7070, -9.1458, "lis"), p("lx-factory", "LX Factory", 38.7033, -9.1786, "lis"), p("miradouro", "Miradouro da Senhora do Monte", 38.7192, -9.1328, "lis")],
    dayTrip: p("pena-palace", "Pena Palace, Sintra", 38.7876, -9.3906, "lis"),
  },
  rome: {
    airport: p("fco-airport", "Rome Fiumicino Airport", 41.8003, 12.2389, "cet"),
    stay: p("trastevere", "Apartment in Trastevere", 41.8897, 12.4700, "cet"),
    sights: [p("colosseum", "Colosseum", 41.8902, 12.4922, "cet"), p("trevi", "Trevi Fountain", 41.9009, 12.4833, "cet"), p("vatican-museums", "Vatican Museums", 41.9065, 12.4536, "cet"), p("pantheon", "Pantheon", 41.8986, 12.4769, "cet"), p("villa-borghese", "Villa Borghese", 41.9142, 12.4923, "cet")],
  },
  newYork: {
    airport: p("jfk-t4", "JFK Terminal 4", 40.6442, -73.7822, "ny"),
    stay: p("midtown-hotel", "Hotel in Midtown", 40.7549, -73.9840, "ny"),
    sights: [p("central-park", "Central Park, Bethesda Terrace", 40.7740, -73.9708, "ny"), p("brooklyn-bridge", "Brooklyn Bridge", 40.7061, -73.9969, "ny"), p("moma", "Museum of Modern Art", 40.7614, -73.9776, "ny"), p("high-line", "The High Line", 40.7480, -74.0048, "ny"), p("williamsburg", "Williamsburg waterfront", 40.7081, -73.9571, "ny"), p("met-museum", "The Met", 40.7794, -73.9632, "ny")],
  },
};
