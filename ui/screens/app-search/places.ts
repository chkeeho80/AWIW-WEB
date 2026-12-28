/** One page of the app: where it is, its name and the section it stands in. */
export type Place = { route: string; title: string; section: string; /** Other words that lead here. */ also?: string };

/** The pages whose name, section, address or other words hold the words; all of them, as far as they fit, before anything is typed. */
export function placesFor(places: Place[], words: string) {
  const wanted = words.trim().toLocaleLowerCase();
  return places.filter(place => `${place.title} ${place.section} ${place.route} ${place.also ?? ''}`.toLocaleLowerCase().includes(wanted)).slice(0, 12);
}
