import { mount } from 'svelte';
import './app.css';
import './themes.css';
import './lib/theme.svelte';
import App from './App.svelte';
import { startSession } from './lib/session.svelte';
import { catchErrors } from './lib/errors';
import { installEmulatorTestHooks } from './lib/auth';

installEmulatorTestHooks();
catchErrors();
startSession();

export default mount(App, { target: document.getElementById('app')! });
