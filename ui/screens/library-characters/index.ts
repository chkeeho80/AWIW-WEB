import {libraryScreen} from '../../parts/library/screen.ts';
import {CharacterLibrary} from './lineup.ts';

const {mount,unmount}=libraryScreen(CharacterLibrary);
export {mount,unmount};
