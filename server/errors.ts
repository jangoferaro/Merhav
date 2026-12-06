import { translate, type MessageKey, type Vars } from "../shared/i18n";

/**
 * An error whose text the person should see, in their language. Carries a message key; the
 * route wrapper (routes/util.ts h) translates it for the request. `message` stays the Hebrew
 * text so logs and older callers keep working.
 */
export class UserError extends Error {
  constructor(
    public key: MessageKey,
    public vars?: Vars,
    public status = 400
  ) {
    super(translate("he", key, vars));
  }
}
