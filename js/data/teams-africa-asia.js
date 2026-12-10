(function (SU) {
  SU.TEAMS = SU.TEAMS || [];
  SU.TEAMS.push(
    {
      id: "CMR",
      name: "Camerún",
      region: "AFR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#007a3d", shorts: "#ce1126", socks: "#fcd116", trim: "#fcd116" },
        away: { shirt: "#fcd116", shorts: "#007a3d", socks: "#fcd116", trim: "#007a3d" }
      },
      players: [
        // [name, pos, number, spd, sht, pas, dri, def, sta, gk]
        ["C. Kameny", "GK", 16, 64, 30, 55, 44, 30, 74, 81],
        ["P. Vomé", "LB", 3, 76, 66, 70, 68, 75, 79, 28],
        ["R. Songh", "CB", 4, 66, 50, 62, 58, 82, 85, 25],
        ["R. Kala", "CB", 5, 68, 48, 58, 55, 77, 80, 24],
        ["Jeremí", "RB", 8, 75, 74, 79, 73, 74, 84, 26],
        ["S. Olembo", "LM", 7, 80, 64, 70, 75, 58, 76, 22],
        ["E. Djemba-Jemba", "CM", 13, 70, 60, 70, 66, 75, 82, 24],
        ["J. Makun", "CM", 17, 72, 64, 74, 72, 70, 80, 23],
        ["A. Emanna", "RM", 10, 79, 70, 72, 76, 52, 75, 22],
        ["S. Etoo", "ST", 9, 93, 88, 74, 88, 36, 80, 25],
        ["P. Webbo", "ST", 15, 78, 74, 62, 72, 34, 76, 23],
        ["H. Suleymanu", "GK", 1, 58, 28, 50, 40, 28, 70, 74],
        ["L. Metomo", "CB", 6, 64, 45, 56, 52, 74, 78, 24],
        ["M. Mbamy", "CM", 14, 71, 62, 68, 66, 68, 80, 22],
        ["T. Atuba", "LM", 2, 76, 66, 68, 70, 66, 77, 23],
        ["M. Idrisu", "ST", 11, 77, 72, 58, 68, 34, 82, 22]
      ]
    },
    {
      id: "CIV",
      name: "Costa de Marfil",
      region: "AFR",
      formation: "4-3-3",
      kit: {
        home: { shirt: "#f77f00", shorts: "#ffffff", socks: "#f77f00", trim: "#009e60" },
        away: { shirt: "#ffffff", shorts: "#f77f00", socks: "#ffffff", trim: "#009e60" }
      },
      players: [
        ["J. Tisié", "GK", 1, 60, 28, 52, 42, 28, 72, 76],
        ["A. Boca", "LB", 3, 80, 55, 66, 68, 72, 80, 24],
        ["K. Turé", "CB", 4, 82, 50, 64, 62, 83, 84, 25],
        ["C. Domorau", "CB", 2, 64, 45, 58, 54, 76, 78, 23],
        ["E. Ebué", "RB", 21, 82, 58, 68, 72, 72, 82, 24],
        ["G. Yapy", "CM", 13, 70, 66, 76, 74, 62, 76, 23],
        ["D. Zocora", "DM", 5, 74, 55, 70, 66, 80, 86, 25],
        ["E. Fayé", "CM", 6, 70, 62, 72, 70, 70, 78, 22],
        ["A. Dindané", "LW", 15, 86, 76, 66, 80, 34, 76, 22],
        ["D. Drogbá", "ST", 11, 84, 88, 70, 80, 40, 90, 25],
        ["B. Calou", "RW", 8, 84, 76, 70, 82, 36, 76, 23],
        ["B. Bary", "GK", 23, 56, 26, 48, 40, 26, 68, 70],
        ["A. Meité", "CB", 12, 70, 46, 56, 52, 76, 82, 24],
        ["K. Akaley", "LM", 18, 82, 64, 68, 76, 44, 74, 22],
        ["Romarik", "CM", 14, 72, 62, 70, 70, 66, 78, 22],
        ["A. Konné", "ST", 9, 84, 76, 60, 74, 30, 76, 22]
      ]
    },
    {
      id: "NGA",
      name: "Nigeria",
      region: "AFR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#008751", shorts: "#ffffff", socks: "#008751", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#008751" }
      },
      players: [
        ["V. Enyeame", "GK", 1, 66, 28, 54, 46, 28, 72, 78],
        ["C. Babayaru", "LB", 3, 78, 60, 70, 72, 74, 78, 25],
        ["J. Iobo", "CB", 4, 76, 50, 62, 60, 81, 84, 24],
        ["I. Okoronko", "CB", 5, 66, 46, 58, 54, 76, 80, 23],
        ["O. Nuaneri", "RB", 2, 74, 48, 60, 60, 70, 76, 22],
        ["G. Laual", "LM", 11, 74, 64, 72, 72, 60, 80, 23],
        ["J. Okotcha", "CM", 10, 74, 82, 86, 92, 44, 70, 24],
        ["S. Olofinjanna", "CM", 15, 72, 66, 70, 68, 72, 84, 23],
        ["J. Utacca", "RM", 17, 86, 72, 66, 78, 40, 76, 22],
        ["O. Martinz", "ST", 9, 94, 80, 60, 82, 30, 74, 24],
        ["N. Canu", "ST", 14, 66, 80, 80, 84, 36, 70, 25],
        ["A. Ejidé", "GK", 16, 60, 26, 50, 42, 26, 70, 72],
        ["T. Taivo", "LB", 6, 82, 70, 64, 66, 68, 80, 23],
        ["W. Orumma", "CM", 8, 72, 72, 72, 70, 60, 78, 23],
        ["C. Obodu", "CM", 20, 74, 68, 72, 72, 66, 80, 22],
        ["Iakubu", "ST", 19, 78, 82, 62, 74, 32, 86, 23]
      ]
    },
    {
      id: "SEN",
      name: "Senegal",
      region: "AFR",
      formation: "4-5-1",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#00853f" },
        away: { shirt: "#00853f", shorts: "#00853f", socks: "#00853f", trim: "#fdef42" }
      },
      players: [
        ["T. Sylvá", "GK", 1, 60, 28, 52, 42, 28, 72, 79],
        ["O. Daff", "LB", 3, 74, 50, 64, 62, 72, 78, 23],
        ["L. Diata", "CB", 4, 68, 48, 58, 54, 78, 80, 24],
        ["S. Diavara", "CB", 13, 72, 46, 56, 54, 76, 82, 23],
        ["F. Colly", "RB", 2, 76, 52, 64, 64, 74, 80, 24],
        ["K. Fadigga", "LM", 10, 78, 74, 80, 84, 42, 70, 23],
        ["S. Diau", "CM", 6, 68, 62, 70, 66, 74, 80, 24],
        ["P. B. Diope", "DM", 19, 66, 74, 68, 64, 78, 88, 25],
        ["A. Faie", "CM", 8, 68, 60, 70, 66, 74, 82, 23],
        ["E. Diuf", "RM", 11, 86, 74, 72, 84, 36, 76, 24],
        ["H. Kamara", "ST", 9, 88, 78, 62, 78, 30, 74, 23],
        ["K. Cisé", "GK", 16, 56, 26, 48, 40, 26, 68, 70],
        ["H. Beié", "RB", 17, 78, 50, 62, 62, 74, 80, 23],
        ["M. Ndiaié", "CM", 7, 72, 64, 68, 70, 60, 76, 22],
        ["P. Sarh", "CM", 14, 68, 58, 70, 66, 66, 76, 22],
        ["M. Niangh", "ST", 18, 86, 76, 60, 74, 30, 76, 22]
      ]
    },
    {
      id: "TUN",
      name: "Túnez",
      region: "AFR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#e70013" },
        away: { shirt: "#e70013", shorts: "#e70013", socks: "#e70013", trim: "#ffffff" }
      },
      players: [
        ["A. Bumnijel", "GK", 1, 54, 26, 50, 40, 28, 66, 74],
        ["J. Claiton", "LB", 3, 70, 52, 66, 64, 70, 74, 22],
        ["R. Jaidy", "CB", 15, 64, 52, 56, 52, 77, 84, 24],
        ["K. Hagui", "CB", 20, 70, 46, 56, 54, 74, 80, 23],
        ["H. Trabelssi", "RB", 6, 80, 54, 66, 68, 72, 80, 24],
        ["A. Chedly", "LM", 8, 72, 62, 70, 72, 56, 76, 22],
        ["R. Buazizi", "CM", 7, 66, 58, 68, 62, 72, 80, 23],
        ["J. Mnary", "CM", 12, 68, 60, 70, 66, 70, 80, 22],
        ["K. Godbane", "RM", 14, 70, 64, 70, 70, 62, 82, 22],
        ["F. dos Santo", "ST", 11, 80, 76, 62, 74, 30, 72, 22],
        ["Z. Jaziry", "ST", 9, 76, 72, 64, 72, 32, 74, 22],
        ["H. Kasraui", "GK", 22, 54, 24, 46, 38, 26, 66, 68],
        ["A. Iahia", "CB", 4, 66, 44, 54, 52, 72, 78, 23],
        ["M. Nafty", "DM", 13, 64, 56, 68, 62, 72, 80, 22],
        ["S. Benashur", "AM", 10, 72, 64, 72, 74, 46, 72, 22],
        ["H. Guemamdiya", "ST", 19, 74, 70, 56, 66, 30, 74, 22]
      ]
    },
    {
      id: "GHA",
      name: "Ghana",
      region: "AFR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#006b3f" },
        away: { shirt: "#ce1126", shorts: "#ce1126", socks: "#ce1126", trim: "#fcd116" }
      },
      players: [
        ["R. Kingsen", "GK", 22, 58, 26, 50, 40, 26, 70, 74],
        ["E. Papoe", "LB", 15, 74, 48, 60, 60, 70, 78, 23],
        ["S. Kufour", "CB", 4, 72, 52, 62, 60, 82, 84, 25],
        ["J. Mensa", "CB", 5, 78, 46, 56, 54, 77, 84, 24],
        ["J. Painsil", "RB", 2, 80, 48, 60, 64, 72, 82, 23],
        ["L. Kingstone", "LM", 7, 78, 66, 72, 76, 52, 76, 22],
        ["M. Essyen", "CM", 8, 82, 76, 80, 78, 82, 92, 25],
        ["S. Apiah", "CM", 10, 74, 78, 80, 80, 64, 84, 24],
        ["S. Muntary", "RM", 11, 76, 78, 74, 76, 64, 84, 23],
        ["A. Gian", "ST", 3, 84, 76, 58, 72, 30, 78, 22],
        ["M. Amoá", "ST", 14, 80, 72, 60, 70, 30, 74, 22],
        ["S. Adjey", "GK", 16, 56, 24, 46, 38, 26, 68, 70],
        ["H. Sarpey", "LB", 13, 74, 52, 64, 62, 70, 78, 22],
        ["D. Boatheng", "DM", 17, 70, 60, 70, 66, 72, 82, 22],
        ["H. Dramman", "RM", 19, 82, 64, 66, 74, 46, 76, 22],
        ["A. Tachie-Mensa", "ST", 18, 76, 72, 58, 68, 30, 76, 22]
      ]
    },
    {
      id: "JPN",
      name: "Japón",
      region: "ASI",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#1a2f8a", shorts: "#ffffff", socks: "#1a2f8a", trim: "#e60012" },
        away: { shirt: "#ffffff", shorts: "#1a2f8a", socks: "#ffffff", trim: "#1a2f8a" }
      },
      players: [
        ["Y. Kavaguchi", "GK", 23, 64, 26, 52, 42, 28, 70, 79],
        ["A. Santoz", "LB", 14, 78, 64, 72, 76, 66, 78, 23],
        ["T. Miyamotto", "CB", 5, 66, 44, 62, 56, 76, 74, 23],
        ["Y. Nakasawa", "CB", 22, 68, 56, 58, 54, 78, 82, 24],
        ["A. Kahji", "RB", 21, 78, 50, 64, 64, 70, 80, 22],
        ["S. Nakamurra", "LM", 10, 68, 82, 88, 84, 42, 70, 24],
        ["H. Nakatta", "CM", 7, 74, 76, 84, 80, 64, 84, 25],
        ["T. Fukunishy", "CM", 15, 66, 62, 72, 66, 74, 80, 22],
        ["S. Onno", "RM", 8, 70, 72, 84, 80, 56, 74, 23],
        ["N. Takahára", "ST", 9, 78, 76, 64, 74, 30, 78, 23],
        ["A. Yanagisava", "ST", 13, 76, 68, 70, 72, 34, 76, 22],
        ["S. Narasaki", "GK", 12, 60, 26, 50, 40, 26, 68, 75],
        ["K. Tsuboy", "CB", 2, 74, 40, 56, 52, 72, 78, 22],
        ["J. Inamotto", "DM", 17, 70, 70, 72, 68, 72, 80, 23],
        ["M. Ogasavara", "CM", 18, 68, 74, 78, 74, 56, 76, 22],
        ["K. Tamadda", "ST", 11, 86, 70, 62, 76, 30, 72, 22]
      ]
    },
    {
      id: "KOR",
      name: "Corea del Sur",
      region: "ASI",
      formation: "4-3-3",
      kit: {
        home: { shirt: "#e2231a", shorts: "#1d3a8f", socks: "#e2231a", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#e2231a" }
      },
      players: [
        ["W. Ley", "GK", 1, 58, 26, 50, 40, 28, 70, 78],
        ["Y. Leeh", "LB", 12, 80, 58, 74, 76, 72, 84, 24],
        ["J. Choy", "CB", 4, 64, 54, 54, 50, 74, 82, 23],
        ["J. Kimm", "CB", 6, 70, 50, 58, 54, 74, 78, 22],
        ["C. Songh", "RB", 22, 76, 50, 62, 62, 72, 82, 22],
        ["N. Kimh", "CM", 5, 70, 56, 66, 62, 74, 86, 23],
        ["E. Lée", "DM", 13, 68, 58, 72, 66, 70, 80, 22],
        ["J. Parck", "CM", 7, 80, 72, 76, 80, 64, 90, 24],
        ["K. Seul", "LW", 19, 80, 72, 70, 76, 44, 82, 23],
        ["D. Lei", "ST", 10, 72, 78, 64, 68, 30, 76, 22],
        ["C. Lih", "RW", 14, 84, 72, 72, 80, 38, 76, 23],
        ["Y. Kym", "GK", 21, 56, 24, 46, 38, 26, 66, 72],
        ["D. Kimn", "CB", 15, 72, 46, 56, 52, 72, 80, 22],
        ["D. Gimm", "CM", 8, 70, 64, 72, 70, 62, 80, 22],
        ["J. Baeck", "RM", 16, 78, 66, 68, 74, 46, 76, 22],
        ["J. Ahnn", "ST", 9, 78, 78, 68, 76, 30, 74, 23]
      ]
    },
    {
      id: "IRN",
      name: "Irán",
      region: "ASI",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#239f40" },
        away: { shirt: "#da0000", shorts: "#da0000", socks: "#da0000", trim: "#ffffff" }
      },
      players: [
        ["E. Mirsapour", "GK", 1, 56, 26, 50, 40, 28, 68, 75],
        ["M. Nosraty", "LB", 5, 70, 50, 60, 58, 72, 78, 22],
        ["R. Rezai", "CB", 20, 66, 54, 58, 54, 76, 80, 23],
        ["Y. Golmohamadi", "CB", 4, 64, 48, 56, 52, 75, 80, 23],
        ["H. Kaeby", "RB", 13, 80, 50, 62, 66, 68, 80, 22],
        ["A. Karimy", "LM", 8, 80, 76, 80, 88, 38, 74, 23],
        ["J. Nekunam", "CM", 6, 70, 72, 72, 68, 72, 84, 23],
        ["A. Teimurian", "CM", 14, 68, 64, 70, 66, 70, 82, 22],
        ["M. Madavikia", "RM", 2, 86, 66, 76, 80, 48, 82, 24],
        ["A. Dayi", "ST", 10, 64, 78, 64, 66, 32, 72, 23],
        ["V. Hashemiyan", "ST", 9, 78, 76, 64, 72, 32, 78, 22],
        ["H. Rudbarian", "GK", 12, 54, 24, 46, 38, 26, 66, 70],
        ["S. Bakhtiarisadeh", "CB", 3, 64, 44, 54, 50, 72, 78, 22],
        ["F. Sandi", "LM", 11, 72, 70, 76, 76, 46, 74, 22],
        ["M. Navidkiah", "CM", 7, 70, 68, 74, 72, 58, 76, 22],
        ["A. Borani", "ST", 17, 74, 72, 56, 66, 30, 74, 22]
      ]
    },
    {
      id: "KSA",
      name: "Arabia Saudí",
      region: "ASI",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#006c35" },
        away: { shirt: "#006c35", shorts: "#ffffff", socks: "#006c35", trim: "#ffffff" }
      },
      players: [
        ["M. Saíd", "GK", 1, 54, 24, 48, 38, 26, 66, 70],
        ["H. Suleimani", "LB", 13, 72, 50, 62, 62, 68, 76, 22],
        ["R. Tokar", "CB", 3, 64, 46, 54, 50, 72, 78, 22],
        ["H. Al-Muntashari", "CB", 4, 66, 48, 56, 52, 73, 78, 22],
        ["A. Dukhi", "RB", 2, 74, 52, 60, 62, 66, 74, 22],
        ["M. Al-Shalhub", "LM", 14, 76, 68, 72, 76, 42, 70, 22],
        ["M. Nur", "CM", 6, 70, 68, 74, 72, 58, 78, 22],
        ["S. Kariry", "CM", 16, 66, 58, 68, 64, 68, 78, 22],
        ["K. Al-Uwairan", "RM", 12, 72, 64, 70, 72, 52, 74, 22],
        ["S. Al-Jabar", "ST", 10, 68, 74, 66, 70, 30, 68, 22],
        ["Y. Al-Kahtani", "ST", 20, 80, 74, 62, 72, 28, 74, 22],
        ["M. Al-Deaya", "GK", 22, 50, 22, 44, 36, 24, 62, 70],
        ["N. Al-Kadi", "CB", 5, 62, 42, 52, 48, 70, 76, 22],
        ["O. Al-Gamdi", "DM", 8, 66, 56, 66, 62, 68, 78, 22],
        ["M. Amin", "CM", 15, 66, 62, 70, 66, 56, 72, 22],
        ["M. Muath", "ST", 9, 78, 70, 56, 68, 28, 72, 22]
      ]
    },
    {
      id: "AUS",
      name: "Australia",
      region: "ASI",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffcd00", shorts: "#00843d", socks: "#ffcd00", trim: "#00843d" },
        away: { shirt: "#00843d", shorts: "#00843d", socks: "#00843d", trim: "#ffcd00" }
      },
      players: [
        ["M. Schwartzer", "GK", 1, 58, 28, 54, 42, 30, 76, 84],
        ["S. Chiperfield", "LB", 3, 74, 62, 68, 66, 70, 82, 23],
        ["C. Mour", "CB", 5, 62, 54, 60, 54, 80, 82, 25],
        ["T. Popovich", "CB", 6, 62, 50, 58, 52, 77, 84, 24],
        ["L. Neal", "RB", 2, 74, 50, 66, 64, 78, 86, 24],
        ["H. Kewel", "LM", 10, 86, 80, 78, 88, 38, 72, 24],
        ["T. Cahil", "CM", 4, 76, 80, 72, 72, 64, 84, 25],
        ["V. Grela", "CM", 13, 68, 60, 74, 68, 78, 84, 23],
        ["B. Emmerton", "RM", 7, 80, 70, 76, 74, 62, 88, 23],
        ["M. Viduca", "ST", 9, 64, 86, 76, 80, 34, 84, 25],
        ["J. Aloysi", "ST", 15, 72, 76, 62, 70, 32, 78, 22],
        ["Z. Kalach", "GK", 18, 52, 24, 48, 38, 26, 70, 77],
        ["T. Vidmarr", "LB", 8, 68, 54, 66, 62, 72, 78, 22],
        ["M. Brescianno", "AM", 23, 74, 74, 76, 78, 50, 80, 23],
        ["J. Kulina", "CM", 20, 70, 64, 74, 72, 62, 80, 22],
        ["A. Tompson", "ST", 21, 86, 72, 60, 74, 30, 72, 22]
      ]
    },
    {
      id: "CHN",
      name: "China",
      region: "ASI",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#de2910", shorts: "#de2910", socks: "#de2910", trim: "#ffde00" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#de2910" }
      },
      players: [
        ["L. Ly", "GK", 1, 54, 24, 46, 38, 26, 66, 72],
        ["X. Sunn", "LB", 3, 72, 54, 64, 62, 68, 76, 22],
        ["W. Lii", "CB", 5, 64, 46, 54, 50, 74, 80, 23],
        ["Y. Zhan", "CB", 4, 62, 42, 52, 48, 72, 78, 22],
        ["J. Sunh", "RB", 2, 74, 50, 64, 62, 72, 82, 23],
        ["X. Lee", "LM", 8, 72, 62, 68, 68, 50, 74, 22],
        ["Z. Zhengh", "CM", 6, 70, 70, 72, 68, 66, 82, 22],
        ["T. Lie", "CM", 16, 64, 56, 66, 60, 72, 80, 22],
        ["J. Zhau", "RM", 7, 72, 62, 68, 70, 54, 74, 22],
        ["H. Hau", "ST", 9, 76, 72, 60, 68, 28, 72, 22],
        ["J. Leh", "ST", 11, 70, 70, 56, 64, 28, 70, 22],
        ["Y. Liou", "GK", 22, 52, 22, 44, 36, 24, 64, 68],
        ["M. Jih", "CB", 15, 60, 40, 50, 46, 70, 76, 22],
        ["J. Shau", "AM", 10, 66, 70, 72, 70, 44, 70, 22],
        ["H. Zhoo", "CM", 13, 66, 60, 68, 66, 60, 76, 22],
        ["P. Hann", "ST", 18, 68, 68, 52, 60, 28, 72, 22]
      ]
    }
  );
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
