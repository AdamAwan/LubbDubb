// → docs/spec/outcomes.md#the-rows

/** What a node is in the opportunity solution tree. A `group` orders the tree and is never work. */
export type ResearchKind = 'outcome' | 'group' | 'opportunity' | 'solution' | 'assumption' | 'experiment';

/** One parent of a node, with how well the node fits it in the vault's own words. */
export interface ResearchParent {
  id: string;
  fit: string | null;
}

/** A tracker item a node links to, with its level as the tracker gives it. */
export interface ResearchTicket {
  number: number;
  level: string | null;
}

/** An outcome's metric as the team wrote it; `script` is null where nothing reads it. */
export interface ResearchMetric {
  text: string;
  owner: string | null;
  script: string | null;
}

/** One node of the team's research vault, as the project's `research-tree` script answers it. */
export interface ResearchNode {
  id: string;
  kind: ResearchKind;
  /** The vault's own word for it (bet, theme, pain point); null where it is the kind's own. */
  label: string | null;
  title: string;
  parents: ResearchParent[];
  tickets: ResearchTicket[];
  metric: ResearchMetric | null;
  status: string | null;
  link: string | null;
  updated: string | null;
  /** How many files in the vault answered this id: more than one is a sync-conflict copy. */
  files: number;
}
