// Entry point: wires the screens to the app.
import { App } from './app.js';
import { menuScreen, settingsScreen } from './screens/menu.js';
import { safehouseScreen } from './screens/safehouse.js';
import { casingScreen } from './screens/casing.js';
import { planningScreen } from './screens/planning.js';
import { executionScreen } from './screens/execution.js';
import { reviewScreen } from './screens/review.js';
import { sandboxScreen, editorScreen, editorMapScreen } from './screens/sandbox.js';
import { tutorialScreen } from './tutorial.js';

const app = new App(document.getElementById('app'));
app.register({
  menu: menuScreen,
  settings: settingsScreen,
  safehouse: safehouseScreen,
  casing: casingScreen,
  planning: planningScreen,
  execution: executionScreen,
  review: reviewScreen,
  sandbox: sandboxScreen,
  editor: editorScreen,
  editorMap: editorMapScreen,
  tutorial: tutorialScreen,
});
app.go('menu');
