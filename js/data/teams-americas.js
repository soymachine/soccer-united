(function (SU) {
  SU.TEAMS = SU.TEAMS || [];
  SU.TEAMS.push(
    {
      id: "BRA",
      name: "Brasil",
      region: "SAM",
      formation: "4-3-1-2",
      kit: {
        home: { shirt: "#ffdc02", shorts: "#1b4fa0", socks: "#ffffff", trim: "#009c3b" },
        away: { shirt: "#1b4fa0", shorts: "#ffffff", socks: "#1b4fa0", trim: "#ffdc02" }
      },
      players: [
        // [name, pos, number, spd, sht, pas, dri, def, sta, gk]
        ["Didá", "GK", 1, 60, 30, 55, 42, 30, 74, 87],
        ["R. Carlo", "LB", 6, 88, 84, 80, 82, 78, 90, 30],
        ["Juam", "CB", 3, 72, 50, 68, 62, 85, 80, 28],
        ["Lúsio", "CB", 4, 78, 58, 66, 68, 88, 88, 30],
        ["Kafu", "RB", 2, 84, 62, 78, 80, 80, 90, 28],
        ["Zé Robério", "CM", 11, 82, 72, 82, 86, 72, 86, 30],
        ["Emersom", "DM", 5, 72, 66, 80, 72, 85, 86, 30],
        ["Cacá", "CM", 8, 88, 86, 86, 89, 52, 84, 30],
        ["Ronaldiño", "AM", 10, 87, 88, 92, 96, 45, 80, 32],
        ["Adrianno", "ST", 7, 82, 92, 68, 82, 40, 85, 30],
        ["Ronalddo", "ST", 9, 88, 94, 76, 92, 38, 74, 30],
        ["J. Cézar", "GK", 12, 62, 30, 52, 40, 30, 72, 84],
        ["R. Junio", "CB", 14, 68, 48, 62, 58, 82, 80, 28],
        ["Juninio", "CM", 19, 70, 88, 88, 82, 58, 78, 30],
        ["G. Silba", "DM", 17, 68, 58, 76, 66, 84, 86, 28],
        ["Robiño", "ST", 23, 90, 78, 76, 91, 36, 74, 30]
      ]
    },
    {
      id: "ARG",
      name: "Argentina",
      region: "SAM",
      formation: "4-3-1-2",
      kit: {
        home: { shirt: "#75aadb", shorts: "#111111", socks: "#ffffff", trim: "#ffffff" },
        away: { shirt: "#1c2a5a", shorts: "#1c2a5a", socks: "#1c2a5a", trim: "#75aadb" }
      },
      players: [
        ["R. Abondanzieri", "GK", 1, 58, 30, 52, 40, 30, 72, 83],
        ["J. Sorím", "LB", 3, 80, 66, 76, 76, 76, 88, 28],
        ["R. Ayalla", "CB", 2, 72, 50, 66, 62, 88, 82, 30],
        ["G. Heinse", "CB", 6, 74, 54, 66, 64, 84, 86, 30],
        ["J. Zaneti", "RB", 4, 82, 62, 80, 78, 83, 92, 28],
        ["M. Rodrigues", "CM", 18, 78, 80, 78, 80, 62, 84, 30],
        ["J. Mascherana", "DM", 5, 74, 56, 76, 70, 87, 90, 28],
        ["E. Cambiaso", "CM", 8, 72, 72, 82, 78, 78, 84, 30],
        ["J. Riquelmi", "AM", 10, 66, 82, 93, 90, 40, 72, 30],
        ["H. Crespa", "ST", 9, 76, 90, 72, 80, 38, 78, 30],
        ["J. Saviolla", "ST", 7, 86, 84, 74, 88, 36, 72, 30],
        ["L. Francco", "GK", 12, 60, 30, 50, 40, 30, 72, 79],
        ["G. Militto", "CB", 13, 70, 50, 64, 60, 81, 82, 28],
        ["P. Aymar", "AM", 16, 82, 78, 86, 90, 42, 72, 30],
        ["L. Mesi", "RW", 19, 91, 78, 78, 92, 34, 70, 30],
        ["C. Tébez", "ST", 11, 85, 82, 76, 87, 48, 88, 30]
      ]
    },
    {
      id: "MEX",
      name: "México",
      region: "NCA",
      formation: "3-5-2",
      kit: {
        home: { shirt: "#006847", shorts: "#ffffff", socks: "#c8102e", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#006847", socks: "#ffffff", trim: "#c8102e" }
      },
      players: [
        ["O. Sanches", "GK", 1, 60, 30, 52, 42, 30, 72, 82],
        ["R. Osório", "CB", 5, 74, 48, 62, 60, 78, 80, 28],
        ["R. Marques", "CB", 4, 72, 66, 82, 72, 86, 82, 30],
        ["C. Salsido", "CB", 3, 82, 58, 68, 70, 77, 84, 28],
        ["G. Pinedda", "LM", 14, 80, 66, 70, 74, 62, 80, 28],
        ["P. Pardó", "CM", 8, 66, 74, 82, 74, 68, 82, 30],
        ["G. Torrádo", "DM", 6, 68, 56, 72, 66, 78, 84, 28],
        ["Zinia", "CM", 11, 76, 72, 78, 82, 52, 76, 30],
        ["L. Peres", "RM", 17, 80, 64, 70, 76, 56, 80, 28],
        ["J. Borgeti", "ST", 9, 70, 84, 64, 72, 36, 76, 30],
        ["J. Fonsecca", "ST", 19, 78, 78, 64, 74, 36, 74, 30],
        ["J. Coroná", "GK", 12, 60, 30, 50, 40, 30, 70, 77],
        ["M. Mendes", "RB", 15, 76, 50, 62, 62, 74, 80, 28],
        ["R. Moralles", "LM", 7, 74, 72, 76, 74, 54, 76, 30],
        ["J. Losano", "CM", 10, 72, 74, 76, 76, 48, 74, 30],
        ["O. Brabo", "ST", 21, 82, 76, 62, 74, 34, 74, 30]
      ]
    },
    {
      id: "USA",
      name: "Estados Unidos",
      region: "NCA",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#002868", socks: "#ffffff", trim: "#bf0a30" },
        away: { shirt: "#002868", shorts: "#002868", socks: "#002868", trim: "#bf0a30" }
      },
      players: [
        ["K. Keler", "GK", 18, 58, 30, 52, 40, 30, 74, 82],
        ["C. Bocanégra", "LB", 3, 72, 54, 64, 62, 78, 82, 28],
        ["O. Onyeuwu", "CB", 22, 72, 50, 58, 56, 80, 88, 28],
        ["E. Poppe", "CB", 23, 68, 48, 62, 58, 78, 80, 28],
        ["S. Cherundollo", "RB", 6, 78, 56, 72, 70, 76, 86, 28],
        ["D. Beasly", "LM", 7, 90, 70, 70, 82, 48, 80, 28],
        ["C. Reina", "CM", 4, 66, 72, 82, 80, 64, 72, 30],
        ["P. Mastroenni", "DM", 25, 72, 54, 68, 64, 76, 86, 28],
        ["L. Donavan", "RM", 10, 86, 78, 78, 82, 46, 80, 30],
        ["B. McBryde", "ST", 20, 66, 80, 66, 68, 42, 82, 30],
        ["E. Jonson", "ST", 9, 86, 76, 60, 72, 34, 74, 30],
        ["T. Haward", "GK", 1, 60, 30, 50, 40, 30, 74, 80],
        ["G. Berhaltter", "CB", 12, 64, 46, 66, 58, 76, 78, 28],
        ["B. Convay", "LM", 15, 80, 66, 72, 78, 48, 76, 28],
        ["E. Lewiss", "LM", 8, 76, 68, 74, 70, 56, 80, 28],
        ["B. Chingg", "ST", 11, 68, 74, 62, 66, 36, 78, 30]
      ]
    },
    {
      id: "ECU",
      name: "Ecuador",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffd100", shorts: "#034ea2", socks: "#034ea2", trim: "#ce1126" },
        away: { shirt: "#034ea2", shorts: "#034ea2", socks: "#ffffff", trim: "#ffd100" }
      },
      players: [
        ["C. Morá", "GK", 12, 58, 30, 48, 40, 30, 70, 77],
        ["N. Resco", "LB", 18, 76, 54, 64, 64, 72, 80, 28],
        ["I. Hurtádo", "CB", 3, 70, 46, 56, 54, 78, 82, 28],
        ["G. Espinosa", "CB", 17, 66, 44, 56, 52, 76, 80, 28],
        ["U. De la Crus", "RB", 4, 78, 52, 64, 64, 74, 84, 28],
        ["E. Mendes", "LM", 8, 80, 70, 74, 78, 52, 80, 28],
        ["E. Tenório", "DM", 15, 70, 54, 66, 62, 76, 84, 28],
        ["S. Castilo", "CM", 6, 68, 60, 70, 66, 72, 82, 28],
        ["L. Valensia", "RM", 16, 86, 68, 70, 78, 50, 80, 28],
        ["A. Delgadoo", "ST", 11, 68, 78, 62, 70, 36, 76, 30],
        ["C. Tenorrio", "ST", 21, 80, 76, 56, 70, 34, 80, 30],
        ["E. Villafuertte", "GK", 1, 56, 30, 46, 40, 30, 68, 72],
        ["J. Guaguá", "CB", 2, 66, 44, 54, 52, 74, 78, 28],
        ["M. Ayobí", "CM", 5, 70, 62, 68, 66, 62, 78, 28],
        ["C. Larra", "RM", 20, 78, 62, 66, 72, 48, 76, 28],
        ["I. Cabiedes", "ST", 10, 76, 76, 64, 74, 34, 70, 30]
      ]
    },
    {
      id: "PAR",
      name: "Paraguay",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#d52b1e", shorts: "#0038a8", socks: "#0038a8", trim: "#ffffff" },
        away: { shirt: "#0038a8", shorts: "#ffffff", socks: "#ffffff", trim: "#d52b1e" }
      },
      players: [
        ["J. Villa", "GK", 1, 60, 30, 50, 40, 30, 72, 81],
        ["D. Toledó", "LB", 6, 74, 50, 62, 60, 74, 80, 28],
        ["C. Gamara", "CB", 4, 66, 48, 64, 58, 84, 80, 30],
        ["J. Cáseres", "CB", 21, 68, 46, 58, 56, 78, 82, 28],
        ["D. Canizza", "RB", 2, 72, 48, 60, 58, 74, 82, 28],
        ["E. Barrêto", "LM", 20, 74, 62, 70, 70, 64, 84, 28],
        ["R. Acunha", "CM", 10, 64, 72, 78, 70, 74, 80, 30],
        ["C. Parédes", "CM", 16, 68, 62, 72, 66, 72, 84, 28],
        ["D. Gabilán", "RM", 15, 74, 60, 68, 70, 60, 82, 28],
        ["R. Santacruz", "ST", 9, 74, 82, 68, 76, 38, 78, 30],
        ["N. Valdés", "ST", 18, 78, 74, 62, 70, 40, 84, 30],
        ["A. Bobadila", "GK", 22, 56, 30, 46, 40, 30, 70, 74],
        ["J. Mansur", "CB", 3, 66, 44, 56, 54, 76, 80, 28],
        ["C. Rivero", "DM", 13, 68, 58, 68, 64, 72, 84, 28],
        ["N. Dosantos", "AM", 11, 72, 70, 74, 76, 46, 76, 30],
        ["O. Cardoso", "ST", 7, 66, 80, 58, 66, 34, 76, 30]
      ]
    },
    {
      id: "URU",
      name: "Uruguay",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#5cbfeb", shorts: "#111111", socks: "#111111", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#5cbfeb", socks: "#ffffff", trim: "#111111" }
      },
      players: [
        ["F. Carinni", "GK", 1, 60, 30, 50, 40, 30, 72, 80],
        ["D. Rodrígues", "LB", 6, 72, 52, 62, 60, 76, 82, 28],
        ["D. Lujano", "CB", 2, 70, 60, 60, 58, 85, 88, 28],
        ["P. Monteiro", "CB", 3, 66, 48, 64, 58, 82, 80, 30],
        ["C. Diogó", "RB", 4, 80, 54, 66, 68, 74, 84, 28],
        ["A. Recova", "LM", 20, 70, 86, 88, 86, 36, 66, 30],
        ["P. Garsía", "CM", 5, 66, 64, 72, 66, 80, 86, 28],
        ["D. Peres", "DM", 15, 68, 52, 66, 62, 80, 88, 28],
        ["G. Barela", "RM", 8, 80, 64, 70, 74, 58, 82, 28],
        ["D. Forlam", "ST", 9, 82, 88, 76, 82, 38, 80, 30],
        ["E. Chebantón", "ST", 10, 78, 84, 64, 78, 34, 72, 30],
        ["S. Bieira", "GK", 12, 58, 30, 48, 40, 30, 70, 75],
        ["G. Sorondó", "CB", 13, 66, 44, 56, 54, 78, 80, 28],
        ["F. Estoyanof", "RM", 7, 84, 64, 66, 74, 46, 78, 28],
        ["G. Guigú", "CM", 16, 70, 66, 72, 70, 60, 78, 28],
        ["M. Salayeta", "ST", 19, 72, 80, 66, 74, 36, 80, 30]
      ]
    },
    {
      id: "CRC",
      name: "Costa Rica",
      region: "NCA",
      formation: "3-5-2",
      kit: {
        home: { shirt: "#ce1126", shorts: "#002b7f", socks: "#ffffff", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ce1126", trim: "#002b7f" }
      },
      players: [
        ["J. Porrás", "GK", 1, 56, 30, 46, 40, 30, 70, 74],
        ["L. Marím", "CB", 3, 64, 46, 58, 54, 76, 80, 28],
        ["D. Sequera", "CB", 12, 66, 42, 52, 50, 70, 78, 28],
        ["M. Humaña", "CB", 4, 68, 44, 54, 52, 74, 80, 28],
        ["H. Wallas", "LM", 8, 76, 58, 64, 66, 60, 80, 28],
        ["W. Senteno", "CM", 10, 64, 70, 78, 74, 50, 70, 30],
        ["D. Fonsecca", "DM", 6, 64, 50, 62, 58, 70, 80, 28],
        ["M. Solíz", "CM", 16, 64, 60, 70, 66, 64, 78, 28],
        ["C. Bolanhos", "RM", 7, 78, 66, 68, 72, 48, 76, 28],
        ["P. Wanchopé", "ST", 9, 72, 80, 64, 74, 34, 72, 30],
        ["R. Gomes", "ST", 11, 78, 72, 60, 70, 32, 74, 30],
        ["A. Messén", "GK", 18, 54, 30, 44, 40, 30, 68, 70],
        ["J. Drumond", "CB", 5, 64, 42, 52, 50, 72, 78, 28],
        ["R. Asofeifa", "CM", 19, 68, 60, 66, 66, 56, 76, 28],
        ["C. Hernandes", "AM", 20, 70, 64, 68, 70, 44, 72, 30],
        ["A. Saborrío", "ST", 14, 76, 72, 56, 66, 32, 74, 30]
      ]
    },
    {
      id: "COL",
      name: "Colombia",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#fcd116", shorts: "#003893", socks: "#ce1126", trim: "#003893" },
        away: { shirt: "#ce1126", shorts: "#ce1126", socks: "#ce1126", trim: "#fcd116" }
      },
      players: [
        ["M. Calerro", "GK", 1, 58, 30, 48, 40, 30, 70, 77],
        ["G. Bedolla", "LB", 13, 70, 54, 64, 60, 76, 84, 28],
        ["M. Yepez", "CB", 2, 70, 52, 62, 58, 83, 84, 28],
        ["I. Córdova", "CB", 3, 80, 50, 60, 60, 84, 84, 28],
        ["A. Gonsález", "RB", 4, 74, 48, 60, 58, 74, 80, 28],
        ["F. Grisalez", "LM", 8, 74, 62, 70, 72, 54, 78, 28],
        ["F. Bargas", "CM", 5, 68, 58, 70, 64, 76, 84, 28],
        ["J. Biáfara", "DM", 14, 68, 54, 66, 60, 76, 84, 28],
        ["J. Patinho", "RM", 7, 80, 64, 68, 74, 48, 78, 28],
        ["J. Ánjel", "ST", 9, 74, 82, 66, 74, 34, 76, 30],
        ["E. Pereia", "ST", 11, 84, 72, 58, 72, 32, 74, 30],
        ["O. Cordóba", "GK", 12, 56, 30, 46, 40, 30, 68, 76],
        ["L. Peres", "RB", 15, 72, 46, 58, 56, 72, 80, 28],
        ["T. Morenno", "AM", 10, 72, 72, 78, 80, 40, 70, 30],
        ["A. Aguillar", "CM", 16, 70, 62, 70, 68, 62, 80, 28],
        ["H. Rodaleja", "ST", 19, 82, 72, 58, 72, 32, 76, 30]
      ]
    },
    {
      id: "CHI",
      name: "Chile",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#d52b1e", shorts: "#0039a6", socks: "#ffffff", trim: "#ffffff" },
        away: { shirt: "#ffffff", shorts: "#ffffff", socks: "#d52b1e", trim: "#0039a6" }
      },
      players: [
        ["N. Tápia", "GK", 1, 56, 30, 48, 40, 30, 70, 76],
        ["R. Rojaz", "LB", 6, 72, 48, 60, 58, 72, 80, 28],
        ["R. Olarrá", "CB", 4, 66, 46, 58, 54, 78, 82, 28],
        ["P. Contrera", "CB", 3, 70, 48, 58, 56, 76, 80, 28],
        ["C. Albarez", "RB", 2, 74, 48, 60, 58, 72, 80, 28],
        ["M. Gonzales", "LM", 7, 86, 72, 66, 78, 40, 76, 28],
        ["C. Maldonnado", "DM", 5, 66, 54, 66, 60, 74, 82, 28],
        ["D. Pisarro", "CM", 8, 66, 66, 80, 76, 64, 78, 30],
        ["M. Fernándes", "AM", 14, 74, 72, 76, 80, 40, 72, 30],
        ["M. Sala", "ST", 11, 70, 84, 70, 78, 34, 68, 30],
        ["R. Nabia", "ST", 9, 76, 74, 60, 70, 34, 72, 30],
        ["C. Brabo", "GK", 12, 60, 30, 56, 44, 30, 70, 75],
        ["M. Fuentez", "CB", 13, 66, 42, 54, 52, 72, 78, 28],
        ["J. Valdibia", "AM", 10, 70, 68, 82, 82, 38, 70, 30],
        ["L. Jimenes", "AM", 15, 72, 70, 76, 78, 40, 72, 30],
        ["H. Suaso", "ST", 18, 84, 78, 58, 72, 32, 74, 30]
      ]
    },
    {
      id: "PER",
      name: "Perú",
      region: "SAM",
      formation: "4-4-2",
      kit: {
        home: { shirt: "#ffffff", shorts: "#ffffff", socks: "#ffffff", trim: "#d91023" },
        away: { shirt: "#d91023", shorts: "#d91023", socks: "#d91023", trim: "#ffffff" }
      },
      players: [
        ["L. Butróm", "GK", 1, 56, 30, 46, 40, 30, 70, 74],
        ["J. Barga", "LB", 15, 80, 66, 68, 70, 68, 82, 28],
        ["M. Villaltta", "CB", 2, 64, 42, 54, 50, 72, 78, 28],
        ["S. Acasiette", "CB", 4, 68, 44, 54, 52, 74, 80, 28],
        ["J. Galiquio", "RB", 6, 72, 44, 56, 54, 70, 78, 28],
        ["W. Bílchez", "LM", 3, 72, 52, 62, 62, 64, 78, 28],
        ["J. Jaio", "DM", 8, 62, 54, 66, 60, 72, 80, 28],
        ["N. Solanno", "CM", 10, 72, 76, 82, 78, 50, 74, 30],
        ["J. Farfam", "RM", 18, 88, 76, 68, 82, 36, 78, 28],
        ["C. Pisarro", "ST", 7, 72, 84, 72, 78, 36, 78, 30],
        ["P. Guerreiro", "ST", 9, 80, 78, 62, 74, 34, 80, 30],
        ["J. Ibañes", "GK", 12, 54, 30, 44, 40, 30, 68, 70],
        ["M. Reboso", "CB", 13, 62, 42, 52, 50, 70, 78, 28],
        ["R. Palácios", "AM", 20, 66, 70, 76, 74, 40, 68, 30],
        ["J. Sotto", "CM", 16, 64, 58, 68, 64, 62, 76, 28],
        ["A. Mendosa", "ST", 11, 82, 72, 56, 72, 30, 74, 30]
      ]
    }
  );
})(typeof globalThis !== "undefined" ? (globalThis.SU = globalThis.SU || {}) : (window.SU = window.SU || {}));
