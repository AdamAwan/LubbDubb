// → docs/spec/28-cross-fleet-pool.md

export function isReturnOrigin(originRef: string | null): boolean {
  return originRef !== null && /^pr:\d+:(ci|comments)$/.test(originRef);
}
