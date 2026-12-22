import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import './style.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
