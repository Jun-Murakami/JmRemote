import '@fontsource/jost/500.css';
import '@fontsource/jost/700.css';
import '@fontsource/red-hat-mono/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
