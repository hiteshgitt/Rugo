/** Joins class names, skipping empty ones; later classes are written last so callers can override. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
