// Shape of src/admin/third-party-licenses.json, written by scripts/generate-licenses.ts and read
// by LicenseDialog.

export type Platform = 'windows' | 'macos' | 'linux';

export interface PackageNotice {
  name: string;
  version: string;
  license: string;
  publisher?: string;
  repository?: string;
  /** Keys into `texts`, in order (licence files, then NOTICE). */
  texts: string[];
  /** The package has no licence file; `texts` is the standard text of its declared licence. */
  standardText?: boolean;
  /** Backend only: the platforms whose build links it. */
  platforms?: Platform[];
}

export interface ThirdPartyLicenses {
  /** npm production dependencies (both web bundles the hub carries). */
  frontend: PackageNotice[];
  /** Rust crates linked into the hub app. */
  backend: PackageNotice[];
  /** Licence texts by content hash, each stored once. */
  texts: Record<string, string>;
}
