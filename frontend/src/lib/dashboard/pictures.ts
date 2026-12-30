// Which designs got a new picture from this tab. The upload can end after the dashboard has asked
// for the list and for the old picture, so the card has to hear of it.

import { SvelteMap } from 'svelte/reactivity';

/** How many pictures were uploaded for a design, by its id. */
export const sentPictures = new SvelteMap<string, number>();
