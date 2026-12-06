/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SHOW_DEMO_LOGINS?: string;
  /** The API's address when it is on another origin, e.g. https://claimhub-api.onrender.com */
  readonly VITE_API_URL?: string;
  /** A web inbox that catches the app's emails in a demo (Mailpit); shown on the forgot-password page */
  readonly VITE_MAIL_INBOX_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
