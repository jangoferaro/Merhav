/** Tool keys an agent can be given. The server builds the tools; shared/ only needs the keys. */
export const TOOL_KEYS = ["knowledge", "read_data", "write_data", "messaging", "web_search", "booking", "studio", "blog", "approvals", "invoices", "design"] as const;
export type ToolKey = (typeof TOOL_KEYS)[number];
