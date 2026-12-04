export declare const npmTarException: {
  expiresAt: string;
  npm: string;
  tar: string;
  advisories: string[];
};

export declare const dompurifyException: {
  expiresAt: string;
  dompurify: string;
  monaco: string;
  advisories: string[];
};

export declare function buildScopedAuditArgs(input: {
  now: number;
  manifest: { devDependencies?: Record<string, string> };
  lock: string;
}): { args: string[]; exceptionApplied: boolean; dompurifyExceptionApplied: boolean };
