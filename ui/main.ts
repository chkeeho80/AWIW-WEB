import './design-values.css';
import './screens/app-shell/page.css';
import { openChoices } from './data/app-choices.ts';
import { clearOldStorage } from './data/old-storage.ts';
import { startApp } from './screens/app-shell/index.ts';

clearOldStorage();
await openChoices();
startApp();
