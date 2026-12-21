/**
 * 7D.17-N10 (tests only): the owner's payments decision means a registered mock ADAPTER connects no business.
 * Tests that exercise links / provider updates connect each business's OWN mock account explicitly.
 */
import * as C from "../modules/payConnections";
import { db } from "../db";

export function connectMock(wss: string[], granted?: C.PayCap[]) {
  const out: Record<string, { id: string; webhook_secret: string }> = {};
  for (const ws of wss) {
    if (!db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(ws)) continue;
    out[ws] = C.connectPayProvider(ws, { provider: "mock", account_ref: `acct_${ws}`, granted }, "test-owner");
  }
  return out;
}
