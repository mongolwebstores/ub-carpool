import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import './style.css';
import App from './App';
import { live } from './data/store';

if (live) document.documentElement.classList.add('live'); // hides the "Sample data" labels

createRoot(document.getElementById('root')!).render(<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
