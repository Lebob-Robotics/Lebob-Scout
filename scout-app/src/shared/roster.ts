// Which scout watches which robot in each qualification match, for events with a set roster. AUCMP's Q1 to Q27 are
// the roster agreed on 5 Dec 2026 (the "AUCMP scout roster" page), copied as it stood: nine scouts, four on at a time
// in shifts, and in some matches one more scout doubling up on a robot. Q28 to Q51 were remade on 6 Dec for the five
// scouts there that morning (Aaron, Oliver, Ethan, Henry, Leo): Leo is away for Q28 to Q35, and from Q36 one scout
// rests every two matches, in the order Aaron, Oliver, Ethan, Henry, Leo. Q52 to Q63 were remade again once Subesh,
// Chris and Aahaan arrived: those three carry most of it (eleven matches each, one off) so the five who scouted all
// morning rest at least seven of the twelve, Oliver and Aaron are on for only two each, and Henry and Leo sit out
// Q52 to Q58. Nobody is on more than eight
// running. From Q28 no robot is doubled up: each is scouted once. `scouts` are numbers into `names`, in the order of
// `robots` (red first, as scheduled); `double` is [robot, scout]. The grid looks a robot up by its team number, so a
// schedule that lists the robots in another order still reads right.
export type Roster = { names: string[]; matches: Record<number, { robots: number[]; scouts: number[]; double?: [number, number] }> };

export const ROSTERS: Record<string, Roster> = {
  AUCMP: {
    names: ["","Leo","Eason","Henry","Ethan","Choon Kai","Aahaan","Subesh","Chris","Oliver","Aaron"],
    matches: {
    1: { robots: [35755, 11147, 29550, 11148], scouts: [1, 2, 3, 4] },
    2: { robots: [11143, 30781, 30405, 23334], scouts: [1, 2, 3, 4] },
    3: { robots: [11506, 19450, 23636, 18359], scouts: [1, 2, 3, 4], double: [23636, 5] },
    4: { robots: [18228, 37615, 36605, 23369], scouts: [1, 2, 3, 4] },
    5: { robots: [29081, 26000, 37063, 10517], scouts: [1, 2, 3, 4] },
    6: { robots: [12993, 18439, 34174, 36666], scouts: [1, 2, 3, 4] },
    7: { robots: [21657, 18363, 31784, 18360], scouts: [5, 6, 7, 8] },
    8: { robots: [11258, 37617, 35750, 15144], scouts: [5, 6, 7, 8] },
    9: { robots: [15210, 24736, 27262, 36450], scouts: [5, 6, 7, 8] },
    10: { robots: [14380, 19341, 30070, 15215], scouts: [5, 6, 7, 8], double: [14380, 9] },
    11: { robots: [36752, 11506, 11146, 37615], scouts: [5, 6, 7, 8], double: [37615, 9] },
    12: { robots: [36666, 23636, 29081, 30405], scouts: [5, 6, 7, 8] },
    13: { robots: [37063, 11148, 37617, 23369], scouts: [5, 6, 7, 8] },
    14: { robots: [29550, 18359, 12993, 18360], scouts: [9, 1, 2, 3] },
    15: { robots: [15215, 23334, 31784, 27262], scouts: [9, 1, 2, 3] },
    16: { robots: [18363, 19341, 36450, 34174], scouts: [9, 1, 2, 3] },
    17: { robots: [11146, 15210, 14380, 18439], scouts: [9, 1, 2, 3], double: [14380, 4] },
    18: { robots: [30070, 10517, 19450, 15144], scouts: [9, 1, 2, 3] },
    19: { robots: [11147, 26000, 35750, 24736], scouts: [9, 1, 2, 3] },
    20: { robots: [36752, 30781, 35755, 36605], scouts: [4, 5, 6, 7] },
    21: { robots: [21657, 11258, 11143, 18228], scouts: [4, 5, 6, 7] },
    22: { robots: [36450, 23334, 18360, 23636], scouts: [4, 5, 6, 7] },
    23: { robots: [15215, 15210, 23369, 11506], scouts: [4, 5, 6, 7] },
    24: { robots: [31784, 11147, 30070, 37063], scouts: [4, 5, 6, 7] },
    25: { robots: [19450, 12993, 14380, 35755], scouts: [4, 5, 6, 7] },
    26: { robots: [27262, 36605, 36666, 29550], scouts: [4, 5, 6, 7] },
    27: { robots: [15144, 34174, 30781, 29081], scouts: [8, 9, 1, 2] },
    28: { robots: [37615, 26000, 11148, 11258], scouts: [10, 9, 4, 3] },
    29: { robots: [18439, 30405, 18363, 36752], scouts: [10, 9, 4, 3] },
    30: { robots: [18228, 11146, 10517, 37617], scouts: [10, 9, 4, 3] },
    31: { robots: [35750, 18359, 21657, 19341], scouts: [10, 9, 4, 3] },
    32: { robots: [11143, 34174, 24736, 31784], scouts: [10, 9, 4, 3] },
    33: { robots: [23636, 14380, 11147, 36605], scouts: [10, 9, 4, 3] },
    34: { robots: [36450, 35755, 29081, 15215], scouts: [10, 9, 4, 3] },
    35: { robots: [36752, 37617, 23334, 12993], scouts: [10, 9, 4, 3] },
    36: { robots: [11148, 18359, 18363, 18228], scouts: [9, 4, 3, 1] },
    37: { robots: [35750, 18439, 19450, 11143], scouts: [9, 4, 3, 1] },
    38: { robots: [36666, 18360, 15210, 11258], scouts: [10, 4, 3, 1] },
    39: { robots: [37063, 15144, 27262, 11506], scouts: [10, 4, 3, 1] },
    40: { robots: [30070, 21657, 11146, 24736], scouts: [10, 9, 3, 1] },
    41: { robots: [26000, 23369, 30781, 19341], scouts: [10, 9, 3, 1] },
    42: { robots: [10517, 30405, 29550, 37615], scouts: [10, 9, 4, 1] },
    43: { robots: [18360, 11148, 36605, 19450], scouts: [10, 9, 4, 1] },
    44: { robots: [18228, 23636, 15144, 12993], scouts: [10, 9, 4, 3] },
    45: { robots: [18439, 11506, 36450, 11147], scouts: [10, 9, 4, 3] },
    46: { robots: [11146, 19341, 29081, 23334], scouts: [9, 4, 3, 1] },
    47: { robots: [23369, 18359, 10517, 11143], scouts: [9, 4, 3, 1] },
    48: { robots: [30070, 34174, 26000, 30405], scouts: [10, 4, 3, 1] },
    49: { robots: [35755, 31784, 37617, 36666], scouts: [10, 4, 3, 1] },
    50: { robots: [35750, 14380, 36752, 27262], scouts: [10, 9, 3, 1] },
    51: { robots: [37615, 37063, 30781, 21657], scouts: [10, 9, 3, 1] },
    52: { robots: [11258, 29550, 24736, 15215], scouts: [7, 8, 6, 4] },
    53: { robots: [18363, 23334, 26000, 15210], scouts: [7, 8, 6, 4] },
    54: { robots: [12993, 11143, 30070, 11506], scouts: [7, 8, 6, 4] },
    55: { robots: [29081, 18360, 18228, 35750], scouts: [7, 8, 6, 4] },
    56: { robots: [35755, 37615, 19341, 18439], scouts: [7, 8, 6, 9] },
    57: { robots: [36450, 21657, 15144, 14380], scouts: [7, 8, 9, 10] },
    58: { robots: [15210, 37617, 23636, 29550], scouts: [7, 8, 6, 10] },
    59: { robots: [23369, 27262, 11146, 34174], scouts: [7, 6, 1, 3] },
    60: { robots: [24736, 30405, 19450, 37063], scouts: [8, 6, 1, 3] },
    61: { robots: [15215, 10517, 36752, 11148], scouts: [7, 8, 6, 1] },
    62: { robots: [36605, 31784, 11258, 18359], scouts: [7, 8, 6, 1] },
    63: { robots: [30781, 36666, 11147, 18363], scouts: [7, 8, 6, 1] },
    },
  },
};

type Row = { matchType: string; matchNumber: number };

// The scouts set down for a robot in a match: one, two when it is doubled up, none outside the roster.
export function assigned(roster: Roster | undefined, row: Row, teamNumber: number): string[] {
  const m = row.matchType === "qualification" ? roster?.matches[row.matchNumber] : undefined;
  if (!roster || !m) return [];
  const at = m.robots.indexOf(teamNumber);
  const scouts = [at < 0 ? 0 : m.scouts[at], m.double?.[0] === teamNumber ? m.double[1] : 0];
  return scouts.map((s) => roster.names[s]).filter(Boolean);
}

// The scouts to pick from, in roster order: those with a match still to play, or everyone once none is left (or with
// no rows given). So a scout who was only on an earlier day has no button.
export function scoutNames(roster: Roster | undefined, rows: (Row & { played: boolean; cells: { teamNumber: number }[] })[] = []) {
  if (!roster) return [];
  const all = roster.names.filter(Boolean);
  const due = new Set(rows.filter((r) => !r.played).flatMap((r) => r.cells.flatMap((c) => assigned(roster, r, c.teamNumber))));
  return due.size ? all.filter((n) => due.has(n)) : all;
}

// The rows a scout is on: any robot of the match set down for them.
export const scoutRows = <R extends Row & { cells: { teamNumber: number }[] }>(roster: Roster | undefined, rows: R[], scout: string) =>
  rows.filter((r) => r.cells.some((c) => assigned(roster, r, c.teamNumber).includes(scout)));

// "Leo: 14 matches, 9 still to play. Next: Q27." for the line under the scout buttons.
export function scoutLine<R extends Row & { label: string; played: boolean; cells: { teamNumber: number }[] }>(roster: Roster | undefined, rows: R[], scout: string) {
  const mine = scoutRows(roster, rows, scout), next = mine.find((r) => !r.played);
  return `${scout}: ${mine.length} match${mine.length === 1 ? "" : "es"}, ${mine.filter((r) => !r.played).length} still to play.${next ? ` Next: ${next.label}.` : ""}`;
}
