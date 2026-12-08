export declare const dompurifyException: {
  expiresAt: string;
  dompurify: string;
  monaco: string;
  advisories: string[];
};

export declare function buildScopedAuditArgs(input: { now: number; lock: string }): {
  args: string[];
  dompurifyExceptionApplied: boolean;
};
