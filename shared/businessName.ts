/**
 * The name a business gets when its owner signed up with Google and nobody asked for one ("העסק של טל",
 * "L'attività di Tal"): a stand-in, never the business's own name.
 */
export const isStandInName = (name: string) => /^(העסק של |L'attività di )/.test(name.trim()) || name.trim().length < 2;
