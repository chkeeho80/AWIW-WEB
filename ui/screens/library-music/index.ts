import {libraryScreen} from '../../parts/library/screen.ts';
import {SoundLibrary} from './disc.ts';

const {mount,unmount}=libraryScreen(SoundLibrary);
export {mount,unmount};
