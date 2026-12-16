/** The one JSON error shape every API error uses. Never put a URL, token or stack in it. */
export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}
