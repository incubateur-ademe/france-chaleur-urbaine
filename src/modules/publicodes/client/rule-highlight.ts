import type { RuleName } from '@incubateur-ademe/france-chaleur-urbaine-publicodes';

export type RuleHighlight = {
  rule: RuleName | null;
  onChange: (rule: RuleName | null) => void;
};

export const RULE_HIGHLIGHT_CLASSES =
  'data-[highlighted=true]:bg-blue-100! data-[highlighted=true]:text-blue-800! data-[highlighted=true]:ring-2 data-[highlighted=true]:ring-blue-400';

/** Match resolved rule identities, independently of shortened labels or relative references. */
export const getRuleHighlightProps = (highlight: RuleHighlight, dottedName: RuleName) => ({
  'data-highlighted': highlight.rule === dottedName,
  onBlur: () => highlight.onChange(null),
  onFocus: () => highlight.onChange(dottedName),
  onMouseEnter: () => highlight.onChange(dottedName),
  onMouseLeave: () => highlight.onChange(null),
});
