/** The signed-in user, as far as the panel needs to know them. */
export interface User {
  id: string;
  admin: boolean;
}

/** A page of this panel in the home's navigation, with what the deployment configured for it. */
export interface Mount {
  path?: string;
  /** Whether the home opens it for administrators only. */
  admin: boolean;
  /** The standalone subpage it shows; the main panel has none. */
  entry?: string;
  title?: string;
  users?: Readonly<Record<string, readonly string[]>>;
}

export interface Route {
  prefix: string;
  path: string;
}
