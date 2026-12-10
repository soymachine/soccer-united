(function (SU) {
  SU.TEAMS = SU.TEAMS || [];
  SU.TEAMS.push(
    {
      id: "ESP",
      name: "España",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#c8102e", shorts: "#1c2a6b", socks: "#1c2a6b", trim: "#ffd100" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#c8102e" }
      },
      players: [
        // [name, pos, number, spd, sht, pas, dri, def, sta, gk]
        ["I. Casiyas", "GK", 1, 64, 30, 58, 46, 30, 74, 90],
        ["A. Del Orno", "LB", 3, 80, 58, 72, 72, 79, 82, 30],
        ["C. Puyolo", "CB", 5, 78, 48, 66, 62, 90, 88, 32],
        ["C. Marchenna", "CB", 4, 70, 50, 68, 62, 82, 80, 30],
        ["M. Salgadao", "RB", 2, 74, 52, 72, 68, 81, 84, 30],
        ["Visente", "LM", 11, 84, 74, 78, 84, 48, 76, 28],
        ["X. Alonzo", "CM", 14, 66, 80, 89, 78, 74, 82, 30],
        ["M. Albeda", "CM", 6, 66, 58, 78, 70, 82, 84, 30],
        ["Joakin", "RM", 17, 88, 72, 80, 86, 44, 80, 28],
        ["Raül", "ST", 7, 78, 88, 80, 84, 42, 78, 30],
        ["F. Toress", "ST", 9, 88, 85, 70, 83, 40, 80, 28],
        ["S. Cañisares", "GK", 23, 58, 28, 56, 42, 28, 70, 84],
        ["Juanitto", "CB", 15, 72, 50, 62, 58, 80, 80, 30],
        ["Chabi", "CM", 8, 70, 70, 90, 84, 66, 80, 30],
        ["R. Barajja", "CM", 19, 70, 76, 80, 74, 72, 84, 30],
        ["F. Morientez", "ST", 20, 66, 84, 74, 72, 38, 74, 28]
      ]
    },
    {
      id: "ITA",
      name: "Italia",
      region: "EUR",
      formation: "4-3-1-2",
      kit: {
        home: { shirt: "#0066cc", shorts: "#ffffff", socks: "#0066cc", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#0066cc", socks: "#ffffff", trim: "#0066cc" }
      },
      players: [
        ["G. Bufón", "GK", 1, 66, 30, 60, 48, 30, 78, 94],
        ["G. Zambrota", "LB", 19, 84, 62, 76, 78, 84, 88, 30],
        ["A. Nestta", "CB", 13, 76, 46, 72, 70, 93, 84, 32],
        ["F. Canavaro", "CB", 5, 80, 46, 68, 66, 93, 86, 32],
        ["C. Panuci", "RB", 2, 70, 56, 70, 64, 82, 80, 30],
        ["S. Perota", "CM", 20, 74, 72, 76, 74, 72, 86, 28],
        ["A. Pirllo", "DM", 21, 62, 80, 92, 82, 70, 78, 30],
        ["G. Gatuso", "CM", 8, 72, 56, 70, 64, 88, 92, 30],
        ["F. Toti", "AM", 10, 72, 90, 90, 88, 40, 76, 30],
        ["A. Gilardinno", "ST", 11, 78, 86, 66, 76, 36, 78, 28],
        ["L. Tonni", "ST", 9, 70, 86, 64, 70, 38, 84, 28],
        ["A. Peruci", "GK", 12, 56, 28, 54, 42, 28, 70, 86],
        ["M. Materaci", "CB", 23, 66, 60, 62, 56, 85, 86, 32],
        ["D. De Rosi", "CM", 4, 72, 72, 78, 72, 80, 86, 30],
        ["M. Camoranessi", "RM", 16, 80, 72, 80, 84, 56, 82, 28],
        ["A. Del Pierro", "ST", 7, 74, 88, 84, 88, 38, 74, 30]
      ]
    },
    {
      id: "FRA",
      name: "Francia",
      region: "EUR",
      formation: "4-2-3-1",
      kit: {
        home: { shirt: "#1d3b8c", shorts: "#ffffff", socks: "#c8102e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#1d3b8c", socks: "#ffffff", trim: "#c8102e" }
      },
      players: [
        ["G. Coupé", "GK", 1, 60, 28, 56, 44, 28, 72, 87],
        ["W. Galás", "LB", 3, 80, 50, 70, 68, 88, 84, 30],
        ["L. Turam", "CB", 15, 78, 46, 68, 64, 90, 86, 32],
        ["J. A. Bumsong", "CB", 5, 76, 44, 62, 58, 84, 84, 30],
        ["W. Sagnoll", "RB", 19, 78, 56, 78, 70, 82, 84, 30],
        ["C. Makelelé", "DM", 6, 72, 48, 78, 74, 90, 90, 30],
        ["P. Viera", "DM", 4, 76, 70, 82, 80, 88, 90, 30],
        ["F. Malouida", "LM", 21, 84, 74, 76, 82, 52, 84, 28],
        ["Z. Zidano", "AM", 10, 70, 86, 94, 95, 48, 76, 30],
        ["S. Viltord", "RM", 11, 82, 78, 76, 80, 44, 78, 28],
        ["T. Henri", "ST", 12, 95, 92, 82, 91, 40, 84, 30],
        ["F. Barthés", "GK", 16, 58, 28, 58, 46, 28, 68, 84],
        ["M. Silvestr", "CB", 13, 76, 42, 60, 56, 82, 80, 30],
        ["R. Piress", "LM", 7, 76, 82, 84, 86, 46, 74, 28],
        ["A. Dorasoo", "CM", 8, 74, 60, 78, 74, 70, 86, 30],
        ["D. Trezeget", "ST", 20, 70, 90, 66, 76, 34, 76, 28]
      ]
    },
    {
      id: "ENG",
      name: "Inglaterra",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#1c2a6b", socks: "#ffffff", trim: "#c8102e" },
        away: { shirt: "#c8102e", shorts: "#ffffff", socks: "#c8102e", trim: "#ffffff" }
      },
      players: [
        ["P. Robinsen", "GK", 1, 60, 30, 58, 44, 28, 74, 85],
        ["A. Kole", "LB", 3, 90, 56, 74, 80, 84, 86, 30],
        ["J. Terri", "CB", 6, 70, 54, 66, 58, 91, 88, 32],
        ["R. Ferdinan", "CB", 5, 82, 46, 70, 66, 89, 84, 32],
        ["G. Nevil", "RB", 2, 72, 52, 76, 64, 82, 86, 30],
        ["J. Kole", "LM", 11, 80, 76, 82, 88, 44, 74, 28],
        ["F. Lampar", "CM", 8, 74, 88, 86, 80, 68, 92, 30],
        ["S. Gerard", "CM", 4, 80, 88, 88, 82, 76, 90, 30],
        ["D. Bekham", "RM", 7, 70, 82, 94, 78, 56, 86, 30],
        ["M. Owenn", "ST", 10, 90, 88, 72, 82, 36, 76, 28],
        ["W. Runey", "ST", 9, 84, 88, 80, 88, 50, 86, 30],
        ["D. Jamez", "GK", 13, 56, 28, 56, 42, 28, 72, 82],
        ["J. Carager", "CB", 15, 70, 40, 62, 56, 86, 86, 32],
        ["S. Rigth-Philips", "RM", 17, 92, 70, 72, 86, 42, 80, 28],
        ["J. Jenass", "CM", 14, 76, 70, 76, 74, 64, 84, 30],
        ["P. Krouch", "ST", 21, 60, 80, 70, 72, 38, 72, 28]
      ]
    },
    {
      id: "GER",
      name: "Alemania",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#111111", socks: "#ffffff", trim: "#111111" },
        away: { shirt: "#111111", shorts: "#111111", socks: "#111111", trim: "#d00000" }
      },
      players: [
        ["O. Kan", "GK", 1, 58, 28, 54, 42, 28, 78, 90],
        ["P. Lam", "LB", 16, 84, 54, 74, 78, 80, 86, 30],
        ["P. Mertesaker", "CB", 17, 60, 44, 66, 56, 82, 80, 32],
        ["R. Hut", "CB", 4, 64, 50, 56, 50, 80, 86, 32],
        ["A. Friedrik", "RB", 3, 74, 50, 66, 62, 78, 82, 30],
        ["B. Schweinstaiger", "LM", 7, 80, 78, 78, 82, 56, 82, 28],
        ["M. Balak", "CM", 13, 74, 90, 86, 80, 72, 88, 30],
        ["T. Fringz", "CM", 8, 70, 72, 78, 70, 82, 88, 30],
        ["B. Schnaider", "RM", 19, 74, 74, 84, 80, 54, 82, 28],
        ["M. Klosse", "ST", 11, 78, 84, 70, 74, 40, 80, 28],
        ["K. Kurani", "ST", 22, 74, 80, 64, 72, 38, 80, 28],
        ["J. Leman", "GK", 12, 60, 30, 56, 44, 28, 72, 87],
        ["C. Metselder", "CB", 21, 70, 40, 62, 56, 82, 80, 32],
        ["S. Daisler", "RM", 10, 82, 76, 82, 86, 48, 70, 28],
        ["T. Borovski", "CM", 18, 66, 76, 74, 70, 66, 82, 30],
        ["L. Podolsky", "ST", 20, 80, 84, 70, 80, 36, 76, 28]
      ]
    },
    {
      id: "NED",
      name: "Holanda",
      region: "EUR",
      formation: "4-3-3",
      kit: {
        home: { shirt: "#ff6600", shorts: "#ff6600", socks: "#ff6600", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#ff6600" }
      },
      players: [
        ["E. Van der Saar", "GK", 1, 58, 30, 66, 50, 28, 74, 89],
        ["G. Van Bronkhorst", "LB", 5, 74, 68, 80, 74, 78, 82, 30],
        ["A. Oijer", "CB", 3, 70, 44, 62, 56, 80, 80, 32],
        ["J. Matijsen", "CB", 4, 70, 46, 66, 60, 80, 80, 32],
        ["K. Boularouz", "RB", 2, 78, 48, 60, 58, 82, 84, 30],
        ["M. Van Bomell", "CM", 6, 68, 76, 80, 72, 82, 86, 30],
        ["P. Koku", "DM", 8, 64, 70, 84, 76, 82, 78, 30],
        ["W. Sneider", "CM", 10, 74, 84, 86, 82, 54, 80, 28],
        ["A. Roben", "LW", 11, 93, 82, 78, 92, 40, 74, 28],
        ["R. Van Nistelroi", "ST", 9, 76, 92, 70, 82, 36, 80, 28],
        ["R. Van Persi", "RW", 17, 80, 84, 78, 86, 38, 74, 28],
        ["M. Stekelenbrug", "GK", 16, 56, 28, 54, 42, 28, 70, 80],
        ["J. Heitinha", "RB", 15, 76, 44, 62, 60, 79, 82, 30],
        ["R. Van der Vart", "AM", 23, 70, 82, 86, 84, 50, 76, 28],
        ["D. Landzat", "CM", 14, 70, 64, 74, 70, 74, 84, 30],
        ["D. Kuit", "ST", 7, 78, 80, 72, 74, 56, 92, 28]
      ]
    },
    {
      id: "POR",
      name: "Portugal",
      region: "EUR",
      formation: "4-2-3-1",
      kit: {
        home: { shirt: "#a50021", shorts: "#006633", socks: "#a50021", trim: "#ffd100" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#a50021" }
      },
      players: [
        ["Rikardo", "GK", 1, 58, 30, 56, 44, 28, 72, 84],
        ["N. Valentte", "LB", 14, 74, 50, 70, 66, 80, 82, 30],
        ["R. Carvallo", "CB", 16, 78, 44, 70, 66, 90, 84, 32],
        ["J. Andrad", "CB", 4, 76, 48, 62, 58, 84, 84, 32],
        ["Migel", "RB", 13, 86, 56, 72, 76, 78, 86, 30],
        ["Kostinha", "DM", 6, 66, 58, 74, 66, 84, 84, 30],
        ["Manix", "DM", 18, 72, 80, 80, 76, 74, 88, 30],
        ["C. Ronaldu", "LW", 17, 94, 82, 74, 93, 36, 80, 28],
        ["Dekko", "AM", 20, 74, 80, 92, 90, 60, 84, 30],
        ["L. Fígo", "RW", 7, 78, 82, 88, 90, 44, 78, 28],
        ["Paulletta", "ST", 9, 80, 87, 66, 76, 34, 76, 28],
        ["Kim", "GK", 12, 56, 28, 52, 42, 28, 70, 80],
        ["F. Meyra", "CB", 5, 66, 46, 64, 56, 80, 82, 32],
        ["Petitt", "DM", 8, 66, 66, 72, 64, 80, 88, 30],
        ["Tiagu", "CM", 19, 70, 74, 80, 78, 66, 82, 30],
        ["N. Gomez", "ST", 21, 74, 82, 68, 74, 36, 76, 28]
      ]
    },
    {
      id: "CZE",
      name: "República Checa",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#d7141a", shorts: "#ffffff", socks: "#11457e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#d7141a" }
      },
      players: [
        ["P. Chek", "GK", 1, 62, 30, 58, 46, 30, 76, 90],
        ["M. Jankulovsky", "LB", 6, 80, 66, 76, 74, 78, 84, 30],
        ["T. Ujfalushi", "CB", 21, 76, 44, 62, 58, 84, 84, 32],
        ["D. Rosenhal", "CB", 22, 74, 42, 62, 56, 82, 80, 32],
        ["Z. Grigera", "RB", 2, 76, 50, 68, 64, 80, 84, 30],
        ["P. Nedved", "LM", 11, 80, 88, 86, 86, 56, 90, 30],
        ["T. Rosicki", "CM", 10, 80, 80, 88, 88, 48, 76, 28],
        ["T. Galasec", "CM", 4, 62, 60, 76, 66, 80, 82, 30],
        ["K. Poborsky", "RM", 8, 82, 72, 80, 82, 46, 80, 28],
        ["J. Koler", "ST", 9, 56, 84, 70, 68, 40, 82, 28],
        ["M. Barosh", "ST", 15, 84, 84, 66, 82, 36, 76, 28],
        ["J. Blazek", "GK", 16, 56, 28, 52, 42, 28, 70, 78],
        ["R. Bollf", "CB", 5, 66, 44, 58, 52, 80, 82, 32],
        ["J. Plashil", "LM", 19, 76, 70, 78, 80, 54, 82, 28],
        ["J. Pollak", "CM", 14, 70, 68, 74, 70, 70, 86, 30],
        ["V. Lokvench", "ST", 12, 64, 78, 64, 66, 36, 76, 28]
      ]
    },
    {
      id: "SWE",
      name: "Suecia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffd100", shorts: "#005baa", socks: "#ffd100", trim: "#005baa" },
        away: { shirt: "#005baa", shorts: "#005baa", socks: "#005baa", trim: "#ffd100" }
      },
      players: [
        ["A. Issaksson", "GK", 1, 58, 28, 54, 42, 28, 72, 84],
        ["E. Edmann", "LB", 5, 74, 56, 70, 64, 76, 82, 30],
        ["O. Melberg", "CB", 3, 68, 50, 62, 54, 85, 86, 32],
        ["T. Lucik", "CB", 4, 70, 44, 60, 54, 78, 80, 30],
        ["M. Nillsson", "RB", 2, 74, 48, 64, 60, 76, 82, 30],
        ["F. Ljunberg", "LM", 9, 84, 78, 78, 84, 50, 82, 28],
        ["T. Linderot", "CM", 6, 66, 58, 74, 66, 80, 86, 30],
        ["K. Kallström", "CM", 7, 68, 78, 84, 76, 60, 80, 30],
        ["N. Alexanderson", "RM", 16, 74, 70, 78, 74, 56, 82, 28],
        ["Z. Ibrahimovik", "ST", 10, 78, 88, 80, 90, 38, 84, 28],
        ["H. Larson", "ST", 11, 78, 88, 78, 82, 40, 76, 28],
        ["M. Hedmann", "GK", 12, 54, 28, 52, 42, 28, 70, 80],
        ["P. Hanson", "CB", 13, 66, 44, 58, 52, 78, 82, 32],
        ["C. Wilhemsson", "RM", 21, 86, 68, 72, 82, 42, 80, 28],
        ["D. Anderson", "CM", 8, 64, 62, 74, 66, 72, 82, 30],
        ["M. Allbak", "ST", 20, 74, 80, 66, 72, 34, 74, 28]
      ]
    },
    {
      id: "DEN",
      name: "Dinamarca",
      region: "EUR",
      formation: "4-3-3",
      kit: {
        home: { shirt: "#c8102e", shorts: "#ffffff", socks: "#c8102e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#c8102e", socks: "#ffffff", trim: "#c8102e" }
      },
      players: [
        ["T. Sörensen", "GK", 1, 56, 28, 54, 42, 28, 72, 85],
        ["N. Jenssen", "LB", 5, 72, 50, 68, 62, 76, 82, 30],
        ["M. Laursenn", "CB", 3, 66, 50, 64, 56, 84, 82, 32],
        ["D. Ager", "CB", 4, 74, 58, 72, 66, 80, 80, 32],
        ["L. Priske", "RB", 2, 74, 46, 62, 58, 75, 82, 30],
        ["T. Gravessen", "CM", 7, 64, 74, 80, 72, 78, 84, 30],
        ["C. Poulssen", "DM", 6, 70, 56, 72, 66, 80, 86, 30],
        ["D. Jenssen", "CM", 8, 68, 64, 76, 70, 70, 84, 30],
        ["M. Jörgensen", "LW", 10, 78, 74, 78, 80, 46, 76, 28],
        ["J. D. Tomason", "ST", 9, 74, 84, 72, 78, 36, 78, 28],
        ["D. Romedahl", "RW", 19, 92, 70, 68, 80, 38, 74, 28],
        ["S. Skov-Jenssen", "GK", 16, 54, 28, 52, 42, 28, 70, 78],
        ["M. Gravgard", "CB", 14, 68, 42, 56, 50, 76, 80, 32],
        ["J. Grönkjaer", "RM", 11, 84, 70, 72, 80, 40, 76, 28],
        ["L. Kahlemberg", "CM", 18, 70, 68, 74, 72, 58, 80, 30],
        ["S. Larssen", "ST", 21, 66, 78, 60, 66, 34, 76, 28]
      ]
    },
    {
      id: "GRE",
      name: "Grecia",
      region: "EUR",
      formation: "4-5-1",
      kit: {
        home: { shirt: "#ffffff", shorts: "#0d5eaf", socks: "#ffffff", trim: "#0d5eaf" },
        away: { shirt: "#0d5eaf", shorts: "#0d5eaf", socks: "#0d5eaf", trim: "#ffffff" }
      },
      players: [
        ["A. Nikopolidiz", "GK", 1, 56, 28, 54, 42, 28, 72, 82],
        ["T. Fisas", "LB", 5, 72, 50, 64, 60, 76, 82, 30],
        ["T. Delas", "CB", 19, 62, 48, 56, 50, 84, 86, 32],
        ["M. Kapsiss", "CB", 4, 64, 40, 58, 50, 80, 82, 32],
        ["G. Seitaridiz", "RB", 2, 82, 50, 64, 64, 77, 84, 30],
        ["S. Gianakopoulos", "LM", 14, 82, 72, 72, 78, 46, 80, 28],
        ["G. Karagunis", "CM", 10, 70, 76, 80, 78, 64, 82, 30],
        ["K. Katsuranis", "DM", 21, 70, 62, 70, 66, 78, 86, 30],
        ["A. Basinnas", "CM", 6, 62, 72, 80, 70, 70, 80, 30],
        ["T. Zagorakiz", "RM", 7, 66, 62, 76, 70, 76, 84, 30],
        ["A. Charistheas", "ST", 9, 66, 80, 60, 66, 38, 80, 28],
        ["K. Chalkiass", "GK", 12, 54, 28, 52, 42, 28, 68, 76],
        ["S. Kirgiakos", "CB", 16, 64, 50, 52, 48, 79, 84, 32],
        ["V. Tsiarttas", "AM", 8, 58, 76, 82, 74, 44, 70, 28],
        ["P. Lakkis", "RM", 18, 76, 64, 68, 72, 48, 78, 28],
        ["Z. Vrisas", "ST", 11, 70, 74, 64, 68, 40, 80, 28]
      ]
    },
    {
      id: "CRO",
      name: "Croacia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#e30a17", shorts: "#ffffff", socks: "#1c2a6b", trim: "#ffffff" },
        away: { shirt: "#1c2a6b", shorts: "#1c2a6b", socks: "#1c2a6b", trim: "#e30a17" }
      },
      players: [
        ["S. Pletikossa", "GK", 1, 58, 28, 54, 42, 28, 72, 82],
        ["M. Babik", "LB", 3, 76, 58, 70, 68, 74, 80, 30],
        ["J. Simunik", "CB", 4, 64, 46, 58, 52, 82, 84, 32],
        ["R. Kovac", "CB", 5, 66, 48, 64, 56, 83, 84, 32],
        ["D. Simik", "RB", 7, 72, 50, 64, 60, 78, 82, 30],
        ["N. Kranjkar", "LM", 19, 76, 78, 82, 84, 46, 74, 28],
        ["N. Kovak", "CM", 10, 66, 70, 78, 72, 78, 86, 30],
        ["I. Tudorr", "CM", 6, 64, 66, 70, 62, 82, 84, 32],
        ["D. Serna", "RM", 11, 84, 76, 80, 78, 60, 86, 28],
        ["D. Prsho", "ST", 9, 68, 82, 70, 76, 40, 80, 28],
        ["I. Klasnik", "ST", 17, 80, 82, 64, 76, 36, 78, 28],
        ["T. Butinna", "GK", 12, 54, 28, 52, 42, 28, 70, 78],
        ["S. Thomas", "CB", 13, 68, 42, 56, 50, 76, 80, 32],
        ["J. Lekko", "CM", 8, 66, 64, 74, 68, 66, 82, 30],
        ["M. Rapaik", "RM", 15, 76, 74, 74, 80, 40, 72, 28],
        ["I. Olik", "ST", 18, 84, 76, 64, 74, 46, 86, 28]
      ]
    },
    {
      id: "TUR",
      name: "Turquía",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#e30a17", shorts: "#e30a17", socks: "#e30a17", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#e30a17" }
      },
      players: [
        ["Rüstu", "GK", 1, 58, 28, 54, 44, 28, 72, 84],
        ["I. Üzülmes", "LB", 3, 72, 50, 66, 62, 76, 82, 30],
        ["Alpai", "CB", 4, 66, 44, 60, 52, 82, 82, 32],
        ["S. Çetinn", "CB", 15, 66, 42, 56, 50, 79, 84, 32],
        ["F. Akiel", "RB", 2, 72, 46, 64, 60, 76, 80, 30],
        ["H. Shas", "LM", 11, 80, 72, 74, 80, 44, 78, 28],
        ["Emré", "CM", 5, 70, 76, 86, 84, 58, 76, 28],
        ["H. Altintopp", "CM", 8, 74, 76, 78, 74, 70, 86, 30],
        ["O. Burukk", "RM", 7, 74, 72, 76, 74, 54, 80, 28],
        ["H. Shükür", "ST", 9, 62, 84, 66, 68, 38, 76, 28],
        ["Tunkay", "ST", 10, 82, 78, 72, 82, 44, 80, 28],
        ["V. Demirell", "GK", 23, 58, 28, 52, 42, 28, 70, 80],
        ["B. Korkmas", "CB", 6, 62, 44, 58, 50, 80, 80, 32],
        ["T. Metinn", "LM", 17, 72, 78, 80, 78, 42, 74, 28],
        ["S. Shahin", "CM", 18, 64, 58, 70, 62, 76, 84, 30],
        ["N. Kahveji", "ST", 22, 82, 82, 66, 80, 34, 74, 28]
      ]
    },
    {
      id: "UKR",
      name: "Ucrania",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffd500", shorts: "#ffd500", socks: "#ffd500", trim: "#005bbb" },
        away: { shirt: "#005bbb", shorts: "#005bbb", socks: "#005bbb", trim: "#ffd500" }
      },
      players: [
        ["O. Shovkovsky", "GK", 1, 60, 28, 54, 44, 28, 74, 85],
        ["A. Nesmachny", "LB", 2, 76, 46, 64, 60, 76, 82, 30],
        ["A. Rusoll", "CB", 5, 64, 44, 58, 52, 79, 82, 32],
        ["V. Vashuk", "CB", 6, 66, 42, 56, 50, 78, 80, 32],
        ["O. Sviderski", "RB", 3, 72, 44, 60, 58, 74, 80, 30],
        ["R. Rottan", "LM", 14, 78, 68, 72, 76, 46, 80, 28],
        ["A. Timoshuk", "CM", 4, 70, 64, 78, 70, 82, 88, 30],
        ["O. Shelaiev", "CM", 8, 66, 62, 74, 66, 72, 84, 30],
        ["A. Gusiev", "RM", 9, 84, 70, 72, 80, 50, 82, 28],
        ["A. Shevchencko", "ST", 7, 88, 92, 76, 86, 40, 82, 30],
        ["A. Voronnin", "ST", 10, 78, 80, 74, 80, 44, 80, 28],
        ["B. Shustt", "GK", 12, 54, 28, 52, 42, 28, 70, 76],
        ["V. Yezersky", "CB", 13, 64, 40, 54, 48, 76, 80, 32],
        ["A. Gusinn", "CM", 15, 66, 62, 70, 64, 74, 84, 30],
        ["S. Kalinichenko", "RM", 11, 74, 72, 76, 78, 44, 76, 28],
        ["A. Milevsky", "ST", 19, 72, 74, 64, 76, 34, 74, 28]
      ]
    },
    {
      id: "RUS",
      name: "Rusia",
      region: "EUR",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#0033a0", socks: "#ffffff", trim: "#d52b1e" },
        away: { shirt: "#d52b1e", shorts: "#d52b1e", socks: "#d52b1e", trim: "#ffffff" }
      },
      players: [
        ["I. Akinfiev", "GK", 1, 60, 28, 54, 44, 28, 72, 84],
        ["V. Yevseiev", "LB", 3, 72, 48, 64, 60, 74, 80, 30],
        ["V. Berezutsky", "CB", 2, 66, 42, 58, 52, 79, 82, 32],
        ["S. Ignashevic", "CB", 4, 64, 50, 64, 56, 81, 82, 32],
        ["A. Aniukov", "RB", 22, 78, 50, 66, 66, 76, 86, 30],
        ["Y. Zhirkof", "LM", 18, 84, 66, 72, 82, 54, 80, 28],
        ["D. Loskof", "CM", 10, 62, 80, 84, 78, 46, 70, 28],
        ["A. Smertinn", "CM", 8, 70, 56, 72, 66, 80, 86, 30],
        ["A. Arshavinn", "AM", 15, 84, 80, 80, 86, 38, 74, 28],
        ["A. Kerjakov", "ST", 11, 84, 80, 66, 78, 34, 76, 28],
        ["D. Sichev", "ST", 9, 82, 78, 64, 76, 36, 78, 28],
        ["V. Malafiev", "GK", 16, 56, 28, 52, 42, 28, 70, 78],
        ["A. Berezutsky", "CB", 14, 66, 40, 56, 50, 77, 82, 32],
        ["M. Izmailof", "RM", 7, 78, 72, 78, 82, 44, 72, 28],
        ["D. Bilialetdinov", "LM", 20, 76, 72, 76, 76, 50, 82, 28],
        ["R. Pavliuchenko", "ST", 19, 72, 80, 62, 72, 34, 76, 28]
      ]
    }
  );
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
