import type { ProofItem, ProofItemEditPayload, ProofItemReadPayload } from './types.js';
import { post, put } from './apiTransport.js';

// → docs/spec/post-merge.md#the-operator-edits-or-reads-an-item

const itemPath = (issueNumber: number, itemId: string): string =>
  `/api/issues/${issueNumber}/proof-plan/items/${encodeURIComponent(itemId)}`;

export const proofItemsApi = {
  edit: (issueNumber: number, itemId: string, item: Pick<ProofItem, 'what' | 'how' | 'passWhen' | 'seenWhen'>) =>
    put<ProofItemEditPayload>(itemPath(issueNumber, itemId), item),
  readNow: (issueNumber: number, itemId: string) =>
    post<ProofItemReadPayload>(`${itemPath(issueNumber, itemId)}/read-now`),
  discuss: (issueNumber: number, itemId: string) => post<{ ok: true }>(`${itemPath(issueNumber, itemId)}/discuss`),
};
