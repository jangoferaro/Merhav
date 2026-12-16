/** Writing rules for one market's language: for replies to customers, to the owner, and for content. */
export type Style = {
  customer: string;
  owner: string;
  /** "{banned}" is replaced with the banned list. */
  content: string;
  /** Clichés content must not contain; also checked after writing (lintCopy). */
  banned: string[];
};
