// My channel's entry: the app shell mounts it for #channel/films. In the menu only while YouTube is connected.
import { libraryScreen } from '../../parts/library/screen.ts';
import { MyChannel } from './channel.ts';

export const { mount, unmount } = libraryScreen(MyChannel);
