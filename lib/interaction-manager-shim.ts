import { installInteractionManager } from './interaction-manager-polyfill';

/**
 * RN 0.88 removed InteractionManager from core: in a release build the export
 * is simply gone, in dev reading it throws. rn-emoji-keyboard 1.7 still calls
 * `InteractionManager.runAfterInteractions` while rendering its emoji grid, so
 * opening the picker crashed the app (grey screen, then closed).
 *
 * This puts back a tiny stand-in (see interaction-manager-polyfill.ts).
 * Imported first thing in the root layout. Drop it once the library stops
 * using InteractionManager.
 *
 * The real module object, not an `import * as` copy: libraries read
 * InteractionManager off `require('react-native')`, so the stand-in must be
 * installed on that very object.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
installInteractionManager(require('react-native') as Record<string, unknown>);
