// The app's one place for saying how something went: index.html places the element, src/app.js hands its show() to every screen as "toast".
import { Notices } from './notices.ts';

customElements.define('awiw-notices', Notices);
