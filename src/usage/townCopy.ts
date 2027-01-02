// → docs/spec/usage-metrics.md

export const TOWN_COPY = {
  'town.view': { label: 'Opened Robot Town', blurb: 'The town was reached' },
  'town.expand': {
    label: 'Opened something in the town',
    blurb: 'A building, place, robot, card or shop was looked at',
  },
  'town.filter': { label: 'Moved about the town', blurb: 'An island was gone into, or left for the map' },
  'town.edit': {
    label: 'Changed the town',
    blurb: 'A robot was named or dressed, or a place, roof or look was picked',
  },
  'town.spend': { label: 'Spent in the town', blurb: 'An outfit or a look was bought, or the toy machine was used' },
  'town.close': { label: 'Closed something in the town', blurb: 'The sheet over the town was shut' },
} as const;
