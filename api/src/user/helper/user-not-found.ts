// PGRST116: .single() sin filas. 22P02: texto que no es un uuid válido.
const NOT_FOUND_CODES = ['PGRST116', '22P02'];

/** true si el error de la base significa "ese usuario no existe" (o el id no es un uuid). */
export function isUserNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  const { code } = error as { code: unknown };
  return typeof code === 'string' && NOT_FOUND_CODES.includes(code);
}
