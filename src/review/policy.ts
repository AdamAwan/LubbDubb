// → docs/spec/07-pull-requests.md#the-fleet-review

interface PrReviewMode {
  charterFile?: string | null;
  profile?: string | null;
}

export interface PrReviewPolicy {
  enabled: boolean;
  blocking: boolean;
  publish: 'none' | 'comment' | 'tooling';
  publishedThreadProperty: string | null;
  publishedThreadRole: string | null;
  machineAuthors: string[];
  machineMarkers: string[];
  machineThreadProperties: string[];
  modes: Record<string, PrReviewMode>;
  allowSkip: boolean;
  reviewedElsewhere: string | null;
  defaultMode: string | null;
  routingCharterFile: string | null;
  routeExtension: boolean;
  publishExtension: boolean;
}

export const DEFAULT_PR_REVIEW: PrReviewPolicy = {
  enabled: false,
  blocking: true,
  publish: 'none',
  publishedThreadProperty: null,
  publishedThreadRole: null,
  machineAuthors: ['\\[bot\\]$'],
  machineMarkers: [],
  machineThreadProperties: [],
  modes: {},
  allowSkip: false,
  reviewedElsewhere: null,
  defaultMode: null,
  routingCharterFile: null,
  routeExtension: false,
  publishExtension: false,
};
