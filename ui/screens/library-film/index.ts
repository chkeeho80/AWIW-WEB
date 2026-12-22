import {libraryScreen} from '../../parts/library/screen.ts';
import {FilmLibrary} from './cinema.ts';

const {mount,unmount}=libraryScreen(FilmLibrary);
export {mount,unmount};
