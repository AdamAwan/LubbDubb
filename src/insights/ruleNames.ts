import { DISPATCH_RULES, type DispatchRuleId } from '../dispatcher/rules.js';

// → docs/spec/18-observability.md

export function isDispatchRule(rule: string): rule is DispatchRuleId {
  return Object.hasOwn(DISPATCH_RULES, rule);
}

export function ruleName(rule: string): string {
  return isDispatchRule(rule) ? DISPATCH_RULES[rule].name : rule;
}
