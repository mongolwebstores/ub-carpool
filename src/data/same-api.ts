// Type check only: the live storage must offer everything the demo storage offers, with the same shapes,
// because the live build swaps one for the other (see vite.config.ts).
import type * as Demo from './store';
import type * as Live from './remote';
export const sameApi = (live: typeof Live): typeof Demo => live;
