// Where the plugin list is scrolled to. The list is not on screen while a plugin is open; back in
// the list, it is where it was. Outside React state: nothing has to be drawn when it changes.

let top = 0;

/** For the list's `onScroll`. */
export function rememberListScroll(list: Element): void {
  top = list.scrollTop;
}

/** For the list's `ref`: puts a list that just appeared where the last one was. */
export function restoreListScroll(list: Element | null): void {
  if (list) list.scrollTop = top;
}

/** The next list is another one (Demo Mode starts or ends): it begins at the top. */
export function forgetListScroll(): void {
  top = 0;
}
