// The side menu, on every page: the sections, the machine below them and the work going on (index.html places the two
// elements; the app shell hands over the sections and what the page does when the menu acts).
import { SideMenu } from './menu.ts';
import { WorkLine } from './work-line.ts';

customElements.define('awiw-work-line', WorkLine);
customElements.define('awiw-side-menu', SideMenu);
