export const companyName = (text: string): string => text.replace(/\s+/g, " ").trim();

export const companyNameKey = (text: string): string => companyName(text).replace(/[A-Z]/g, (letter) => letter.toLowerCase());
