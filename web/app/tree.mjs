// The lines of the family tree view: who is whose parent, and where each is placed.
const [BORN, LIVED, MARRIED, DIED, CHILD_BORN] = [0, 1, 2, 3, 4]

/** The event that places a person: birth if known, else the next best. */
export const homeOf = person => [BORN, LIVED, MARRIED, DIED, CHILD_BORN]
  .map(kind => person[6].find(e => e[0] === kind)).find(Boolean) ?? null

/** Ancestors breadth first. side: 0 the root, 1 the father's, 2 the mother's; up: the nearest descendant with a place. */
export function ancestors (people, root) {
  const nodes = [{ i: root, g: 0, side: 0, rel: '', home: homeOf(people[root]) }]
  const seen = new Set([root])
  for (const node of nodes) {
    for (const i of people[node.i][5]) {
      if (seen.has(i)) continue
      seen.add(i)
      const father = people[i][7] !== 'F'
      nodes.push({ i, g: node.g + 1, side: node.side || (father ? 1 : 2), rel: node.rel + (father ? 'f' : 'm'), home: homeOf(people[i]), up: node.home ? node : node.up })
    }
  }
  return nodes
}

/** The line from a person down to the starting person, nearest first. */
export function descent (people, from) {
  const line = []
  for (let i = from; people[i][1] > 0;) {
    const child = people.findIndex(p => p[5].includes(i) && p[1] < people[i][1])
    if (child < 0) break
    line.push(child)
    i = child
  }
  return line
}
