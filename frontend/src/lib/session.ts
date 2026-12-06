/**
 * The signed-in session, kept in localStorage so a page reload stays signed in.
 *
 * Trade-off: a token in localStorage can be read by injected scripts, while an
 * httpOnly cookie cannot. The API already issues bearer tokens, React escapes
 * output by default and no third-party scripts are loaded, so this keeps the
 * backend stateless and simple. A cookie-based session is the upgrade path.
 */

const TOKEN_KEY = "claimhub.token";
const ORGANIZATION_KEY = "claimhub.organization";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the session then lasts until reload
  }
};

export const session = {
  getToken: () => read(TOKEN_KEY),
  setToken: (token: string | null) => write(TOKEN_KEY, token),
  /** Super Admin only: the organization they are currently working in */
  getOrganizationId: () => read(ORGANIZATION_KEY),
  setOrganizationId: (id: string | null) => write(ORGANIZATION_KEY, id),
  clear: () => {
    write(TOKEN_KEY, null);
    write(ORGANIZATION_KEY, null);
  },
};
