import { givenNote, parseProfile } from "../../shared/profile";
import { db } from "../db";

/** For the writers and the designers: what it means that this business doesn't sell, on a line of its own. "" when it does. */
export function givenLine(ws: string) {
  const note = givenNote(parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string } | undefined)?.profile));
  return note && `\n${note}`;
}
