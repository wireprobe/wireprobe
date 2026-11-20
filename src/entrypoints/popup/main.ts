import { createApp } from 'vue';
import Popup from './Popup.vue';
import { applyTheme } from '../panel/theme';
import '../panel/style.css';
import './style.css';

// A popup has no DevTools theme to follow; it follows the browser's.
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const follow = (): void => applyTheme(document.documentElement, dark.matches ? 'dark' : 'light');
follow();
dark.addEventListener('change', follow);

createApp(Popup).mount('#app');
