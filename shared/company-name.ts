export const companyName = (text: string): string => text.replace(/\s+/g, " ").trim();

// SQLite's NOCASE folds ASCII only: Élan and élan remain distinct companies.
export const companyNameKey = (text: string): string => companyName(text).replace(/[A-Z]/g, (letter) => letter.toLowerCase());
