// Stub `sleep`: records its arguments and returns at once.
import { load, save } from './state.js';

const state = load();
state.sleeps.push(process.argv.slice(2));
save(state);
