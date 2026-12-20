// Entry of the phone UI (index.html), served by the hub on the LAN over plain http: no
// Secure-Context-only APIs anywhere in this app (docs/05 §1, enforced by biome.json).
// Jost 500 and Red Hat Mono 600 are weights the phone views use on top of the design module's.
import '@fontsource/jost/500.css';
import '@fontsource/red-hat-mono/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { keepPageInPlace } from './core/pageScroll';
import './design/zero.css';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
keepPageInPlace();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
