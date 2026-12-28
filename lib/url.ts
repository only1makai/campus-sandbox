/**
 * Updates query params in place; an empty value removes the param. Uses the
 * History API, which Next keeps in sync with useSearchParams(), so filtering a
 * feed that's already loaded doesn't fetch it again on every keystroke.
 */
export function setSearchParams(changes: Record<string, string>) {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const query = params.toString();
  window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
}
