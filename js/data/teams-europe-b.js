(function (SU) {
  SU.TEAMS = SU.TEAMS || [];
  SU.TEAMS.push(
    {
      id: "SCG",
      name: "Serbia y Montenegro",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#1c3f94", shorts: "#ffffff", socks: "#c8102e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#1c3f94", socks: "#ffffff", trim: "#c8102e" }
      },
      players: [
        // [name, pos, number, spd, sht, pas, dri, def, sta, gk]
        ["D. Jevrich", "GK", 1, 55, 30, 52, 42, 30, 70, 80],
        ["I. Dragutinovich", "LB", 3, 76, 50, 66, 64, 78, 80, 30],
        ["N. Vidich", "CB", 5, 72, 52, 62, 58, 84, 84, 30],
        ["G. Gavrancich", "CB", 6, 66, 45, 58, 52, 80, 80, 30],
        ["M. Krstaich", "RB", 15, 68, 50, 62, 56, 81, 80, 30],
        ["N. Djordjevich", "LM", 14, 74, 60, 70, 70, 64, 78, 30],
        ["I. Duljai", "CM", 4, 70, 58, 72, 66, 78, 84, 30],
        ["D. Stankovich", "CM", 10, 76, 80, 82, 80, 66, 84, 30],
        ["O. Koromann", "RM", 7, 80, 68, 74, 78, 56, 78, 30],
        ["M. Kezhman", "ST", 9, 82, 84, 66, 78, 40, 80, 30],
        ["S. Miloshevich", "ST", 11, 62, 82, 70, 72, 40, 72, 30],
        ["O. Kovacevich", "GK", 12, 52, 28, 50, 40, 28, 68, 76],
        ["D. Petkovich", "CB", 2, 68, 44, 58, 54, 76, 78, 30],
        ["Z. Vukich", "AM", 8, 72, 72, 76, 78, 50, 74, 30],
        ["A. Nadzh", "CM", 16, 70, 64, 72, 70, 68, 78, 30],
        ["N. Zhigich", "ST", 19, 58, 76, 62, 66, 42, 78, 30]
      ]
    },
    {
      id: "SUI",
      name: "Suiza",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#d52b1e", shorts: "#ffffff", socks: "#d52b1e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#d52b1e", socks: "#ffffff", trim: "#d52b1e" }
      },
      players: [
        ["P. Zuberbuler", "GK", 1, 52, 28, 52, 40, 28, 70, 79],
        ["L. Magnen", "LB", 3, 72, 52, 66, 62, 76, 80, 30],
        ["P. Muler", "CB", 20, 66, 50, 64, 56, 80, 78, 30],
        ["P. Senderoz", "CB", 4, 70, 48, 58, 54, 79, 80, 30],
        ["P. Degan", "RB", 2, 80, 50, 66, 68, 72, 80, 30],
        ["T. Barneta", "LM", 16, 80, 70, 74, 80, 50, 78, 30],
        ["J. Vogell", "CM", 6, 66, 62, 78, 70, 74, 80, 30],
        ["R. Cabañas", "CM", 7, 68, 66, 74, 72, 70, 80, 30],
        ["D. Gigax", "RM", 17, 84, 70, 66, 74, 46, 78, 30],
        ["A. Frey", "ST", 9, 80, 84, 66, 78, 38, 74, 30],
        ["M. Streler", "ST", 11, 62, 76, 60, 64, 38, 76, 30],
        ["F. Coltorty", "GK", 21, 50, 26, 48, 38, 26, 66, 75],
        ["L. Spicher", "LB", 13, 70, 50, 64, 60, 74, 78, 30],
        ["G. Hugel", "DM", 8, 64, 58, 70, 64, 76, 80, 30],
        ["R. Wiki", "CM", 14, 66, 58, 70, 66, 74, 80, 30],
        ["J. Vonlanten", "ST", 19, 82, 72, 64, 76, 36, 70, 30]
      ]
    },
    {
      id: "POL",
      name: "Polonia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#dc143c", socks: "#ffffff", trim: "#dc143c" },
        away: { shirt: "#dc143c", shorts: "#dc143c", socks: "#dc143c", trim: "#ffffff" }
      },
      players: [
        ["J. Dudec", "GK", 1, 55, 30, 54, 44, 30, 72, 85],
        ["M. Zhewlakow", "LB", 5, 72, 50, 64, 60, 76, 80, 30],
        ["J. Bonk", "CB", 4, 64, 46, 60, 52, 78, 80, 30],
        ["T. Klos", "CB", 6, 64, 46, 58, 50, 78, 80, 30],
        ["M. Baszczynsky", "RB", 2, 74, 48, 62, 60, 74, 80, 30],
        ["J. Krzynowec", "LM", 8, 80, 78, 76, 76, 54, 82, 30],
        ["M. Szymkowyak", "CM", 10, 64, 70, 80, 74, 62, 76, 30],
        ["R. Sobolewsky", "CM", 16, 66, 58, 70, 64, 76, 84, 30],
        ["K. Kosowsky", "RM", 7, 82, 64, 70, 76, 50, 78, 30],
        ["M. Zhurawsky", "ST", 9, 76, 80, 66, 74, 40, 78, 30],
        ["T. Frankowsky", "ST", 11, 80, 78, 62, 76, 36, 70, 30],
        ["A. Borutz", "GK", 12, 52, 28, 50, 40, 28, 70, 80],
        ["M. Jopp", "CB", 3, 62, 44, 56, 50, 74, 78, 30],
        ["J. Radomsky", "DM", 14, 62, 56, 68, 62, 74, 80, 30],
        ["E. Smolarec", "RW", 17, 84, 74, 66, 80, 40, 72, 30],
        ["G. Rasiac", "ST", 18, 68, 76, 60, 66, 38, 76, 30]
      ]
    },
    {
      id: "IRL",
      name: "Irlanda",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#169b62", shorts: "#ffffff", socks: "#169b62", trim: "#ff883e" },
        away: { shirt: "#ffffff", shorts: "#169b62", socks: "#ffffff", trim: "#169b62" }
      },
      players: [
        ["S. Givan", "GK", 1, 58, 30, 54, 44, 30, 74, 85],
        ["I. Hart", "LB", 3, 66, 72, 72, 62, 72, 76, 30],
        ["K. Cuningham", "CB", 5, 66, 44, 58, 50, 80, 80, 30],
        ["A. O'Brain", "CB", 4, 66, 46, 60, 52, 78, 78, 30],
        ["S. Kar", "RB", 2, 78, 50, 68, 66, 80, 80, 30],
        ["K. Kilbain", "LM", 11, 74, 64, 68, 66, 66, 88, 30],
        ["R. Kean", "CM", 6, 68, 70, 82, 74, 82, 82, 30],
        ["M. Holand", "CM", 8, 66, 66, 74, 68, 72, 84, 30],
        ["D. Daff", "RM", 7, 88, 74, 74, 88, 44, 76, 30],
        ["R. Kein", "ST", 10, 82, 84, 74, 84, 40, 76, 30],
        ["C. Morisson", "ST", 9, 76, 74, 60, 70, 36, 74, 30],
        ["P. Kenni", "GK", 16, 52, 28, 48, 40, 28, 70, 76],
        ["R. Dun", "CB", 15, 70, 44, 56, 52, 80, 84, 30],
        ["A. Reed", "CM", 14, 70, 70, 76, 76, 52, 72, 30],
        ["G. Kavanah", "CM", 17, 66, 64, 74, 70, 64, 78, 30],
        ["S. Eliot", "ST", 18, 74, 70, 58, 68, 36, 74, 30]
      ]
    },
    {
      id: "NOR",
      name: "Noruega",
      region: "EUR",
      formation: "4-3-3",
      kit: {
        home: { shirt: "#ba0c2f", shorts: "#ffffff", socks: "#00205b", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#00205b", socks: "#ffffff", trim: "#ba0c2f" }
      },
      players: [
        ["T. Myre", "GK", 1, 52, 28, 50, 40, 28, 70, 78],
        ["J. A. Rise", "LB", 3, 82, 82, 74, 74, 72, 84, 30],
        ["C. Lundekwam", "CB", 4, 62, 44, 58, 50, 78, 80, 30],
        ["B. Hangelan", "CB", 5, 60, 48, 58, 50, 77, 80, 30],
        ["A. Bergdolmo", "RB", 2, 70, 46, 62, 58, 74, 78, 30],
        ["M. Andressen", "CM", 8, 68, 70, 76, 72, 66, 80, 30],
        ["T. S. Larssen", "DM", 6, 62, 58, 70, 62, 74, 80, 30],
        ["K. Haestadd", "CM", 15, 70, 62, 72, 68, 66, 80, 30],
        ["M. G. Pedersson", "LW", 11, 80, 78, 72, 78, 44, 78, 30],
        ["J. Carev", "ST", 9, 70, 80, 62, 74, 40, 84, 30],
        ["J. G. Soli", "RW", 7, 78, 62, 68, 72, 56, 80, 30],
        ["F. Olssen", "GK", 12, 50, 26, 48, 38, 26, 68, 75],
        ["E. Hagenn", "CB", 13, 66, 44, 56, 50, 76, 80, 30],
        ["F. Strand", "CM", 14, 62, 62, 70, 64, 64, 76, 30],
        ["C. Grindhaim", "CM", 16, 70, 60, 68, 66, 62, 80, 30],
        ["S. Iverssen", "ST", 10, 70, 78, 68, 72, 40, 74, 30]
      ]
    },
    {
      id: "BEL",
      name: "Bélgica",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#e30613", shorts: "#e30613", socks: "#e30613", trim: "#000000" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#e30613" }
      },
      players: [
        ["S. Stynen", "GK", 1, 52, 28, 50, 40, 28, 70, 79],
        ["P. Van der Heiden", "LB", 3, 70, 50, 64, 60, 74, 78, 30],
        ["D. Van Buiten", "CB", 4, 64, 60, 60, 54, 82, 84, 30],
        ["V. Kompani", "CB", 5, 72, 52, 66, 64, 79, 82, 30],
        ["E. Deflandr", "RB", 2, 74, 48, 64, 60, 74, 78, 30],
        ["B. Gor", "LM", 11, 72, 72, 76, 72, 56, 76, 30],
        ["Y. Vanderhage", "CM", 6, 62, 56, 70, 62, 76, 82, 30],
        ["T. Simmons", "DM", 8, 64, 62, 72, 64, 80, 86, 30],
        ["T. Bufel", "RM", 7, 80, 70, 70, 78, 48, 76, 30],
        ["E. Mpensa", "ST", 9, 86, 78, 62, 78, 36, 74, 30],
        ["W. Sonc", "ST", 10, 68, 78, 64, 72, 38, 74, 30],
        ["S. Prota", "GK", 12, 50, 26, 48, 38, 26, 68, 76],
        ["P. Clemente", "CB", 15, 66, 54, 66, 60, 74, 78, 30],
        ["W. Basegio", "CM", 14, 62, 70, 78, 70, 62, 74, 30],
        ["G. Dufere", "RM", 17, 80, 62, 66, 74, 50, 76, 30],
        ["M. Mpensa", "ST", 18, 82, 74, 60, 72, 36, 72, 30]
      ]
    },
    {
      id: "SCO",
      name: "Escocia",
      region: "EUR",
      formation: "4-5-1",
      kit: {
        home: { shirt: "#1c2a5b", shorts: "#ffffff", socks: "#1c2a5b", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#1c2a5b", socks: "#ffffff", trim: "#1c2a5b" }
      },
      players: [
        ["C. Gordan", "GK", 1, 54, 28, 52, 42, 28, 72, 81],
        ["G. Naismith", "LB", 3, 72, 46, 62, 58, 72, 78, 30],
        ["D. Wier", "CB", 5, 56, 44, 60, 50, 78, 74, 30],
        ["S. Presley", "CB", 6, 60, 44, 56, 48, 76, 80, 30],
        ["G. Alexandre", "RB", 2, 70, 62, 64, 58, 72, 78, 30],
        ["J. McFaden", "LM", 11, 78, 74, 68, 80, 40, 72, 30],
        ["N. Quashy", "CM", 8, 66, 66, 70, 66, 70, 82, 30],
        ["B. Fergusson", "DM", 4, 62, 58, 74, 64, 78, 84, 30],
        ["P. Hartly", "CM", 15, 62, 72, 72, 64, 68, 78, 30],
        ["D. Fletchar", "RM", 7, 72, 64, 74, 70, 64, 82, 30],
        ["K. Millar", "ST", 9, 72, 74, 62, 68, 40, 76, 30],
        ["R. Duglas", "GK", 12, 50, 26, 48, 38, 26, 68, 74],
        ["G. Caldwel", "CB", 13, 66, 44, 56, 50, 74, 78, 30],
        ["C. Daily", "CM", 14, 62, 56, 66, 58, 72, 78, 30],
        ["N. McCan", "LM", 16, 74, 62, 68, 70, 54, 76, 30],
        ["G. O'Conor", "ST", 10, 66, 72, 58, 64, 38, 78, 30]
      ]
    },
    {
      id: "ROU",
      name: "Rumanía",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#fcd116", shorts: "#002b7f", socks: "#ce1126", trim: "#002b7f" },
        away: { shirt: "#002b7f", shorts: "#002b7f", socks: "#002b7f", trim: "#fcd116" }
      },
      players: [
        ["B. Lobont", "GK", 1, 54, 28, 52, 42, 28, 70, 81],
        ["R. Ratt", "LB", 3, 76, 52, 66, 66, 72, 80, 30],
        ["G. Tamash", "CB", 4, 68, 50, 58, 52, 79, 82, 30],
        ["C. Kivu", "CB", 5, 70, 66, 76, 66, 82, 80, 30],
        ["C. Kontra", "RB", 2, 80, 60, 70, 70, 74, 82, 30],
        ["F. Petra", "LM", 11, 80, 66, 70, 78, 50, 78, 30],
        ["F. Kodrea", "CM", 6, 64, 56, 70, 62, 76, 84, 30],
        ["D. Muntenu", "CM", 8, 60, 70, 78, 70, 64, 72, 30],
        ["D. Panku", "RM", 7, 78, 74, 70, 76, 44, 76, 30],
        ["A. Mutto", "ST", 10, 82, 86, 76, 86, 40, 74, 30],
        ["M. Nikulae", "ST", 9, 76, 78, 62, 74, 38, 76, 30],
        ["B. Stela", "GK", 12, 50, 26, 48, 38, 26, 66, 77],
        ["S. Gionea", "CB", 15, 66, 44, 56, 50, 76, 80, 30],
        ["N. Mittea", "AM", 14, 74, 70, 74, 78, 46, 70, 30],
        ["S. Gioane", "DM", 16, 62, 54, 66, 60, 74, 80, 30],
        ["C. Danciulesku", "ST", 18, 74, 76, 62, 70, 36, 74, 30]
      ]
    },
    {
      id: "AUT",
      name: "Austria",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ed2939", shorts: "#ffffff", socks: "#ed2939", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#000000", socks: "#ffffff", trim: "#ed2939" }
      },
      players: [
        ["A. Maninger", "GK", 1, 52, 28, 50, 40, 28, 70, 78],
        ["A. Ibertzberger", "LB", 3, 70, 46, 60, 56, 70, 76, 30],
        ["M. Stranzel", "CB", 4, 64, 50, 62, 54, 78, 80, 30],
        ["E. Pogatez", "CB", 5, 68, 48, 58, 54, 76, 80, 30],
        ["A. Dobber", "RB", 2, 72, 44, 58, 56, 70, 76, 30],
        ["A. Ivanschiz", "LM", 10, 74, 72, 78, 78, 46, 74, 30],
        ["R. Aufhauzer", "CM", 6, 64, 58, 68, 62, 72, 82, 30],
        ["D. Kuhbauer", "CM", 8, 58, 66, 76, 68, 66, 72, 30],
        ["J. Standfes", "RM", 7, 76, 56, 64, 66, 62, 80, 30],
        ["R. Kolman", "ST", 9, 68, 74, 60, 66, 36, 74, 30],
        ["R. Linzz", "ST", 11, 70, 74, 58, 66, 36, 72, 30],
        ["H. Payr", "GK", 21, 50, 26, 48, 38, 26, 66, 75],
        ["P. Sharner", "CB", 13, 66, 56, 62, 58, 74, 82, 30],
        ["M. Kiesenebnar", "CM", 14, 66, 60, 68, 64, 64, 78, 30],
        ["M. Saumell", "CM", 16, 70, 58, 66, 66, 60, 76, 30],
        ["R. Walner", "ST", 18, 72, 72, 56, 66, 36, 72, 30]
      ]
    },
    {
      id: "BUL",
      name: "Bulgaria",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#00966e", socks: "#ffffff", trim: "#d62612" },
        away: { shirt: "#d62612", shorts: "#ffffff", socks: "#d62612", trim: "#00966e" }
      },
      players: [
        ["D. Ivankof", "GK", 1, 52, 28, 50, 40, 28, 70, 78],
        ["Z. Zhelef", "LB", 3, 68, 46, 60, 56, 72, 78, 30],
        ["E. Topuzacov", "CB", 4, 64, 44, 56, 50, 76, 78, 30],
        ["V. Ilyev", "CB", 5, 64, 46, 56, 50, 75, 78, 30],
        ["R. Kirilof", "RB", 2, 72, 48, 62, 58, 72, 78, 30],
        ["M. Petrof", "LM", 11, 84, 74, 70, 80, 44, 76, 30],
        ["S. Petrof", "CM", 8, 68, 74, 80, 74, 72, 84, 30],
        ["M. Hristof", "CM", 6, 62, 62, 72, 64, 70, 78, 30],
        ["C. Yankof", "RM", 7, 74, 62, 68, 70, 56, 78, 30],
        ["D. Berbatof", "ST", 9, 72, 86, 78, 86, 38, 74, 30],
        ["Z. Lazarof", "ST", 10, 76, 72, 62, 72, 38, 74, 30],
        ["S. Kolef", "GK", 12, 50, 26, 48, 38, 26, 66, 74],
        ["I. Tomasich", "CB", 13, 62, 44, 54, 48, 74, 78, 30],
        ["D. Telkisky", "CM", 14, 66, 60, 70, 66, 64, 78, 30],
        ["G. Peef", "LM", 16, 72, 64, 72, 72, 54, 76, 30],
        ["V. Bozhinof", "ST", 18, 74, 74, 58, 70, 34, 70, 30]
      ]
    },
    {
      id: "WAL",
      name: "Gales",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#d30731", shorts: "#d30731", socks: "#d30731", trim: "#00ab39" },
        away: { shirt: "#ffffff", shorts: "#00ab39", socks: "#ffffff", trim: "#d30731" }
      },
      players: [
        ["P. Jonez", "GK", 1, 52, 28, 50, 40, 28, 70, 77],
        ["S. Rickets", "LB", 3, 70, 46, 62, 58, 70, 78, 30],
        ["D. Gabidon", "CB", 5, 68, 44, 58, 52, 78, 80, 30],
        ["R. Paige", "CB", 4, 62, 42, 54, 48, 74, 78, 30],
        ["M. Delanay", "RB", 2, 74, 44, 58, 56, 74, 78, 30],
        ["R. Gigs", "LM", 11, 86, 76, 82, 88, 42, 76, 30],
        ["C. Flecher", "CM", 8, 64, 58, 66, 60, 70, 80, 30],
        ["C. Robinsen", "CM", 6, 66, 62, 70, 66, 64, 78, 30],
        ["S. Davis", "RM", 7, 74, 64, 70, 70, 54, 76, 30],
        ["C. Belami", "ST", 10, 90, 80, 68, 80, 36, 74, 30],
        ["J. Hartzon", "ST", 9, 56, 78, 66, 68, 38, 76, 30],
        ["D. Coin", "GK", 12, 50, 26, 48, 38, 26, 66, 73],
        ["J. Colins", "CB", 13, 64, 44, 54, 48, 74, 78, 30],
        ["J. Kumas", "AM", 14, 72, 74, 76, 76, 44, 72, 30],
        ["J. Ledly", "CM", 16, 68, 60, 68, 66, 62, 78, 30],
        ["R. Earnshow", "ST", 18, 84, 76, 58, 74, 32, 68, 30]
      ]
    },
    {
      id: "SVK",
      name: "Eslovaquia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#0b4ea2", socks: "#ffffff", trim: "#ee1c25" },
        away: { shirt: "#0b4ea2", shorts: "#0b4ea2", socks: "#0b4ea2", trim: "#ffffff" }
      },
      players: [
        ["K. Kontofalsky", "GK", 1, 52, 28, 50, 40, 28, 70, 76],
        ["V. Gresco", "LB", 3, 74, 50, 64, 62, 70, 78, 30],
        ["M. Skrtell", "CB", 4, 68, 44, 56, 50, 76, 82, 30],
        ["S. Vargga", "CB", 5, 62, 44, 54, 48, 74, 80, 30],
        ["M. Hanec", "RB", 2, 70, 46, 58, 56, 70, 76, 30],
        ["M. Mintall", "LM", 11, 74, 78, 70, 74, 40, 72, 30],
        ["M. Karhann", "CM", 8, 66, 68, 76, 70, 66, 80, 30],
        ["V. Hlinca", "CM", 6, 62, 60, 72, 64, 68, 78, 30],
        ["J. Kozac", "RM", 7, 70, 62, 70, 68, 60, 78, 30],
        ["R. Vitek", "ST", 9, 76, 76, 60, 72, 34, 74, 30],
        ["S. Nemet", "ST", 10, 74, 74, 62, 72, 34, 70, 30],
        ["M. Konig", "GK", 12, 50, 26, 48, 38, 26, 66, 72],
        ["M. Petrash", "CB", 13, 64, 42, 54, 48, 72, 78, 30],
        ["M. Kisell", "CM", 14, 64, 58, 68, 62, 64, 76, 30],
        ["S. Sestac", "RM", 16, 80, 64, 62, 72, 44, 74, 30],
        ["L. Reitter", "ST", 18, 72, 72, 56, 66, 34, 72, 30]
      ]
    },
    {
      id: "NIR",
      name: "Irlanda del Norte",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#00843d", shorts: "#ffffff", socks: "#00843d", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#00843d", socks: "#ffffff", trim: "#00843d" }
      },
      players: [
        ["M. Tailor", "GK", 1, 52, 28, 50, 40, 28, 70, 77],
        ["T. Capaldy", "LB", 3, 68, 44, 58, 54, 68, 76, 30],
        ["S. Craigen", "CB", 5, 60, 40, 52, 46, 72, 78, 30],
        ["C. Murdoc", "CB", 4, 58, 40, 52, 44, 72, 76, 30],
        ["A. Hughs", "RB", 2, 70, 42, 58, 54, 74, 80, 30],
        ["S. Eliott", "LM", 11, 70, 66, 64, 66, 50, 76, 30],
        ["S. Davies", "CM", 8, 70, 66, 72, 70, 64, 82, 30],
        ["D. Jonson", "CM", 6, 64, 56, 66, 60, 70, 80, 30],
        ["K. Gilespie", "RM", 7, 78, 58, 64, 70, 46, 72, 30],
        ["D. Heally", "ST", 9, 74, 80, 62, 72, 34, 72, 30],
        ["J. Quin", "ST", 10, 64, 68, 60, 62, 36, 74, 30],
        ["R. Caroll", "GK", 12, 50, 26, 48, 38, 26, 66, 74],
        ["C. Bayrd", "CB", 13, 64, 40, 52, 46, 70, 76, 30],
        ["J. Whitly", "DM", 14, 60, 52, 64, 58, 68, 78, 30],
        ["T. Dougherty", "CM", 16, 62, 58, 68, 62, 60, 74, 30],
        ["W. Feeny", "ST", 18, 74, 68, 56, 66, 32, 70, 30]
      ]
    },
    {
      id: "FIN",
      name: "Finlandia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#003580", socks: "#ffffff", trim: "#003580" },
        away: { shirt: "#003580", shorts: "#003580", socks: "#003580", trim: "#ffffff" }
      },
      players: [
        ["A. Niemy", "GK", 1, 54, 28, 52, 42, 28, 72, 82],
        ["J. Sarinen", "LB", 3, 70, 46, 60, 56, 70, 78, 30],
        ["S. Hyypia", "CB", 4, 62, 56, 66, 58, 88, 84, 30],
        ["H. Tihinnen", "CB", 5, 62, 52, 60, 52, 76, 78, 30],
        ["P. Passanen", "RB", 2, 70, 46, 60, 56, 72, 80, 30],
        ["J. Kolka", "LM", 11, 80, 72, 68, 76, 44, 74, 30],
        ["A. Riihilahty", "CM", 6, 64, 60, 68, 62, 70, 82, 30],
        ["M. Vayrynen", "CM", 8, 66, 68, 72, 70, 56, 78, 30],
        ["M. Nurmella", "RM", 7, 72, 60, 68, 66, 58, 78, 30],
        ["J. Litmannen", "ST", 10, 64, 82, 86, 84, 40, 66, 30],
        ["M. Forsell", "ST", 9, 76, 82, 64, 74, 36, 72, 30],
        ["J. Jaskelainen", "GK", 12, 54, 26, 50, 40, 26, 70, 81],
        ["T. Kalio", "CB", 13, 66, 44, 56, 52, 72, 78, 30],
        ["A. Eremenco", "AM", 14, 70, 72, 76, 76, 42, 70, 30],
        ["J. Ilolla", "CM", 16, 62, 56, 66, 60, 64, 76, 30],
        ["S. Kuky", "ST", 18, 70, 72, 54, 64, 34, 78, 30]
      ]
    },
    {
      id: "SVN",
      name: "Eslovenia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#00a650" },
        away: { shirt: "#00a650", shorts: "#00a650", socks: "#00a650", trim: "#ffffff" }
      },
      players: [
        ["M. Dabanovich", "GK", 1, 50, 26, 48, 38, 26, 68, 74],
        ["G. Shukalo", "LB", 3, 68, 46, 60, 56, 68, 76, 30],
        ["A. Knaws", "CB", 4, 60, 44, 54, 48, 76, 80, 30],
        ["B. Cezar", "CB", 5, 64, 44, 54, 48, 74, 80, 30],
        ["S. Filekovich", "RB", 2, 70, 44, 58, 56, 70, 78, 30],
        ["A. Komatz", "LM", 11, 70, 64, 68, 68, 56, 76, 30],
        ["A. Cheh", "CM", 8, 62, 66, 76, 68, 62, 76, 30],
        ["R. Korren", "CM", 6, 68, 66, 70, 68, 62, 80, 30],
        ["J. Pokorni", "RM", 7, 70, 58, 66, 64, 58, 78, 30],
        ["E. Shiljak", "ST", 9, 72, 74, 60, 68, 34, 72, 30],
        ["S. Cimirotich", "ST", 10, 66, 72, 62, 66, 34, 70, 30],
        ["S. Handanovich", "GK", 12, 50, 26, 48, 38, 26, 66, 74],
        ["B. Mavrich", "CB", 13, 60, 42, 52, 46, 72, 78, 30],
        ["M. Acimovich", "AM", 14, 66, 70, 76, 74, 44, 70, 30],
        ["A. Zlogarr", "DM", 16, 62, 54, 64, 58, 68, 78, 30],
        ["K. Lavrich", "ST", 18, 70, 70, 56, 64, 32, 72, 30]
      ]
    }
  );
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
