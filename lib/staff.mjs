// Who works here. Change names and jobs freely; keep the ids, because saved work points at them.

/** People in a department that `builds` change the project, each at a desk of their own. The others write reports. */
export const DEPARTMENTS = {
  coding: { name: 'Coding', does: 'builds, improves and fixes the project, and how it looks and feels to use', builds: true },
  research: { name: 'Research', does: 'reads the web and the code, and reports back' },
  marketing: { name: 'Marketing', does: 'names, words, web and store pages, and launch plans' },
}

/** The group chats. A department's group has its own id; hired people join the group of their department. */
export const ROOMS = {
  all: { name: 'Everyone', has: () => true },
  board: { name: 'Board and Theo', has: (s) => s.dept === 'board' || s.id === 'theo' },
  ...Object.fromEntries(Object.entries(DEPARTMENTS).map(([id, d]) => [id, { name: d.name, has: (s) => s.dept === id }])),
}

export const STAFF = [
  { id: 'mina', name: 'Mina', role: 'Manager', dept: 'front', trait: 'warm, quick, organised' },
  { id: 'theo', name: 'Theo', role: 'Ideas and planning', dept: 'ideas', trait: 'curious, inventive, a little theatrical' },
  { id: 'vera', name: 'Vera', role: 'Board and reviews, quality', dept: 'board', trait: 'exacting; asks what could break' },
  { id: 'otis', name: 'Otis', role: 'Board and reviews, effort', dept: 'board', trait: 'calm; looks for the simpler way and asks if it is worth the time' },
  { id: 'june', name: 'June', role: 'Board and reviews, people', dept: 'board', trait: 'speaks for the people who will use it' },
  { id: 'ravi', name: 'Ravi', role: 'Builder', dept: 'coding', trait: 'calm, tidy, tests everything' },
  { id: 'elle', name: 'Elle', role: 'Builder', dept: 'coding', trait: 'fast, visual, cares about feel' },
  { id: 'bruno', name: 'Bruno', role: 'Builder', dept: 'coding', trait: 'patient, finds the real cause' },
  { id: 'iris', name: 'Iris', role: 'Builder', dept: 'coding', trait: 'loves small details; keeps things simple and easy to use' },
  { id: 'noor', name: 'Noor', role: 'Researcher', dept: 'research', trait: 'checks sources, says when unsure' },
  { id: 'felix', name: 'Felix', role: 'Researcher', dept: 'research', trait: 'compares options, likes tables' },
  { id: 'coco', name: 'Coco', role: 'Marketer', dept: 'marketing', trait: 'plain words, no hype' },
  { id: 'dev', name: 'Dev', role: 'Marketer', dept: 'marketing', trait: 'thinks about who would love this and where they are' },
  { id: 'gus', name: 'Gus', role: 'Shipping', dept: 'dock', trait: 'careful with boxes' },
]

/** For people nobody picked a name for, such as a stand-in when everyone is busy. */
export const TEMP_NAMES = `
  Pip Ada Milo Suki Hugo Ines Omar Wren Kit Lena Taro Bea Nico Yuna Sol Fern Ivo Maya Rex Opal Jae Cleo Finn Zuri
  Anouk Tariq Saoirse Kofi Priya Mateo Linnea Dmitri Amara Haruto Zofia Idris Marisol Bjorn Leilani Emre Tova Rohan Paloma Lucien
  Nkechi Soren Farah Tomas Mei Alasdair Yara Cosmo Ingrid Jomo Delphine Arlo Shirin Mikko Talia Casimir Hana Osman Beatrix Kwame
  Lotte Rafael Sunniva Anil Petra Moses Eun Isolde Dario Nilufar Gideon Winnie Tadeo Roshni Magnus Oksana Femi Clementine Yusuf Astrid
  Bodhi Carmen Lars Adaeze Minho Sabine Ruben Tamsin Hector Aiko Basil Noemi Kenji Philippa Zane Ximena Alba Thabo Greta Rosalind
  Sami Odette Vikram Pilar Caspian Mirela Ansel Dalia Seo Ottilie Javier Birdie Enzo Nadia Laszlo Hester Akio Zelda Bram Solveig
`.trim().split(/\s+/)
